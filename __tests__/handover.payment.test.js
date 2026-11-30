import { createFakeStore } from './helpers/fakeStore.js';
import { createJob } from '../src/services/requestService.js';
import { createPaymentService } from '../src/services/paymentService.js';

const noTimers = { scheduleExpiry: () => {}, publish: () => {}, initiate: async () => 'provider-ref' };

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

async function setup(overrides = {}) {
  const { lockedFare = 3_354, ...jobOverrides } = overrides;
  const store = createFakeStore([]);
  const job = await createJob('customer-1', jobInput(jobOverrides), { store });
  await store.createNegotiation({
    requestId: job.id,
    minimumFare: 1_500,
    status: 'locked',
    assignmentOrder: ['d1'],
    basis: 'cheapest',
    currentDriverId: 'd1',
    triedDriverIds: [],
    lockedFare,
    lockedOfferId: 'offer-1',
  });
  const service = createPaymentService({ store, ...noTimers });
  return { store, job, service };
}

describe('handover payment rules', () => {
  test('a successful payment creates the trip with a server-computed split', async () => {
    const { store, job, service } = await setup();
    const payment = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '078 812 3456',
    });
    expect(payment.amount).toBe(3_354);
    expect(payment.attempts[0]).toMatchObject({ status: 'pending', phone: '+250788123456' });

    await service.applyOutcome({
      eventId: 'event-1', provider: 'mtn_momo', attemptId: payment.attempts[0].id, status: 'succeeded',
    });
    expect(await store.getTrip(job.id)).toMatchObject({
      driverId: 'd1', total: 3_354, negotiated: 3_354, driverFare: 3_000, status: 'booked',
    });
    expect((await store.getTrip(job.id)).history).toEqual([
      expect.objectContaining({ status: 'booked' }),
    ]);
  });

  test('packaging is added to the total but not to the driver fare', async () => {
    const { store, job, service } = await setup({ packaging: true });
    const payment = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'airtel_money', phone: '0788123456',
    });
    expect(payment.amount).toBe(3_944);
    await service.applyOutcome({ attemptId: payment.attempts[0].id, status: 'succeeded' });
    const trip = await store.getTrip(job.id);
    expect(trip.total).toBe(3_944);
    expect(trip.driverFare).toBe(3_000);
  });

  test('webhooks are idempotent and a failed attempt can be retried', async () => {
    const { store, job, service } = await setup();
    const first = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '0788123456',
    });
    await expect(service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '0788123456',
    })).rejects.toThrow(/already under way/);

    await service.applyOutcome({
      eventId: 'event-fail', attemptId: first.attempts[0].id, status: 'failed',
      failureReason: 'Declined',
    });
    expect((await service.getPayment(job.id)).status).toBe('failed');

    const second = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '0788123456',
    });
    const result = await service.applyOutcome({
      eventId: 'event-ok', attemptId: second.attempts[0].id, status: 'succeeded',
    });
    expect(result.status).toBe('succeeded');
    expect(await service.applyOutcome({
      eventId: 'event-ok', attemptId: second.attempts[0].id, status: 'succeeded',
    })).toEqual({ duplicate: true });
    expect((await store.getTrip(job.id)).total).toBe(3_354);
  });

  test('tips are separate payments recorded on the completed trip', async () => {
    const { store, job, service } = await setup();
    const payment = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '0788123456',
    });
    await service.applyOutcome({ attemptId: payment.attempts[0].id, status: 'succeeded' });
    await expect(service.startTipPayment(job.id, 'customer-1', { amount: 1_000, method: 'mtn_momo', phone: '0788123456' }))
      .rejects.toThrow(/after completion/);

    await store.updateTrip(job.id, { status: 'completed' });
    const tip = await service.startTipPayment(job.id, 'customer-1', {
      amount: 1_000, method: 'mtn_momo', phone: '0788123456',
    });
    expect(tip.id).toBe(`${job.id}:tip`);
    await service.applyOutcome({ attemptId: tip.attempts[0].id, status: 'succeeded' });
    expect((await store.getTrip(job.id)).tip).toBe(1_000);
  });

  test('shop bookings do not create a delivery trip', async () => {
    const { store, job, service } = await setup({ bookingSource: 'shop' });
    const payment = await service.startDeliveryPayment(job.id, 'customer-1', {
      method: 'mtn_momo', phone: '0788123456',
    });
    await service.applyOutcome({ attemptId: payment.attempts[0].id, status: 'succeeded' });
    expect(await store.getTrip(job.id)).toBeNull();
  });
});
