import { conflict, forbidden, invalid, missing } from '../errors.js';
import { normalisePhone } from '../utils/phones.js';
import { priceBreakdown, validateTipAmount } from './pricingService.js';
import { addSeconds } from '../utils/time.js';
import { requireOneOf } from '../utils/validation.js';
import config from '../config/index.js';
import store from '../db/repository.js';
import * as gateway from './mobileMoneyService.js';
import { publish } from './notificationService.js';
import { scheduleExpiry } from './timerService.js';

const rules = config.handover;

const PROVIDERS = ['mtn_momo', 'airtel_money'];
const OPEN_STATUSES = ['initiated', 'pending'];

function attemptView(attempt) {
  return {
    id: attempt.id,
    method: attempt.provider,
    phone: attempt.phone,
    amount: attempt.amount,
    status: attempt.status,
    createdAt: attempt.createdAt?.toISOString?.() || attempt.createdAt,
    updatedAt: attempt.updatedAt?.toISOString?.() || attempt.updatedAt,
    failureReason: attempt.failureReason || null,
    expiresAt: attempt.expiresAt?.toISOString?.() || null,
  };
}

function paymentView(payment, attempts) {
  return {
    id: payment.id,
    requestId: payment.requestId,
    scope: payment.scope,
    amount: payment.amount,
    status: payment.status,
    attempts: attempts.map(attemptView),
  };
}

