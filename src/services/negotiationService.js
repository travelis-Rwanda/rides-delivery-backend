import config from '../config/index.js';
import { conflict, forbidden, invalid, missing } from '../errors.js';
import { haversineMeters } from '../utils/geo.js';
import { minimumFare } from './pricingService.js';
import { openingAsk, rankDrivers } from './matchingService.js';
import { addSeconds } from '../utils/time.js';
import { requireInteger } from '../utils/validation.js';
import store from '../db/repository.js';
import { publish } from './notificationService.js';
import { scheduleExpiry } from './timerService.js';
import { singleflight } from '../utils/singleflight.js';

const rules = config.handover;

// Negotiation rules: offers alternate, each side gets three messages, and the
// customer can never open the conversation.
const lastOffer = (offers) => offers[offers.length - 1] || null;

function assertCanOffer({ negotiation, offers, author, driverId }) {
  if (negotiation.status !== 'open') throw conflict('This negotiation is already locked');
  if (!negotiation.currentDriverId) throw conflict('There are no drivers left for this request');
  if (author === 'driver' && driverId !== negotiation.currentDriverId) {
    throw conflict('Only the assigned driver can send an offer');
  }
  if (author === 'customer' && driverId && driverId !== negotiation.currentDriverId) {
    throw conflict('The customer can only reply to the assigned driver');
  }
  if ((author === 'customer' ? negotiation.customerMessages : negotiation.driverMessages) >= rules.maximumMessagesPerSide) {
    throw conflict('The message limit for this side has been reached. Accept or decline the last offer.');
  }
  const previous = lastOffer(offers);
  if (author === 'customer' && !previous) throw conflict('The customer can only counter a driver offer');
  if (previous && previous.author === author) throw conflict('Offers must alternate between the customer and the driver');
}

const carryToNextDriver = (negotiation, carriedAmount, liveDriverIds = null) => {
  const tried = new Set(negotiation.triedDriverIds || []);
  tried.add(negotiation.currentDriverId);
  const driverId = (negotiation.assignmentOrder || []).find(
    (id) => !tried.has(id) && (!liveDriverIds || liveDriverIds.has(id)),
  ) || null;
  return {
    driverId,
    triedDriverIds: [...tried],
    customerMessages: carriedAmount === null || carriedAmount === undefined ? 0 : 1,
    driverMessages: 0,
  };
};

function assertCanAccept({ offer, negotiation, caller, callerRole, now = new Date() }) {
  if (negotiation.status !== 'open') throw conflict('This negotiation is already locked');
  if (!offer || offer.status !== 'pending') throw conflict('That offer is no longer open');
  if (offer.author === callerRole) throw conflict('You cannot accept your own offer');
  if (callerRole === 'driver' && caller !== negotiation.currentDriverId) {
    throw conflict('Only the assigned driver can respond to this offer');
  }
  if (offer.expiresAt && new Date(offer.expiresAt).getTime() <= now.getTime()) {
    throw conflict('This offer has expired');
  }
  if (!Number.isInteger(offer.amount) || offer.amount < negotiation.minimumFare) {
    throw invalid(`offers must be at least ${negotiation.minimumFare} RWF`);
  }
}

function assertCanDecline({ offer, negotiation, callerRole }) {
  if (negotiation.status !== 'open') throw conflict('This negotiation is already locked');
  if (!offer || offer.status !== 'pending') throw conflict('That offer is no longer open');
  if (offer.author === callerRole) throw conflict('You cannot decline your own offer');
}

const serialize = (offer) => ({
  id: offer.id,
  driverId: offer.driverId,
  by: offer.author,
  amount: offer.amount,
  createdAt: offer.createdAt?.toISOString?.() || offer.createdAt,
  status: offer.status,
  carriedFrom: offer.carriedFrom || null,
  expiresAt: offer.expiresAt?.toISOString?.() || null,
});

function view(negotiation, offers) {
  return {
    id: negotiation.id,
    requestId: negotiation.requestId,
    minimumFare: negotiation.minimumFare,
    status: negotiation.status,
    assignment: {
      order: negotiation.assignmentOrder,
      basis: negotiation.basis,
      currentDriverId: negotiation.currentDriverId,
      triedDriverIds: negotiation.triedDriverIds,
    },
    messageCounts: {
      customer: negotiation.customerMessages,
      driver: negotiation.driverMessages,
    },
    lockedFare: negotiation.lockedFare ?? null,
    lockedOfferId: negotiation.lockedOfferId ?? null,
    offers: offers.map(serialize),
  };
}

