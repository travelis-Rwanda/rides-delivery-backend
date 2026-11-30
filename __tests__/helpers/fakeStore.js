/** In-memory store used to exercise the handover services without a database. */
let sequence = 0;
const nextId = (prefix) => `${prefix}-${++sequence}`;

function applyPatch(current, patch) {
  const result = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && typeof value.increment === 'number') {
      result[key] = (result[key] || 0) + value.increment;
    } else {
      result[key] = value;
    }
  }
  return { ...result, updatedAt: new Date() };
}

export function createFakeStore(drivers = []) {
  const data = {
    jobs: new Map(),
    negotiations: new Map(),
    offers: new Map(),
    payments: new Map(),
    attempts: new Map(),
    trips: new Map(),
    events: new Map(),
    capabilities: new Map(),
    drivers,
  };

  const tx = {
    offer: {
      updateMany: async ({ where, data: patch }) => {
        for (const offer of data.offers.values()) {
          if (where.negotiationId && offer.negotiationId !== where.negotiationId) continue;
          if (where.status && offer.status !== where.status) continue;
          if (where.id?.not && offer.id === where.id.not) continue;
          Object.assign(offer, patch);
        }
      },
    },
  };

  const store = {
    data,
    async createJob(input) {
      const job = { id: nextId('job'), createdAt: new Date(), ...input };
      data.jobs.set(job.id, job);
      return { ...job };
    },
    async getJob(id) { return data.jobs.get(id) || null; },
    async listCustomerJobs(customerId) {
      return [...data.jobs.values()].filter((job) => job.customerId === customerId);
    },
    async listAvailableDrivers() { return [...data.drivers]; },
    async getDriverCapability(userId) { return data.capabilities.get(userId) || null; },
    async upsertDriverCapability(userId, input) {
      const capability = { userId, ...input, updatedAt: new Date() };
      data.capabilities.set(userId, capability);
      return capability;
    },
    async createNegotiation(input) {
      const negotiation = {
        id: nextId('neg'),
        createdAt: new Date(),
        assignmentOrder: [],
        triedDriverIds: [],
        customerMessages: 0,
        driverMessages: 0,
        ...input,
      };
      data.negotiations.set(negotiation.id, negotiation);
      return { ...negotiation };
    },
    async getNegotiation(id) { return data.negotiations.get(id) || null; },
    async getNegotiationByRequest(requestId) {
      return [...data.negotiations.values()].find((n) => n.requestId === requestId) || null;
    },
    async listDriverNegotiations(driverId) {
      return [...data.negotiations.values()].filter((n) => n.currentDriverId === driverId).map((n) => ({ ...n }));
    },
    async updateNegotiation(id, patch) {
      const updated = applyPatch(data.negotiations.get(id), patch);
      data.negotiations.set(id, updated);
      return { ...updated };
    },
    async createOffer(input) {
      const offer = { id: nextId('offer'), createdAt: new Date(), status: 'pending', ...input };
      data.offers.set(offer.id, offer);
      return { ...offer };
    },
    async getOffer(id) { return data.offers.get(id) || null; },
    async listOffers(negotiationId) {
      return [...data.offers.values()].filter((offer) => offer.negotiationId === negotiationId);
    },
    async updateOffer(id, patch) {
      const offer = applyPatch(data.offers.get(id), patch);
      data.offers.set(id, offer);
      return { ...offer };
    },
    async findExpiredCustomerOffers(now) {
      return [...data.offers.values()].filter((offer) =>
        offer.author === 'customer' && offer.status === 'pending' &&
        offer.expiresAt && new Date(offer.expiresAt) <= now);
    },
    async createPayment(input) {
      const payment = { createdAt: new Date(), ...input };
      data.payments.set(payment.id, payment);
      return { ...payment };
    },
    async getPayment(id) { return data.payments.get(id) || null; },
    async getPaymentByScope(requestId, scope) {
      return [...data.payments.values()].find((p) => p.requestId === requestId && p.scope === scope) || null;
    },
    async updatePayment(id, patch) {
      const payment = applyPatch(data.payments.get(id), patch);
      data.payments.set(id, payment);
      return { ...payment };
    },
    async createAttempt(input) {
      const attempt = { id: nextId('attempt'), createdAt: new Date(), ...input };
      data.attempts.set(attempt.id, attempt);
      return { ...attempt };
    },
    async getAttempt(id) { return data.attempts.get(id) || null; },
    async listAttempts(paymentId) {
      return [...data.attempts.values()].filter((a) => a.paymentId === paymentId);
    },
    async findOpenAttempt(paymentId) {
      return [...data.attempts.values()].find((a) =>
        a.paymentId === paymentId && ['initiated', 'pending'].includes(a.status)) || null;
    },
    async findExpiredAttempts(now) {
      return [...data.attempts.values()].filter((a) =>
        a.status === 'pending' && a.expiresAt && new Date(a.expiresAt) <= now);
    },
    async updateAttempt(id, patch) {
      const attempt = applyPatch(data.attempts.get(id), patch);
      data.attempts.set(id, attempt);
      return { ...attempt };
    },
    async getWebhookEvent(eventId) { return data.events.get(eventId) || null; },
    async hasWebhookEvent(eventId) { return data.events.has(eventId); },
    async createWebhookEvent(input) {
      const event = { id: nextId('event'), receivedAt: new Date(), ...input };
      data.events.set(event.eventId, event);
      return event;
    },
    async markWebhookProcessed(eventId) {
      const event = data.events.get(eventId);
      if (event) event.processedAt = new Date();
      return event;
    },
    async createTrip(input) {
      const trip = { id: nextId('trip'), createdAt: new Date(), tip: 0, ...input };
      data.trips.set(trip.requestId, trip);
      return { ...trip };
    },
    async getTrip(requestId) { return data.trips.get(requestId) || null; },
    async updateTrip(requestId, patch) {
      const trip = applyPatch(data.trips.get(requestId), patch);
      data.trips.set(requestId, trip);
      return { ...trip };
    },
    async listDriverTrips(driverId) {
      return [...data.trips.values()].filter((trip) => trip.driverId === driverId).map((trip) => ({
        ...trip, job: { destination: data.jobs.get(trip.requestId)?.destination },
      }));
    },
    async listCustomerTrips(customerId) {
      return [...data.trips.values()]
        .filter((trip) => data.jobs.get(trip.requestId)?.customerId === customerId)
        .map((trip) => ({ ...trip }));
    },
    async withNegotiationLock(_id, work) { return work(tx); },
    async withPaymentLock(_id, work) { return work(tx); },
    async withTripLock(_id, work) { return work(tx); },
  };
  return store;
}
