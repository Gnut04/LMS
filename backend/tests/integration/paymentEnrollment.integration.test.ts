/**
 * backend/tests/integration/paymentEnrollment.integration.test.ts
 * Integration tests: Free enrollment, VietQR order creation, SePay Webhook IPN,
 * Idempotency & Concurrent webhook handling
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Payment, VietQR IPN & Enrollment Idempotency', () => {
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

  async function seedStudentAndCourses() {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const instructor = await User.create({
      email: 'inst.pay@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Inst', lastName: 'Pay' },
    });

    const student = await User.create({
      email: 'stu.pay@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Stu', lastName: 'Pay' },
    });

    const category = await Category.create({
      name: 'Backend',
      slug: 'backend-pay',
      isActive: true,
    });

    const freeCourse = await Course.create({
      title: 'Free Intro Course',
      slug: 'free-intro-course',
      description: 'Free course',
      instructorId: instructor._id,
      categoryId: category._id,
      price: 0,
      isFree: true,
      status: 'published',
    });

    const paidCourse = await Course.create({
      title: 'Paid Pro Course',
      slug: 'paid-pro-course',
      description: 'Paid course',
      instructorId: instructor._id,
      categoryId: category._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'stu.pay@test.com',
      password,
    });

    return {
      student,
      instructor,
      freeCourse,
      paidCourse,
      studentToken: loginRes.body.accessToken as string,
    };
  }

  it('should enroll student directly in free course and prevent duplicate enrollment', async () => {
    const { student, freeCourse, studentToken } = await seedStudentAndCourses();

    const res1 = await request(app)
      .post('/api/v1/orders/checkout-free')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: freeCourse._id.toString() });

    expect(res1.status).toBe(200);
    expect(res1.body.data.isEnrolled).toBe(true);

    const res2 = await request(app)
      .post('/api/v1/orders/checkout-free')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: freeCourse._id.toString() });

    expect(res2.status).toBe(200);
    expect(res2.body.data.alreadyEnrolled).toBe(true);

    const enrollments = await Enrollment.find({ userId: student._id, courseId: freeCourse._id });
    expect(enrollments).toHaveLength(1);
  });

  it('should create VietQR order, process SePay IPN webhook, and guarantee idempotency under concurrent IPNs', async () => {
    const { student, paidCourse, studentToken } = await seedStudentAndCourses();

    // 1. Create VietQR payment order
    const createRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: paidCourse._id.toString(), paymentMethod: 'vietqr' });

    expect(createRes.status).toBe(200);
    expect(createRes.body.data.orderId).toBeDefined();
    expect(createRes.body.data.amount).toBe(500000);

    const orderId = createRes.body.data.orderId as string;
    const shortSuffix = orderId.slice(-8).toUpperCase();

    // 2. Concurrent SePay IPN webhooks for the same order
    const ipnPayload = {
      transferType: 'in',
      transferAmount: 500000,
      content: `MBVCB LMS ${shortSuffix}`,
      referenceCode: `FT_CONCURRENT_${Date.now()}`,
    };

    const ipnResponses = await Promise.all([
      request(app).post('/api/v1/orders/ipn/vietqr').send(ipnPayload),
      request(app).post('/api/v1/orders/ipn/vietqr').send(ipnPayload),
      request(app).post('/api/v1/orders/ipn/vietqr').send(ipnPayload),
    ]);

    ipnResponses.forEach((r) => expect(r.status).toBe(200));

    const updatedOrder = await Order.findById(orderId).lean();
    expect(updatedOrder?.status).toBe('completed');

    // Only ONE enrollment must exist and enrollmentCount must be 1
    const enrollments = await Enrollment.find({ userId: student._id, courseId: paidCourse._id });
    expect(enrollments).toHaveLength(1);
    expect(enrollments[0].price).toBe(500000);

    const updatedCourse = await Course.findById(paidCourse._id).lean();
    expect(updatedCourse?.enrollmentCount).toBe(1);

    // 3. Check order status, vietqr-info, confirm-vietqr (idempotent), and my-orders
    const statusRes = await request(app)
      .get(`/api/v1/orders/status/${orderId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.status).toBe('completed');

    const vqrDetails = await request(app)
      .get(`/api/v1/orders/vietqr-info/${orderId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(vqrDetails.status).toBe(200);
    expect(vqrDetails.body.data.bankDetails).toBeDefined();

    const confirmRes = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ orderId });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.isEnrolled).toBe(true);

    const myOrders = await request(app)
      .get('/api/v1/orders/my-orders')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(myOrders.status).toBe(200);
    expect(myOrders.body.data.length).toBeGreaterThanOrEqual(1);

    // 4. Test invalid IPN signature (VNPay) & non-existent order status (404)
    const invalidVnpIpn = await request(app)
      .post('/api/v1/orders/ipn/vnpay')
      .send({ vnp_TxnRef: orderId, vnp_ResponseCode: '00', vnp_SecureHash: 'tampered' });
    expect(invalidVnpIpn.status).toBe(200);
    expect(invalidVnpIpn.body.success).toBe(false);

    const notFoundOrder = await request(app)
      .get('/api/v1/orders/status/65f1a2b3c4d5e6f7a8b9c0ff')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(notFoundOrder.status).toBe(404);

    // verify-return branches (missing orderId -> 400, non-existent order -> 404)
    const retMissing = await request(app)
      .post('/api/v1/orders/verify-return/vnpay')
      .send({});
    expect(retMissing.status).toBe(400);

    const retNotFound = await request(app)
      .post('/api/v1/orders/verify-return/vnpay')
      .send({ vnp_TxnRef: '65f1a2b3c4d5e6f7a8b9c0ff', vnp_ResponseCode: '24', vnp_SecureHash: 'bad' });
    expect(retNotFound.status).toBe(404);
  });
});
