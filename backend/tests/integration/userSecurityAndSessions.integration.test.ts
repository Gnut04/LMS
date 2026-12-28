/**
 * backend/tests/integration/userSecurityAndSessions.integration.test.ts
 *
 * Integration tests for Phase B (Change Password Security & Per-Device Session Management):
 * 1. Rejects newPassword < 8 chars with 400 (AppError, not 500).
 * 2. Rejects wrong currentPassword with 400 (AppError, not 500).
 * 3. Rejects same newPassword === currentPassword with 400.
 * 4. Changing password on Device A keeps Device A active (200 on /auth/me) and revokes Device B immediately (401 SESSION_REVOKED).
 * 5. GET /api/v1/auth/sessions returns active sessions with accurate isCurrent flag and NEVER exposes tokenHash/previousTokenHash.
 * 6. DELETE /api/v1/auth/sessions/:sessionId revokes target device (401 on revoked device), returns 404 on invalid ObjectId,
 *    returns 400 when attempting to revoke current session, and blocks cross-user IDOR with 404.
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: User Change Password Security & Per-Device Session Management (Phase B)', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createVerifiedUser(email: string, password = 'Password123!') {
    const passwordHash = await hashPassword(password);
    return User.create({
      email,
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Session', lastName: 'User' },
    });
  }

  async function loginDevice(email: string, password: string, userAgent: string) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', userAgent)
      .send({ email, password });
    expect(res.status).toBe(200);
    return res.body.accessToken as string;
  }

  it('validates unified password policy (>= 6 chars with letters + digits), wrong current, same password, and revokes other devices while keeping current session active', async () => {
    const email = 'pw.security@test.com';
    const initialPassword = 'Password123!';
    await createVerifiedUser(email, initialPassword);

    const tokenDeviceA = await loginDevice(email, initialPassword, 'Mozilla/5.0 Chrome/120 Windows');
    const tokenDeviceB = await loginDevice(email, initialPassword, 'Mozilla/5.0 Safari/17 iPhone');

    // 1a. Short newPassword (< 6 chars) -> 400
    const shortRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: initialPassword, newPassword: 'ab12' });
    expect(shortRes.status).toBe(400);

    // 1b. Letters-only newPassword (>= 6 chars, no digits) -> 400
    const lettersOnlyRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: initialPassword, newPassword: 'OnlyLetters' });
    expect(lettersOnlyRes.status).toBe(400);

    // 1c. Digits-only newPassword (>= 6 chars, no letters) -> 400
    const digitsOnlyRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: initialPassword, newPassword: '12345678' });
    expect(digitsOnlyRes.status).toBe(400);

    // 1d. Register also enforces unified 6-char + letter + digit policy -> 400
    const weakRegRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'weak.reg@test.com',
        password: 'onlyletters',
        firstName: 'Weak',
        lastName: 'User',
      });
    expect(weakRegRes.status).toBe(400);

    // 2. Wrong currentPassword -> 400
    const wrongRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: 'WrongPassword99!', newPassword: 'NewPassword456!' });
    expect(wrongRes.status).toBe(400);

    // 3. Same password as current -> 400
    const sameRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: initialPassword, newPassword: initialPassword });
    expect(sameRes.status).toBe(400);

    // 4. Valid 6-char alphanumeric password change on Device A -> 200
    const okRes = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${tokenDeviceA}`)
      .send({ currentPassword: initialPassword, newPassword: 'Pass45' });
    expect(okRes.status).toBe(200);

    // Device A stays active (200)
    const meDeviceA = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenDeviceA}`);
    expect(meDeviceA.status).toBe(200);

    // Device B is immediately revoked (401 SESSION_REVOKED)
    const meDeviceB = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenDeviceB}`);
    expect(meDeviceB.status).toBe(401);
    expect(meDeviceB.body.code).toBe('SESSION_REVOKED');
  });

  it('lists active sessions without token hashes, revokes target device, blocks self-revoke (400), invalid ObjectId (404), and cross-user IDOR (404)', async () => {
    const email1 = 'sessions.user1@test.com';
    const email2 = 'sessions.user2@test.com';
    const password = 'Password123!';
    await createVerifiedUser(email1, password);
    await createVerifiedUser(email2, password);

    const tokenA = await loginDevice(email1, password, 'Mozilla/5.0 Chrome/121 Windows');
    const tokenB = await loginDevice(email1, password, 'Mozilla/5.0 Firefox/122 Linux');
    const tokenUser2 = await loginDevice(email2, password, 'Mozilla/5.0 Safari/17 Mac');

    // GET /api/v1/auth/sessions on Device A
    const listRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listRes.status).toBe(200);
    const sessions = listRes.body.data as Array<any>;
    expect(sessions.length).toBe(2);

    for (const s of sessions) {
      expect(s.tokenHash).toBeUndefined();
      expect(s.previousTokenHash).toBeUndefined();
      expect(typeof s.sessionId).toBe('string');
      expect(typeof s.isCurrent).toBe('boolean');
    }

    const currentSession = sessions.find((s) => s.isCurrent);
    const otherSession = sessions.find((s) => !s.isCurrent);
    expect(currentSession).toBeDefined();
    expect(otherSession).toBeDefined();

    // Invalid ObjectId -> 404 (not 500 CastError)
    const badIdRes = await request(app)
      .delete('/api/v1/auth/sessions/not-a-valid-objectid')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(badIdRes.status).toBe(404);

    // Self-revoke current session -> 400
    const selfRevokeRes = await request(app)
      .delete(`/api/v1/auth/sessions/${currentSession.sessionId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(selfRevokeRes.status).toBe(400);

    // Cross-user IDOR: User 2 cannot revoke User 1's session -> 404
    const idorRes = await request(app)
      .delete(`/api/v1/auth/sessions/${otherSession.sessionId}`)
      .set('Authorization', `Bearer ${tokenUser2}`);
    expect(idorRes.status).toBe(404);

    // Device B is still active after failed IDOR
    const stillActiveB = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(stillActiveB.status).toBe(200);

    // Legitimate revoke of Device B from Device A -> 200
    const revokeBRes = await request(app)
      .delete(`/api/v1/auth/sessions/${otherSession.sessionId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(revokeBRes.status).toBe(200);

    // Device B is immediately blocked with 401 SESSION_REVOKED
    const revokedBMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(revokedBMe.status).toBe(401);
    expect(revokedBMe.body.code).toBe('SESSION_REVOKED');

    // Device A remains active and now sees only 1 active session
    const afterListRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterListRes.status).toBe(200);
    expect(afterListRes.body.data.length).toBe(1);
    expect(afterListRes.body.data[0].sessionId).toBe(currentSession.sessionId);
  });

  it('returns ACCOUNT_BANNED on 403 for banned users and enforces public profile privacy (keeps instructor phone/email, hides student phone & all dateOfBirth)', async () => {
    const passwordHash = await hashPassword('Pass1234');
    const student = await User.create({
      email: 'student.privacy@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: {
        firstName: 'Nguyễn Văn',
        lastName: 'An',
        phone: '0901112222',
        dateOfBirth: new Date('2002-05-20'),
      },
    });

    const instructor = await User.create({
      email: 'instructor.contact@test.com',
      passwordHash,
      role: 'instructor',
      instructorStatus: 'approved',
      status: 'active',
      emailVerified: true,
      profile: {
        firstName: 'Trần Thị',
        lastName: 'Bình',
        phone: '0988777666',
        dateOfBirth: new Date('1990-10-15'),
      },
    });

    // Student public profile: hides email, phone, and dateOfBirth
    const stuPub = await request(app).get(`/api/v1/users/${student._id.toString()}/public-profile`);
    expect(stuPub.status).toBe(200);
    expect(stuPub.body.data.user.email).toBeUndefined();
    expect(stuPub.body.data.user.profile.phone).toBeNull();
    expect(stuPub.body.data.user.profile.dateOfBirth).toBeUndefined();

    // Instructor public profile: keeps email & phone, hides dateOfBirth
    const instPub = await request(app).get(`/api/v1/users/${instructor._id.toString()}/public-profile`);
    expect(instPub.status).toBe(200);
    expect(instPub.body.data.user.email).toBe('instructor.contact@test.com');
    expect(instPub.body.data.user.profile.phone).toBe('0988777666');
    expect(instPub.body.data.user.profile.dateOfBirth).toBeUndefined();

    // Banned user receives 403 with code ACCOUNT_BANNED (distinguishable from course 403 FORBIDDEN)
    const tokenStu = await loginDevice('student.privacy@test.com', 'Pass1234', 'Chrome/121');
    await User.findByIdAndUpdate(student._id, { status: 'banned' });

    const bannedMeRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenStu}`);
    expect(bannedMeRes.status).toBe(403);
    expect(bannedMeRes.body.code).toBe('ACCOUNT_BANNED');
  });
});
