/**
 * backend/tests/integration/p2P3Hardening.integration.test.ts
 * Integration & Security tests for P2/P3 Findings:
 * - PERF-01: 2MB JSON body limit (413) & Upload limits
 * - STOR-01: Production storage fail-closed (no silent local fallback)
 * - SEC-06: NoSQL injection sanitization ($ne/$gt stripped) & Magic-byte MIME spoofing rejection
 * - PERF-02: Indexed orderCode lookup on Order
 * - OPS-02: Liveness (/health/live) vs Readiness (/health/ready, /health)
 * - OBS-01: X-Request-Id validation & AsyncLocalStorage propagation
 */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app, { setServerShuttingDown } from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Order } from '../../src/modules/orders/order.model';
import { Course } from '../../src/modules/courses/course.model';
import { Category } from '../../src/modules/courses/category.model';
import { uploadBufferToR2, s3Client } from '../../src/utils/s3';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: P2 & P3 Hardening (PERF-01..02, STOR-01, SEC-06, OPS-02, OBS-01)', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    setServerShuttingDown(false);
    process.env.NODE_ENV = 'test';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    setServerShuttingDown(false);
    process.env.NODE_ENV = originalNodeEnv;
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  it('[PERF-01] should reject JSON payloads exceeding 2MB with HTTP 413', async () => {
    const oversizedString = 'a'.repeat(2.2 * 1024 * 1024);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.com', password: oversizedString });
    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(res.body.error?.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('[SEC-06] should strip MongoDB operators ($ne/$gt) and reject MIME-spoofed or SVG/HTML uploads', async () => {
    const passwordHash = await hashPassword('Password123!');
    const user = await User.create({
      email: 'sec06@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Sec', lastName: 'User' },
    });

    // 1. NoSQL Injection attempt on login
    const nosqlLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: '' }, password: { $ne: '' } });
    expect(nosqlLogin.status).toBeGreaterThanOrEqual(400);
    expect(nosqlLogin.body.accessToken).toBeUndefined();

    // 2. NoSQL query injection on courses
    const nosqlSearch = await request(app).get('/api/v1/courses?q[$gt]=');
    expect(nosqlSearch.status).toBe(200);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sec06@test.com', password: 'Password123!' });
    const token = loginRes.body.accessToken as string;

    // 3. MIME spoofing: HTML bytes disguised as .jpg
    const spoofedRes = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'avatars')
      .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), {
        filename: 'evil.jpg',
        contentType: 'image/jpeg',
      });
    expect(spoofedRes.status).toBe(400);

    // 4. SVG upload blocked
    const svgRes = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'avatars')
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'icon.svg',
        contentType: 'image/svg+xml',
      });
    expect(svgRes.status).toBe(400);

    // 5. Valid PNG magic bytes -> succeeds with randomized UUID filename
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    jest.spyOn(s3Client, 'send' as any).mockResolvedValueOnce({} as any);
    const okRes = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'avatars')
      .attach('file', validPng, {
        filename: 'my-avatar.png',
        contentType: 'image/png',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.fileKey).toMatch(/^avatars\/\d+-[0-9a-f-]+\.png$/);
    // Clean up local fallback if R2 creds are not set in test env
    const maybeLocal = path.join(process.cwd(), 'uploads', okRes.body.data.fileKey);
    if (fs.existsSync(maybeLocal)) {
      fs.unlinkSync(maybeLocal);
    }
    expect(user._id).toBeDefined();
  });

  it('[STOR-01] should fail-closed in production when R2 upload fails instead of saving to local disk', async () => {
    process.env.NODE_ENV = 'production';
    jest.spyOn(s3Client, 'send' as any).mockRejectedValueOnce(new Error('R2 timeout'));

    await expect(
      uploadBufferToR2(Buffer.from('test-data'), 'doc.pdf', 'application/pdf', 'documents')
    ).rejects.toThrow(/Cloud storage upload failed in production/i);
  });

  it('[PERF-02] should auto-populate indexed orderCode on Order and support fast IPN lookup', async () => {
    const passwordHash = await hashPassword('Password123!');
    const [inst, stu] = await User.insertMany([
      { email: 'inst.p2@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'I', lastName: 'P2' } },
      { email: 'stu.p2@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'S', lastName: 'P2' } },
    ]);
    const cat = await Category.create({ name: 'Perf', slug: 'perf-p2', isActive: true });
    const course = await Course.create({
      title: 'Perf Course',
      slug: 'perf-course',
      description: 'Desc',
      instructorId: inst._id,
      categoryId: cat._id,
      price: 300000,
      status: 'published',
    });

    const order = await Order.create({
      userId: stu._id,
      courseId: course._id,
      amount: 300000,
      paymentMethod: 'vietqr',
    });
    expect(order.orderCode).toBe(order._id.toString().slice(-8).toUpperCase());

    const indexes = await Order.collection.indexes();
    const hasOrderCodeIndex = indexes.some((idx) => idx.key && (idx.key as any).orderCode === 1);
    expect(hasOrderCodeIndex).toBe(true);

    const ipnRes = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 300000,
        content: `LMS ${order.orderCode}`,
        referenceCode: `FT_P2_${Date.now()}`,
      });
    expect(ipnRes.status).toBe(200);
    expect(ipnRes.body.success).toBe(true);
  });

  it('[OPS-02 & OBS-01] should distinguish liveness/readiness healthchecks and echo validated X-Request-Id', async () => {
    const liveOk = await request(app)
      .get('/health/live')
      .set('X-Request-Id', 'trace-req-00112233');
    expect(liveOk.status).toBe(200);
    expect(liveOk.headers['x-request-id']).toBe('trace-req-00112233');

    const readyOk = await request(app)
      .get('/health/ready')
      .set('X-Request-Id', 'invalid space id!');
    expect(readyOk.status).toBe(200);
    expect(readyOk.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);

    setServerShuttingDown(true);
    const readyDraining = await request(app).get('/health/ready');
    expect(readyDraining.status).toBe(503);
    const liveWhileDraining = await request(app).get('/health/live');
    expect(liveWhileDraining.status).toBe(200);
  });
});