const RWF_INT_MAX = 2_147_483_647;

export function createNegotiationService(deps = {}) {
  const db = deps.store || store;
  const withLock = deps.withNegotiationLock || db.withNegotiationLock.bind(db);
  const getDriverCapability = deps.getDriverCapability || db.getDriverCapability.bind(db);
  const schedule = deps.scheduleExpiry || scheduleExpiry;

  const expiryCallback = (offerId) => () => expireCustomerOffer(offerId, deps);
  const notify = deps.publish || publish;

  async function assertParticipant({ negotiation, caller, role }) {
    if (role === 'driver') {
      if (caller !== negotiation.currentDriverId) {
        throw forbidden('Only the assigned driver can respond to this negotiation');
      }
      return;
    }
    if (role === 'customer') {
      const job = await db.getJob(negotiation.requestId);
      if (!job || job.customerId !== caller) {
        throw forbidden('Only the request owner or assigned driver can respond to this negotiation');
      }
      return;
    }
    throw forbidden('Only the request owner or assigned driver can respond to this negotiation');
  }

  async function start(requestId, customerId) {
    const job = await db.getJob(requestId);
    if (!job) throw missing('Delivery request not found');
    if (job.customerId !== customerId) throw forbidden('Only the customer who owns this request can start negotiation');
    if (!job.previewConfirmed) throw conflict('The customer must confirm the plan before finding a driver');
    if (await db.getNegotiationByRequest(requestId)) {
      throw conflict('Negotiation has already started for this request');
    }

    const straightLineMeters = haversineMeters(
      { latitude: job.pickupLatitude, longitude: job.pickupLongitude },
      { latitude: job.destinationLatitude, longitude: job.destinationLongitude },
    );
    const floor = minimumFare({
      service: job.service,
      size: job.size,
      routeDistanceMeters: job.roadDistanceMeters ?? undefined,
      routeDurationSeconds: job.roadDurationSeconds ?? undefined,
      straightLineMeters,
    });

    const drivers = await db.listAvailableDrivers();
    const { basis, order } = rankDrivers(drivers, job, floor);
    const currentDriverId = order[0] || null;

    const negotiation = await db.createNegotiation({
      requestId,
      minimumFare: floor,
      status: 'open',
      assignmentOrder: order,
      basis,
      currentDriverId,
      triedDriverIds: [],
      customerMessages: 0,
      driverMessages: currentDriverId ? 1 : 0,
    });

    if (currentDriverId) {
      const driver = drivers.find((entry) => entry.id === currentDriverId);
      await db.createOffer({
        negotiationId: negotiation.id,
        driverId: currentDriverId,
        author: 'driver',
        amount: openingAsk(floor, driver || {}),
        status: 'pending',
      });
      notify({
        type: 'job.matched',
        userIds: [currentDriverId, customerId],
        requestId,
        driverId: currentDriverId,
      });
    } else {
      notify({ type: 'job.no-drivers', userIds: [customerId], requestId });
    }

    return view(negotiation, await db.listOffers(negotiation.id));
  }

  async function get(requestId, user) {
    const negotiation = await db.getNegotiationByRequest(requestId);
    if (!negotiation) throw missing('Negotiation not found');
    if (user.role === 'customer') {
      const job = await db.getJob(requestId);
      if (!job || job.customerId !== user.id) throw forbidden('You are not allowed to view this negotiation');
    } else if (user.role === 'driver' && negotiation.currentDriverId !== user.id) {
      throw forbidden('You are not allowed to view this negotiation');
    } else if (user.role !== 'driver') {
      throw forbidden('You are not allowed to view this negotiation');
    }
    return view(negotiation, await db.listOffers(negotiation.id));
  }

  async function send({ negotiationId, caller, role, amount, expectedOfferId }) {
    const key = `negotiation:send:${negotiationId}:${caller}:${role}:${String(amount)}:${expectedOfferId ?? ''}`;
    return singleflight(key, async () => {
      const negotiation = await db.getNegotiation(negotiationId);
      if (!negotiation) throw missing('Negotiation not found');
      await assertParticipant({ negotiation, caller, role });
      const value = requireInteger(amount, 'amount', { min: 1, max: RWF_INT_MAX });

      return withLock(negotiation.id, async (tx) => {
        const current = await db.getNegotiation(negotiation.id, tx);
        const offers = await db.listOffers(negotiation.id);
        if (expectedOfferId !== undefined && expectedOfferId !== null && expectedOfferId !== '') {
          if (typeof expectedOfferId !== 'string') {
            throw invalid('expectedOfferId must be a string');
          }
          const latest = lastOffer(offers);
          if (!latest || latest.id !== expectedOfferId) {
            throw conflict('Latest offer has changed');
          }
        }
        assertCanOffer({
          negotiation: current,
          offers,
          author: role,
          driverId: role === 'customer' ? current.currentDriverId : caller,
        });
        if (value < current.minimumFare) {
          throw invalid(`amount must be at least ${current.minimumFare} RWF`);
        }

        await tx.offer.updateMany({
          where: { negotiationId: current.id, status: 'pending' },
          data: { status: 'countered' },
        });

        // At the message limit the last offer can only be accepted or declined:
        // the driver no longer gets a countdown.
        const expiresAt = role === 'customer' && current.driverMessages < rules.maximumMessagesPerSide
          ? addSeconds(new Date(), rules.offerExpirySeconds)
          : null;
        const offer = await db.createOffer({
          negotiationId: current.id,
          driverId: current.currentDriverId,
          author: role,
          amount: value,
          status: 'pending',
          expiresAt,
        }, tx);
        await db.updateNegotiation(current.id, role === 'customer'
          ? { customerMessages: { increment: 1 } }
          : { driverMessages: { increment: 1 } }, tx);

        if (expiresAt) schedule('offer', offer.id, expiresAt, expiryCallback(offer.id));

        const recipientId = role === 'customer' ? current.currentDriverId
          : (await db.getJob(current.requestId)).customerId;
        notify({
          type: 'offer.received',
          userIds: [recipientId],
          requestId: current.requestId,
          offer: serialize(offer),
        });

        return serialize(offer);
      });
    });
  }

  async function accept({ offerId, caller, role }) {
    const key = `negotiation:accept:${offerId}:${caller}:${role}`;
    return singleflight(key, async () => {
      const offer = await db.getOffer(offerId);
      if (!offer) throw missing('Offer not found');
      const negotiation = await db.getNegotiation(offer.negotiationId);
      if (!negotiation) throw missing('Negotiation not found');
      await assertParticipant({ negotiation, caller, role });

      return withLock(negotiation.id, async (tx) => {
        const current = await db.getNegotiation(negotiation.id, tx);
        const fresh = await db.getOffer(offerId, tx);
        assertCanAccept({ offer: fresh, negotiation: current, caller, callerRole: role });

        await db.updateOffer(offerId, { status: 'accepted' }, tx);
        await tx.offer.updateMany({
          where: { negotiationId: current.id, status: 'pending', id: { not: offerId } },
          data: { status: 'declined' },
        });
        await db.updateNegotiation(current.id, {
          status: 'locked',
          lockedFare: fresh.amount,
          lockedOfferId: fresh.id,
        }, tx);

        const job = await db.getJob(current.requestId);
        notify({
          type: 'negotiation.locked',
          userIds: [job.customerId, current.currentDriverId],
          requestId: current.requestId,
          fare: fresh.amount,
        });
        return view({ ...current, status: 'locked', lockedFare: fresh.amount, lockedOfferId: fresh.id },
          (await db.listOffers(current.id)).map((entry) =>
            entry.id === offerId ? { ...entry, status: 'accepted' }
              : entry.status === 'pending' ? { ...entry, status: 'declined' } : entry));
      });
    });
  }

  async function decline({ offerId, caller, role }) {
    const key = `negotiation:decline:${offerId}:${caller}:${role}`;
    return singleflight(key, async () => {
      const offer = await db.getOffer(offerId);
      if (!offer) throw missing('Offer not found');
      const negotiation = await db.getNegotiation(offer.negotiationId);
      if (!negotiation) throw missing('Negotiation not found');
      await assertParticipant({ negotiation, caller, role });

      return withLock(negotiation.id, async (tx) => {
        const current = await db.getNegotiation(negotiation.id, tx);
        const fresh = await db.getOffer(offerId, tx);
        assertCanDecline({ offer: fresh, negotiation: current, callerRole: role });
        await db.updateOffer(offerId, { status: 'declined' }, tx);

        const offers = await db.listOffers(current.id);
        const lastCustomerOffer = [...offers]
          .reverse()
          .find((entry) => entry.author === 'customer' && entry.id !== offerId);
        const carriedAmount = role === 'customer' && lastCustomerOffer ? lastCustomerOffer.amount : null;
        const moved = await moveToNextDriver(current, carriedAmount, tx);
        const updated = await db.getNegotiation(current.id, tx);

        const job = await db.getJob(current.requestId);
        notify({
          type: moved ? 'job.next-driver' : 'job.no-drivers',
          userIds: [job.customerId, ...(moved ? [moved] : [])],
          requestId: current.requestId,
          driverId: moved || null,
        });
        return view(updated, await db.listOffers(current.id));
      });
    });
  }

  async function moveToNextDriver(negotiation, carriedAmount, tx) {
    const liveDrivers = await db.listAvailableDrivers();
    const liveDriverIds = new Set(liveDrivers
      .filter((driver) => driver.isActive !== false && driver.isAvailable !== false)
      .map((driver) => driver.id));
    const move = carryToNextDriver(negotiation, carriedAmount, liveDriverIds);
    await tx.offer.updateMany({
      where: { negotiationId: negotiation.id, status: 'pending' },
      data: { status: 'expired' },
    });
    await db.updateNegotiation(negotiation.id, {
      currentDriverId: move.driverId,
      triedDriverIds: move.triedDriverIds,
      customerMessages: move.customerMessages,
      driverMessages: move.driverMessages,
    }, tx);

    if (!move.driverId) return null;

    if (carriedAmount !== null && carriedAmount !== undefined) {
      const expiresAt = addSeconds(new Date(), rules.offerExpirySeconds);
      const offer = await db.createOffer({
        negotiationId: negotiation.id,
        driverId: move.driverId,
        author: 'customer',
        amount: carriedAmount,
        status: 'pending',
        carriedFrom: negotiation.currentDriverId,
        expiresAt,
      }, tx);
      schedule('offer', offer.id, expiresAt, expiryCallback(offer.id));
    } else {
      const capability = await getDriverCapability(move.driverId);
      await db.createOffer({
        negotiationId: negotiation.id,
        driverId: move.driverId,
        author: 'driver',
        amount: openingAsk(negotiation.minimumFare, capability || {}),
        status: 'pending',
      }, tx);
    }
    return move.driverId;
  }

  async function expireCustomerOffer(offerId, overrides = {}) {
    const dbLocal = overrides.store || db;
    const withLockLocal = overrides.withNegotiationLock || withLock;
    const offer = await dbLocal.getOffer(offerId);
    if (!offer || offer.status !== 'pending' || offer.author !== 'customer') return null;
    if (!offer.expiresAt || new Date(offer.expiresAt).getTime() > Date.now()) return null;
    const negotiation = await dbLocal.getNegotiation(offer.negotiationId);
    if (!negotiation || negotiation.status !== 'open' || negotiation.currentDriverId !== offer.driverId) return null;

    return withLockLocal(negotiation.id, async (tx) => {
      const fresh = await dbLocal.getOffer(offerId, tx);
      const current = await dbLocal.getNegotiation(negotiation.id, tx);
      if (!fresh || fresh.status !== 'pending' || !current || current.status !== 'open' ||
          current.currentDriverId !== offer.driverId) return null;

      await dbLocal.updateOffer(offerId, { status: 'expired' }, tx);
      const moved = await moveToNextDriver(current, fresh.amount, tx);
      const updated = await dbLocal.getNegotiation(negotiation.id, tx);
      const job = await dbLocal.getJob(current.requestId);
      (overrides.publish || notify)({
        type: moved ? 'offer.expired' : 'job.no-drivers',
        userIds: [job.customerId, ...(moved ? [moved] : [])],
        requestId: current.requestId,
        driverId: moved || null,
      });
      return view(updated, await dbLocal.listOffers(current.id));
    });
  }

  async function expireDueOffers(now = new Date()) {
    const offers = await db.findExpiredCustomerOffers(now);
    for (const offer of offers) await expireCustomerOffer(offer.id);
    return offers.length;
  }

  async function listDriverJobs(driverId) {
    const negotiations = await db.listDriverNegotiations(driverId);
    return negotiations.map((negotiation) => view(negotiation, []));
  }

  return { start, get, send, accept, decline, expireCustomerOffer, expireDueOffers, listDriverJobs, view, serialize };
}

const negotiationService = createNegotiationService();
export default negotiationService;
