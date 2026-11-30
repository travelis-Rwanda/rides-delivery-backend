import { jest } from '@jest/globals';
import request from 'supertest';

const findNegotiation = jest.fn();
const sendOffer = jest.fn();

jest.unstable_mockModule('../src/db/prisma.js', () => ({
  default: { negotiation: { findUnique: findNegotiation } },
}));

jest.unstable_mockModule('../src/services/negotiationService.js', () => ({
  default: { send: sendOffer },
}));

jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  authenticate: (req, _res, next) => {
    req.user = { id: 'customer-1', role: 'customer' };
    next();
  },
  optionalAuth: (_req, _res, next) => next(),
  requireRole: () => (_req, _res, next) => next(),
  requireAnyRole: () => (_req, _res, next) => next(),
  default: {},
}));

const { default: app } = await import('../src/app.js');

beforeEach(() => {
  findNegotiation.mockReset();
  sendOffer.mockReset();
  sendOffer.mockResolvedValue({ id: 'offer-1', amount: 2_500 });
});

describe('counter-offer routes', () => {
  test('POST /delivery-requests/:id/negotiation/offers resolves the request id', async () => {
    findNegotiation
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'negotiation-1' });

    const response = await request(app)
      .post('/api/delivery-requests/request-1/negotiation/offers')
      .send({ amount: 2_500 });

    expect(response.status).toBe(201);
    expect(response.body.id).toBe('offer-1');
    expect(findNegotiation).toHaveBeenNthCalledWith(2, {
      where: { requestId: 'request-1' },
      select: { id: true },
    });
    expect(sendOffer).toHaveBeenCalledWith(expect.objectContaining({
      negotiationId: 'negotiation-1',
      caller: 'customer-1',
      amount: 2_500,
    }));
  });

  test('POST /negotiations/:id/offers still passes the negotiation id through', async () => {
    findNegotiation.mockResolvedValueOnce({ id: 'negotiation-1' });

    const response = await request(app)
      .post('/api/negotiations/negotiation-1/offers')
      .send({ amount: 2_600 });

    expect(response.status).toBe(201);
    expect(findNegotiation).toHaveBeenCalledTimes(1);
    expect(sendOffer).toHaveBeenCalledWith(expect.objectContaining({
      negotiationId: 'negotiation-1',
      amount: 2_600,
    }));
  });
});
