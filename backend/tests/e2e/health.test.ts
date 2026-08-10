/**
 * backend/tests/e2e/health.test.ts
 *
 * Integration test for health endpoint.
 * Tests the Express app WITHOUT starting a real server.
 *
 * WHY use supertest instead of fetch?
 * - supertest(app): tạo in-memory HTTP server
 * - Không cần port, không conflict
 * - Faster, no network overhead
 */

import request from 'supertest';
import app from '../../src/app';

describe('GET /health', () => {
  it('should return 200 with healthy status', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.environment).toBe('test');
    expect(response.body.data.version).toBeDefined();
  });
});

describe('GET /api/v1', () => {
  it('should return API info', async () => {
    const response = await request(app).get('/api/v1');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.version).toBe('v1');
  });
});

describe('GET /nonexistent-route', () => {
  it('should return 404 for unknown routes', async () => {
    const response = await request(app).get('/this-does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
