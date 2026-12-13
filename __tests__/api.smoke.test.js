/**
 * HTTP smoke coverage for every registered API endpoint.
 *
 * The native HTTP app is imported once with its infrastructure replaced by small
 * in-memory fakes (auth headers, Prisma, the handover store and the external
 * Rides Platform lookup). This exercises the real routes, controllers,
 * validation, services and error handling without requiring PostgreSQL, Redis
 * or the Rides Platform to be running.
 */
import { jest } from '@jest/globals';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';

import { createFakeStore } from './helpers/fakeStore.js';
import { createFakePrisma } from './helpers/fakePrisma.js';

process.env.JWT_SECRET = 'api-smoke-secret';
process.env.PROOF_PHOTO_DIRECTORY = '/tmp/opencode/rides-delivery-smoke/proof-photos';
process.env.MOBILE_MONEY_MODE = 'mock';
process.env.MOBILE_MONEY_WEBHOOK_SECRET = 'smoke-webhook-secret';

const drivers = [
  { id: 'driver-1', vehicle: 'moto', latitude: -1.9441, longitude: 30.0619, openingAskPercent: 110 },
  { id: 'driver-2', vehicle: 'moto', latitude: -1.9475, longitude: 30.065, openingAskPercent: 110 },
];

const store = createFakeStore(drivers);
const db = createFakePrisma();
db.__setNegotiationLookup((where) => {
  const negotiations = [...store.data.negotiations.values()];
  if (where.id) return negotiations.find((n) => n.id === where.id) || null;
  if (where.requestId) return negotiations.find((n) => n.requestId === where.requestId) || null;
  return null;
});

jest.unstable_mockModule('../src/db/index.js', () => ({ default: db }));
jest.unstable_mockModule('../src/db/prisma.js', () => ({ default: db }));
jest.unstable_mockModule('../src/db/repository.js', () => ({ default: store, store }));

jest.unstable_mockModule('../src/middleware/auth.js', () => {
  const setUser = (req) => {
    const id = req.header('x-user-id');
    if (!id) return;
    req.user = {
      id,
      role: req.header('x-user-role') || 'customer',
      username: id,
      email: `${id}@example.com`,
    };
  };
  const unauthorized = () => Object.assign(new Error('Authentication required'), {
    status: 401,
    code: 'UNAUTHORIZED',
  });
  const forbidden = (allowed) => Object.assign(new Error(`Requires role: ${allowed}`), {
    status: 403,
    code: 'FORBIDDEN',
  });
  const check = (allowed) => (req, _res, next) => {
    const roles = Array.isArray(allowed) ? allowed : [allowed];
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden(roles.join(', ')));
    next();
  };
  return {
    authenticate: (req, _res, next) => {
      setUser(req);
      if (!req.user) return next(unauthorized());
      next();
    },
    optionalAuth: (req, _res, next) => {
      setUser(req);
      next();
    },
    requireRole: check,
    requireAnyRole: (...roles) => check(roles),
    default: {},
  };
});

jest.unstable_mockModule('../src/middleware/rateLimiter.js', () => ({
  rateLimiter: (_req, _res, next) => next(),
  authenticatedLimiter: (_req, _res, next) => next(),
  unauthenticatedLimiter: (_req, _res, next) => next(),
  strictLimiter: (_req, _res, next) => next(),
}));

jest.unstable_mockModule('../src/services/ridesPlatformService.js', () => ({
  getDriverInfo: async () => ({ status: 'active', vehicleType: 'van' }),
  validateToken: async () => null,
  getUserProfile: async () => null,
  getVehicleInfo: async () => null,
  getDriverAvailability: async () => null,
  updateDriverStatus: async () => true,
  getDriverLocation: async () => null,
}));

const { default: app } = await import('../src/app.js');
const { signPayload } = await import('../src/services/mobileMoneyService.js');

const users = {
  customer: { id: 'customer-1', role: 'customer' },
  driver: { id: 'driver-1', role: 'driver' },
  admin: { id: 'admin-1', role: 'admin' },
};
const as = (role) => ({
  'x-user-id': users[role].id,
  'x-user-role': users[role].role,
});

const jobInput = {
  service: 'parcel',
  parcelDirection: 'send',
  pickup: 'Kigali',
  destination: 'Huye',
  size: 'Small',
  vehicle: 'moto',
  urgent: false,
  packaging: false,
  pickupContact: { name: 'Pickup Person', phone: '0788123456' },
  receiverContact: { name: 'Receiver', phone: '0788123457' },
  previewConfirmed: true,
};

