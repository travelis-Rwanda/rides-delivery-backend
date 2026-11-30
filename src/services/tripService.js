import { ValidationError, conflict, forbidden, invalid, missing } from '../errors.js';
import { requireInteger, requireString } from '../utils/validation.js';
import store from '../db/repository.js';
import { publish } from './notificationService.js';

// Trip rules: forward-only steps, one proof photo and one rating/tip per trip.
const TRIP_STATUSES = ['booked', 'on-the-way', 'in-transit', 'delivered', 'completed'];

function assertValidHistory(history) {
  if (!Array.isArray(history) || history.length === 0) {
    throw invalid('trip history must contain at least one status');
  }
  let previousTime = -Infinity;
  for (const entry of history) {
    if (!entry || !TRIP_STATUSES.includes(entry.status) || !Number.isFinite(Date.parse(entry.at))) {
      throw invalid('trip history contains an invalid entry');
    }
    const time = Date.parse(entry.at);
    if (time < previousTime) throw invalid('trip history is out of order');
    previousTime = time;
  }
}

function appendHistory(history, status, at) {
  const entries = Array.isArray(history) ? history : [];
  assertValidHistory(entries.length ? entries : [{ status: 'booked', at: at.toISOString() }]);
  if (entries.some((entry) => entry.status === status)) throw conflict('That step is already done');
  const previous = entries[entries.length - 1];
  if (Date.parse(at.toISOString()) < Date.parse(previous.at)) {
    throw conflict('That step is not available yet');
  }
  return [...entries, { status, at: at.toISOString() }];
}

function assertTransition(trip, target) {
  if (!TRIP_STATUSES.includes(target)) throw invalid(`unknown trip status ${target}`);
  if (trip.status === target) throw conflict('That step is already done');
  const currentIndex = TRIP_STATUSES.indexOf(trip.status);
  const targetIndex = TRIP_STATUSES.indexOf(target);
  if (targetIndex !== currentIndex + 1) {
    throw conflict(targetIndex < currentIndex ? 'That step is already done' : 'That step is not available yet');
  }
}

function assertCanConfirmPickup(trip) {
  if (trip.status !== 'in-transit') throw conflict('Pickup can only be confirmed while the trip is in transit');
  if (trip.pickupConfirmedAt) throw conflict('Pickup has already been confirmed');
}

function assertCompleted(trip) {
  if (trip.status !== 'completed') throw conflict('This action is only available after completion');
}

function assertCanRate(trip) {
  assertCompleted(trip);
  if (trip.ratingStars) throw conflict('This trip has already been rated');
}

function validateRating(body) {
  const stars = requireInteger(body?.stars, 'stars', { min: 1, max: 5 });
  const review = body?.review === undefined || body.review === null || body.review === ''
    ? null
    : requireString(body.review, 'review', { max: 500 });
  return { stars, review };
}

function view(trip) {
  return {
    requestId: trip.requestId,
    driverId: trip.driverId,
    total: trip.total,
    negotiated: trip.negotiated,
    driverFare: trip.driverFare,
    status: trip.status,
    history: trip.history,
    pickupConfirmedAt: trip.pickupConfirmedAt?.toISOString?.() || null,
    proofPhoto: trip.proofPhotoRef || null,
    tip: trip.tip,
    rating: trip.ratingStars
      ? { stars: trip.ratingStars, review: trip.ratingReview, at: trip.ratingAt?.toISOString?.() }
      : null,
    createdAt: trip.createdAt?.toISOString?.() || trip.createdAt,
    completedAt: trip.completedAt?.toISOString?.() || null,
  };
}

