import config from '../config/index.js';

const { pricing } = config;
import { invalid } from '../errors.js';
import { requireInteger, requireOneOf } from '../utils/validation.js';
export const roundUpToHundred = (value) => Math.ceil(value / 100) * 100;

export const SERVICES = ['parcel', 'cargo'];
export const SIZES = ['Small', 'Medium', 'Large'];

/** The floor for every offer, in whole RWF. */
export function minimumFare({ service, size, routeDistanceMeters, routeDurationSeconds, straightLineMeters }) {
  requireOneOf(service, 'service', SERVICES);
  requireOneOf(size, 'size', SIZES);
  const rates = pricing[service];

  const hasRoute = Number.isFinite(routeDistanceMeters) && routeDistanceMeters >= 0;
  const distanceKm = hasRoute
    ? routeDistanceMeters / 1_000
    : ((Number(straightLineMeters) || 0) * 1.3) / 1_000;
  const minutes = hasRoute ? (Number(routeDurationSeconds) || 0) / 60 : 0;

  const formula =
    rates.baseFare +
    rates.perKm * distanceKm +
    rates.perMinute * minutes +
    (rates.sizeSurcharge[size] || 0);

  return Math.max(rates.minimum, roundUpToHundred(formula));
}

const baseServiceFee = (driverFare) =>
  Math.max(pricing.serviceFeeMinimum, Math.round(driverFare * pricing.serviceFeeRate));
const taxOn = (fee) => Math.round(fee * pricing.taxRate);

/**
 * Split an all-in negotiated price. Fees rounding goes to the service fee so
 * driverFare + serviceFee + tax === negotiated exactly.
 */
export function splitNegotiated(negotiated) {
  requireInteger(negotiated, 'negotiated', { min: 1 });

  let driverFare = Math.floor(negotiated / (1 + pricing.serviceFeeRate * (1 + pricing.taxRate)));
  while (
    driverFare > 0 &&
    driverFare + baseServiceFee(driverFare) + taxOn(baseServiceFee(driverFare)) > negotiated
  ) {
    driverFare -= 1;
  }
  if (driverFare < 1) throw invalid('the negotiated price is too small to cover the fees');

  const tax = taxOn(baseServiceFee(driverFare));
  const serviceFee = negotiated - driverFare - tax;
  if (serviceFee < baseServiceFee(driverFare)) {
    throw invalid('the negotiated price is too small to cover the fees');
  }
  return { driverFare, serviceFee, tax, negotiated };
}

export function packagingBreakdown(size, enabled) {
  const fee = enabled ? pricing.packagingFee[size] : 0;
  const tax = taxOn(fee);
  return { fee, tax, total: fee + tax };
}

/** Complete, server-owned price calculation for a locked fare. */
export function priceBreakdown({ negotiated, size, packaging, minimumFare: floor }) {
  if (!Number.isInteger(negotiated)) throw invalid('negotiated fare must be a whole number of RWF');
  if (!Number.isInteger(floor)) throw invalid('minimum fare is not available');
  if (negotiated < floor) throw invalid(`fare must be at least ${floor} RWF`);

  const split = splitNegotiated(negotiated);
  const packagingCost = packagingBreakdown(size, Boolean(packaging));
  return {
    ...split,
    serviceFeeTax: split.tax,
    packagingFee: packagingCost.fee,
    packagingTax: packagingCost.tax,
    total: negotiated + packagingCost.total,
  };
}

export function validateTipAmount(amount) {
  requireInteger(amount, 'amount', { min: 1, max: pricing.maximumTip });
  return amount;
}
