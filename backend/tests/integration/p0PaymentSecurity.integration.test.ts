/**
 * backend/tests/integration/p0PaymentSecurity.integration.test.ts
 * P0 Security & Payment Integrity tests:
 * - PAY-01: Mock payment disabled in production + Reflected XSS escaped
 * - PAY-02: VietQR auto-approve opt-in only & disabled in production
 * - PAY-03: IPN & Return URL exact amount, currency, signature, and transactionId uniqueness reconciliation
 */
import crypto from 'crypto';
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: P0 Payment Security (PAY-01, PAY-02, PAY-03)', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAutoApprove = process.env.VIETQR_AUTO_APPROVE;
  const originalVnpSecret = process.env.VNPAY_HASH_SECRET;
  const originalMomoSecret = process.env.MOMO_SECRET_KEY;

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    process.env.NODE_ENV = 'test';
    delete process.env.VIETQR_AUTO_APPROVE;
    process.env.VNPAY_HASH_SECRET = 'TESTSECRETKEY1234567890ABCDEF';
    process.env.MOMO_SECRET_KEY = 'TEST_MOMO_SECRET_KEY';
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalAutoApprove === undefined) {
      delete process.env.VIETQR_AUTO_APPROVE;
    } else {
      process.env.VIETQR_AUTO_APPROVE = originalAutoApprove;
    }
    process.env.VNPAY_HASH_SECRET = originalVnpSecret;
    process.env.MOMO_SECRET_KEY = originalMomoSecret;
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function seedCourseAndUsers(price = 2000000) {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const instructor = await User.create({
      email: 'inst.p0@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Inst', lastName: 'P0' },
    });

    const student = await User.create({
      email: 'stu.p0@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Stu', lastName: 'P0' },
    });

    const category = await Category.create({
      name: 'Security',
      slug: 'security-p0',
      isActive: true,
    });

    const course = await Course.create({
      title: 'Production Security Masterclass',
      slug: 'production-security-masterclass',
      description: 'Paid course 2M',
      instructorId: instructor._id,
      categoryId: category._id,
      price,
      isFree: false,
      status: 'published',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'stu.p0@test.com',
      password,
    });

    return {
      instructor,
      student,
      course,
      studentToken: loginRes.body.accessToken as string,
    };
  }

  function signVnpayParams(params: Record<string, string>, secret: string): string {
    const signData = Object.keys(params)
      .sort()
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
      .join('&');
    return crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf-8')).digest('hex');
  }

  it('[PAY-01] should escape XSS in /mock/pay and block /mock/callback when NODE_ENV=production', async () => {
    const { student, course, studentToken } = await seedCourseAndUsers(2000000);

    // XSS payload in /mock/pay
    const xssRes = await request(app).get(
      '/api/v1/payments/mock/pay?orderId=<script>alert(1)</script>&amount="><img src=x onerror=alert(1)>'
    );
    expect(xssRes.status).toBe(200);
    expect(xssRes.text).not.toContain('<script>alert(1)</script>');
    expect(xssRes.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    // Create pending order
    const createRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });
    const orderId = createRes.body.data.orderId as string;

    // Simulate production runtime guard
    process.env.NODE_ENV = 'production';
    const prodMockCallback = await request(app).get(
      `/api/v1/payments/mock/callback?orderId=${orderId}&status=success`
    );
    expect(prodMockCallback.status).toBe(404);

    const orderAfterProd = await Order.findById(orderId).lean();
    expect(orderAfterProd?.status).toBe('pending');
    expect(await Enrollment.countDocuments({ userId: student._id, courseId: course._id })).toBe(0);

    // In test mode, mock callback works
    process.env.NODE_ENV = 'test';
    const testMockCallback = await request(app).get(
      `/api/v1/payments/mock/callback?orderId=${orderId}&status=success`
    );
    expect(testMockCallback.status).toBe(200);
    expect((await Order.findById(orderId).lean())?.status).toBe('completed');
  });

  it('[PAY-02] should keep VietQR auto-approve disabled by default and in production', async () => {
    const { student, course, studentToken } = await seedCourseAndUsers(2000000);

    const createRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });
    const orderId = createRes.body.data.orderId as string;

    // 1. Unset VIETQR_AUTO_APPROVE -> must NOT approve
    delete process.env.VIETQR_AUTO_APPROVE;
    const defaultConfirm = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ orderId });
    expect(defaultConfirm.status).toBe(200);
    expect(defaultConfirm.body.data.isEnrolled).toBe(false);
    expect((await Order.findById(orderId).lean())?.status).toBe('pending');

    // 2. Production with VIETQR_AUTO_APPROVE=true -> still must NOT approve
    process.env.NODE_ENV = 'production';
    process.env.VIETQR_AUTO_APPROVE = 'true';
    const prodConfirm = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ orderId });
    expect(prodConfirm.status).toBe(200);
    expect(prodConfirm.body.data.isEnrolled).toBe(false);
    expect((await Order.findById(orderId).lean())?.status).toBe('pending');
    expect(await Enrollment.countDocuments({ userId: student._id, courseId: course._id })).toBe(0);

    // 3. Test/Dev opt-in -> works as designed
    process.env.NODE_ENV = 'test';
    process.env.VIETQR_AUTO_APPROVE = 'true';
    const devConfirm = await request(app)
      .post('/api/v1/orders/confirm-vietqr')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ orderId });
    expect(devConfirm.status).toBe(200);
    expect(devConfirm.body.data.isEnrolled).toBe(true);
    expect((await Order.findById(orderId).lean())?.status).toBe('completed');
  });

  it('[PAY-03] should reject underpaid, overpaid, wrong-currency, duplicate-txn IPNs and forged browser returns', async () => {
    const { instructor, student, course, studentToken } = await seedCourseAndUsers(2000000);

    const createRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: course._id.toString(), paymentMethod: 'vietqr' });
    const orderId = createRes.body.data.orderId as string;
    const shortSuffix = orderId.slice(-8).toUpperCase();

    // 1. Underpayment: 2,000,000 course paid with 1,000 VND -> MUST reject
    const underpayIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 1000,
        content: `LMS ${shortSuffix}`,
        referenceCode: 'FT_UNDERPAY_1000',
      });
    expect(underpayIpn.status).toBe(200);
    expect(underpayIpn.body.success).toBe(false);
    expect((await Order.findById(orderId).lean())?.status).toBe('pending');
    expect(await Enrollment.countDocuments({ userId: student._id, courseId: course._id })).toBe(0);
    const analyticsAfterUnderpay = await PayoutService.getInstructorRevenueAnalytics(instructor._id.toString());
    expect(analyticsAfterUnderpay.totalGrossSales).toBe(0);

    // 2. Overpayment: 2,500,000 VND -> MUST reject (no overpayment policy)
    const overpayIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 2500000,
        content: `LMS ${shortSuffix}`,
        referenceCode: 'FT_OVERPAY_2500000',
      });
    expect(overpayIpn.status).toBe(200);
    expect(overpayIpn.body.success).toBe(false);
    expect((await Order.findById(orderId).lean())?.status).toBe('pending');

    // 3. Forged MoMo browser return -> MUST NOT complete order
    const forgedMomoReturn = await request(app)
      .post('/api/v1/orders/verify-return/momo')
      .send({ orderId, resultCode: '0', transId: 'FAKE_MOMO_TXN', amount: 2000000 });
    expect(forgedMomoReturn.status).toBe(200);
    expect(forgedMomoReturn.body.data.success).toBe(false);
    expect((await Order.findById(orderId).lean())?.status).toBe('pending');

    // 4. VNPay IPN with wrong currency -> MUST reject
    const vnpWrongCurrParams: Record<string, string> = {
      vnp_TxnRef: orderId,
      vnp_Amount: String(2000000 * 100),
      vnp_CurrCode: 'USD',
      vnp_ResponseCode: '00',
      vnp_TransactionNo: 'VNP_USD_1',
    };
    const vnpWrongCurrHash = signVnpayParams(vnpWrongCurrParams, process.env.VNPAY_HASH_SECRET!);
    const vnpWrongCurrRes = await request(app)
      .post('/api/v1/orders/ipn/vnpay')
      .send({ ...vnpWrongCurrParams, vnp_SecureHash: vnpWrongCurrHash });
    expect(vnpWrongCurrRes.status).toBe(200);
    expect(vnpWrongCurrRes.body.success).toBe(false);

    // 5. Exact amount IPN succeeds once
    const exactTxn = `FT_EXACT_${Date.now()}`;
    const exactIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 2000000,
        content: `LMS ${shortSuffix}`,
        referenceCode: exactTxn,
      });
    expect(exactIpn.status).toBe(200);
    expect(exactIpn.body.success).toBe(true);
    expect((await Order.findById(orderId).lean())?.status).toBe('completed');
    expect(await Enrollment.countDocuments({ userId: student._id, courseId: course._id })).toBe(1);

    // 6. Reusing the same transactionId for a second order -> MUST reject
    const secondCourse = await Course.create({
      title: 'Second Security Course',
      slug: 'second-security-course',
      description: '2M course',
      instructorId: instructor._id,
      categoryId: course.categoryId,
      price: 2000000,
      isFree: false,
      status: 'published',
    });
    const secondOrderRes = await request(app)
      .post('/api/v1/orders/create-payment')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: secondCourse._id.toString(), paymentMethod: 'vietqr' });
    const secondOrderId = secondOrderRes.body.data.orderId as string;

    const reuseTxnIpn = await request(app)
      .post('/api/v1/orders/ipn/vietqr')
      .send({
        transferType: 'in',
        transferAmount: 2000000,
        content: `LMS ${secondOrderId.slice(-8).toUpperCase()}`,
        referenceCode: exactTxn,
      });
    expect(reuseTxnIpn.status).toBe(200);
    expect(reuseTxnIpn.body.success).toBe(false);
    expect((await Order.findById(secondOrderId).lean())?.status).toBe('pending');
  });
});
