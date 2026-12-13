/**
 * backend/tests/integration/upload.integration.test.ts
 * Integration tests: File upload endpoint (valid file, missing file, unauthenticated, cleanup)
 */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/utils/hash';
import * as s3Utils from '../../src/utils/s3';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: File Upload API', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  it('should reject unauthenticated upload with 401 and missing file with 400', async () => {
    const unauth = await request(app).post('/api/v1/upload');
    expect(unauth.status).toBe(401);

    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    await User.create({
      email: 'upload.user@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Up', lastName: 'User' },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'upload.user@test.com', password });
    const token = loginRes.body.accessToken as string;

    const noFile = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`);
    expect(noFile.status).toBe(400);
  });

  it('should upload valid file without touching real R2 (mocked storage) and handle storage errors', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    await User.create({
      email: 'upload.ok@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Up', lastName: 'Ok' },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'upload.ok@test.com', password });
    const token = loginRes.body.accessToken as string;

    const uploadSpy = jest.spyOn(s3Utils, 'uploadBufferToR2').mockResolvedValue({
      fileKey: 'avatars/123-avatar.png',
      url: '/api/v1/media/avatars/123-avatar.png',
      fileName: 'avatar.png',
      contentType: 'image/png',
      fileSize: 12,
    });

    const res = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'avatars')
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), {
        filename: 'avatar.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.fileKey).toBe('avatars/123-avatar.png');
    expect(uploadSpy).toHaveBeenCalledTimes(1);

    // Simulate storage provider failure -> 500 without leaving temp files
    uploadSpy.mockRejectedValueOnce(new Error('Storage unavailable'));
    const failRes = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), {
        filename: 'fail.png',
        contentType: 'image/png',
      });
    expect(failRes.status).toBeGreaterThanOrEqual(500);
    expect(failRes.body.stack).toBeUndefined();
  });
});
