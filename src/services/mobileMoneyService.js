import crypto from 'node:crypto';
import config from '../config/index.js';
import { problem } from '../errors.js';

const { mobileMoney } = config;

export function signPayload(rawBody, secret = mobileMoney.webhookSecret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifySignature(rawBody, signature, secret = mobileMoney.webhookSecret) {
  if (!signature) return false;
  const received = String(signature).replace(/^sha256=/, '').toLowerCase();
  const expected = signPayload(rawBody, secret);
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let outcomeHandler = null;
export function setOutcomeHandler(handler) {
  outcomeHandler = handler;
}

/**
 * Start a Mobile Money request. The mobile-money mode is simulated by default
 * for the preview; a production deployment must configure the provider and
 * only record outcomes from a signed webhook.
 */
export async function initiateAttempt({ attemptId, method, phone, amount }) {
  const providerRef = `${method}:${attemptId}:${crypto.randomBytes(4).toString('hex')}`;

  if (mobileMoney.mode === 'mock') {
    if (outcomeHandler) {
      setTimeout(() => {
        Promise.resolve(
          outcomeHandler({
            eventId: `mock-${attemptId}`,
            provider: method,
            attemptId,
            status: 'succeeded',
            providerRef,
          }),
        ).catch((error) => console.error('mock payment outcome failed', error));
      }, mobileMoney.mockDelayMs).unref?.();
    }
    return providerRef;
  }

  // Live integration point: the provider must call back on the signed
  // webhook endpoint; the app never submits its own approval outcome.
  throw problem('PAYMENT_PROVIDER_UNAVAILABLE', 'No live Mobile Money provider is configured', 503);
}
