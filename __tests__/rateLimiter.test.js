import request from 'supertest';

const { default: config } = await import('../src/config/index.js');
const { default: app } = await import('../src/app.js');

describe('rate limiter responses', () => {
  test('429 timestamps are generated at response time', async () => {
    for (let i = 0; i < config.rateLimit.unauthenticated; i += 1) {
      await request(app).get('/health');
    }

    const before = Date.now();
    const response = await request(app).get('/health');
    const after = Date.now();

    expect(response.status).toBe(429);
    const timestamp = Date.parse(response.body.timestamp);
    expect(timestamp).toBeGreaterThanOrEqual(before - 1_000);
    expect(timestamp).toBeLessThanOrEqual(after + 1_000);
  });
});
