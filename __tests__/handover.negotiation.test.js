import { createFakeStore } from './helpers/fakeStore.js';
import { createJob } from '../src/services/requestService.js';
import { createNegotiationService } from '../src/services/negotiationService.js';

const drivers = [
  { id: 'd1', vehicle: 'cab', latitude: -1.95, longitude: 30.06, openingAskPercent: 110 },
  { id: 'd2', vehicle: 'cab', latitude: -1.94, longitude: 30.07, openingAskPercent: 125 },
  { id: 'd3', vehicle: 'hilux', latitude: -1.93, longitude: 30.08, openingAskPercent: 140 },
];

const noTimers = { scheduleExpiry: () => {}, publish: () => {} };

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
  const store = createFakeStore(drivers);
  const job = await createJob('customer-1', jobInput(overrides), { store });
  const service = createNegotiationService({ store, ...noTimers });
  return { store, job, service };
}

describe('handover negotiation rules', () => {
  test('matches eligible drivers cheapest first and opens at 110% of the floor', async () => {
    const { job, service } = await setup();
    const negotiation = await service.start(job.id, 'customer-1');
    expect(negotiation.minimumFare).toBe(1_500);
    expect(negotiation.assignment.order).toEqual(['d1', 'd2', 'd3']);
    expect(negotiation.assignment.basis).toBe('cheapest');
    expect(negotiation.offers[0]).toMatchObject({ by: 'driver', driverId: 'd1', amount: 1_700, status: 'pending' });
  });

  test('a request with only one map pin does not compute a huge distance', async () => {
    const { job, service } = await setup({
      pickupPoint: { latitude: -1.9001, longitude: 30.1001 },
    });
    const negotiation = await service.start(job.id, 'customer-1');
    expect(negotiation.minimumFare).toBe(1_500);
  });

  test('urgent pinned jobs go to the nearest eligible driver', async () => {
    const { job, service } = await setup({
      urgent: true,
      pickupPoint: { latitude: -1.94, longitude: 30.07 },
    });
    const negotiation = await service.start(job.id, 'customer-1');
    expect(negotiation.assignment.basis).toBe('nearest');
    expect(negotiation.assignment.order[0]).toBe('d2');
  });

  test('a silent driver expires and the next driver receives the carried price', async () => {
    const { store, job, service } = await setup();
    const negotiation = await service.start(job.id, 'customer-1');
    const customerOffer = await service.send({
      negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_600,
    });
    expect(customerOffer.expiresAt).toBeTruthy();

    // Simulate the server's 20-second clock elapsing.
    store.data.offers.get(customerOffer.id).expiresAt = new Date(Date.now() - 1_000);
    const moved = await service.expireCustomerOffer(customerOffer.id);
    expect(moved.assignment.currentDriverId).toBe('d2');
    expect(moved.assignment.triedDriverIds).toEqual(['d1']);
    expect(moved.messageCounts).toEqual({ customer: 1, driver: 0 });
    const carried = moved.offers.find((offer) => offer.status === 'pending');
    expect(carried).toMatchObject({ by: 'customer', amount: 1_600, carriedFrom: 'd1', driverId: 'd2' });
    expect(carried.expiresAt).toBeTruthy();
    expect(store.data.offers.get(customerOffer.id).status).toBe('expired');
  });

  test('only the assigned driver replies; a decline moves to the next driver', async () => {
    const { job, service } = await setup();
    const negotiation = await service.start(job.id, 'customer-1');
    await expect(service.send({
      negotiationId: negotiation.id, caller: 'd2', role: 'driver', amount: 1_900,
    })).rejects.toThrow(/assigned driver/);

    const moved = await service.decline({
      offerId: negotiation.offers[0].id, caller: 'customer-1', role: 'customer',
    });
    expect(moved.assignment.currentDriverId).toBe('d2');
    expect(moved.assignment.triedDriverIds).toEqual(['d1']);
  });

  test('a counter from the assigned driver can be accepted and then locks', async () => {
    const { job, service } = await setup();
    const negotiation = await service.start(job.id, 'customer-1');
    await service.send({
      negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_600,
    });
    const offer = await service.send({
      negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_800,
    });
    const locked = await service.accept({ offerId: offer.id, caller: 'customer-1', role: 'customer' });
    expect(locked.status).toBe('locked');
    expect(locked.lockedFare).toBe(1_800);
    expect(locked.lockedOfferId).toBe(offer.id);
    await expect(service.send({
      negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_900,
    })).rejects.toThrow(/already locked/);
  });

  test('offers alternate, stay above the floor and stop after three each', async () => {
    const { job, service } = await setup();
    const negotiation = await service.start(job.id, 'customer-1');
    await expect(service.send({
      negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_400,
    })).rejects.toThrow(/at least 1500/);
    await expect(service.send({
      negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_800,
    })).rejects.toThrow(/alternate/);

    // Three messages per side: d1 opens, customer replies, d1 replies, customer
    // replies, d1 replies, customer replies - then nobody may send more.
    await service.send({ negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_600 });
    await service.send({ negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_700 });
    await service.send({ negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_650 });
    await service.send({ negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_750 });
    const finalOffer = await service.send({
      negotiationId: negotiation.id, caller: 'customer-1', role: 'customer', amount: 1_700,
    });
    // At the limit the last offer has no countdown.
    expect(finalOffer.expiresAt).toBeNull();
    await expect(service.send({
      negotiationId: negotiation.id, caller: 'd1', role: 'driver', amount: 1_800,
    })).rejects.toThrow(/message limit/);
  });
});