export function createPaymentService(deps = {}) {
  const db = deps.store || store;
  const withLock = deps.withPaymentLock || db.withPaymentLock.bind(db);
  const initiate = deps.initiate || gateway.initiateAttempt;
  const schedule = deps.scheduleExpiry || scheduleExpiry;
  const notify = deps.publish || publish;
  const getEvent = deps.getWebhookEvent || db.getWebhookEvent.bind(db);
  const createEvent = deps.createWebhookEvent || db.createWebhookEvent.bind(db);
  const markProcessed = deps.markWebhookProcessed || db.markWebhookProcessed.bind(db);

  async function startPayment({ requestId, customerId, scope, amount, method, phone }) {
    const job = await db.getJob(requestId);
    if (!job) throw missing('Delivery request not found');
    if (job.customerId !== customerId) throw forbidden('Only the request owner can pay');
    const provider = requireOneOf(method, 'method', PROVIDERS);
    const normalisedPhone = normalisePhone(phone);
    const paymentId = scope === 'tip' ? `${requestId}:tip` : requestId;

    const prepared = await withLock(paymentId, async (tx) => {
      const existing = await db.getPayment(paymentId, tx);
      if (existing?.status === 'succeeded') {
        throw conflict(scope === 'tip' ? 'This trip already has a tip' : 'This request has already been paid');
      }
      if (await db.findOpenAttempt(paymentId, tx)) {
        throw conflict('A payment attempt is already under way');
      }

      let payment = existing;
      if (!payment) {
        payment = await db.createPayment({
          id: paymentId,
          requestId,
          scope,
          amount,
          status: 'none',
        }, tx);
      } else if (payment.amount !== amount) {
        throw conflict('The payment amount is fixed and cannot be changed');
      }

      const expiresAt = addSeconds(new Date(), rules.paymentExpirySeconds);
      const attempt = await db.createAttempt({
        paymentId,
        provider,
        phone: normalisedPhone,
        amount: payment.amount,
        status: 'initiated',
        expiresAt,
      }, tx);
      await db.updatePayment(paymentId, { status: 'initiated' }, tx);
      return { payment, attempt };
    });

    try {
      const providerRef = await initiate({
        attemptId: prepared.attempt.id,
        method: provider,
        phone: normalisedPhone,
        amount: prepared.payment.amount,
      });
      const attempt = await db.updateAttempt(prepared.attempt.id, {
        status: 'pending',
        providerRef,
      });
      await db.updatePayment(paymentId, { status: 'pending' });
      schedule('attempt', attempt.id, prepared.attempt.expiresAt, () => expireAttempt(attempt.id));

      notify({
        type: 'payment.pending',
        userIds: [customerId],
        requestId,
        attempt: attemptView(attempt),
      });
      return paymentView(prepared.payment, [attempt]);
    } catch (error) {
      await db.updateAttempt(prepared.attempt.id, {
        status: 'failed',
        failureReason: error.message || 'Payment could not be started',
      });
      await db.updatePayment(paymentId, { status: 'failed' });
      throw error;
    }
  }

  async function startDeliveryPayment(requestId, customerId, body = {}) {
    const job = await db.getJob(requestId);
    if (!job) throw missing('Delivery request not found');
    const negotiation = await db.getNegotiationByRequest(requestId);
    if (!negotiation || negotiation.status !== 'locked') {
      throw conflict('The fare must be locked before payment');
    }
    const breakdown = priceBreakdown({
      negotiated: negotiation.lockedFare,
      size: job.size,
      packaging: job.packaging,
      minimumFare: negotiation.minimumFare,
    });
    return startPayment({
      requestId,
      customerId,
      scope: 'delivery',
      amount: breakdown.total,
      method: body.method,
      phone: body.phone,
    });
  }

  async function startTipPayment(requestId, customerId, body = {}) {
    const trip = await db.getTrip(requestId);
    if (!trip) throw missing('Trip not found');
    if (trip.status !== 'completed') throw conflict('A tip is only available after completion');
    const amount = validateTipAmount(body.amount);
    return startPayment({
      requestId,
      customerId,
      scope: 'tip',
      amount,
      method: body.method,
      phone: body.phone,
    });
  }

  async function getPayment(requestId, scope = 'delivery') {
    const payment = await db.getPaymentByScope(requestId, scope);
    if (!payment) throw missing('Payment not found');
    const attempts = await db.listAttempts(payment.id);
    return paymentView(payment, attempts);
  }

  async function applyOutcome({ eventId, provider, attemptId, status, providerRef, failureReason }) {
    if (!['succeeded', 'failed'].includes(status)) {
      throw invalid('webhook status must be succeeded or failed');
    }
    const eventKey = eventId || `event-${Date.now()}-${Math.random()}`;
    const existingEvent = await getEvent(eventKey);
    if (existingEvent?.processedAt) return { duplicate: true };
    if (!existingEvent) {
      await createEvent({
        eventId: eventKey,
        provider: provider || 'unknown',
        payload: { attemptId, status, providerRef: providerRef || null, failureReason: failureReason || null },
      });
    }

    const attempt = await db.getAttempt(attemptId);
    if (!attempt) return { ignored: true, reason: 'unknown attempt' };

    const result = await withLock(attempt.paymentId, async (tx) => {
      const fresh = await db.getAttempt(attemptId, tx);
      const payment = await db.getPayment(attempt.paymentId, tx);
      if (!fresh || !payment) return { ignored: true, reason: 'missing payment' };
      if (fresh.status === 'succeeded' || fresh.status === 'failed' || fresh.status === 'cancelled') {
        return { duplicate: true };
      }
      if (status === 'succeeded' && fresh.status !== 'pending') {
        return { ignored: true, reason: 'attempt is not pending' };
      }

      await db.updateAttempt(attemptId, {
        status,
        providerRef: providerRef || fresh.providerRef,
        failureReason: status === 'failed' ? (failureReason || 'Payment was declined') : null,
      }, tx);
      await db.updatePayment(payment.id, { status }, tx);

      if (status === 'succeeded') await creditPayment(payment, tx);
      return paymentView(
        await db.getPayment(payment.id, tx),
        [await db.getAttempt(attemptId, tx)],
      );
    });

    await markProcessed(eventKey);
    const requestId = attempt.paymentId.endsWith(':tip')
      ? attempt.paymentId.slice(0, -4)
      : attempt.paymentId;
    const job = await db.getJob(requestId);
    notify({
      type: status === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
      userIds: [job?.customerId].filter(Boolean),
      requestId,
      scope: attempt.paymentId.endsWith(':tip') ? 'tip' : 'delivery',
    });
    return result;
  }

  async function creditPayment(payment, tx) {
    const requestId = payment.requestId;
    if (payment.scope === 'tip') {
      const trip = await db.getTrip(requestId, tx);
      if (!trip) throw missing('Trip not found for tip payment');
      await db.updateTrip(requestId, { tip: { increment: payment.amount } }, tx);
      await db.updatePayment(payment.id, { status: 'succeeded' }, tx);
      notify({ type: 'tip.received', userIds: [trip.driverId], requestId, amount: payment.amount });
      return;
    }

    if (await db.getTrip(requestId, tx)) return; // idempotent: trip already exists
    const job = await db.getJob(requestId);
    if (job.bookingSource === 'shop') return; // shop bookings are tracked by the shop flow

    const negotiation = await db.getNegotiationByRequest(requestId);
    if (!negotiation || negotiation.status !== 'locked') {
      throw conflict('Cannot start a trip without a locked negotiation');
    }
    const breakdown = priceBreakdown({
      negotiated: negotiation.lockedFare,
      size: job.size,
      packaging: job.packaging,
      minimumFare: negotiation.minimumFare,
    });
    const at = new Date().toISOString();
    await db.createTrip({
      requestId,
      driverId: negotiation.currentDriverId,
      total: breakdown.total,
      negotiated: breakdown.negotiated,
      driverFare: breakdown.driverFare,
      status: 'booked',
      history: [{ status: 'booked', at }],
    }, tx);
    notify({
      type: 'trip.booked',
      userIds: [job.customerId, negotiation.currentDriverId],
      requestId,
      driverId: negotiation.currentDriverId,
    });
  }

  async function cancelAttempt(attemptId, customerId) {
    const attempt = await db.getAttempt(attemptId);
    if (!attempt) throw missing('Payment attempt not found');
    const payment = await db.getPayment(attempt.paymentId);
    const job = await db.getJob(payment.requestId);
    if (!job || job.customerId !== customerId) throw forbidden('Only the request owner can cancel a payment');

    return withLock(payment.id, async (tx) => {
      const fresh = await db.getAttempt(attemptId, tx);
      // A mock gateway (and most live providers) moves an attempt to
      // `pending` as soon as the request is sent, so both open states are
      // cancellable. A late provider callback is ignored by applyOutcome.
      if (!fresh || !OPEN_STATUSES.includes(fresh.status)) {
        throw conflict('An attempt can only be cancelled while it is still open');
      }
      await db.updateAttempt(attemptId, { status: 'cancelled' }, tx);
      await db.updatePayment(payment.id, { status: 'cancelled' }, tx);
      return paymentView(await db.getPayment(payment.id, tx), [await db.getAttempt(attemptId, tx)]);
    });
  }

  async function expireAttempt(attemptId) {
    const attempt = await db.getAttempt(attemptId);
    if (!attempt || attempt.status !== 'pending') return null;
    if (!attempt.expiresAt || new Date(attempt.expiresAt).getTime() > Date.now()) return null;
    return applyOutcome({
      eventId: `expiry-${attemptId}`,
      provider: attempt.provider,
      attemptId,
      status: 'failed',
      failureReason: 'The payment expired after 120 seconds',
    });
  }

  async function expireDueAttempts(now = new Date()) {
    const attempts = await db.findExpiredAttempts(now);
    for (const attempt of attempts) await expireAttempt(attempt.id);
    return attempts.length;
  }

  return {
    startDeliveryPayment,
    startTipPayment,
    getPayment,
    applyOutcome,
    cancelAttempt,
    expireAttempt,
    expireDueAttempts,
    paymentView,
    attemptView,
  };
}

const paymentService = createPaymentService();
export default paymentService;
