import test from 'node:test';
import assert from 'node:assert/strict';

import { requireRole, requireAnyRole } from './auth.js';

function run(middleware, user) {
  return new Promise((resolve) => {
    middleware({ user }, {}, (error) => resolve(error));
  });
}

test('no user: 401 in the error envelope', async () => {
  const error = await run(requireRole('driver'), undefined);
  assert.strictEqual(error.status, 401);
  assert.strictEqual(error.code, 'UNAUTHORIZED');
});

test('a customer cannot use a driver-only route: 403', async () => {
  const error = await run(requireRole('driver'), { id: 'customer-1', role: 'customer' });
  assert.strictEqual(error.status, 403);
  assert.strictEqual(error.code, 'FORBIDDEN');
});

test('a driver is allowed through a driver-only route', async () => {
  const error = await run(requireRole('driver'), { id: 'driver-1', role: 'driver' });
  assert.strictEqual(error, undefined);
});

test('requireRole accepts an array of roles', async () => {
  const error = await run(requireRole(['customer', 'admin']), { id: 'customer-1', role: 'customer' });
  assert.strictEqual(error, undefined);
});

test('requireAnyRole rejects callers without a matching role', async () => {
  const error = await run(requireAnyRole('driver'), { id: 'customer-1', role: 'customer' });
  assert.strictEqual(error.status, 403);
});
