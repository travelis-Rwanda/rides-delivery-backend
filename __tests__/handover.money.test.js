import { minimumFare, splitNegotiated, packagingBreakdown, priceBreakdown, validateTipAmount } from '../src/services/pricingService.js';

describe('handover money rules', () => {
  test('minimum fare uses the road route when present', () => {
    expect(minimumFare({
      service: 'parcel', size: 'Small', routeDistanceMeters: 1_000, routeDurationSeconds: 600,
    })).toBe(1_600);
  });

  test('minimum fare falls back to straight line x 1.3 with no route', () => {
    expect(minimumFare({
      service: 'parcel', size: 'Small', straightLineMeters: 1_000,
    })).toBe(1_500);
  });

  test('cargo minimum is enforced', () => {
    expect(minimumFare({
      service: 'cargo', size: 'Small', routeDistanceMeters: 0, routeDurationSeconds: 0,
    })).toBe(8_000);
  });

  test('worked example: 3,000 driver fare gives 3,354 negotiated', () => {
    expect(splitNegotiated(3_354)).toEqual({
      driverFare: 3_000, serviceFee: 300, tax: 54, negotiated: 3_354,
    });
  });

  test('rounding differences go to the service fee and the lines add up', () => {
    for (const negotiated of [1_500, 1_501, 3_353, 3_355, 10_001]) {
      const split = splitNegotiated(negotiated);
      expect(split.driverFare + split.serviceFee + split.tax).toBe(negotiated);
    }
  });

  test('packaging tax and total match the worked example', () => {
    expect(packagingBreakdown('Small', true)).toEqual({ fee: 500, tax: 90, total: 590 });
    const breakdown = priceBreakdown({
      negotiated: 3_354, size: 'Small', packaging: true, minimumFare: 1_500,
    });
    expect(breakdown.driverFare).toBe(3_000);
    expect(breakdown.total).toBe(3_944);
  });

  test('a fare below the floor or too small for fees is rejected', () => {
    expect(() => priceBreakdown({ negotiated: 1_400, size: 'Small', packaging: false, minimumFare: 1_500 }))
      .toThrow(/at least 1500/);
    expect(() => splitNegotiated(100)).toThrow(/too small/);
  });

  test('tip must be a whole number within the limit', () => {
    expect(validateTipAmount(1_000)).toBe(1_000);
    expect(() => validateTipAmount(0)).toThrow(/between 1 and 100000/);
    expect(() => validateTipAmount(100_001)).toThrow(/between/);
  });
});
