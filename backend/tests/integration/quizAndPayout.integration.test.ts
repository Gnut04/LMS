/**
 * backend/tests/integration/quizAndPayout.integration.test.ts
 * Integration tests: Video progress tracking, Quiz pass/fail & course completion,
 * Payout request validation (>= 200,000 VND, balance check), Admin approve/reject payout & RBAC
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Progress } from '../../src/modules/progress/progress.model';
import { Payout } from '../../src/modules/payouts/payout.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Video Progress, Quiz Grading & Instructor Payouts', () => {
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

  it('should save video resume progress, grade quizzes (<90% fail, >=90% pass), and process payouts', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [admin, instructor, student] = await User.insertMany([
      { email: 'admin.qp@test.com', passwordHash, role: 'admin', status: 'active', emailVerified: true, profile: { firstName: 'Admin', lastName: 'QP' } },
      { email: 'inst.qp@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Inst', lastName: 'QP' } },
      { email: 'stu.qp@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Stu', lastName: 'QP' } },
    ]);

    const login = async (email: string) =>
      (await request(app).post('/api/v1/auth/login').send({ email, password })).body.accessToken as string;

    const [adminTok, instTok, stuTok] = await Promise.all([
      login('admin.qp@test.com'),
      login('inst.qp@test.com'),
      login('stu.qp@test.com'),
    ]);

    const cat = await Category.create({ name: 'Testing', slug: 'testing-qp', isActive: true });
    const course = await Course.create({
      title: 'Fullstack QA Course',
      slug: 'fullstack-qa-course',
      description: 'QA Course',
      instructorId: instructor._id,
      categoryId: cat._id,
      price: 1000000,
      isFree: false,
      totalLessons: 2,
      status: 'published',
    });

    const section = await Section.create({ courseId: course._id, title: 'Sec 1', order: 1, isPublished: true });
    const videoLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Lesson 1 Video',
      type: 'video',
      order: 1,
      isPublished: true,
      content: { videoUrl: 'courses/c1/v1.mp4', videoDuration: 200 },
    });
    const quizLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Final Quiz',
      type: 'quiz',
      order: 2,
      isPublished: true,
      content: {},
    });

    await Enrollment.create({
      userId: student._id,
      courseId: course._id,
      status: 'active',
      price: 1000000, // Instructor gets 95% = 950,000 VND (5% platform fee = 50,000 VND)
    });

    // 1. Update video resume progress
    const progRes = await request(app)
      .patch('/api/v1/enrollments/video-progress')
      .set('Authorization', `Bearer ${stuTok}`)
      .send({
        courseId: course._id.toString(),
        lessonId: videoLesson._id.toString(),
        lastPosition: 95,
        duration: 200,
      });
    expect(progRes.status).toBe(200);
    expect(progRes.body.data.lastPosition).toBe(95);
    expect(progRes.body.data.videoProgress).toBe(48);

    // Mark video lesson done
    await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${stuTok}`)
      .send({ courseId: course._id.toString(), lessonId: videoLesson._id.toString() });

    // 2. Instructor creates quiz
    const saveQuizRes = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instTok}`)
      .send({
        title: 'Final Quiz',
        passingScore: 90,
        questions: [
          { question: 'Q1', options: ['A', 'B', 'C', 'D'], correctOption: 0, explanation: 'A is right' },
          { question: 'Q2', options: ['A', 'B', 'C', 'D'], correctOption: 1, explanation: 'B is right' },
        ],
      });
    expect(saveQuizRes.status).toBe(200);

    // Student fetches quiz -> answers must be hidden
    const getQuizRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${stuTok}`);
    expect(getQuizRes.status).toBe(200);
    const questions = getQuizRes.body.data.questions;
    expect(questions[0].correctOption).toBeUndefined();

    // Submit wrong answers (50% < 90%) -> passed = false
    const failSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${stuTok}`)
      .send({
        answers: {
          [questions[0]._id]: 0,
          [questions[1]._id]: 3, // wrong
        },
      });
    expect(failSubmit.status).toBe(200);
    expect(failSubmit.body.data.passed).toBe(false);

    // Submit all correct answers (100% >= 90%) -> passed = true & enrollment completed
    const passSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${stuTok}`)
      .send({
        answers: {
          [questions[0]._id]: 0,
          [questions[1]._id]: 1,
        },
      });
    expect(passSubmit.status).toBe(200);
    expect(passSubmit.body.data.passed).toBe(true);

    const completedProgress = await Progress.findOne({
      userId: student._id,
      lessonId: quizLesson._id,
    }).lean();
    expect(completedProgress?.completed).toBe(true);

    // Auto-create default quiz when fetching a lesson without an existing quiz
    const defaultQuizRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${videoLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instTok}`);
    expect(defaultQuizRes.status).toBe(200);
    expect(defaultQuizRes.body.data.questions.length).toBeGreaterThanOrEqual(4);

    // 3. Payout tests
    // Student cannot access instructor payout endpoint (RBAC -> 403)
    const stuPayout = await request(app)
      .get('/api/v1/payouts/instructor/analytics')
      .set('Authorization', `Bearer ${stuTok}`);
    expect(stuPayout.status).toBe(403);

    // Instructor analytics should reflect 95% of 1,000,000 = 950,000 available (5% platform fee = 50,000)
    const analyticsRes = await request(app)
      .get('/api/v1/payouts/instructor/analytics')
      .set('Authorization', `Bearer ${instTok}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.instructorShareRate).toBe(0.95);
    expect(analyticsRes.body.data.platformFeeRate).toBe(0.05);
    expect(analyticsRes.body.data.totalPlatformFee).toBe(50000);
    expect(analyticsRes.body.data.availableBalance).toBe(950000);

    const bankInfo = {
      bankName: 'MB Bank',
      accountNumber: '0363556904',
      accountHolderName: 'INST QP',
    };

    // Amount < 200,000 VND -> rejected
    const tooSmallRes = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${instTok}`)
      .send({ amount: 100000, bankInfo });
    expect(tooSmallRes.status).toBeGreaterThanOrEqual(400);

    // Amount > availableBalance (950,000) -> rejected
    const tooLargeRes = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${instTok}`)
      .send({ amount: 960000, bankInfo });
    expect(tooLargeRes.status).toBeGreaterThanOrEqual(400);

    // Valid payout request (500,000 VND)
    const validPayoutRes = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${instTok}`)
      .send({ amount: 500000, bankInfo });
    expect(validPayoutRes.status).toBe(201);
    const payoutId = validPayoutRes.body.data._id;

    // Admin processes payout -> completed
    const processRes = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutId}/process`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ status: 'completed', adminNote: 'FT2600099999' });
    expect(processRes.status).toBe(200);

    const processedPayout = await Payout.findById(payoutId).lean();
    expect(processedPayout?.status).toBe('completed');
    expect(processedPayout?.adminNote).toBe('FT2600099999');

    // Admin list payouts & guard against re-processing completed payout or invalid status
    const adminPayoutsRes = await request(app)
      .get('/api/v1/payouts/admin?status=completed')
      .set('Authorization', `Bearer ${adminTok}`);
    expect(adminPayoutsRes.status).toBe(200);

    const reprocessRes = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutId}/process`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ status: 'rejected', adminNote: 'Too late' });
    expect(reprocessRes.status).toBeGreaterThanOrEqual(400);

    const badStatusRes = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutId}/process`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ status: 'pending' });
    expect(badStatusRes.status).toBeGreaterThanOrEqual(400);
  });
});