const legacyOrder = {
  pickupLatitude: -1.9441,
  pickupLongitude: 30.0619,
  destinationLatitude: -1.9506,
  destinationLongitude: 30.0588,
  category: 'Restaurant',
  itemDescription: 'Smoke test order',
  recipientPhoneNumber: '+250788123456',
};

let orderId;
let offerId;
let bookingId;
let jobId;
let negotiationId;
let driverOfferId;
let tipAttemptId;
let sellerId;
let sellerProductId;
let sellerOrderId;

beforeAll(async () => {
  const password = await bcrypt.hash('SecurePass123', 4);
  db.__seed('user', {
    id: 'customer-1', username: 'smoke_customer', email: 'smoke.customer@example.com',
    phoneNumber: '+250788111001', password, role: 'customer', isActive: true, isAvailable: false,
  });
  db.__seed('user', {
    id: 'driver-1', username: 'smoke_driver', email: 'smoke.driver@example.com',
    phoneNumber: '+250788111002', password, role: 'driver', isActive: true, isAvailable: true,
    ridesUserId: 'rides-driver-1',
  });
  db.__seed('user', {
    id: 'driver-2', username: 'smoke_driver_2', email: 'smoke.driver2@example.com',
    phoneNumber: '+250788111003', password, role: 'driver', isActive: true, isAvailable: true,
    ridesUserId: 'rides-driver-2',
  });
  db.__seed('user', {
    id: 'admin-1', username: 'smoke_admin', email: 'smoke.admin@example.com',
    phoneNumber: '+250788111004', password, role: 'admin', isActive: true, isAvailable: false,
  });
});

