import request from 'supertest';

const { default: app } = await import('../src/app.js');

const handoverPaths = [
  '/api/webhooks/mobile-money',
  '/api/delivery-requests',
  '/api/delivery-requests/{id}',
  '/api/delivery-requests/{id}/negotiation',
  '/api/delivery-requests/{id}/negotiation/offers',
  '/api/negotiations/{id}/offers',
  '/api/offers/{id}/accept',
  '/api/offers/{id}/decline',
  '/api/drivers/me/jobs',
  '/api/drivers/me/capability',
  '/api/drivers/me/earnings',
  '/api/drivers/me/earnings/history',
  '/api/delivery-requests/{id}/payments',
  '/api/delivery-requests/{id}/payment',
  '/api/payment-attempts/{id}/cancel',
  '/api/delivery-requests/{id}/tip-payments',
  '/api/trips',
  '/api/trips/{requestId}',
  '/api/trips/{requestId}/proof-photo',
  '/api/trips/{requestId}/start-driving',
  '/api/trips/{requestId}/pick-up',
  '/api/trips/{requestId}/deliver',
  '/api/trips/{requestId}/confirm-pickup',
  '/api/trips/{requestId}/complete',
  '/api/trips/{requestId}/rating',
  '/api/events',
];

describe('handover API documentation and route fallback', () => {
  test('unknown unauthenticated /api routes return the application 404', async () => {
    const response = await request(app).get('/api/this-route-does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  test('known handover routes still require a bearer token', async () => {
    const response = await request(app).get('/api/trips');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  test('counteroffer endpoints document an Offer response', async () => {
    const response = await request(app).get('/api-docs.json');

    for (const path of [
      '/api/delivery-requests/{id}/negotiation/offers',
      '/api/negotiations/{id}/offers',
    ]) {
      const schema = response.body.paths[path].post.responses['201'].content['application/json'].schema;
      expect(schema).toEqual({ $ref: '#/components/schemas/Offer' });
    }
  });

  test('Swagger JSON documents every handover endpoint', async () => {
    const response = await request(app).get('/api-docs.json');

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.0.0');

    for (const path of handoverPaths) {
      const operations = response.body.paths[path];
      expect(operations).toBeDefined();

      const methods = Object.keys(operations);
      expect(methods.length).toBeGreaterThan(0);
      for (const method of methods) {
        const operation = operations[method];
        expect(operation.tags?.length).toBeGreaterThan(0);
        expect(operation.summary).toBeTruthy();
        expect(operation.responses['200'] || operation.responses['201']).toBeDefined();

        if (path === '/api/webhooks/mobile-money') {
          expect(operation.security).toEqual([]);
        } else {
          expect(operation.security).toEqual([{ bearerAuth: [] }]);
        }
      }
    }
  });
});
