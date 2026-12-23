/**
 * backend/tests/integration/phaseCStudentExperience.integration.test.ts
 *
 * Integration tests for Phase C (Student Experience & Pending Order Expiration):
 * 1. Quiz attempt history: POST /submit persists QuizAttempt with correctCount/totalQuestions,
 *    GET /api/v1/quizzes/lesson/:lessonId/my-attempts returns attempts newest-first + accurate summary,
 *    enforces strict anti-IDOR isolation, and returns 400 on invalid lessonId.
 * 2. Notification pagination & unreadOnly filter on GET /api/v1/notifications.
 * 3. Lazy expiration of stale pending orders (> 60 minutes) on GET /orders/my-orders and POST /orders/confirm-vietqr (409).
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Quiz } from '../../src/modules/quizzes/quiz.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Notification } from '../../src/modules/notifications/notification.model';
import { Order } from '../../src/modules/orders/order.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Phase C — Quiz Attempt History, Notification Pagination & Pending Order Expiry', () => {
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

  async function createAndLoginUser(email: string, role: 'student' | 'instructor' = 'student') {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      instructorStatus: role === 'instructor' ? 'approved' : 'none',
      profile: { firstName: role, lastName: 'PhaseCTest' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('1. records quiz attempts and serves GET /quizzes/lesson/:lessonId/my-attempts with anti-IDOR & 400 validation', async () => {
    const inst = await createAndLoginUser('inst.quizhist@test.com', 'instructor');
    const studentA = await createAndLoginUser('studentA.quizhist@test.com', 'student');
    const studentB = await createAndLoginUser('studentB.quizhist@test.com', 'student');

    const cat = await Category.create({ name: 'Testing', slug: 'testing' });
    const course = await Course.create({
      title: 'Khóa học QA',
      slug: 'khoa-hoc-qa',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 0,
      isFree: true,
      status: 'published',
      totalLessons: 1,
    });
    const section = await Section.create({ courseId: course._id, title: 'Chương 1', order: 1 });
    const lesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Bài kiểm tra cuối khóa',
      type: 'quiz',
      order: 1,
    });

    const quiz = await Quiz.create({
      courseId: course._id,
      lessonId: lesson._id,
      title: 'Quiz 1',
      passingScore: 90,
      questions: [
        { question: 'Q1', options: ['A', 'B'], correctOption: 0 },
        { question: 'Q2', options: ['C', 'D'], correctOption: 1 },
      ],
    });

    await Enrollment.create({
      userId: studentA.user._id,
      courseId: course._id,
      status: 'active',
      price: 0,
    });

    const q1Id = (quiz.questions[0] as any)._id.toString();
    const q2Id = (quiz.questions[1] as any)._id.toString();

    // Attempt 1: 0/2 (0%, failed)
    const submit1 = await request(app)
      .post(`/api/v1/quizzes/lesson/${lesson._id}/submit`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ answers: { [q1Id]: 1, [q2Id]: 0 } });
    expect(submit1.status).toBe(200);
    expect(submit1.body.data.passed).toBe(false);
    expect(submit1.body.data.attemptNumber).toBe(1);

    // Attempt 2: 2/2 (100%, passed)
    const submit2 = await request(app)
      .post(`/api/v1/quizzes/lesson/${lesson._id}/submit`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ answers: { [q1Id]: 0, [q2Id]: 1 } });
    expect(submit2.status).toBe(200);
    expect(submit2.body.data.passed).toBe(true);
    expect(submit2.body.data.attemptNumber).toBe(2);

    // Student A fetches my-attempts -> newest first (2 then 1)
    const histA = await request(app)
      .get(`/api/v1/quizzes/lesson/${lesson._id}/my-attempts`)
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(histA.status).toBe(200);
    expect(histA.body.data.attempts.length).toBe(2);
    expect(histA.body.data.attempts[0].attemptNumber).toBe(2);
    expect(histA.body.data.attempts[0].correctCount).toBe(2);
    expect(histA.body.data.attempts[0].totalQuestions).toBe(2);
    expect(histA.body.data.attempts[1].attemptNumber).toBe(1);
    expect(histA.body.data.summary).toEqual({
      totalAttempts: 2,
      bestScore: 100,
      hasPassed: true,
    });

    // Anti-IDOR: Student B sees 0 attempts
    const histB = await request(app)
      .get(`/api/v1/quizzes/lesson/${lesson._id}/my-attempts`)
      .set('Authorization', `Bearer ${studentB.token}`);
    expect(histB.status).toBe(200);
    expect(histB.body.data.attempts).toEqual([]);
    expect(histB.body.data.summary).toEqual({
      totalAttempts: 0,
      bestScore: 0,
      hasPassed: false,
    });

    // Invalid lessonId -> 400
    const badIdRes = await request(app)
      .get('/api/v1/quizzes/lesson/invalid-id/my-attempts')
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(badIdRes.status).toBe(400);
  });

  it('2. paginates notifications and filters unreadOnly accurately on GET /api/v1/notifications', async () => {
    const student = await createAndLoginUser('student.notif@test.com', 'student');

    // Create 7 notifications: 3 unread, 4 read
    const docs = Array.from({ length: 7 }, (_, i) => ({
      userId: student.user._id,
      title: `Thông báo #${i + 1}`,
      message: `Nội dung thông báo số ${i + 1}`,
      type: 'system' as const,
      isRead: i >= 3,
    }));
    await Notification.insertMany(docs);

    const page1 = await request(app)
      .get('/api/v1/notifications?page=1&limit=5')
      .set('Authorization', `Bearer ${student.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.length).toBe(5);
    expect(page1.body.pagination).toEqual({
      total: 7,
      page: 1,
      limit: 5,
      totalPages: 2,
    });
    expect(page1.body.unreadCount).toBe(3);

    const page2 = await request(app)
      .get('/api/v1/notifications?page=2&limit=5')
      .set('Authorization', `Bearer ${student.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.length).toBe(2);

    const unreadRes = await request(app)
      .get('/api/v1/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${student.token}`);
    expect(unreadRes.status).toBe(200);
    expect(unreadRes.body.data.length).toBe(3);
    expect(unreadRes.body.data.every((n: any) => n.isRead === false)).toBe(true);
  });

  it('3. lazily expires stale pending orders older than 60 minutes and rejects confirm-vietqr with 409', async () => {
    const inst = await createAndLoginUser('inst.expiry@test.com', 'instructor');
    const student = await createAndLoginUser('student.expiry@test.com', 'student');

    const cat = await Category.create({ name: 'DevOps', slug: 'devops' });
    const course = await Course.create({
      title: 'Docker Thực chiến',
      slug: 'docker-thuc-chien',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 350000,
      isFree: false,
      status: 'published',
    });

    const staleOrder = await Order.create({
      userId: student.user._id,
      courseId: course._id,
      amount: 350000,
      status: 'pending',
      paymentMethod: 'vietqr',
    });
    const freshOrder = await Order.create({
      userId: student.user._id,
      courseId: course._id,
      amount: 350000,
      status: 'pending',
      paymentMethod: 'vietqr',
    });

    // Backdate staleOrder by 90 minutes and freshOrder by 5 minutes
    const ninetyMinsAgo = new Date(Date.now() - 90 * 60 * 1000);
    const fiveMinsAgo = new Date(Date.now() - 5 * 60 * 1000);
    await Order.collection.updateOne({ _id: staleOrder._id }, { $set: { createdAt: ninetyMinsAgo } });
    await Order.collection.updateOne({ _id: freshOrder._id }, { $set: { createdAt: fiveMinsAgo } });

    const myOrdersRes = await request(app)
      .get('/api/v1/orders/my-orders')
      .set('Authorization', `Bearer ${student.token}`);
    expect(myOrdersRes.status).toBe(200);

    const staleAfter = myOrdersRes.body.data.find((o: any) => o._id === staleOrder._id.toString());
    const freshAfter = myOrdersRes.body.data.find((o: any) => o._id === freshOrder._id.toString());
    expect(staleAfter?.status).toBe('cancelled');
    expect(freshAfter?.status).toBe('pending');

    // Another stale pending order hitting confirm-vietqr must expire to cancelled and return 409
    const staleConfirmOrder = await Order.create({
      userId: student.user._id,
      courseId: course._id,
      amount: 350000,
      status: 'pending',
      paymentMethod: 'vietqr',
    });
    await Order.collection.updateOne(
      { _id: staleConfirmOrder._id },
      { $set: { createdAt: ninetyMinsAgo } }
    );

    const confirmRes = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ orderId: staleConfirmOrder._id.toString() });
    expect(confirmRes.status).toBe(409);

    const dbOrder = await Order.findById(staleConfirmOrder._id).lean();
    expect(dbOrder?.status).toBe('cancelled');
  });
});
