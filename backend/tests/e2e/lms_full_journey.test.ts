/**
 * backend/tests/e2e/lms_full_journey.test.ts
 * End-to-End API Flow Test covering the full LMS lifecycle:
 * 1. Register + Verify OTP + Login (Student, Instructor, Admin)
 * 2. Admin creates Category -> Instructor creates Course + Section + Video/Quiz Lessons -> Submit for review
 * 3. Admin approves Course -> Published
 * 4. Guest searches & views Course + Preview lesson
 * 5. Student pays via VietQR + SePay IPN Webhook -> Enrollment active
 * 6. Student gets Signed Video Stream URL -> streams HTTP 206 -> saves video progress -> completes lesson
 * 7. Student takes Final Quiz (>= 90%) -> course reaches 100% completed
 * 8. Student submits Review & Q&A Discussion
 * 9. Instructor checks 80/20 revenue -> requests Payout -> Admin processes Payout
 */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { EmailService } from '../../src/services/email.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('E2E: Full LMS User Journey', () => {
  const e2eFolder = 'courses/__jest_e2e__';
  const e2eVideoKey = `${e2eFolder}/lesson1.mp4`;
  const e2eUploadsDir = path.resolve(process.cwd(), 'uploads', e2eFolder);

  beforeAll(async () => {
    await connectTestDb();
    fs.mkdirSync(e2eUploadsDir, { recursive: true });
    fs.writeFileSync(path.resolve(process.cwd(), 'uploads', e2eVideoKey), 'E2E_VIDEO_BINARY_CONTENT_123456', 'utf8');
  });

  let capturedVerifyOtp = '';

  beforeEach(async () => {
    await clearTestDb();
    capturedVerifyOtp = '';
    jest.spyOn(EmailService, 'sendVerificationEmail').mockImplementation(async (_email, otp) => {
      capturedVerifyOtp = otp;
      return true;
    });
    jest.spyOn(EmailService, 'sendInstructorPendingEmail').mockResolvedValue(true);
    jest.spyOn(EmailService, 'sendInstructorApprovalEmail').mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    try {
      fs.rmSync(e2eUploadsDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    await clearTestDb();
    await disconnectTestDb();
  });

  it('should execute the complete end-to-end LMS workflow seamlessly', async () => {
    const password = 'Password123!';
    const adminHash = await hashPassword(password);

    // 1. Seed Admin + Register & Verify Instructor & Student via API
    const adminUser = await User.create({
      email: 'e2e.admin@test.com',
      passwordHash: adminHash,
      role: 'admin',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'E2E', lastName: 'Admin' },
    });

    const instReg = await request(app).post('/api/v1/auth/register').send({
      email: 'e2e.inst@test.com',
      password,
      fullName: 'Giang Vien E2E',
      role: 'instructor',
    });
    expect(instReg.status).toBe(201);
    expect(instReg.body.otp).toBeUndefined();
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'e2e.inst@test.com',
      otp: capturedVerifyOtp,
    });

    const stuReg = await request(app).post('/api/v1/auth/register').send({
      email: 'e2e.stu@test.com',
      password,
      fullName: 'Hoc Vien E2E',
      role: 'student',
    });
    expect(stuReg.status).toBe(201);
    expect(stuReg.body.otp).toBeUndefined();
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'e2e.stu@test.com',
      otp: capturedVerifyOtp,
    });

    // Admin logs in and approves instructor request
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'e2e.admin@test.com',
      password,
    });
    const adminToken = adminLogin.body.accessToken as string;

    const approveInst = await request(app)
      .patch(`/api/v1/admin/instructor-requests/${instReg.body.user.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(approveInst.status).toBe(200);

    const instLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'e2e.inst@test.com',
      password,
    });
    const instToken = instLogin.body.accessToken as string;

    const stuLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'e2e.stu@test.com',
      password,
    });
    const stuToken = stuLogin.body.accessToken as string;
    expect(adminUser._id).toBeDefined();

    // 2. Admin creates Category -> Instructor creates Course + Section + Video Lesson + Quiz -> Submit
    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Cloud & DevOps', slug: 'cloud-devops' });
    expect(catRes.status).toBe(201);

    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${instToken}`)
      .send({
        title: 'Docker & Kubernetes E2E',
        categoryId: catRes.body.data._id,
        price: 1000000,
        description: 'Khoa hoc Docker thuc chien',
      });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.data._id;
    const courseSlug = courseRes.body.data.slug;

    const secRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({ title: 'Phan 1: Co ban' });
    expect(secRes.status).toBe(201);
    const sectionId = secRes.body.data._id;

    const videoLessonRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${sectionId}/lessons`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({
        title: 'Bai 1: Docker Architecture',
        type: 'video',
        isPreview: true,
        content: { videoUrl: `/api/v1/media/${e2eVideoKey}`, videoDuration: 120 },
      });
    expect(videoLessonRes.status).toBe(201);
    const videoLessonId = videoLessonRes.body.data._id;

    const quizLessonRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${sectionId}/lessons`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({ title: 'Bai kiem tra cuoi khoa', type: 'quiz', content: {} });
    expect(quizLessonRes.status).toBe(201);
    const quizLessonId = quizLessonRes.body.data._id;

    await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLessonId}`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({
        title: 'Final Exam',
        passingScore: 90,
        questions: [
          { question: 'Docker la gi?', options: ['Containerization', 'OS', 'DB', 'IDE'], correctOption: 0 },
        ],
      });

    await request(app)
      .patch(`/api/v1/courses/${courseId}/submit-for-review`)
      .set('Authorization', `Bearer ${instToken}`);

    // 3. Admin approves Course -> Published
    const approveCourseRes = await request(app)
      .patch(`/api/v1/admin/courses/${courseId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(approveCourseRes.status).toBe(200);

    // 4. Guest searches & views Course + Preview lesson
    const searchRes = await request(app).get('/api/v1/courses?q=Docker');
    expect(searchRes.status).toBe(200);
    expect(Array.isArray(searchRes.body.courses)).toBe(true);
    expect(searchRes.body.courses.length).toBeGreaterThanOrEqual(1);

    const detailRes = await request(app).get(`/api/v1/courses/${courseSlug}`);
    expect(detailRes.status).toBe(200);

    const previewStream = await request(app).get(`/api/v1/lessons/${videoLessonId}/stream`);
    expect(previewStream.status).toBe(200);

    // 5. Student pays via VietQR + SePay IPN Webhook
    const orderRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ courseId, paymentMethod: 'vietqr' });
    expect(orderRes.status).toBe(200);

    const orderId = orderRes.body.data.orderId as string;
    const ipnRes = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 1000000,
        content: `LMS ${orderId.slice(-8).toUpperCase()}`,
        referenceCode: `FT_E2E_${Date.now()}`,
      });
    expect(ipnRes.status).toBe(200);

    // 6. Student streams signed video (HTTP 206) & saves progress & completes video lesson
    const streamInfo = await request(app)
      .get(`/api/v1/lessons/${videoLessonId}/stream`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(streamInfo.status).toBe(200);

    const mediaRange = await request(app)
      .get(streamInfo.body.data.streamUrl)
      .set('Authorization', `Bearer ${stuToken}`)
      .set('Range', 'bytes=0-9');
    expect(mediaRange.status).toBe(206);
    expect(mediaRange.body.toString('utf8')).toBe('E2E_VIDEO_');

    await request(app)
      .patch('/api/v1/enrollments/video-progress')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ courseId, lessonId: videoLessonId, lastPosition: 100, duration: 120 });

    await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ courseId, lessonId: videoLessonId });

    // 7. Student takes Final Quiz (>= 90%) -> Course 100% completed
    const quizGet = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLessonId}`)
      .set('Authorization', `Bearer ${stuToken}`);
    const qId = quizGet.body.data.questions[0]._id;

    const quizSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLessonId}/submit`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ answers: { [qId]: 0 } });
    expect(quizSubmit.status).toBe(200);
    expect(quizSubmit.body.data.passed).toBe(true);

    const enrollmentDoc = await Enrollment.findOne({ userId: stuReg.body.user.id, courseId }).lean();
    expect(enrollmentDoc?.status).toBe('completed');

    // 8. Student submits Review & Discussion Q&A
    const revRes = await request(app)
      .post(`/api/v1/courses/${courseId}/reviews`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ rating: 5, comment: 'Khoa hoc rat hay va thuc te!' });
    expect(revRes.status).toBe(200);

    const qaRes = await request(app)
      .post(`/api/v1/lessons/${videoLessonId}/discussions`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ courseId, content: 'Cho em hoi ve Docker Compose a?' });
    expect(qaRes.status).toBe(201);

    // 9. Instructor checks 80/20 analytics (800,000 VND) -> Payout Request -> Admin approves
    const analytics = await request(app)
      .get('/api/v1/payouts/instructor/analytics')
      .set('Authorization', `Bearer ${instToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.availableBalance).toBe(800000);

    const payoutReq = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${instToken}`)
      .send({
        amount: 800000,
        bankInfo: { bankName: 'MB Bank', accountNumber: '0363556904', accountHolderName: 'GV E2E' },
      });
    expect(payoutReq.status).toBe(201);

    const payoutApprove = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutReq.body.data._id}/process`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'completed', adminNote: 'E2E_FT_DONE' });
    expect(payoutApprove.status).toBe(200);
    expect(payoutApprove.body.data.status).toBe('completed');
  });
});