export function createTripService(deps = {}) {
  const db = deps.store || store;
  const withLock = deps.withTripLock || db.withTripLock.bind(db);
  const notify = deps.publish || publish;

  async function requireTrip(requestId) {
    const trip = await db.getTrip(requestId);
    if (!trip) throw missing('Trip not found');
    assertValidHistory(trip.history);
    return trip;
  }

  async function get(requestId, user) {
    const trip = await requireTrip(requestId);
    if (user.role === 'driver' ? trip.driverId !== user.id : false) {
      throw forbidden('You are not allowed to view this trip');
    }
    if (user.role === 'customer') {
      const job = await db.getJob(requestId);
      if (!job || job.customerId !== user.id) throw forbidden('You are not allowed to view this trip');
    }
    if (!['driver', 'customer'].includes(user.role)) throw forbidden('You are not allowed to view this trip');
    return view(trip);
  }

  async function list(role, userId) {
    const trips = role === 'driver'
      ? await db.listDriverTrips(userId)
      : await db.listCustomerTrips(userId);
    return trips.map(view);
  }

  async function advance(requestId, target, actor, { proofPhotoRef = null } = {}) {
    const trip = await requireTrip(requestId);
    const isDriverStep = ['on-the-way', 'in-transit', 'delivered'].includes(target);
    if (isDriverStep && trip.driverId !== actor.id) {
      throw forbidden('Only the assigned driver can move this step');
    }
    if (target === 'completed' && actor.role !== 'customer') {
      throw forbidden('Only the customer can confirm completion');
    }

    return withLock(requestId, async (tx) => {
      const current = await db.getTrip(requestId, tx);
      const job = await db.getJob(requestId);
      if (target === 'completed' && (!job || job.customerId !== actor.id)) {
        throw forbidden('Only the request owner can confirm completion');
      }
      assertTransition(current, target);
      let history;
      try {
        history = appendHistory(current.history, target, new Date());
      } catch (error) {
        throw conflict(error.message);
      }
      if (target === 'delivered' && !proofPhotoRef && !current.proofPhotoRef) {
        throw new ValidationError('A proof photo is required to deliver');
      }

      const patch = { status: target, history };
      if (proofPhotoRef) patch.proofPhotoRef = proofPhotoRef;
      if (target === 'completed') patch.completedAt = new Date();
      const updated = await db.updateTrip(requestId, patch, tx);

      notify({
        type: 'trip.status',
        userIds: [job.customerId, current.driverId],
        requestId,
        status: target,
      });
      return view(updated);
    });
  }

  async function confirmPickup(requestId, customerId) {
    const trip = await requireTrip(requestId);
    const job = await db.getJob(requestId);
    if (!job || job.customerId !== customerId) throw forbidden('Only the request owner can confirm pickup');

    return withLock(requestId, async (tx) => {
      const current = await db.getTrip(requestId, tx);
      assertCanConfirmPickup(current);
      const updated = await db.updateTrip(requestId, { pickupConfirmedAt: new Date() }, tx);
      notify({ type: 'trip.pickup-confirmed', userIds: [current.driverId], requestId });
      return view(updated);
    });
  }

  async function rate(requestId, customerId, body) {
    const trip = await requireTrip(requestId);
    const job = await db.getJob(requestId);
    if (!job || job.customerId !== customerId) throw forbidden('Only the request owner can rate this driver');
    const { stars, review } = validateRating(body);
    assertCompleted(trip);

    return withLock(requestId, async (tx) => {
      const current = await db.getTrip(requestId, tx);
      assertCanRate(current);
      const updated = await db.updateTrip(requestId, {
        ratingStars: stars,
        ratingReview: review,
        ratingAt: new Date(),
      }, tx);
      notify({ type: 'rating.received', userIds: [current.driverId], requestId, stars });
      return view(updated);
    });
  }

  async function proofPhoto(requestId, user) {
    const trip = await requireTrip(requestId);
    if (!trip.proofPhotoRef) throw missing('Proof photo not found');
    if (user.role === 'driver' ? trip.driverId !== user.id : false) {
      throw forbidden('You are not allowed to view this proof photo');
    }
    if (user.role === 'customer') {
      const job = await db.getJob(requestId);
      if (!job || job.customerId !== user.id) throw forbidden('You are not allowed to view this proof photo');
    }
    return trip.proofPhotoRef;
  }

  return { get, list, advance, confirmPickup, rate, proofPhoto, view };
}

const tripService = createTripService();
export default tripService;
