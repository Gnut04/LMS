/**
 * backend/tests/integration/p1SecurityAndConcurrency.integration.test.ts
 * Integration tests for P1 Critical Findings:
 * - SEC-02: Rate limiting on Auth & IP-based bypass resistance
 * - SEC-03: OTP 5-attempt lockout (sequential & concurrent)
 * - SEC-04: Quiz API IDOR & RBAC ownership protection
 * - SEC-05: Production MEDIA_STREAM_SECRET & OTP_HASH_SECRET validation
 * - PAY-04: Payout atomic reservation against concurrent double-spend, idempotency key & admin process race
 */
import request from 'supertest';
import { execFileSync } from 'child_process';
import path from 'path';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Quiz } from '../../src/modules/quizzes/quiz.model';
import { Payout } from '../../src/modules/payouts/payout.model';
import { EmailService } from '../../src/services/email.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: P1 Security & Concurrency (SEC-02..05, PAY-04)', () => {
  let capturedOtp = '';

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    capturedOtp = '';
    jest.spyOn(EmailService, 'sendVerificationEmail').mockImplementation(async (_e, otp) => {
      capturedOtp = otp;
      return true;
    });
    jest.spyOn(EmailService, 'sendPasswordResetEmail').mockImplementation(async (_e, otp) => {
      capturedOtp = otp;
      return true;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  it('[SEC-02] should enforce rate limits on auth endpoints and prevent bypass by rotating email', async () => {
    const testIp = '198.51.100.42';
    // 10 requests allowed per 15m IP window; 11th must return 429 even with different emails
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password')
        .set('x-enable-rate-limit-test', 'true')
        .set('X-Forwarded-For', testIp)
        .send({ email: `user${i}@example.com` });
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('x-enable-rate-limit-test', 'true')
      .set('X-Forwarded-For', testIp)
      .send({ email: 'brand-new-email@example.com' });

    expect(blocked.status).toBe(429);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.error?.code).toBe('AUTH_RATE_LIMIT_EXCEEDED');
  });

  it('[SEC-02B] should isolate Lane 1 (Media) and Lane 2 (Webhooks) from Lane 3 (General REST API)', async () => {
    const sharedIp = '198.51.100.101';

    // 1. Gửi 6 request GET /api/v1/media/... với ngưỡng test=5: 5 lần đầu đi qua limiter, lần 6 bị chặn bởi MEDIA_RATE_LIMIT_EXCEEDED
    for (let i = 0; i < 5; i++) {
      const mediaRes = await request(app)
        .get(`/api/v1/media/images/non-existent-${i}.png`)
        .set('x-enable-rate-limit-test', 'true')
        .set('x-rate-limit-test-max', '5')
        .set('X-Forwarded-For', sharedIp);
      expect(mediaRes.status).not.toBe(429);
    }

    const mediaBlocked = await request(app)
      .get('/api/v1/media/images/non-existent-overflow.png')
      .set('x-enable-rate-limit-test', 'true')
      .set('x-rate-limit-test-max', '5')
      .set('X-Forwarded-For', sharedIp);
    expect(mediaBlocked.status).toBe(429);
    expect(mediaBlocked.body.error?.code).toBe('MEDIA_RATE_LIMIT_EXCEEDED');

    // 2. Gửi 6 request POST /api/v1/orders/ipn/vietqr trên cùng IP: không tiêu hao quota của General REST API
    for (let i = 0; i < 5; i++) {
      const ipnRes = await request(app)
        .post('/api/v1/orders/ipn/vietqr')
        .set('x-enable-rate-limit-test', 'true')
        .set('x-rate-limit-test-max', '5')
        .set('X-Forwarded-For', sharedIp)
        .send({});
      expect(ipnRes.status).not.toBe(429);
    }

    const ipnBlocked = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .set('x-enable-rate-limit-test', 'true')
      .set('x-rate-limit-test-max', '5')
      .set('X-Forwarded-For', sharedIp)
      .send({});
    expect(ipnBlocked.status).toBe(429);
    expect(ipnBlocked.body.error?.code).toBe('WEBHOOK_RATE_LIMIT_EXCEEDED');

    // 3. CORS preflight OPTIONS cũng không được trừ quota của General REST API
    await request(app)
      .options('/api/v1/courses')
      .set('x-enable-rate-limit-test', 'true')
      .set('x-rate-limit-test-max', '5')
      .set('X-Forwarded-For', sharedIp);

    // 4. General REST API (GET /api/v1/courses) trên cùng IP vẫn còn nguyên 5/5 lượt 200 OK
    for (let i = 0; i < 5; i++) {
      const apiRes = await request(app)
        .get('/api/v1/courses')
        .set('x-enable-rate-limit-test', 'true')
        .set('x-rate-limit-test-max', '5')
        .set('X-Forwarded-For', sharedIp);
      expect(apiRes.status).toBe(200);
    }

    // Lần thứ 6 trên General REST API bị chặn 429 RATE_LIMIT_EXCEEDED kèm chuẩn RateLimit / Retry-After headers
    const apiBlocked = await request(app)
      .get('/api/v1/courses')
      .set('x-enable-rate-limit-test', 'true')
      .set('x-rate-limit-test-max', '5')
      .set('X-Forwarded-For', sharedIp);
    expect(apiBlocked.status).toBe(429);
    expect(apiBlocked.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(
      Boolean(apiBlocked.headers['ratelimit'] || apiBlocked.headers['retry-after'])
    ).toBe(true);
  });

  it('[SEC-02C] should not deduct login rate-limit quota on successful logins (skipSuccessfulRequests), while still blocking brute-force failures', async () => {
    const loginIp = '198.51.100.103';
    const password = 'Password123';
    const passwordHash = await hashPassword(password);

    await User.create({
      email: 'login.rate@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Login', lastName: 'Tester' },
    });

    // 1. Đăng nhập ĐÚNG mật khẩu 12 lần liên tiếp (> ngưỡng 8 account & 10 IP): tất cả đều 200 OK
    for (let i = 0; i < 12; i++) {
      const okRes = await request(app)
        .post('/api/v1/auth/login')
        .set('x-enable-rate-limit-test', 'true')
        .set('X-Forwarded-For', loginIp)
        .send({ email: 'login.rate@test.com', password });
      expect(okRes.status).toBe(200);
    }

    // 2. Đăng nhập SAI mật khẩu 8 lần liên tiếp cho cùng tài khoản -> trả 400/403 (khóa tạm sau 5 lần sai), lần thứ 9 bị chặn 429 AUTH_ACCOUNT_RATE_LIMIT_EXCEEDED
    for (let i = 0; i < 8; i++) {
      const failRes = await request(app)
        .post('/api/v1/auth/login')
        .set('x-enable-rate-limit-test', 'true')
        .set('X-Forwarded-For', loginIp)
        .send({ email: 'login.rate@test.com', password: 'WrongPassword999' });
      expect([400, 403]).toContain(failRes.status);
    }

    // Lần thứ 9: loginIpRateLimiter tăng lên 9/10, loginAccountRateLimiter chạm 9/8 -> chặn 429 AUTH_ACCOUNT_RATE_LIMIT_EXCEEDED
    const accountBlocked = await request(app)
      .post('/api/v1/auth/login')
      .set('x-enable-rate-limit-test', 'true')
      .set('X-Forwarded-For', loginIp)
      .send({ email: 'login.rate@test.com', password: 'WrongPassword999' });
    expect(accountBlocked.status).toBe(429);
    expect(accountBlocked.body.error?.code).toBe('AUTH_ACCOUNT_RATE_LIMIT_EXCEEDED');

    // 3. Đổi sang email mới lần thứ 10 trên cùng IP -> trả 400 (loginIpRateLimiter đạt 10/10), lần thứ 11 bị chặn 429 AUTH_RATE_LIMIT_EXCEEDED
    const tenthIpAttempt = await request(app)
      .post('/api/v1/auth/login')
      .set('x-enable-rate-limit-test', 'true')
      .set('X-Forwarded-For', loginIp)
      .send({ email: 'other.0@test.com', password: 'WrongPassword999' });
    expect(tenthIpAttempt.status).toBe(400);

    const ipBlocked = await request(app)
      .post('/api/v1/auth/login')
      .set('x-enable-rate-limit-test', 'true')
      .set('X-Forwarded-For', loginIp)
      .send({ email: 'other.overflow@test.com', password: 'WrongPassword999' });
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.body.error?.code).toBe('AUTH_RATE_LIMIT_EXCEEDED');
  });

  it('[SEC-03] should invalidate OTP after 5 failed attempts even under concurrent verification requests', async () => {
    await request(app).post('/api/v1/auth/register').send({
      email: 'otp.brute@test.com',
      password: 'Password123!',
      fullName: 'OTP Brute',
    });
    const realOtp = capturedOtp;
    expect(realOtp).toMatch(/^\d{6}$/);

    // Fire 5 wrong OTP attempts concurrently
    const wrongAttempts = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post('/api/v1/auth/verify-email')
          .send({ email: 'otp.brute@test.com', otp: `99999${idx}` })
      )
    );
    wrongAttempts.forEach((r) => expect(r.status).toBe(400));

    // Real OTP must now be invalidated -> 400
    const tryRealAfterLockout = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'otp.brute@test.com', otp: realOtp });
    expect(tryRealAfterLockout.status).toBe(400);
  });

  it('[SEC-04] should enforce Quiz IDOR & RBAC ownership checks on GET and POST', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [ownerInst, otherInst, enrolledStu, unenrolledStu, admin] = await User.insertMany([
      { email: 'quiz.owner@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Owner', lastName: 'Inst' } },
      { email: 'quiz.other@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Other', lastName: 'Inst' } },
      { email: 'quiz.enr@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Enr', lastName: 'Stu' } },
      { email: 'quiz.unenr@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Unenr', lastName: 'Stu' } },
      { email: 'quiz.adm@test.com', passwordHash, role: 'admin', status: 'active', emailVerified: true, profile: { firstName: 'Adm', lastName: 'User' } },
    ]);

    const category = await Category.create({ name: 'QuizSec', slug: 'quiz-sec', isActive: true });
    const course = await Course.create({
      title: 'Quiz Security Course',
      slug: 'quiz-security-course',
      description: 'Desc',
      instructorId: ownerInst._id,
      categoryId: category._id,
      price: 500000,
      status: 'published',
    });
    const section = await Section.create({ courseId: course._id, title: 'S1', order: 1, isPublished: true });
    const quizLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Final Quiz',
      type: 'quiz',
      order: 1,
      content: {},
    });
    await Enrollment.create({ userId: enrolledStu._id, courseId: course._id, price: 500000, status: 'active' });

    const login = async (email: string) =>
      (await request(app).post('/api/v1/auth/login').send({ email, password })).body.accessToken as string;

    const [ownerTok, otherInstTok, enrTok, unenrTok, admTok] = await Promise.all([
      login('quiz.owner@test.com'),
      login('quiz.other@test.com'),
      login('quiz.enr@test.com'),
      login('quiz.unenr@test.com'),
      login('quiz.adm@test.com'),
    ]);

    // 1. Unauthenticated GET -> 401
    expect((await request(app).get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)).status).toBe(401);

    // 2. Unenrolled student GET -> 403 and MUST NOT auto-create Quiz in DB
    const unenrGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${unenrTok}`);
    expect(unenrGet.status).toBe(403);
    expect(await Quiz.countDocuments({ lessonId: quizLesson._id })).toBe(0);

    // 3. Other instructor GET -> 403
    const otherGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${otherInstTok}`);
    expect(otherGet.status).toBe(403);

    // 4. Other instructor POST -> 403
    const otherPost = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${otherInstTok}`)
      .send({
        title: 'Hacked Quiz',
        questions: [{ question: 'Q', options: ['A', 'B'], correctOption: 0 }],
      });
    expect(otherPost.status).toBe(403);

    // 5. Course owner POST -> 200
    const ownerPost = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .send({
        title: 'Real Quiz',
        questions: [{ question: 'Q1', options: ['A', 'B'], correctOption: 1, explanation: 'Secret exp' }],
      });
    expect(ownerPost.status).toBe(200);

    // 6. Enrolled student GET -> 200 with answers hidden
    const enrGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${enrTok}`);
    expect(enrGet.status).toBe(200);
    expect(enrGet.body.data.questions[0].correctOption).toBeUndefined();
    expect(enrGet.body.data.questions[0].explanation).toBeUndefined();

    // 7. Course owner & Admin GET -> 200 with full answers
    const ownerGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${ownerTok}`);
    expect(ownerGet.status).toBe(200);
    expect(ownerGet.body.data.questions[0].correctOption).toBe(1);

    const admGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${admTok}`);
    expect(admGet.status).toBe(200);
    expect(admGet.body.data.questions[0].correctOption).toBe(1);
    expect(admin._id).toBeDefined();
  });

  it('[SEC-05] should fail-fast when NODE_ENV=production lacks valid MEDIA_STREAM_SECRET or OTP_HASH_SECRET', () => {
    const envPath = path.resolve(__dirname, '../../src/config/env.ts');
    expect(() => {
      execFileSync(
        process.execPath,
        ['-r', 'tsx/cjs', '-e', `require(${JSON.stringify(envPath)})`],
        {
          env: {
            ...process.env,
            NODE_ENV: 'production',
            MONGODB_URI: 'mongodb://127.0.0.1:27017/lms_test',
            JWT_ACCESS_SECRET: 'a'.repeat(32),
            JWT_REFRESH_SECRET: 'b'.repeat(32),
            MEDIA_STREAM_SECRET: 'short',
            OTP_HASH_SECRET: 'c'.repeat(32),
          },
          stdio: 'pipe',
        }
      );
    }).toThrow();
  });

  it('[PAY-04] should prevent concurrent double-spend payouts, enforce idempotencyKey, and release balance once on reject', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [instructor, student, admin] = await User.insertMany([
      { email: 'inst.pay04@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Inst', lastName: 'P04' } },
      { email: 'stu.pay04@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Stu', lastName: 'P04' } },
      { email: 'adm.pay04@test.com', passwordHash, role: 'admin', status: 'active', emailVerified: true, profile: { firstName: 'Adm', lastName: 'P04' } },
    ]);

    const category = await Category.create({ name: 'PayoutSec', slug: 'payout-sec', isActive: true });
    const course = await Course.create({
      title: 'Payout Course',
      slug: 'payout-course',
      description: '1M',
      instructorId: instructor._id,
      categoryId: category._id,
      price: 1000000,
      status: 'published',
    });
    // 95% of 1,000,000 = 950,000 availableBalance
    await Enrollment.create({ userId: student._id, courseId: course._id, price: 1000000, status: 'active' });

    const instTok = (await request(app).post('/api/v1/auth/login').send({ email: 'inst.pay04@test.com', password })).body.accessToken as string;
    const admTok = (await request(app).post('/api/v1/auth/login').send({ email: 'adm.pay04@test.com', password })).body.accessToken as string;

    const bankInfo = { bankName: 'MB Bank', accountNumber: '0363556904', accountHolderName: 'INST P04' };

    // 1. Fire 5 concurrent payout requests of 950,000 VND -> ONLY 1 must succeed!
    const concurrentReqs = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/v1/payouts/instructor/request')
          .set('Authorization', `Bearer ${instTok}`)
          .send({ amount: 950000, bankInfo })
      )
    );

    const successes = concurrentReqs.filter((r) => r.status === 201);
    const failures = concurrentReqs.filter((r) => r.status >= 400);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);

    const createdPayouts = await Payout.find({ instructorId: instructor._id }).lean();
    expect(createdPayouts).toHaveLength(1);
    expect(createdPayouts[0].amount).toBe(950000);

    // 2. Concurrent admin reject & complete on same payout -> ONLY 1 succeeds, balance released ONCE
    const payoutId = createdPayouts[0]._id.toString();
    const adminRace = await Promise.all([
      request(app)
        .patch(`/api/v1/payouts/admin/${payoutId}/process`)
        .set('Authorization', `Bearer ${admTok}`)
        .send({ status: 'rejected', adminNote: 'Verify bank' }),
      request(app)
        .patch(`/api/v1/payouts/admin/${payoutId}/process`)
        .set('Authorization', `Bearer ${admTok}`)
        .send({ status: 'completed', adminNote: 'FT999' }),
    ]);

    expect(adminRace.filter((r) => r.status === 200)).toHaveLength(1);
    expect(adminRace.filter((r) => r.status >= 400)).toHaveLength(1);

    // If rejected won, instructor can withdraw 400,000 with idempotencyKey; if completed won, balance is 0
    const finalPayoutState = await Payout.findById(payoutId).lean();
    if (finalPayoutState?.status === 'rejected') {
      const idemKey = 'idem-key-123';
      const [idem1, idem2] = await Promise.all([
        request(app)
          .post('/api/v1/payouts/instructor/request')
          .set('Authorization', `Bearer ${instTok}`)
          .set('x-idempotency-key', idemKey)
          .send({ amount: 400000, bankInfo }),
        request(app)
          .post('/api/v1/payouts/instructor/request')
          .set('Authorization', `Bearer ${instTok}`)
          .set('x-idempotency-key', idemKey)
          .send({ amount: 400000, bankInfo }),
      ]);
      expect(idem1.status).toBe(201);
      expect(idem2.status).toBe(201);
      expect(idem1.body.data._id).toBe(idem2.body.data._id);
    }
  });
});
