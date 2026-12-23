/**
 * backend/tests/integration/studentOrderAndPlayerSecurity.integration.test.ts
 *
 * Integration tests for Phase A (Student Order Lifecycle & Player XSS Security):
 * 1. Buy -> Refund -> Re-purchase reactivates Enrollment ('active'), updates price/paymentId, and increments Course.enrollmentCount.
 * 2. Blocks duplicate purchase when student already has Enrollment.status === 'completed'.
 * 3. Blocks IPN / completeOrder / confirmVietqrPayment replay on refunded or cancelled orders.
 * 4. Enforces strict ownership isolation on GET /api/v1/orders/my-orders.
 * 5. Strips Stored XSS payloads (<script>, <svg>, onload, onerror, javascript:) in LessonService.createLesson and updateLesson.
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
import { OrderService } from '../../src/modules/orders/order.service';
import { PaymentFactory } from '../../src/services/payment/payment.factory';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Student Order Re-purchase, Replay Protection & Lesson XSS Sanitization (Phase A)', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createAndLoginUser(
    email: string,
    role: 'student' | 'instructor' | 'admin'
  ) {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      instructorStatus: role === 'instructor' ? 'approved' : 'none',
      profile: { firstName: role, lastName: 'PhaseATest' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('1. reactivates cancelled enrollment and increments enrollmentCount when student re-purchases after refund', async () => {
    const admin = await createAndLoginUser('admin.repurchase@test.com', 'admin');
    const inst = await createAndLoginUser('inst.repurchase@test.com', 'instructor');
    const student = await createAndLoginUser('student.repurchase@test.com', 'student');

    const cat = await Category.create({ name: 'Backend Dev', slug: 'backend-dev' });
    const course = await Course.create({
      title: 'Khóa học TypeScript Pro',
      slug: 'khoa-hoc-typescript-pro',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 400000,
      isFree: false,
      status: 'published',
      enrollmentCount: 0,
    });

    // Step 1: First purchase
    const firstOrderRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });
    expect(firstOrderRes.status).toBe(200);
    const firstOrderId = firstOrderRes.body.data.orderId;

    await OrderService.completeOrder(firstOrderId, 'TX-FIRST-001');

    let enrollment = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollment?.status).toBe('active');
    expect(enrollment?.paymentId).toBe('TX-FIRST-001');
    let updatedCourse = await Course.findById(course._id).lean();
    expect(updatedCourse?.enrollmentCount).toBe(1);

    // Step 2: Admin refunds the order
    const refundRes = await request(app)
      .post(`/api/v1/admin/orders/${firstOrderId}/refund`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Hoàn tiền theo yêu cầu học viên' });
    expect(refundRes.status).toBe(200);

    enrollment = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollment?.status).toBe('cancelled');
    updatedCourse = await Course.findById(course._id).lean();
    expect(updatedCourse?.enrollmentCount).toBe(0);

    // Step 3: Student re-purchases the same course at updated price
    await Course.findByIdAndUpdate(course._id, { $set: { price: 450000 } });

    const secondOrderRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });
    expect(secondOrderRes.status).toBe(200);
    expect(secondOrderRes.body.data.alreadyEnrolled).toBeUndefined();
    const secondOrderId = secondOrderRes.body.data.orderId;

    await OrderService.completeOrder(secondOrderId, 'TX-SECOND-002');

    enrollment = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollment?.status).toBe('active');
    expect(enrollment?.price).toBe(450000);
    expect(enrollment?.paymentId).toBe('TX-SECOND-002');
    expect(enrollment?.completedAt).toBeNull();
    expect(enrollment?.expiresAt).toBeNull();

    updatedCourse = await Course.findById(course._id).lean();
    expect(updatedCourse?.enrollmentCount).toBe(1);
  });

  it('2. blocks duplicate purchase when student already completed the course', async () => {
    const inst = await createAndLoginUser('inst.completed@test.com', 'instructor');
    const student = await createAndLoginUser('student.completed@test.com', 'student');

    const cat = await Category.create({ name: 'Cloud', slug: 'cloud' });
    const course = await Course.create({
      title: 'AWS Cơ bản',
      slug: 'aws-co-ban',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 300000,
      isFree: false,
      status: 'published',
    });

    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      status: 'completed',
      price: 300000,
      completedAt: new Date(),
    });

    const res = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });

    expect(res.status).toBe(200);
    expect(res.body.data.alreadyEnrolled).toBe(true);
    const pendingOrdersCount = await Order.countDocuments({ userId: student.user._id, status: 'pending' });
    expect(pendingOrdersCount).toBe(0);
  });

  it('3. blocks completeOrder, handleIpn, and confirmVietqrPayment replay on refunded or cancelled orders', async () => {
    const inst = await createAndLoginUser('inst.replay@test.com', 'instructor');
    const student = await createAndLoginUser('student.replay@test.com', 'student');

    const cat = await Category.create({ name: 'Security', slug: 'security' });
    const course = await Course.create({
      title: 'AppSec 101',
      slug: 'appsec-101',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 250000,
      isFree: false,
      status: 'published',
      enrollmentCount: 0,
    });

    const refundedOrder = await Order.create({
      userId: student.user._id,
      courseId: course._id,
      amount: 250000,
      status: 'refunded',
      paymentMethod: 'vietqr',
      refundReason: 'Hoàn tiền kiểm thử',
    });

    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      status: 'cancelled',
      price: 250000,
    });

    // Direct completeOrder replay must NOT change status or reactivate enrollment
    const afterComplete = await OrderService.completeOrder(refundedOrder._id.toString(), 'TX-REPLAY-1');
    expect(afterComplete.status).toBe('refunded');
    const enrAfterComplete = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrAfterComplete?.status).toBe('cancelled');

    // Mock valid IPN targeting refunded order -> must return success: false
    const mockGateway = {
      name: 'vietqr',
      verifyIpn: jest.fn().mockResolvedValue({
        isValid: true,
        isSuccess: true,
        orderId: refundedOrder._id.toString(),
        amount: 250000,
        transactionId: 'TX-REPLAY-IPN',
        message: 'OK',
      }),
    };
    jest.spyOn(PaymentFactory, 'getGateway').mockReturnValue(mockGateway as any);

    const ipnRes = await OrderService.handleIpn('vietqr', {});
    expect(ipnRes.success).toBe(false);
    expect(ipnRes.message).toMatch(/cancelled or refunded/i);

    // confirmVietqrPayment on refunded order -> must reject with 409
    const confirmRes = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ orderId: refundedOrder._id.toString() });
    expect(confirmRes.status).toBe(409);
  });

  it('4. isolates GET /api/v1/orders/my-orders strictly to the authenticated student', async () => {
    const inst = await createAndLoginUser('inst.myorders@test.com', 'instructor');
    const studentA = await createAndLoginUser('studentA.orders@test.com', 'student');
    const studentB = await createAndLoginUser('studentB.orders@test.com', 'student');

    const cat = await Category.create({ name: 'Mobile', slug: 'mobile' });
    const course = await Course.create({
      title: 'React Native',
      slug: 'react-native',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 200000,
      isFree: false,
      status: 'published',
    });

    const orderA = await Order.create({
      userId: studentA.user._id,
      courseId: course._id,
      amount: 200000,
      status: 'completed',
      paymentMethod: 'vietqr',
    });
    await Order.create({
      userId: studentB.user._id,
      courseId: course._id,
      amount: 200000,
      status: 'pending',
      paymentMethod: 'vietqr',
    });

    const resA = await request(app)
      .get('/api/v1/orders/my-orders')
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(resA.status).toBe(200);
    expect(resA.body.data.length).toBe(1);
    expect(resA.body.data[0]._id).toBe(orderA._id.toString());
  });

  it('5. sanitizes Stored XSS payloads in LessonService.createLesson and updateLesson', async () => {
    const inst = await createAndLoginUser('inst.xss@test.com', 'instructor');
    const cat = await Category.create({ name: 'Frontend', slug: 'frontend' });
    const course = await Course.create({
      title: 'HTML Security',
      slug: 'html-security',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 0,
      isFree: true,
      status: 'draft',
    });
    const section = await Section.create({
      courseId: course._id,
      title: 'Chương 1',
      order: 1,
    });

    const xssPayload =
      '<p>Nội dung</p><script>alert(1)</script><svg onload="alert(2)"></svg><img src="x" onerror="alert(3)"><a href="javascript:alert(4)">click</a>';

    const createRes = await request(app)
      .post(`/api/v1/courses/${course._id}/sections/${section._id}/lessons`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Bài đọc XSS',
        type: 'article',
        content: { text: xssPayload },
      });

    expect(createRes.status).toBe(201);
    const createdLessonId = createRes.body.data._id;
    const savedOnCreate = await Lesson.findById(createdLessonId).lean();
    const text1 = savedOnCreate?.content?.text || '';
    expect(text1).toContain('<p>Nội dung</p>');
    expect(text1).not.toMatch(/<script/i);
    expect(text1).not.toMatch(/<svg/i);
    expect(text1).not.toMatch(/onload/i);
    expect(text1).not.toMatch(/onerror/i);
    expect(text1).not.toMatch(/javascript:/i);

    // Update lesson with another XSS payload
    const updateRes = await request(app)
      .patch(`/api/v1/lessons/${createdLessonId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        content: {
          text: '<strong>Cập nhật</strong><iframe src="https://evil.test"></iframe><a href="javascript:void(0)">bad</a>',
        },
      });
    expect(updateRes.status).toBe(200);
    const savedOnUpdate = await Lesson.findById(createdLessonId).lean();
    const text2 = savedOnUpdate?.content?.text || '';
    expect(text2).toContain('<strong>Cập nhật</strong>');
    expect(text2).not.toMatch(/<iframe/i);
    expect(text2).not.toMatch(/javascript:/i);
  });
});