describe('API smoke coverage', () => {
  test('health, OpenAPI docs and 404 handler', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', service: 'rides-delivery-backend' });

    const spec = await request(app).get('/api-docs.json');
    expect(spec.status).toBe(200);
    expect(spec.body.paths).toHaveProperty('/api/trips');
    expect(spec.body.paths).toHaveProperty('/api/webhooks/mobile-money');

    const docs = await request(app).get('/api-docs/');
    expect(docs.status).toBe(200);

    const missing = await request(app).get('/api/route-that-does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  test('authentication endpoints', async () => {
    const registration = await request(app).post('/api/auth/register').send({
      username: 'smoke_new_user',
      email: 'smoke.new@example.com',
      phoneNumber: '+250788999999',
      password: 'SecurePass123',
      role: 'customer',
    });
    expect(registration.status).toBe(201);
    expect(registration.body.data.token).toEqual(expect.any(String));

    const login = await request(app).post('/api/auth/login').send({
      login: 'smoke.new@example.com', password: 'SecurePass123',
    });
    expect(login.status).toBe(200);
    expect(login.body.data.token).toEqual(expect.any(String));

    const badLogin = await request(app).post('/api/auth/login').send({
      login: 'smoke.new@example.com', password: 'wrong-password',
    });
    expect(badLogin.status).toBe(401);

    const me = await request(app).get('/api/auth/me').set(as('customer'));
    expect(me.status).toBe(200);
    expect(me.body.data.id).toBe('customer-1');

    const anonymous = await request(app).get('/api/auth/me');
    expect(anonymous.status).toBe(401);

    const profile = await request(app).patch('/api/auth/profile').set(as('customer'))
      .send({ address: 'KG 1 Ave, Kigali', categoryPreferences: ['Parcel'] });
    expect(profile.status).toBe(200);
    expect(profile.body.data.address).toBe('KG 1 Ave, Kigali');

    const passwordChange = await request(app).post('/api/auth/change-password').set(as('customer'))
      .send({ currentPassword: 'SecurePass123', newPassword: 'AnotherPass123' });
    expect(passwordChange.status).toBe(200);

    const toggle = await request(app).post('/api/auth/toggle-availability').set(as('driver'));
    expect(toggle.status).toBe(200);
    expect(toggle.body.data.isAvailable).toBe(false);

    // Restore availability so the driver can bid in the next test.
    const restore = await request(app).post('/api/auth/toggle-availability').set(as('driver'));
    expect(restore.body.data.isAvailable).toBe(true);

    const toggleForbidden = await request(app).post('/api/auth/toggle-availability').set(as('customer'));
    expect(toggleForbidden.status).toBe(403);
  });

  test('seller registration, product catalogue and customer purchase', async () => {
    const registration = await request(app).post('/api/auth/register').send({
      username: 'smoke_seller',
      email: 'smoke.seller@example.com',
      phoneNumber: '+250788999998',
      password: 'SecurePass123',
      role: 'seller',
      sellerType: 'restaurant',
      businessName: 'Smoke Kitchen',
      businessDescription: 'Test meals',
    });
    expect(registration.status).toBe(201);
    expect(registration.body.data.user.role).toBe('seller');
    expect(registration.body.data.user.businessName).toBe('Smoke Kitchen');
    sellerId = registration.body.data.user.id;
    users.seller = { id: sellerId, role: 'seller' };

    const missingBusiness = await request(app).post('/api/auth/register').send({
      username: 'smoke_seller_no_business',
      email: 'smoke.seller2@example.com',
      phoneNumber: '+250788999997',
      password: 'SecurePass123',
      role: 'seller',
    });
    expect(missingBusiness.status).toBe(422);

    const invalidSellerType = await request(app).post('/api/auth/register').send({
      username: 'smoke_seller_bad_type',
      email: 'smoke.seller3@example.com',
      phoneNumber: '+250788999996',
      password: 'SecurePass123',
      role: 'seller',
      sellerType: 'grocery',
      businessName: 'Bad Type Store',
    });
    expect(invalidSellerType.status).toBe(422);

    const forbiddenCreate = await request(app).post('/api/products').set(as('customer')).send({
      name: 'Not allowed', category: 'Restaurant', priceRWF: 1000, stock: 1,
    });
    expect(forbiddenCreate.status).toBe(403);

    const created = await request(app).post('/api/products').set(as('seller')).send({
      name: 'Smoke Brochette',
      category: 'Restaurant',
      priceRWF: 3000,
      stock: 10,
      description: 'Grilled chicken',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.sellerId).toBe(sellerId);
    expect(created.body.data.priceRWF).toBe(3000);
    sellerProductId = created.body.data.id;

    const browse = await request(app).get('/api/products?category=Restaurant');
    expect(browse.status).toBe(200);
    expect(browse.body.data.some((product) => product.id === sellerProductId)).toBe(true);

    const detail = await request(app).get(`/api/products/${sellerProductId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.name).toBe('Smoke Brochette');

    const myProducts = await request(app).get('/api/products/my').set(as('seller'));
    expect(myProducts.status).toBe(200);
    expect(myProducts.body.data.some((product) => product.id === sellerProductId)).toBe(true);

    const storefront = await request(app).get(`/api/sellers/${sellerId}`);
    expect(storefront.status).toBe(200);
    expect(storefront.body.data.businessName).toBe('Smoke Kitchen');

    const updated = await request(app).patch(`/api/products/${sellerProductId}`)
      .set(as('seller')).send({ stock: 10, priceRWF: 3200 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.priceRWF).toBe(3200);

    const tooMany = await request(app).post('/api/deliveries').set(as('customer')).send({
      ...legacyOrder,
      items: [{ productId: sellerProductId, quantity: 11 }],
    });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_STOCK');

    const stockUnchanged = await request(app).get(`/api/products/${sellerProductId}`);
    expect(stockUnchanged.body.data.stock).toBe(10);

    const order = await request(app).post('/api/deliveries').set(as('customer')).send({
      ...legacyOrder,
      items: [{ productId: sellerProductId, quantity: 2 }],
    });
    expect(order.status).toBe(201);
    expect(order.body.data.seller.id).toBe(sellerId);
    expect(order.body.data.sellerSubtotalRWF).toBe(6400);
    expect(order.body.data.items).toHaveLength(1);
    expect(order.body.data.items[0].quantity).toBe(2);
    sellerOrderId = order.body.data.id;

    const sellerOrders = await request(app).get('/api/sellers/me/orders').set(as('seller'));
    expect(sellerOrders.status).toBe(200);
    expect(sellerOrders.body.data.some((entry) => entry.id === sellerOrderId)).toBe(true);

    const sellerOrderDetail = await request(app).get(`/api/deliveries/${sellerOrderId}`)
      .set(as('seller'));
    expect(sellerOrderDetail.status).toBe(200);
    expect(sellerOrderDetail.body.data.items).toHaveLength(1);

    // A seller can only fulfil an order after a driver is confirmed.
    await request(app).post(`/api/deliveries/${sellerOrderId}/status`)
      .set(as('admin')).send({ status: 'negotiating' });
    await request(app).post(`/api/deliveries/${sellerOrderId}/status`)
      .set(as('admin')).send({ status: 'confirmed' });

    const preparing = await request(app).post(`/api/deliveries/${sellerOrderId}/status`)
      .set(as('seller')).send({ status: 'preparing' });
    expect(preparing.status).toBe(200);
    expect(preparing.body.data.newStatus).toBe('preparing');

    const ready = await request(app).post(`/api/deliveries/${sellerOrderId}/status`)
      .set(as('seller')).send({ status: 'ready_for_pickup' });
    expect(ready.status).toBe(200);

    const sellerCannotDrive = await request(app).post(`/api/deliveries/${sellerOrderId}/status`)
      .set(as('seller')).send({ status: 'out_for_delivery' });
    expect(sellerCannotDrive.status).toBe(403);

    const cancelled = await request(app).delete(`/api/deliveries/${sellerOrderId}/cancel`)
      .set(as('seller')).send({ reason: 'Out of stock' });
    expect(cancelled.status).toBe(200);

    const restocked = await request(app).get(`/api/products/${sellerProductId}`);
    expect(restocked.body.data.stock).toBe(10);

    const removed = await request(app).delete(`/api/products/${sellerProductId}`).set(as('seller'));
    expect(removed.status).toBe(200);
    const unavailable = await request(app).get(`/api/products/${sellerProductId}`);
    expect(unavailable.body.data.isAvailable).toBe(false);
  });

  test('legacy delivery, status, offer and booking endpoints', async () => {
    const create = await request(app).post('/api/deliveries').set(as('customer')).send(legacyOrder);
    expect(create.status).toBe(201);
    orderId = create.body.data.id;
    expect(create.body.data.status).toBe('open');

    const list = await request(app).get('/api/deliveries?status=open&limit=10').set(as('customer'));
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.data)).toBe(true);
    expect(list.body.pagination).toHaveProperty('total');

    const detail = await request(app).get(`/api/deliveries/${orderId}`).set(as('customer'));
    expect(detail.status).toBe(200);
    expect(detail.body.data.id).toBe(orderId);

    const myOrders = await request(app).get('/api/deliveries/my-orders').set(as('customer'));
    expect(myOrders.status).toBe(200);
    expect(Array.isArray(myOrders.body.data)).toBe(true);

    const statistics = await request(app).get('/api/deliveries/statistics').set(as('customer'));
    expect(statistics.status).toBe(200);
    expect(statistics.body.data).toHaveProperty('total');

    const status = await request(app).get(`/api/deliveries/${orderId}/status`).set(as('customer'));
    expect(status.status).toBe(200);
    expect(status.body.data.currentStatus).toBe('open');
    expect(Array.isArray(status.body.data.timeline)).toBe(true);

    const statusUpdate = await request(app).post(`/api/deliveries/${orderId}/status`)
      .set(as('admin')).send({ status: 'negotiating', reason: 'smoke test' });
    expect(statusUpdate.status).toBe(200);
    expect(statusUpdate.body.data.newStatus).toBe('negotiating');

    const priceRequest = await request(app).post(`/api/delivery-requests/${orderId}/price-requests`)
      .set(as('customer')).send({ targetPriceRWF: 2000, message: 'Can you do 2000?' });
    expect(priceRequest.status).toBe(201);

    const submitOffer = await request(app).post(`/api/delivery-requests/${orderId}/offers`)
      .set(as('driver')).send({ offeredPriceRWF: 2500 });
    expect(submitOffer.status).toBe(201);
    offerId = submitOffer.body.data.id;

    const offers = await request(app).get(`/api/delivery-requests/${orderId}/offers`).set(as('customer'));
    expect(offers.status).toBe(200);
    expect(offers.body.data.length).toBeGreaterThan(0);

    const accept = await request(app).post(`/api/delivery-requests/${orderId}/offers/${offerId}/accept`)
      .set(as('customer'));
    expect(accept.status).toBe(200);
    bookingId = accept.body.data.bookingId;

    const paymentMethod = await request(app).post(`/api/bookings/${bookingId}/payment-method`)
      .set(as('customer')).send({ paymentMethod: 'MTN_Mobile_Money' });
    expect(paymentMethod.status).toBe(200);
    expect(paymentMethod.body.data.paymentMethod).toBe('MTN_Mobile_Money');

    const bookingPayment = await request(app).get(`/api/bookings/${bookingId}/payment`).set(as('customer'));
    expect(bookingPayment.status).toBe(200);

    const cancel = await request(app).delete(`/api/deliveries/${orderId}/cancel`)
      .set(as('customer')).send({ reason: 'smoke test' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.status).toBe('cancelled');

    const wrongRole = await request(app).post('/api/deliveries').set(as('driver')).send(legacyOrder);
    expect(wrongRole.status).toBe(403);
  });

  test('handover delivery request, driver workspace and negotiation endpoints', async () => {
    const create = await request(app).post('/api/delivery-requests').set(as('customer')).send(jobInput);
    expect(create.status).toBe(201);
    jobId = create.body.id;

    const detail = await request(app).get(`/api/delivery-requests/${jobId}`).set(as('customer'));
    expect(detail.status).toBe(200);
    expect(detail.body.id).toBe(jobId);

    const capability = await request(app).post('/api/drivers/me/capability').set(as('driver')).send({
      vehicle: 'moto', latitude: -1.9441, longitude: 30.0619, openingAskPercent: 110,
    });
    expect(capability.status).toBe(201);

    const start = await request(app).post(`/api/delivery-requests/${jobId}/negotiation`).set(as('customer'));
    expect(start.status).toBe(201);
    negotiationId = start.body.id;
    expect(start.body.offers.length).toBeGreaterThan(0);

    const current = await request(app).get(`/api/delivery-requests/${jobId}/negotiation`).set(as('customer'));
    expect(current.status).toBe(200);
    expect(current.body.id).toBe(negotiationId);

    const floor = start.body.minimumFare;
    const counter = await request(app).post(`/api/delivery-requests/${jobId}/negotiation/offers`)
      .set(as('customer')).send({ amount: floor });
    expect(counter.status).toBe(201);

    const driverCounter = await request(app).post(`/api/negotiations/${negotiationId}/offers`)
      .set(as('driver')).send({ amount: floor + 500 });
    expect(driverCounter.status).toBe(201);
    driverOfferId = driverCounter.body.id;

    const accept = await request(app).post(`/api/offers/${driverOfferId}/accept`).set(as('customer'));
    expect(accept.status).toBe(200);
    expect(accept.body.status).toBe('locked');
    expect(accept.body.lockedFare).toBe(floor + 500);

    const jobs = await request(app).get('/api/drivers/me/jobs').set(as('driver'));
    expect(jobs.status).toBe(200);
    expect(Array.isArray(jobs.body)).toBe(true);

    const earnings = await request(app).get('/api/drivers/me/earnings').set(as('driver'));
    expect(earnings.status).toBe(200);
    expect(earnings.body).toHaveProperty('allTime');

    const history = await request(app).get('/api/drivers/me/earnings/history?limit=5').set(as('driver'));
    expect(history.status).toBe(200);
    expect(Array.isArray(history.body)).toBe(true);

    // A second request exercises the decline branch (moves to the next driver).
    const second = await request(app).post('/api/delivery-requests').set(as('customer')).send(jobInput);
    expect(second.status).toBe(201);
    const secondStart = await request(app)
      .post(`/api/delivery-requests/${second.body.id}/negotiation`).set(as('customer'));
    expect(secondStart.status).toBe(201);
    const decline = await request(app).post(`/api/offers/${secondStart.body.offers[0].id}/decline`)
      .set(as('customer'));
    expect(decline.status).toBe(200);
    expect(decline.body.assignment.currentDriverId).toBe('driver-2');
  });

  test('payments, webhook, trips and driver rating endpoints', async () => {
    const payment = await request(app).post(`/api/delivery-requests/${jobId}/payments`)
      .set(as('customer')).send({ method: 'mtn_momo', phone: '0788123456' });
    expect(payment.status).toBe(201);
    expect(payment.body.attempts.length).toBe(1);
    const firstAttemptId = payment.body.attempts[0].id;

    const current = await request(app).get(`/api/delivery-requests/${jobId}/payment`).set(as('customer'));
    expect(current.status).toBe(200);
    expect(current.body.status).toBe('pending');

    const cancelled = await request(app).post(`/api/payment-attempts/${firstAttemptId}/cancel`)
      .set(as('customer'));
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');

    const retry = await request(app).post(`/api/delivery-requests/${jobId}/payments`)
      .set(as('customer')).send({ method: 'mtn_momo', phone: '0788123456' });
    expect(retry.status).toBe(201);
    const attemptId = retry.body.attempts[0].id;

    const badSignature = await request(app).post('/api/webhooks/mobile-money')
      .set('x-webhook-signature', 'deadbeef')
      .send({ eventId: 'smoke-event-invalid', status: 'succeeded', attemptId });
    expect(badSignature.status).toBe(401);

    const event = {
      eventId: `smoke-event-${crypto.randomUUID()}`,
      provider: 'mtn_momo',
      attemptId,
      status: 'succeeded',
      providerRef: 'SMOKE-REF-1',
    };
    const raw = JSON.stringify(event);
    const webhook = await request(app).post('/api/webhooks/mobile-money')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signPayload(Buffer.from(raw)))
      .send(raw);
    expect(webhook.status).toBe(200);
    expect(webhook.body.status).toBe('succeeded');

    const duplicate = await request(app).post('/api/webhooks/mobile-money')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signPayload(Buffer.from(raw)))
      .send(raw);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.duplicate).toBe(true);

    const trips = await request(app).get('/api/trips?role=customer').set(as('customer'));
    expect(trips.status).toBe(200);
    expect(trips.body.length).toBeGreaterThan(0);

    const trip = await request(app).get(`/api/trips/${jobId}`).set(as('customer'));
    expect(trip.status).toBe(200);
    expect(trip.body.status).toBe('booked');

    const drive = await request(app).post(`/api/trips/${jobId}/start-driving`).set(as('driver'));
    expect(drive.status).toBe(200);
    expect(drive.body.status).toBe('on-the-way');

    const pickup = await request(app).post(`/api/trips/${jobId}/pick-up`).set(as('driver'));
    expect(pickup.status).toBe(200);
    expect(pickup.body.status).toBe('in-transit');

    const confirm = await request(app).post(`/api/trips/${jobId}/confirm-pickup`).set(as('customer'));
    expect(confirm.status).toBe(200);
    expect(confirm.body.pickupConfirmedAt).toBeTruthy();

    const proof = Buffer.from(
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=',
      'base64',
    );
    const delivered = await request(app).post(`/api/trips/${jobId}/deliver`).set(as('driver'))
      .attach('photo', proof, { filename: 'proof.jpg', contentType: 'image/jpeg' });
    expect(delivered.status).toBe(200);
    expect(delivered.body.status).toBe('delivered');
    expect(delivered.body.proofPhoto).toBeTruthy();

    const download = await request(app).get(`/api/trips/${jobId}/proof-photo`).set(as('customer'));
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toMatch(/image\/jpeg/);

    const complete = await request(app).post(`/api/trips/${jobId}/complete`).set(as('customer'));
    expect(complete.status).toBe(200);
    expect(complete.body.status).toBe('completed');

    const rating = await request(app).post(`/api/trips/${jobId}/rating`).set(as('customer'))
      .send({ stars: 5, review: 'Great service' });
    expect(rating.status).toBe(200);
    expect(rating.body.rating.stars).toBe(5);

    const tip = await request(app).post(`/api/delivery-requests/${jobId}/tip-payments`)
      .set(as('customer')).send({ amount: 500, method: 'airtel_money', phone: '0788123456' });
    expect(tip.status).toBe(201);
    tipAttemptId = tip.body.attempts[0].id;

    const tipPayment = await request(app)
      .get(`/api/delivery-requests/${jobId}/payment?scope=tip`).set(as('customer'));
    expect(tipPayment.status).toBe(200);
    expect(tipPayment.body.scope).toBe('tip');

    const finalEarnings = await request(app).get('/api/drivers/me/earnings').set(as('driver'));
    expect(finalEarnings.status).toBe(200);
    expect(finalEarnings.body.deliveries).toBe(1);
    expect(tipAttemptId).toBeTruthy();
  });

  test('GET /api/events opens a server-sent event stream', async () => {
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();

    try {
      await new Promise((resolve, reject) => {
        const req = http.get({
          host: '127.0.0.1',
          port,
          path: '/api/events',
          headers: as('customer'),
        }, (res) => {
          try {
            expect(res.statusCode).toBe(200);
            expect(res.headers['content-type']).toMatch(/text\/event-stream/);
            res.destroy();
            resolve();
          } catch (error) {
            reject(error);
          }
        });
        req.on('error', reject);
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
