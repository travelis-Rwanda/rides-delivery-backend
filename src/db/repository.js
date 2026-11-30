import prisma from './prisma.js';

const db = (tx) => tx || prisma;

/**
 * Data access for the mobile-preview delivery flow. All multi-step state
 * changes go through a row-locked transaction so two simultaneous taps cannot
 * corrupt state.
 */
export const store = {
  // ---- jobs ---------------------------------------------------------------
  createJob: (data) => prisma.deliveryJob.create({ data }),
  getJob: (id) => prisma.deliveryJob.findUnique({ where: { id } }),
  listCustomerJobs: (customerId) =>
    prisma.deliveryJob.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' } }),

  // ---- drivers ------------------------------------------------------------
  async listAvailableDrivers() {
    const users = await prisma.user.findMany({
      where: { role: 'driver', isActive: true, isAvailable: true },
      select: { id: true, username: true },
    });
    if (!users.length) return [];
    const capabilities = await prisma.driverCapability.findMany({
      where: { userId: { in: users.map((user) => user.id) } },
    });
    const byUser = new Map(capabilities.map((capability) => [capability.userId, capability]));
    return users
      .filter((user) => byUser.has(user.id))
      .map((user) => ({
        id: user.id,
        ...Object.fromEntries(
          ['vehicle', 'latitude', 'longitude', 'openingAskPercent'].map((key) => [key, byUser.get(user.id)[key]]),
        ),
      }));
  },
  getDriverCapability: (userId) => prisma.driverCapability.findUnique({ where: { userId } }),
  upsertDriverCapability: (userId, data) =>
    prisma.driverCapability.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    }),

  // ---- negotiations and offers -------------------------------------------
  createNegotiation: (data) => prisma.negotiation.create({ data }),
  getNegotiation: (id, tx) => db(tx).negotiation.findUnique({ where: { id } }),
  getNegotiationByRequest: (requestId) =>
    prisma.negotiation.findUnique({ where: { requestId } }),
  listDriverNegotiations: (driverId) =>
    prisma.negotiation.findMany({
      where: { currentDriverId: driverId },
      include: { job: true },
      orderBy: { createdAt: 'desc' },
    }),
  updateNegotiation: (id, patch, tx) =>
    db(tx).negotiation.update({ where: { id }, data: patch }),

  createOffer: (data, tx) => db(tx).offer.create({ data }),
  getOffer: (id, tx) => db(tx).offer.findUnique({ where: { id } }),
  listOffers: (negotiationId) =>
    prisma.offer.findMany({ where: { negotiationId }, orderBy: { createdAt: 'asc' } }),
  updateOffer: (id, patch, tx) => db(tx).offer.update({ where: { id }, data: patch }),
  findExpiredCustomerOffers: (now) =>
    prisma.offer.findMany({
      where: { author: 'customer', status: 'pending', expiresAt: { lte: now } },
    }),

  // ---- payments -----------------------------------------------------------
  createPayment: (data, tx) => db(tx).payment.create({ data }),
  getPayment: (id, tx) => db(tx).payment.findUnique({ where: { id } }),
  getPaymentByScope: (requestId, scope) =>
    prisma.payment.findUnique({ where: { requestId_scope: { requestId, scope } } }),
  updatePayment: (id, patch, tx) => db(tx).payment.update({ where: { id }, data: patch }),
  createAttempt: (data, tx) => db(tx).paymentAttempt.create({ data }),
  getAttempt: (id, tx) => db(tx).paymentAttempt.findUnique({ where: { id } }),
  listAttempts: (paymentId) =>
    prisma.paymentAttempt.findMany({ where: { paymentId }, orderBy: { createdAt: 'asc' } }),
  updateAttempt: (id, patch, tx) =>
    db(tx).paymentAttempt.update({ where: { id }, data: patch }),
  findOpenAttempt: (paymentId, tx) =>
    db(tx).paymentAttempt.findFirst({
      where: { paymentId, status: { in: ['initiated', 'pending'] } },
      orderBy: { createdAt: 'desc' },
    }),
  findExpiredAttempts: (now) =>
    prisma.paymentAttempt.findMany({
      where: { status: 'pending', expiresAt: { lte: now } },
    }),

  // ---- webhooks -----------------------------------------------------------
  getWebhookEvent: (eventId) => prisma.webhookEvent.findUnique({ where: { eventId } }),
  hasWebhookEvent: (eventId) =>
    prisma.webhookEvent.findUnique({ where: { eventId } }).then(Boolean),
  createWebhookEvent: (data) => prisma.webhookEvent.create({ data }),
  markWebhookProcessed: (eventId) =>
    prisma.webhookEvent.update({
      where: { eventId },
      data: { processedAt: new Date() },
    }),

  // ---- trips --------------------------------------------------------------
  createTrip: (data, tx) => db(tx).trip.create({ data }),
  getTrip: (requestId, tx) => db(tx).trip.findUnique({ where: { requestId } }),
  updateTrip: (requestId, patch, tx) => db(tx).trip.update({ where: { requestId }, data: patch }),
  listCustomerTrips: (customerId) =>
    prisma.trip.findMany({
      where: { job: { customerId } },
      include: { job: { select: { destination: true, pickup: true } } },
      orderBy: { createdAt: 'desc' },
    }),
  listDriverTrips: (driverId) =>
    prisma.trip.findMany({
      where: { driverId },
      include: { job: { select: { destination: true, pickup: true } } },
      orderBy: { createdAt: 'desc' },
    }),

  // ---- locking ------------------------------------------------------------
  async withNegotiationLock(id, work) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM handover_negotiations WHERE id = ${id} FOR UPDATE`;
      return work(tx);
    });
  },
  async withTripLock(requestId, work) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "requestId" FROM handover_trips WHERE "requestId" = ${requestId} FOR UPDATE`;
      return work(tx);
    });
  },
  async withPaymentLock(id, work) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM handover_payments WHERE id = ${id} FOR UPDATE`;
      return work(tx);
    });
  },
};

export default store;
