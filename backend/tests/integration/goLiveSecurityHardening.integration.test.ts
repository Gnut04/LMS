/**
 * backend/tests/integration/goLiveSecurityHardening.integration.test.ts
 *
 * Integration tests verifying all Go-Live Blocker Fixes (Đợt 1: 3 P0 + 14 P1):
 * - [AUD-P0-01]: Blocks free checkout / paymentMethod='free' on paid courses (400)
 * - [AUD-P0-02]: Enforces fail-closed SePay/VietQR IPN Authorization (rejects missing header when SEPAY_API_KEY is set)
 * - [AUD-P0-03]: Blocks .svg & mismatched MIME in GET /courses/:id/upload-url (400)
 * - [AUD-P1-07]: Protects documents/ media behind signed token (403 without token)
 * - [AUD-P1-12]: Blocks cross-course Discussion IDOR & unauthenticated read of paid lesson Q&A
 * - [AUD-P1-04]: Blocks inactive / soft-deleted accounts on protect middleware (403 ACCOUNT_INACTIVE)
 * - [AUD-P1-13]: Hides email/phone/dateOfBirth on admin & student PublicProfile, hides dateOfBirth on instructor while keeping phone
 * - [AUD-P1-03]: Blocks adminProcessPayout(completed) with 409 Conflict when refund reduces balance below pending payout
 * - [AUD-P1-10]: Blocks instructor edits on pending_review / archived courses (409)
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Payout } from '../../src/modules/payouts/payout.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Go-Live Security Hardening (P0 & P1 Blockers)', () => {
  const originalSepayKey = process.env.SEPAY_API_KEY;

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    delete process.env.SEPAY_API_KEY;
  });

  afterAll(async () => {
    if (originalSepayKey !== undefined) {
      process.env.SEPAY_API_KEY = originalSepayKey;
    } else {
      delete process.env.SEPAY_API_KEY;
    }
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createAndLoginUser(
    email: string,
    role: 'student' | 'instructor' | 'admin' | 'super_admin',
    extraProfile: Record<string, any> = {}
  ) {
    const password = 'Password123';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      profile: {
        firstName: role,
        lastName: 'Tester',
        phone: '0901234567',
        dateOfBirth: new Date('1995-05-15'),
        ...extraProfile,
      },
    });
    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('[AUD-P0-01 & AUD-P0-02] blocks free checkout on paid course and rejects missing Authorization header on VietQR IPN', async () => {
    const inst = await createAndLoginUser('inst.p0pay@test.com', 'instructor');
    const stu = await createAndLoginUser('stu.p0pay@test.com', 'student');
    const cat = await Category.create({ name: 'PaySec', slug: 'pay-sec', isActive: true });

    const paidCourse = await Course.create({
      title: 'Paid Course P0',
      slug: 'paid-course-p0',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    // 1. POST /orders/checkout-free on paid course -> 400
    const freeEndpointRes = await request(app)
      .post('/api/v1/orders/checkout-free')
      .set('Authorization', `Bearer ${stu.token}`)
      .send({ courseId: paidCourse._id.toString() });
    expect(freeEndpointRes.status).toBe(400);

    // 2. POST /orders/create-payment with paymentMethod='free' on paid course -> 400
    const freeMethodRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${stu.token}`)
      .send({ courseId: paidCourse._id.toString(), paymentMethod: 'free' });
    expect(freeMethodRes.status).toBe(400);

    // 3. Create legitimate pending VietQR order (double-click reuses same order)
    const create1 = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${stu.token}`)
      .send({ courseId: paidCourse._id.toString(), paymentMethod: 'vietqr' });
    expect(create1.status).toBe(200);
    const orderId = create1.body.data.orderId as string;

    const create2 = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${stu.token}`)
      .send({ courseId: paidCourse._id.toString(), paymentMethod: 'vietqr' });
    expect(create2.status).toBe(200);
    expect(create2.body.data.orderId).toBe(orderId);

    // 4. With SEPAY_API_KEY set, omitting Authorization header MUST fail closed
    process.env.SEPAY_API_KEY = 'super-secret-sepay-key-2026';

    const noAuthIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({ orderId, amount: 500000, transferType: 'in', id: 'SEPAY_FORGED_1' });
    expect(noAuthIpn.body.success).toBe(false);

    const orderStillPending = await Order.findById(orderId).lean();
    expect(orderStillPending?.status).toBe('pending');

    // 5. Valid Authorization: Apikey <key> succeeds
    const validAuthIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .set('Authorization', 'Apikey super-secret-sepay-key-2026')
      .send({ orderId, amount: 500000, transferType: 'in', id: 'SEPAY_VALID_1' });
    expect(validAuthIpn.body.success).toBe(true);

    const completedOrder = await Order.findById(orderId).lean();
    expect(completedOrder?.status).toBe('completed');
  });

  it('[AUD-P0-03 & AUD-P1-07 & AUD-P1-10] blocks SVG/mismatched MIME presign, protects documents/ media, and locks pending_review courses', async () => {
    const inst = await createAndLoginUser('inst.media@test.com', 'instructor');
    const cat = await Category.create({ name: 'MediaSec', slug: 'media-sec', isActive: true });

    const course = await Course.create({
      title: 'Media Security Course',
      slug: 'media-security-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 300000,
      isFree: false,
      status: 'draft',
    });

    // 1. Block .svg and mismatched extension/MIME in GET /courses/:id/upload-url
    const svgRes = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/upload-url`)
      .set('Authorization', `Bearer ${inst.token}`)
      .query({ fileName: 'poc.svg', contentType: 'image/svg+xml' });
    expect(svgRes.status).toBe(400);

    const mismatchRes = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/upload-url`)
      .set('Authorization', `Bearer ${inst.token}`)
      .query({ fileName: 'thumb.jpg', contentType: 'text/html' });
    expect(mismatchRes.status).toBe(400);

    // 2. Unauthenticated GET /api/v1/media/documents/... MUST be blocked (403 MEDIA_TOKEN_INVALID)
    const docRes = await request(app).get('/api/v1/media/documents/secret-guide.pdf');
    expect(docRes.status).toBe(403);
    expect(docRes.body.code).toBe('MEDIA_TOKEN_INVALID');

    // 3. Instructor cannot mutate a course in pending_review status (409)
    await Course.findByIdAndUpdate(course._id, { status: 'pending_review' });
    const editPendingRes = await request(app)
      .patch(`/api/v1/courses/${course._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ title: 'Tampered During Review' });
    expect(editPendingRes.status).toBe(409);
  });

  it('[AUD-P1-04 & AUD-P1-12 & AUD-P1-13] blocks inactive/deleted accounts, prevents Discussion cross-course IDOR, and protects Admin/Student PII', async () => {
    const inst = await createAndLoginUser('inst.comm@test.com', 'instructor');
    const admin = await createAndLoginUser('admin.comm@test.com', 'admin');
    const stu = await createAndLoginUser('stu.comm@test.com', 'student');
    const cat = await Category.create({ name: 'CommSec', slug: 'comm-sec', isActive: true });

    const freeCourse = await Course.create({
      title: 'Free Course',
      slug: 'free-course-comm',
      description: 'Desc',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 0,
      isFree: true,
      status: 'published',
    });

    const paidCourse = await Course.create({
      title: 'Paid Course',
      slug: 'paid-course-comm',
      description: 'Desc',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    const paidSec = await Section.create({ courseId: paidCourse._id, title: 'Paid Sec', order: 1 });
    const paidLesson = await Lesson.create({
      courseId: paidCourse._id,
      sectionId: paidSec._id,
      title: 'Paid Lesson',
      type: 'article',
      isPreview: false,
      order: 1,
      content: { text: 'Secret' },
    });

    // Student is enrolled ONLY in freeCourse
    await Enrollment.create({ userId: stu.user._id, courseId: freeCourse._id, price: 0, status: 'active' });

    // 1. Cross-course Discussion IDOR: passing freeCourse._id while posting to paidLesson -> 403
    const crossPost = await request(app)
      .post(`/api/v1/lessons/${paidLesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${stu.token}`)
      .send({ courseId: freeCourse._id.toString(), content: 'Cross-course attack' });
    expect(crossPost.status).toBe(403);

    // 2. Unenrolled/unauthenticated GET /lessons/:paidLessonId/discussions -> 401 / 403
    const guestGetQa = await request(app).get(`/api/v1/lessons/${paidLesson._id.toString()}/discussions`);
    expect(guestGetQa.status).toBe(401);

    const unenrolledGetQa = await request(app)
      .get(`/api/v1/lessons/${paidLesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${stu.token}`);
    expect(unenrolledGetQa.status).toBe(403);

    // 3. PublicProfile PII rules:
    // - Admin & Student: NO email, NO phone, NO dateOfBirth
    // - Instructor: NO dateOfBirth, keeps phone
    const adminProfile = await request(app).get(`/api/v1/users/${admin.user._id.toString()}/public-profile`);
    expect(adminProfile.status).toBe(200);
    expect(adminProfile.body.data.user.email).toBeUndefined();
    expect(adminProfile.body.data.user.profile.phone).toBeNull();
    expect(adminProfile.body.data.user.profile.dateOfBirth).toBeUndefined();

    const stuProfile = await request(app).get(`/api/v1/users/${stu.user._id.toString()}/public-profile`);
    expect(stuProfile.status).toBe(200);
    expect(stuProfile.body.data.user.email).toBeUndefined();
    expect(stuProfile.body.data.user.profile.phone).toBeNull();
    expect(stuProfile.body.data.user.profile.dateOfBirth).toBeUndefined();

    const instProfile = await request(app).get(`/api/v1/users/${inst.user._id.toString()}/public-profile`);
    expect(instProfile.status).toBe(200);
    expect(instProfile.body.data.user.profile.phone).toBe('0901234567');
    expect(instProfile.body.data.user.profile.dateOfBirth).toBeUndefined();

    // 4. Inactive / soft-deleted account is rejected by protect middleware with 403 ACCOUNT_INACTIVE
    await User.findByIdAndUpdate(stu.user._id, { status: 'inactive' });
    const inactiveMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${stu.token}`);
    expect(inactiveMe.status).toBe(403);
    expect(inactiveMe.body.code).toBe('ACCOUNT_INACTIVE');

    await User.findByIdAndUpdate(stu.user._id, { status: 'active', deletedAt: new Date() });
    const deletedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${stu.token}`);
    expect(deletedMe.status).toBe(403);
    expect(deletedMe.body.code).toBe('ACCOUNT_INACTIVE');
  });

  it('[AUD-P1-03] blocks completing a pending payout (409 Conflict) after a refund reduces earned balance below payout amount', async () => {
    const inst = await createAndLoginUser('inst.overdraw@test.com', 'instructor');
    const admin = await createAndLoginUser('admin.overdraw@test.com', 'admin');
    const stu = await createAndLoginUser('stu.overdraw@test.com', 'student');
    const cat = await Category.create({ name: 'WalletSec', slug: 'wallet-sec', isActive: true });

    const course = await Course.create({
      title: 'Wallet Course',
      slug: 'wallet-course-overdraw',
      description: 'Desc',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 1000000,
      isFree: false,
      status: 'published',
    });

    const order = await Order.create({
      userId: stu.user._id,
      courseId: course._id,
      amount: 1000000,
      status: 'completed',
      paymentMethod: 'vietqr',
      transactionId: 'TXN_OVERDRAW_1',
    });

    await Enrollment.create({
      userId: stu.user._id,
      courseId: course._id,
      price: 1000000,
      status: 'active',
    });

    // 1. Instructor requests 900,000 VND payout (out of 950,000 VND earned)
    const reqPayout = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        amount: 900000,
        bankInfo: { bankName: 'MB Bank', accountNumber: '0363556904', accountHolderName: 'INST TEST' },
      });
    expect(reqPayout.status).toBe(201);
    const payoutId = reqPayout.body.data._id as string;

    // 2. Admin refunds the 1,000,000 VND order -> instructor earned drops to 0
    const refundRes = await request(app)
      .post(`/api/v1/admin/orders/${order._id.toString()}/refund`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Học viên yêu cầu hoàn tiền theo chính sách' });
    expect(refundRes.status).toBe(200);

    // 3. Admin tries to complete the 900,000 VND pending payout -> MUST be blocked with 409 Conflict
    const approveOverdraw = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutId}/process`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed', adminNote: 'FT123456' });
    expect(approveOverdraw.status).toBe(409);

    const payoutStillPending = await Payout.findById(payoutId).lean();
    expect(payoutStillPending?.status).toBe('pending');
  });

  it('[AUD-P2-01/P3-01] ReviewService blocks instructor self-review (403) and returns averageRating 0 for 0 reviews', async () => {
    const instructor = await createAndLoginUser('inst-rev@lms.test', 'instructor');
    const category = await Category.create({ name: 'Review Test Cat', slug: 'review-test-cat' });
    const course = await Course.create({
      instructorId: instructor.user._id,
      categoryId: category._id,
      title: 'Zero Review Course',
      slug: 'zero-review-course',
      description: 'Test description for zero review course',
      price: 100000,
      status: 'published',
    });

    // 0 reviews -> averageRating MUST be 0 (not 5.0)
    const emptyReviewsRes = await request(app).get(`/api/v1/courses/${course._id.toString()}/reviews`);
    expect(emptyReviewsRes.status).toBe(200);
    expect(emptyReviewsRes.body.data.stats.totalReviews).toBe(0);
    expect(emptyReviewsRes.body.data.stats.averageRating).toBe(0);

    // Instructor trying to review their own course -> 403 Forbidden
    const selfReviewRes = await request(app)
      .post(`/api/v1/courses/${course._id.toString()}/reviews`)
      .set('Authorization', `Bearer ${instructor.token}`)
      .send({ rating: 5, comment: 'Self 5-star review' });
    expect(selfReviewRes.status).toBe(403);
  });

  it('[AUD-P2-03] QuizAttempt preserves immutable question snapshot after instructor edits quiz questions', async () => {
    const instructor = await createAndLoginUser('inst-quiz-snap@lms.test', 'instructor');
    const student = await createAndLoginUser('stu-quiz-snap@lms.test', 'student');
    const category = await Category.create({ name: 'Quiz Snapshot Cat', slug: 'quiz-snapshot-cat' });
    const course = await Course.create({
      instructorId: instructor.user._id,
      categoryId: category._id,
      title: 'Quiz Snapshot Course',
      slug: 'quiz-snapshot-course',
      description: 'Test description for quiz snapshot course',
      price: 0,
      isFree: true,
      status: 'published',
    });

    const section = await Section.create({
      courseId: course._id,
      title: 'Section 1',
      order: 1,
    });

    const quizLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Final Quiz',
      type: 'quiz',
      order: 1,
      content: {},
    });

    await Course.findByIdAndUpdate(course._id, { totalLessons: 1 });

    // Create initial quiz via instructor
    const saveInitial = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instructor.token}`)
      .send({
        passingScore: 80,
        questions: [
          {
            question: 'Original Question 1: 2 + 2 = ?',
            options: ['3', '4', '5'],
            correctOption: 1,
            explanation: '2 + 2 equals 4',
          },
        ],
      });
    expect(saveInitial.status).toBe(200);

    await Course.findByIdAndUpdate(course._id, { status: 'published' });

    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      status: 'active',
      price: 0,
    });

    // Student submits WRONG answer (attempt fails -> canRevealAnswers = false)
    const submitFail = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answers: { '0': 0 } });
    expect(submitFail.status).toBe(200);
    expect(submitFail.body.data.passed).toBe(false);
    expect(submitFail.body.data.canRevealAnswers).toBe(false);
    const failedAttemptId = submitFail.body.data.attemptId as string;

    // Instructor completely replaces the quiz questions
    const saveUpdated = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instructor.token}`)
      .send({
        passingScore: 80,
        questions: [
          {
            question: 'Brand New Question After Edit',
            options: ['Alpha', 'Beta'],
            correctOption: 0,
            explanation: 'New explanation',
          },
        ],
      });
    expect(saveUpdated.status).toBe(200);

    // Student views their historical attempt detail -> MUST see Original Question 1 snapshot & NO correctOption/explanation
    const detailRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/${failedAttemptId}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.canRevealAnswers).toBe(false);
    expect(detailRes.body.data.detailedResults[0].question).toBe('Original Question 1: 2 + 2 = ?');
    expect(detailRes.body.data.detailedResults[0].options).toEqual(['3', '4', '5']);
    expect(detailRes.body.data.detailedResults[0].correctOption).toBeUndefined();
    expect(detailRes.body.data.detailedResults[0].explanation).toBeUndefined();
  });

  it('[AUD-P2-02] UploadController with diskStorage cleans up temp files on both valid and rejected uploads', async () => {
    const fs = await import('fs');
    const os = await import('os');
    const instructor = await createAndLoginUser('inst-upload-tmp@lms.test', 'instructor');

    const beforeTmp = new Set(
      fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('lms-upload-'))
    );

    // 1. Valid PNG upload
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const okUpload = await request(app)
      .post('/api/v1/upload?folder=thumbnails')
      .set('Authorization', `Bearer ${instructor.token}`)
      .attach('file', validPng, { filename: 'thumb.png', contentType: 'image/png' });
    expect(okUpload.status).toBe(200);

    // 2. Spoofed EXE pretending to be PNG -> rejected 400
    const fakePng = Buffer.from('MZfake-executable-payload');
    const badUpload = await request(app)
      .post('/api/v1/upload?folder=thumbnails')
      .set('Authorization', `Bearer ${instructor.token}`)
      .attach('file', fakePng, { filename: 'spoof.png', contentType: 'image/png' });
    expect(badUpload.status).toBe(400);

    const afterTmp = fs
      .readdirSync(os.tmpdir())
      .filter((f) => f.startsWith('lms-upload-') && !beforeTmp.has(f));
    expect(afterTmp).toEqual([]);
  });
});
