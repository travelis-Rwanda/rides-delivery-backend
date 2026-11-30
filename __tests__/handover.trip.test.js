import { createFakeStore } from './helpers/fakeStore.js';
import { createJob } from '../src/services/requestService.js';
import { createTripService } from '../src/services/tripService.js';
import { createEarningsService } from '../src/services/earningsService.js';

const noTimers = { publish: () => {} };

function jobInput(overrides = {}) {
  return {
    service: 'parcel',
    parcelDirection: 'send',
    pickup: 'Kigali',
    destination: 'Huye',
    size: 'Small',
    vehicle: 'moto',
    urgent: false,
    packaging: false,
    pickupContact: { name: 'A', phone: '0788123456' },
    receiverContact: { name: 'B', phone: '0788123457' },
    previewConfirmed: true,
    ...overrides,
  };
}

async function setup() {
  const store = createFakeStore([]);
  const job = await createJob('customer-1', jobInput(), { store });
  await store.createTrip({
    requestId: job.id,
    driverId: 'driver-1',
    total: 3_354,
    negotiated: 3_354,
    driverFare: 3_000,
    status: 'booked',
    history: [{ status: 'booked', at: new Date().toISOString() }],
    tip: 0,
  });
  return {
    store,
    job,
    trips: createTripService({ store, ...noTimers }),
    earnings: createEarningsService({ store }),
    driver: { id: 'driver-1', role: 'driver' },
    customer: { id: 'customer-1', role: 'customer' },
  };
}

describe('handover trip lifecycle', () => {
  test('steps cannot be skipped or repeated and proof is required to deliver', async () => {
    const { job, trips, driver } = await setup();
    await expect(trips.advance(job.id, 'in-transit', driver)).rejects.toThrow(/not available yet/);
    await trips.advance(job.id, 'on-the-way', driver);
    await expect(trips.advance(job.id, 'on-the-way', driver)).rejects.toThrow(/already done/);
    await trips.advance(job.id, 'in-transit', driver);
    await expect(trips.advance(job.id, 'delivered', driver)).rejects.toThrow(/proof photo/);
    await trips.advance(job.id, 'delivered', driver, { proofPhotoRef: 'uploads/proof-photos/x.jpg' });
    await expect(trips.advance(job.id, 'delivered', driver)).rejects.toThrow(/already done/);
  });

  test('pickup confirmation does not change status and happens once', async () => {
    const { job, trips, driver, customer } = await setup();
    await trips.advance(job.id, 'on-the-way', driver);
    await expect(trips.confirmPickup(job.id, customer.id)).rejects.toThrow(/in transit/);
    await trips.advance(job.id, 'in-transit', driver);
    const confirmed = await trips.confirmPickup(job.id, customer.id);
    expect(confirmed.status).toBe('in-transit');
    expect(confirmed.pickupConfirmedAt).toBeTruthy();
    await expect(trips.confirmPickup(job.id, customer.id)).rejects.toThrow(/already been confirmed/);
  });

  test('only the customer completes; rating is validated and immutable', async () => {
    const { job, trips, driver, customer } = await setup();
    await trips.advance(job.id, 'on-the-way', driver);
    await trips.advance(job.id, 'in-transit', driver);
    await trips.advance(job.id, 'delivered', driver, { proofPhotoRef: 'x.jpg' });
    await expect(trips.advance(job.id, 'completed', driver)).rejects.toThrow(/Only the customer/);
    await expect(trips.advance(job.id, 'completed', { id: 'other-customer', role: 'customer' }))
      .rejects.toThrow(/Only the request owner/);
    await trips.advance(job.id, 'completed', customer);
    await expect(trips.rate(job.id, customer.id, { stars: 6 })).rejects.toThrow(/between 1 and 5/);
    const rated = await trips.rate(job.id, customer.id, { stars: 5, review: '  Great  ' });
    expect(rated.rating).toMatchObject({ stars: 5, review: 'Great' });
    await expect(trips.rate(job.id, customer.id, { stars: 4 })).rejects.toThrow(/already been rated/);
  });

  test('earnings use driver fare + tip and only completed deliveries', async () => {
    const { store, job, trips, earnings, driver, customer } = await setup();
    await trips.advance(job.id, 'on-the-way', driver);
    await trips.advance(job.id, 'in-transit', driver);
    await trips.advance(job.id, 'delivered', driver, { proofPhotoRef: 'x.jpg' });
    expect((await earnings.summary('driver-1')).allTime).toBe(0);
    await trips.advance(job.id, 'completed', customer);
    await store.updateTrip(job.id, { tip: 1_000, ratingStars: 4 });

    const summary = await earnings.summary('driver-1');
    expect(summary).toMatchObject({
      allTime: 4_000, today: 4_000, thisWeek: 4_000, deliveries: 1,
      averageRating: 4, ratingCount: 1,
    });
    const history = await earnings.history('driver-1');
    expect(history[0]).toMatchObject({ fare: 3_000, tip: 1_000, total: 4_000, destination: 'Huye' });
  });
});
