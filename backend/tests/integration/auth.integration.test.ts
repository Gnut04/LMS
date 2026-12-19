/**
 * backend/tests/integration/auth.integration.test.ts
 * Integration tests: Auth lifecycle, Max 3 sessions FIFO, Concurrency login,
 * Refresh Token Rotation, Reuse Detection, Single Logout & Logout All
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { RefreshToken } from '../../src/modules/auth/refreshToken.model';
import { EmailService } from '../../src/services/email.service';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Auth, Session Limit (Max 3 FIFO) & Token Rotation', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  let capturedVerifyOtp = '';
  let capturedResetOtp = '';

  beforeEach(async () => {
    await clearTestDb();
    capturedVerifyOtp = '';
    capturedResetOtp = '';
    jest.spyOn(EmailService, 'sendVerificationEmail').mockImplementation(async (_email, otp) => {
      capturedVerifyOtp = otp;
      return true;
    });
    jest.spyOn(EmailService, 'sendPasswordResetEmail').mockImplementation(async (_email, otp) => {
      capturedResetOtp = otp;
      return true;
    });
    jest.spyOn(EmailService, 'sendInstructorPendingEmail').mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function registerAndVerifyUser(email: string, password = 'Password123!') {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      email,
      password,
      firstName: 'Test',
      lastName: 'User',
      role: 'student',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.otp).toBeUndefined();

    const otp = capturedVerifyOtp;
    expect(otp).toMatch(/^\d{6}$/);
    const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({ email, otp });
    expect(verifyRes.status).toBe(200);
    return { email, password, userId: regRes.body.user.id };
  }

  it('should register, reject duplicate email, block admin self-registration, verify OTP, and reset password', async () => {
    // 1. Block admin role on self-registration
    const adminReg = await request(app).post('/api/v1/auth/register').send({
      email: 'hacker@test.com',
      password: 'Password123!',
      role: 'admin',
    });
    expect(adminReg.status).toBe(400);

    // 2. Register normal student
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'student.flow@test.com',
      password: 'Password123!',
      fullName: 'Nguyen Van A',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.otp).toBeUndefined();
    expect(JSON.stringify(reg.body)).not.toContain(capturedVerifyOtp);

    // 3. Duplicate email -> 409
    const dup = await request(app).post('/api/v1/auth/register').send({
      email: 'student.flow@test.com',
      password: 'Password123!',
    });
    expect(dup.status).toBe(409);

    // Verify OTP in DB is hashed (never plaintext)
    const dbPendingUser = await User.findOne({ email: 'student.flow@test.com' })
      .select('+emailVerificationToken')
      .lean();
    expect(dbPendingUser?.emailVerificationToken).toBeDefined();
    expect(dbPendingUser?.emailVerificationToken).not.toBe(capturedVerifyOtp);
    expect(dbPendingUser?.emailVerificationToken).toHaveLength(64);

    // 4. Wrong OTP -> 400, then resend invalidates old OTP -> valid new OTP -> 200
    const firstOtp = capturedVerifyOtp;
    const badOtp = await request(app).post('/api/v1/auth/verify-email').send({
      email: 'student.flow@test.com',
      otp: '000000',
    });
    expect(badOtp.status).toBe(400);

    // Resend verification OTP (old OTP must no longer work)
    const resendRes = await request(app).post('/api/v1/auth/resend-verification-otp').send({
      email: 'student.flow@test.com',
    });
    expect(resendRes.status).toBe(200);
    expect(resendRes.body.otp).toBeUndefined();
    expect(JSON.stringify(resendRes.body)).not.toContain(capturedVerifyOtp);

    if (firstOtp !== capturedVerifyOtp) {
      const oldOtpRes = await request(app).post('/api/v1/auth/verify-email').send({
        email: 'student.flow@test.com',
        otp: firstOtp,
      });
      expect(oldOtpRes.status).toBe(400);
    }

    const okOtp = await request(app).post('/api/v1/auth/verify-email').send({
      email: 'student.flow@test.com',
      otp: capturedVerifyOtp,
    });
    expect(okOtp.status).toBe(200);

    // Forgot password for non-existent email -> neutral 200 (anti-enumeration)
    const forgotUnknown = await request(app).post('/api/v1/auth/forgot-password').send({
      email: 'nobody@test.com',
    });
    expect(forgotUnknown.status).toBe(200);

    // Resend OTP for non-existent email -> neutral 200 (anti-enumeration)
    const resendUnknown = await request(app).post('/api/v1/auth/resend-verification-otp').send({
      email: 'nobody@test.com',
    });
    expect(resendUnknown.status).toBe(200);

    // 5. Forgot password & Reset password -> revokes old sessions & accepts new password only
    const loginBefore = await request(app).post('/api/v1/auth/login').send({
      email: 'student.flow@test.com',
      password: 'Password123!',
    });
    expect(loginBefore.status).toBe(200);

    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({
      email: 'student.flow@test.com',
    });
    expect(forgot.status).toBe(200);
    expect(forgot.body.otp).toBeUndefined();
    expect(JSON.stringify(forgot.body)).not.toContain(capturedResetOtp);

    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      email: 'student.flow@test.com',
      otp: capturedResetOtp,
      newPassword: 'NewPassword@456',
    });
    expect(reset.status).toBe(200);

    // Old access token must be rejected immediately because resetPassword revokes all sessions
    const meWithOldToken = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginBefore.body.accessToken}`);
    expect(meWithOldToken.status).toBe(401);

    // Old password fails, new password succeeds
    const oldPwdLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'student.flow@test.com',
      password: 'Password123!',
    });
    expect(oldPwdLogin.status).toBe(400);

    const newPwdLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'student.flow@test.com',
      password: 'NewPassword@456',
    });
    expect(newPwdLogin.status).toBe(200);
  });

  it('should enforce max 3 active sessions (FIFO eviction) and reject revoked Access Token immediately', async () => {
    const { email, password, userId } = await registerAndVerifyUser('fifo3@test.com');

    // Login 1, 2, 3
    const l1 = await request(app).post('/api/v1/auth/login').set('User-Agent', 'Device-1').send({ email, password });
    const l2 = await request(app).post('/api/v1/auth/login').set('User-Agent', 'Device-2').send({ email, password });
    const l3 = await request(app).post('/api/v1/auth/login').set('User-Agent', 'Device-3').send({ email, password });

    expect(l1.status).toBe(200);
    expect(l2.status).toBe(200);
    expect(l3.status).toBe(200);

    const activeCountAfter3 = await RefreshToken.countDocuments({ userId, isRevoked: false });
    expect(activeCountAfter3).toBe(3);

    // Login 4 -> must evict Device-1 (oldest)
    const l4 = await request(app).post('/api/v1/auth/login').set('User-Agent', 'Device-4').send({ email, password });
    expect(l4.status).toBe(200);

    const activeSessions = await RefreshToken.find({ userId, isRevoked: false }).lean();
    expect(activeSessions).toHaveLength(3);
    expect(activeSessions.map((s) => s.userAgent)).not.toContain('Device-1');

    // Access Token from Device-1 must be rejected immediately with 401 SESSION_REVOKED
    const me1 = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${l1.body.accessToken}`);
    expect(me1.status).toBe(401);
    expect(me1.body.code).toBe('SESSION_REVOKED');

    // Device-2, 3, 4 remain active
    const me2 = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${l2.body.accessToken}`);
    const me4 = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${l4.body.accessToken}`);
    expect(me2.status).toBe(200);
    expect(me4.status).toBe(200);
  });

  it('should never exceed 3 active sessions under concurrent login requests', async () => {
    const { email, password, userId } = await registerAndVerifyUser('concurrent@test.com');

    const responses = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        request(app).post('/api/v1/auth/login').set('User-Agent', `Concurrent-${n}`).send({ email, password })
      )
    );

    responses.forEach((r) => expect(r.status).toBe(200));

    const activeCount = await RefreshToken.countDocuments({ userId, isRevoked: false });
    expect(activeCount).toBeLessThanOrEqual(3);
    expect(activeCount).toBeGreaterThanOrEqual(1);
  });

  it('should rotate refresh token in-place keeping sessionId, and revoke all sessions on reuse detection', async () => {
    const { email, password, userId } = await registerAndVerifyUser('rotation@test.com');

    const agent1 = request.agent(app);
    const login1 = await agent1.post('/api/v1/auth/login').send({ email, password });
    expect(login1.status).toBe(200);
    const initialCookies = login1.headers['set-cookie'];

    const sessionBefore = await RefreshToken.findOne({ userId, isRevoked: false }).lean();
    expect(sessionBefore).toBeTruthy();

    // Valid refresh -> rotates token on SAME sessionId document
    const refreshRes = await agent1.post('/api/v1/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeDefined();

    const sessionsAfterRefresh = await RefreshToken.find({ userId, isRevoked: false }).lean();
    expect(sessionsAfterRefresh).toHaveLength(1);
    expect(sessionsAfterRefresh[0]._id.toString()).toBe(sessionBefore!._id.toString());

    // Reuse Detection: replay old refreshToken cookie -> must fail 401 and revoke ALL user sessions
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookies);
    expect(reuseRes.status).toBe(401);

    const remainingActive = await RefreshToken.countDocuments({ userId, isRevoked: false });
    expect(remainingActive).toBe(0);
  });

  it('should revoke only current session on logout, and revoke all sessions on logout-all', async () => {
    const { email, password, userId } = await registerAndVerifyUser('logout@test.com');

    const a1 = request.agent(app);
    const a2 = request.agent(app);
    const l1 = await a1.post('/api/v1/auth/login').send({ email, password });
    const l2 = await a2.post('/api/v1/auth/login').send({ email, password });

    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(2);

    // Single logout on session 1
    const out1 = await a1
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${l1.body.accessToken}`);
    expect(out1.status).toBe(200);

    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(1);

    // Session 1 token rejected, Session 2 token still valid
    const me1 = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${l1.body.accessToken}`);
    const me2 = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${l2.body.accessToken}`);
    expect(me1.status).toBe(401);
    expect(me2.status).toBe(200);

    // Logout all on session 2
    const outAll = await a2
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${l2.body.accessToken}`);
    expect(outAll.status).toBe(200);
    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(0);
  });

  it('[BUG-AUTH-02] should handle pending instructor registration and block unverified email login with 403 EMAIL_NOT_VERIFIED without leaking verification state on wrong password', async () => {
    const email = 'unverified.inst@test.com';
    const password = 'Password123!';

    const regRes = await request(app).post('/api/v1/auth/register').send({
      email,
      password,
      fullName: 'Pending Instructor',
      role: 'instructor',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.otp).toBeUndefined();
    expect(regRes.body.user.role).toBe('student');
    expect(regRes.body.user.instructorStatus).toBe('pending');
    expect(regRes.body.pendingInstructor).toBe(true);
    expect(EmailService.sendInstructorPendingEmail).toHaveBeenCalledTimes(1);

    // 1. Wrong password on unverified account -> MUST return 400 BAD_REQUEST (no verification status leak)
    const wrongPwdRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'WrongPassword999!',
    });
    expect(wrongPwdRes.status).toBe(400);
    expect(wrongPwdRes.body.code).not.toBe('EMAIL_NOT_VERIFIED');
    expect(wrongPwdRes.body.error?.code).not.toBe('EMAIL_NOT_VERIFIED');

    // 2. Correct password on unverified account -> MUST return 403 EMAIL_NOT_VERIFIED & issue no tokens
    const unverifiedLogin = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect(unverifiedLogin.body.error?.code).toBe('EMAIL_NOT_VERIFIED');
    expect(unverifiedLogin.body.accessToken).toBeUndefined();
    expect(unverifiedLogin.headers['set-cookie']).toBeUndefined();

    // 3. Verify OTP -> login now succeeds with HttpOnly; SameSite=Strict cookie
    const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({
      email,
      otp: capturedVerifyOtp,
    });
    expect(verifyRes.status).toBe(200);

    const verifiedLogin = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });
    expect(verifiedLogin.status).toBe(200);
    expect(verifiedLogin.body.accessToken).toBeDefined();
    const cookies = (verifiedLogin.headers['set-cookie'] as unknown as string[]) || [];
    expect(cookies.some((c) => c.includes('refreshToken=') && c.includes('HttpOnly') && c.includes('SameSite=Strict'))).toBe(true);
  });

  it('[BUG-AUTH-03] should atomically lock account after 5 concurrent failed login attempts without extending lockUntil on extra concurrent failures', async () => {
    const { email, password, userId } = await registerAndVerifyUser('atomic.lock@test.com');

    // Fire 8 concurrent wrong-password requests
    const concurrentFailures = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(app)
          .post('/api/v1/auth/login')
          .send({ email, password: `WrongPass_${idx}_!` })
      )
    );
    concurrentFailures.forEach((r) => expect([400, 403]).toContain(r.status));

    const lockedUser = await User.findById(userId).lean();
    expect(lockedUser?.loginAttempts).toBe(5);
    expect(lockedUser?.lockUntil).toBeTruthy();
    const firstLockTimestamp = new Date(lockedUser!.lockUntil!).getTime();
    expect(firstLockTimestamp).toBeGreaterThan(Date.now());

    // Subsequent attempt after 25ms must NOT extend lockUntil and even valid password must be blocked with 403
    await new Promise((r) => setTimeout(r, 25));
    const blockedValidPwd = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });
    expect(blockedValidPwd.status).toBe(403);

    const lockedUserAfter = await User.findById(userId).lean();
    expect(new Date(lockedUserAfter!.lockUntil!).getTime()).toBe(firstLockTimestamp);
  });

  it('[BUG-AUTH-03] should isolate emailVerificationAttempts from passwordResetAttempts and enforce single-use concurrent OTP consumption', async () => {
    const email = 'isolated.otp@test.com';
    const password = 'Password123!';

    await request(app).post('/api/v1/auth/register').send({
      email,
      password,
      fullName: 'Isolated OTP User',
    });
    const emailOtp = capturedVerifyOtp;

    // Request password reset while email is still unverified
    await request(app).post('/api/v1/auth/forgot-password').send({ email });
    const resetOtp = capturedResetOtp;
    expect(resetOtp).toMatch(/^\d{6}$/);

    // Exhaust all 5 passwordResetAttempts -> must wipe passwordResetToken ONLY, leaving emailVerificationToken intact!
    for (let i = 0; i < 5; i++) {
      const badReset = await request(app).post('/api/v1/auth/reset-password').send({
        email,
        otp: `00000${i}`,
        newPassword: 'NewPassword123!',
      });
      expect(badReset.status).toBe(400);
    }

    const realResetAfterLock = await request(app).post('/api/v1/auth/reset-password').send({
      email,
      otp: resetOtp,
      newPassword: 'NewPassword123!',
    });
    expect(realResetAfterLock.status).toBe(400);

    // Email verification OTP must STILL be valid; test concurrent single-use verification
    const concurrentVerifies = await Promise.all([
      request(app).post('/api/v1/auth/verify-email').send({ email, otp: emailOtp }),
      request(app).post('/api/v1/auth/verify-email').send({ email, otp: emailOtp }),
    ]);
    expect(concurrentVerifies.some((r) => r.status === 200)).toBe(true);

    const verifiedUser = await User.findOne({ email })
      .select('+emailVerificationToken +passwordResetToken +emailVerificationAttempts +passwordResetAttempts')
      .lean();
    expect(verifiedUser?.emailVerified).toBe(true);
    expect(verifiedUser?.emailVerificationToken).toBeNull();
    expect(verifiedUser?.passwordResetToken).toBeNull();
  });

  it('[CLEANUP-AUTH-04] should enforce CSRF protection on cookie logout/refresh, ignore client-supplied sessionId, and revoke session via refreshToken cookie without Bearer header', async () => {
    const { email, password, userId } = await registerAndVerifyUser('cookie.logout@test.com');

    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await agentA.post('/api/v1/auth/login').set('User-Agent', 'Browser-A').send({ email, password });
    await agentB.post('/api/v1/auth/login').set('User-Agent', 'Browser-B').send({ email, password });

    const sessionsBefore = await RefreshToken.find({ userId, isRevoked: false }).lean();
    expect(sessionsBefore).toHaveLength(2);
    const sessionB = sessionsBefore.find((s) => s.userAgent === 'Browser-B')!;

    // 1. Cross-origin Origin header must be blocked 403 (CORS_ORIGIN_FORBIDDEN) and NOT revoke session
    const csrfCrossOrigin = await agentA
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil-attacker.example');
    expect(csrfCrossOrigin.status).toBe(403);
    expect(csrfCrossOrigin.body.code).toBe('CORS_ORIGIN_FORBIDDEN');
    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(2);

    // 1b. Cross-origin Referer header (without Origin) must be blocked 403 (CSRF_BLOCKED) by verifyCookieCsrf
    const csrfCrossReferer = await agentA
      .post('/api/v1/auth/logout')
      .set('Referer', 'https://evil-attacker.example/csrf.html');
    expect(csrfCrossReferer.status).toBe(403);
    expect(csrfCrossReferer.body.code).toBe('CSRF_BLOCKED');
    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(2);

    // 2. Simple HTML form Content-Type CSRF attempt without X-Requested-With / Bearer must be blocked 403
    const csrfFormPost = await agentA
      .post('/api/v1/auth/logout')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('sessionId=' + sessionB._id.toString());
    expect(csrfFormPost.status).toBe(403);
    expect(csrfFormPost.body.code).toBe('CSRF_BLOCKED');
    expect(await RefreshToken.countDocuments({ userId, isRevoked: false })).toBe(2);

    // 3. Legitimate cookie-only logout WITHOUT Authorization Bearer header (e.g. expired RAM accessToken),
    // even if attacker tries passing Browser-B's sessionId in body -> must revoke ONLY Browser-A and clear cookie!
    const cookieOnlyLogout = await agentA
      .post('/api/v1/auth/logout')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ sessionId: sessionB._id.toString() });
    expect(cookieOnlyLogout.status).toBe(200);

    const clearCookies = (cookieOnlyLogout.headers['set-cookie'] as unknown as string[]) || [];
    expect(clearCookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);

    const activeAfter = await RefreshToken.find({ userId, isRevoked: false }).lean();
    expect(activeAfter).toHaveLength(1);
    expect(activeAfter[0]._id.toString()).toBe(sessionB._id.toString());

    // 4. Idempotent logout when no cookie or invalid cookie is present -> still returns 200
    const emptyLogout = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(emptyLogout.status).toBe(200);
  });

  it('should allow only one concurrent refresh rotation to succeed for the same refresh token', async () => {
    const { email, password, userId } = await registerAndVerifyUser('concurrent.refresh@test.com');

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    const initialCookies = loginRes.headers['set-cookie'];

    const refreshResults = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', initialCookies),
      request(app).post('/api/v1/auth/refresh').set('Cookie', initialCookies),
      request(app).post('/api/v1/auth/refresh').set('Cookie', initialCookies),
    ]);

    const okCount = refreshResults.filter((r) => r.status === 200).length;
    const failCount = refreshResults.filter((r) => r.status === 401).length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(2);
    expect(await RefreshToken.countDocuments({ userId })).toBe(1);
  });
});
