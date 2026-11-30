import { haversineMeters } from '../utils/geo.js';
import { roundUpToHundred } from './pricingService.js';

export const VEHICLE_CAPACITY = { moto: 1, cab: 2, hilux: 3 };
export const VEHICLES = Object.keys(VEHICLE_CAPACITY);

/** A job with no chosen vehicle gets one from its size; cargo is always hilux. */
export function suggestedVehicle(service, size) {
  if (service === 'cargo') return 'hilux';
  return { Small: 'moto', Medium: 'cab', Large: 'hilux' }[size] || 'hilux';
}

export function effectiveVehicle(job) {
  return job.vehicle || suggestedVehicle(job.service, job.size);
}

export function isEligibleDriver(driver, job) {
  const required = VEHICLE_CAPACITY[effectiveVehicle(job)];
  const available = VEHICLE_CAPACITY[driver.vehicle];
  return Boolean(required && available && available >= required);
}

export function openingAsk(minimumFare, driver, fallbackPercent = 110) {
  const percent = Number.isInteger(driver.openingAskPercent) ? driver.openingAskPercent : fallbackPercent;
  return roundUpToHundred((minimumFare * percent) / 100);
}

/**
 * Rank eligible drivers. Urgent jobs with a pinned pickup go to the nearest
 * driver; everything else goes to the cheapest opening ask. The complete
 * ranking is returned so it can be persisted and reused without recomputing.
 */
export function rankDrivers(drivers, job, minimumFare) {
  const eligible = drivers.filter((driver) => isEligibleDriver(driver, job));
  const pinned = Number.isFinite(job.pickupLatitude) && Number.isFinite(job.pickupLongitude);
  const urgent = Boolean(job.urgent && pinned);
  const pickup = { latitude: job.pickupLatitude, longitude: job.pickupLongitude };

  const decorated = eligible.map((driver) => ({
    id: driver.id,
    ask: openingAsk(minimumFare, driver),
    distance: pinned && Number.isFinite(driver.latitude) && Number.isFinite(driver.longitude)
      ? haversineMeters(pickup, { latitude: driver.latitude, longitude: driver.longitude })
      : Number.POSITIVE_INFINITY,
  }));

  decorated.sort((a, b) => {
    if (urgent && a.distance !== b.distance) return a.distance - b.distance;
    if (a.ask !== b.ask) return a.ask - b.ask;
    if (a.distance !== b.distance) return a.distance - b.distance;
    return String(a.id).localeCompare(String(b.id));
  });

  return { basis: urgent ? 'nearest' : 'cheapest', order: decorated.map((entry) => entry.id) };
}
