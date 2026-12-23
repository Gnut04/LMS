/**
 * backend/tests/integration/adminOperations.integration.test.ts
 *
 * Integration tests covering Admin Portal Phase 2 Operations:
 * 1. AuditLogService recording, sensitive-field sanitization, and super_admin-only RBAC on GET /admin/audit-logs.
 * 2. GET /admin/orders filtering, safe Regex search, and summary aggregation.
 * 3. POST /admin/orders/:id/refund atomicity (concurrent 200 + 409), enrollment cancellation, enrollmentCount decrement, and walletOverdrawnWarning.
 * 4. DELETE /admin/reviews/:id rating recalculation (including 0 when empty) & DiscussionService admin delete AuditLog + AppError 404.
 * 5. PATCH /admin/categories/:id/reassign-and-delete course reassignment & source category deletion.
 */
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Payout } from '../../src/modules/payouts/payout.model';
import { Review } from '../../src/modules/reviews/review.model';
import { Discussion } from '../../src/modules/discussions/discussion.model';
import { AuditLog } from '../../src/modules/system/auditLog.model';
import { AuditLogService, AUDIT_ACTIONS } from '../../src/modules/system/auditLog.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Admin Portal Operations (Phase 2)', () => {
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
    role: 'student' | 'instructor' | 'admin' | 'super_admin'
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
      profile: { firstName: role, lastName: 'OpsTest' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('enforces super_admin-only RBAC on GET /admin/audit-logs and sanitizes sensitive keys', async () => {
    const superAdmin = await createAndLoginUser('super.audit@test.com', 'super_admin');
    const regularAdmin = await createAndLoginUser('admin.audit@test.com', 'admin');

    await AuditLogService.record({
      userId: superAdmin.user._id,
      action: AUDIT_ACTIONS.USER_ROLE_CHANGE,
      resource: 'user',
      resourceId: regularAdmin.user._id.toString(),
      changes: {
        role: { before: 'student', after: 'admin' },
        password: 'plain-password',
        passwordHash: 'hashed-value',
        token: 'secret-jwt-token',
        otp: '123456',
        nested: { apiSecret: 'top-secret', safeField: 'ok' },
      },
      ip: '127.0.0.1',
      userAgent: 'JestTestAgent',
    });

    // Regular admin must be rejected with 403
    const forbiddenRes = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${regularAdmin.token}`);
    expect(forbiddenRes.status).toBe(403);

    // Super admin succeeds and sensitive keys are stripped
    const okRes = await request(app)
      .get('/api/v1/admin/audit-logs?action=USER_ROLE_CHANGE&resource=user&status=success')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.logs.length).toBe(1);
    const log = okRes.body.data.logs[0];
    expect(log.action).toBe('USER_ROLE_CHANGE');
    expect(log.changes.password).toBeUndefined();
    expect(log.changes.passwordHash).toBeUndefined();
    expect(log.changes.token).toBeUndefined();
    expect(log.changes.otp).toBeUndefined();
    expect(log.changes.nested.apiSecret).toBeUndefined();
    expect(log.changes.nested.safeField).toBe('ok');
  });

  it('lists and filters orders safely on GET /admin/orders and refunds atomically with walletOverdrawnWarning', async () => {
    const admin = await createAndLoginUser('admin.orders@test.com', 'admin');
    const inst = await createAndLoginUser('inst.orders@test.com', 'instructor');
    const student = await createAndLoginUser('student.orders@test.com', 'student');

    const cat = await Category.create({ name: 'Lập trình Web', slug: 'lap-trinh-web' });
    const course = await Course.create({
      title: 'Khóa học Node.js Thực chiến (v20)',
      slug: 'khoa-hoc-nodejs-thuc-chien',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 500000,
      isFree: false,
      status: 'published',
      enrollmentCount: 1,
    });

    const order = await Order.create({
      userId: student.user._id,
      courseId: course._id,
      amount: 500000,
      status: 'completed',
      paymentMethod: 'vietqr',
      transactionId: 'SEPAY-TX-999',
    });

    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      status: 'active',
      price: 500000,
      paymentId: order._id.toString(),
    });

    // Simulate instructor already paid out 400,000 VND so refunding triggers walletOverdrawnWarning
    await Payout.create({
      instructorId: inst.user._id,
      amount: 400000,
      netAmount: 400000,
      status: 'completed',
      bankInfo: {
        bankName: 'Vietcombank',
        accountNumber: '0123456789',
        accountHolderName: 'INSTRUCTOR TEST',
      },
    });

    // Safe regex search with special characters must not crash
    const searchRes = await request(app)
      .get(
        `/api/v1/admin/orders?q=${encodeURIComponent('Node.js Thực chiến (v20)')}&status=completed&paymentMethod=vietqr`
      )
      .set('Authorization', `Bearer ${admin.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.orders.length).toBe(1);
    expect(searchRes.body.data.summary.totalOrders).toBe(1);
    expect(searchRes.body.data.summary.totalAmount).toBe(500000);

    // Reject too-short refund reason
    const badReasonRes = await request(app)
      .post(`/api/v1/admin/orders/${order._id}/refund`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'ab' });
    expect(badReasonRes.status).toBe(400);

    // Concurrent refund requests -> exactly one 200 and one 409
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/admin/orders/${order._id}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Học viên yêu cầu hoàn tiền trong 7 ngày' }),
      request(app)
        .post(`/api/v1/admin/orders/${order._id}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Học viên yêu cầu hoàn tiền trong 7 ngày' }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const successRes = r1.status === 200 ? r1 : r2;
    expect(successRes.body.walletOverdrawnWarning).toBe(true);

    const updatedOrder = await Order.findById(order._id).lean();
    expect(updatedOrder?.status).toBe('refunded');
    expect(updatedOrder?.refundReason).toBe('Học viên yêu cầu hoàn tiền trong 7 ngày');

    const updatedEnrollment = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(updatedEnrollment?.status).toBe('cancelled');

    const updatedCourse = await Course.findById(course._id).lean();
    expect(updatedCourse?.enrollmentCount).toBe(0);

    const refundLog = await AuditLog.findOne({ action: AUDIT_ACTIONS.ORDER_REFUND }).lean();
    expect(refundLog).not.toBeNull();
    expect(refundLog?.resourceId).toBe(order._id.toString());
  });

  it('moderates reviews (recalculates course rating to 0 when empty) and discussions with AuditLog', async () => {
    const admin = await createAndLoginUser('admin.mod@test.com', 'admin');
    const inst = await createAndLoginUser('inst.mod@test.com', 'instructor');
    const student = await createAndLoginUser('student.mod@test.com', 'student');

    const cat = await Category.create({ name: 'Design', slug: 'design' });
    const course = await Course.create({
      title: 'UI/UX Fundamentals',
      slug: 'ui-ux-fundamentals',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: cat._id,
      price: 0,
      isFree: true,
      status: 'published',
      rating: 5,
      ratingCount: 1,
    });
    const section = await Section.create({ courseId: course._id, title: 'Sec 1', order: 1 });
    const lesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Lesson 1',
      type: 'article',
      order: 1,
      content: { text: 'Hello' },
    });

    const review = await Review.create({
      userId: student.user._id,
      courseId: course._id,
      rating: 5,
      comment: 'Spam comment',
    });

    const delReviewRes = await request(app)
      .delete(`/api/v1/admin/reviews/${review._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delReviewRes.status).toBe(200);
    expect(delReviewRes.body.courseStats).toEqual({ rating: 0, ratingCount: 0 });

    const updatedCourse = await Course.findById(course._id).lean();
    expect(updatedCourse?.rating).toBe(0);
    expect(updatedCourse?.ratingCount).toBe(0);

    const reviewLog = await AuditLog.findOne({ action: AUDIT_ACTIONS.REVIEW_DELETE }).lean();
    expect(reviewLog).not.toBeNull();

    // Discussion moderation + 404 AppError check
    const discussion = await Discussion.create({
      courseId: course._id,
      lessonId: lesson._id,
      userId: student.user._id,
      content: 'Inappropriate discussion',
    });

    const delDiscRes = await request(app)
      .delete(`/api/v1/discussions/${discussion._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delDiscRes.status).toBe(200);

    const discLog = await AuditLog.findOne({ action: AUDIT_ACTIONS.DISCUSSION_DELETE }).lean();
    expect(discLog).not.toBeNull();

    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundDiscRes = await request(app)
      .delete(`/api/v1/discussions/${missingId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(notFoundDiscRes.status).toBe(404);
  });

  it('reassigns courses and deletes source category via PATCH /admin/categories/:id/reassign-and-delete', async () => {
    const admin = await createAndLoginUser('admin.reassign@test.com', 'admin');
    const inst = await createAndLoginUser('inst.reassign@test.com', 'instructor');

    const sourceCat = await Category.create({ name: 'Old Category', slug: 'old-category' });
    const targetCat = await Category.create({ name: 'New Category', slug: 'new-category' });

    const course1 = await Course.create({
      title: 'Course One',
      slug: 'course-one-reassign',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: sourceCat._id,
      price: 0,
      isFree: true,
      status: 'published',
    });
    const course2 = await Course.create({
      title: 'Course Two',
      slug: 'course-two-reassign',
      description: 'Desc',
      instructorId: inst.user._id,
      categoryId: sourceCat._id,
      price: 0,
      isFree: true,
      status: 'draft',
    });

    // Reject same category ID
    const sameRes = await request(app)
      .patch(`/api/v1/admin/categories/${sourceCat._id}/reassign-and-delete`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ targetCategoryId: sourceCat._id.toString() });
    expect(sameRes.status).toBe(400);

    // Valid reassign & delete
    const okRes = await request(app)
      .patch(`/api/v1/admin/categories/${sourceCat._id}/reassign-and-delete`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ targetCategoryId: targetCat._id.toString() });
    expect(okRes.status).toBe(200);
    expect(okRes.body.movedCoursesCount).toBe(2);

    const deletedSource = await Category.findById(sourceCat._id).lean();
    expect(deletedSource).toBeNull();

    const movedCourses = await Course.find({ _id: { $in: [course1._id, course2._id] } }).lean();
    expect(movedCourses.every((c) => c.categoryId.toString() === targetCat._id.toString())).toBe(true);

    const reassignLog = await AuditLog.findOne({ action: AUDIT_ACTIONS.CATEGORY_REASSIGN_DELETE }).lean();
    expect(reassignLog).not.toBeNull();
  });
});
