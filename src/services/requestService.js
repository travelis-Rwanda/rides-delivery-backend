import { forbidden, invalid, missing } from '../errors.js';
import {
  optionalString,
  requireBoolean,
  requireContact,
  requireInteger,
  requireObject,
  requireOneOf,
  requireString,
} from '../utils/validation.js';
import { normalisePhone } from '../utils/phones.js';
import { SERVICES, SIZES } from './pricingService.js';
import { VEHICLES } from './matchingService.js';
import store from '../db/repository.js';

function assertPoint(value, field) {
  if (value === undefined || value === null) return { latitude: null, longitude: null };
  const point = requireObject(value, field);
  for (const key of ['latitude', 'longitude']) {
    if (typeof point[key] !== 'number' || !Number.isFinite(point[key]) ||
        Math.abs(point[key]) > (key === 'latitude' ? 90 : 180)) {
      throw invalid(`${field}.${key} is not a valid coordinate`);
    }
  }
  return { latitude: point.latitude, longitude: point.longitude };
}

export function createJob(customerId, body, deps = {}) {
  const db = deps.store || store;
  const data = requireObject(body);
  const service = requireOneOf(data.service, 'service', SERVICES);
  const size = requireOneOf(data.size, 'size', SIZES);
  const pickupContact = requireContact(data.pickupContact, 'pickupContact');
  const receiverContact = requireContact(data.receiverContact, 'receiverContact');
  pickupContact.phone = normalisePhone(pickupContact.phone);
  receiverContact.phone = normalisePhone(receiverContact.phone);

  let vehicle = data.vehicle ?? null;
  if (service === 'cargo') {
    if (vehicle && vehicle !== 'hilux') throw invalid('cargo deliveries require a hilux');
    vehicle = 'hilux';
  } else if (vehicle !== null) {
    vehicle = requireOneOf(vehicle, 'vehicle', VEHICLES);
  }

  const pickupPoint = assertPoint(data.pickupPoint, 'pickupPoint');
  const destinationPoint = assertPoint(data.destinationPoint, 'destinationPoint');

  let roadDistanceMeters = null;
  let roadDurationSeconds = null;
  if (data.roadRoute !== undefined && data.roadRoute !== null) {
    const route = requireObject(data.roadRoute, 'roadRoute');
    if (route.distanceMeters !== undefined && route.distanceMeters !== null) {
      roadDistanceMeters = requireInteger(route.distanceMeters, 'roadRoute.distanceMeters', { min: 0 });
    }
    if (route.durationSeconds !== undefined && route.durationSeconds !== null) {
      roadDurationSeconds = requireInteger(route.durationSeconds, 'roadRoute.durationSeconds', { min: 0 });
    }
  }

  return db.createJob({
    customerId,
    service,
    parcelDirection: service === 'parcel'
      ? requireOneOf(data.parcelDirection, 'parcelDirection', ['send', 'receive'])
      : null,
    pickup: requireString(data.pickup, 'pickup', { max: 300 }),
    destination: requireString(data.destination, 'destination', { max: 300 }),
    pickupLatitude: pickupPoint.latitude,
    pickupLongitude: pickupPoint.longitude,
    destinationLatitude: destinationPoint.latitude,
    destinationLongitude: destinationPoint.longitude,
    roadDistanceMeters,
    roadDurationSeconds,
    size,
    vehicle,
    urgent: requireBoolean(data.urgent ?? false, 'urgent'),
    packaging: requireBoolean(data.packaging ?? false, 'packaging'),
    pickupContactName: pickupContact.name,
    pickupContactPhone: pickupContact.phone,
    receiverContactName: receiverContact.name,
    receiverContactPhone: receiverContact.phone,
    method: data.method === undefined || data.method === null
      ? null
      : requireOneOf(data.method, 'method', ['pickup', 'collection']),
    description: optionalString(data.description, 'description', { max: 2_000 }),
    notes: optionalString(data.notes, 'notes', { max: 2_000 }),
    bookingSource: data.bookingSource === undefined || data.bookingSource === null
      ? null
      : requireOneOf(data.bookingSource, 'bookingSource', ['shop']),
    previewConfirmed: requireBoolean(data.previewConfirmed ?? false, 'previewConfirmed'),
  });
}

export async function assertJobAccess(jobId, user, deps = {}) {
  const db = deps.store || store;
  const job = await db.getJob(jobId);
  if (!job) throw missing('Delivery request not found');
  if (user.role === 'customer' && job.customerId === user.id) return job;
  const negotiation = await db.getNegotiationByRequest(jobId);
  if (user.role === 'driver' && negotiation?.currentDriverId === user.id) return job;
  const trip = await db.getTrip(jobId);
  if (user.role === 'driver' && trip?.driverId === user.id) return job;
  throw forbidden('You are not allowed to access this delivery request');
}
