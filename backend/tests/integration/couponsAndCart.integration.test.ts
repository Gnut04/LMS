/**
 * backend/tests/integration/couponsAndCart.integration.test.ts
 * Integration tests on isolated lms_test for:
 * 1. Instructor Coupons CRUD, ownership, free-course guard, 0đ maxUses <= 50 cap, validation, soft-delete
 * 2. Concurrency race condition (maxUses=1), reservation/release lifecycle (expiry, IPN failed, VietQR reuse)
 * 3. 95% / 5% revenue split on discounted Enrollment.price + 100% coupon (0đ FreeGateway) + [AUD-P0-01] preserved
 * 4. Multi-course Shopping Cart, batch checkout (2 instructors & 1 coupon across 2 courses), and multi-instructor Admin Refund
 */
import crypto from 'crypto';
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Coupon } from '../../src/modules/coupons/coupon.model';
import { Cart } from '../../src/modules/cart/cart.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { OrderService } from '../../src/modules/orders/order.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { AdminService } from '../../src/modules/admin/admin.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Instructor Coupons & Shopping Cart', () => {
  const originalVnpSecret = process.env.VNPAY_HASH_SECRET;
  const originalSepayKey = process.env.SEPAY_API_KEY;
  const originalMomoSecret = process.env.MOMO_SECRET_KEY;

  const futureDateIso = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    process.env.VNPAY_HASH_SECRET = 'TEST_VNPAY_SECRET_COUPON_CART_12345';
    process.env.SEPAY_API_KEY = 'TEST_SEPAY_KEY_COUPON_CART';
    process.env.MOMO_SECRET_KEY = 'TEST_MOMO_SECRET_COUPON_CART';
  });

  afterEach(() => {
    process.env.VNPAY_HASH_SECRET = originalVnpSecret;
    process.env.SEPAY_API_KEY = originalSepayKey;
    process.env.MOMO_SECRET_KEY = originalMomoSecret;
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function loginAs(email: string, password = 'Password123!') {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.accessToken as string;
  }

  function signVnpayParams(params: Record<string, string>, secret: string): string {
    const signData = Object.keys(params)
      .sort()
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
      .join('&');
    return crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf-8')).digest('hex');
  }

  async function seedBaseData() {
    const passwordHash = await hashPassword('Password123!');

    const [instructorA, instructorB, student1, student2, admin] = await Promise.all([
      User.create({
        email: 'inst.a@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'GiangVien', lastName: 'A' },
      }),
      User.create({
        email: 'inst.b@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'GiangVien', lastName: 'B' },
      }),
      User.create({
        email: 'stu1@test.com',
        passwordHash,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'HocVien', lastName: 'Mot' },
      }),
      User.create({
        email: 'stu2@test.com',
        passwordHash,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'HocVien', lastName: 'Hai' },
      }),
      User.create({
        email: 'admin.cc@test.com',
        passwordHash,
        role: 'admin',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Admin', lastName: 'Test' },
      }),
    ]);

    const category = await Category.create({
      name: 'Lập trình Web',
      slug: 'lap-trinh-web-cc',
      isActive: true,
    });

    const [courseA1, courseA2, courseB1, freeCourseA] = await Promise.all([
      Course.create({
        title: 'Node.js Masterclass',
        slug: 'nodejs-masterclass-cc',
        description: 'Khóa học Node.js chuyên sâu',
        instructorId: instructorA._id,
        categoryId: category._id,
        price: 1000000,
        isFree: false,
        status: 'published',
      }),
      Course.create({
        title: 'TypeScript Production',
        slug: 'typescript-production-cc',
        description: 'Khóa học TypeScript nâng cao',
        instructorId: instructorA._id,
        categoryId: category._id,
        price: 500000,
        isFree: false,
        status: 'published',
      }),
      Course.create({
        title: 'React Architecture',
        slug: 'react-architecture-cc',
        description: 'Khóa học React thực chiến',
        instructorId: instructorB._id,
        categoryId: category._id,
        price: 800000,
        isFree: false,
        status: 'published',
      }),
      Course.create({
        title: 'Git Miễn Phí',
        slug: 'git-mien-phi-cc',
        description: 'Khóa học Git cơ bản miễn phí',
        instructorId: instructorA._id,
        categoryId: category._id,
        price: 0,
        isFree: true,
        status: 'published',
      }),
    ]);

    const [instAToken, instBToken, stu1Token, stu2Token, adminToken] = await Promise.all([
      loginAs('inst.a@test.com'),
      loginAs('inst.b@test.com'),
      loginAs('stu1@test.com'),
      loginAs('stu2@test.com'),
      loginAs('admin.cc@test.com'),
    ]);

    return {
      instructorA,
      instructorB,
      student1,
      student2,
      admin,
      courseA1,
      courseA2,
      courseB1,
      freeCourseA,
      instAToken,
      instBToken,
      stu1Token,
      stu2Token,
      adminToken,
    };
  }

  describe('1. Instructor Coupons CRUD & Validation Rules', () => {
    it('supports CRUD, blocks other instructor course (403), blocks free course (400), enforces maxUses <= 50 for 0đ coupons, and soft-disables used coupons on delete', async () => {
      const { instAToken, stu1Token, courseA1, courseB1, freeCourseA } = await seedBaseData();
      const expiresAt = futureDateIso();

      // 1. Block creating coupon for another instructor's course (403)
      const foreignRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'STEAL20',
          courseIds: [courseB1._id.toString()],
          discountType: 'percentage',
          discountValue: 20,
          maxUses: 10,
          expiresAt,
        });
      expect(foreignRes.status).toBe(403);

      // 2. Block creating coupon for free course (400)
      const freeRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'FREECOURSE20',
          courseIds: [freeCourseA._id.toString()],
          discountType: 'percentage',
          discountValue: 20,
          maxUses: 10,
          expiresAt,
        });
      expect(freeRes.status).toBe(400);

      // 3. Block 100% coupon or fixed >= price with maxUses > 50 (400)
      const overCap100Res = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'FREE100OVER',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 100,
          maxUses: 51,
          expiresAt,
        });
      expect(overCap100Res.status).toBe(400);

      const overCapFixedZeroRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'FIXED1M60',
          courseIds: [courseA1._id.toString()],
          discountType: 'fixed',
          discountValue: 1000000,
          maxUses: 60,
          expiresAt,
        });
      expect(overCapFixedZeroRes.status).toBe(400);

      // 4. Create valid 20% coupon
      const createRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'save20',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 20,
          minOrderAmount: 500000,
          maxUses: 100,
          expiresAt,
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.code).toBe('SAVE20');
      const couponId = createRes.body.data._id as string;

      const listRes = await request(app)
        .get('/api/v1/coupons/my-coupons')
        .set('Authorization', `Bearer ${instAToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.coupons).toHaveLength(1);

      // 5. Block instructor self-use when validating (403)
      const selfValidateRes = await request(app)
        .post('/api/v1/coupons/validate')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({ code: 'SAVE20', courseIds: [courseA1._id.toString()] });
      expect(selfValidateRes.status).toBe(403);

      // 6. Block wrong course (400)
      const wrongCourseRes = await request(app)
        .post('/api/v1/coupons/validate')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ code: 'SAVE20', courseIds: [courseB1._id.toString()] });
      expect(wrongCourseRes.status).toBe(400);

      // 7. Block expired & inactive coupons (400)
      await Coupon.findByIdAndUpdate(couponId, {
        startsAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      });

      const expiredValidate = await request(app)
        .post('/api/v1/coupons/validate')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ code: 'SAVE20', courseIds: [courseA1._id.toString()] });
      expect(expiredValidate.status).toBe(400);

      // Restore expiry & disable coupon
      await request(app)
        .patch(`/api/v1/coupons/${couponId}`)
        .set('Authorization', `Bearer ${instAToken}`)
        .send({ expiresAt, isActive: false });

      const inactiveValidate = await request(app)
        .post('/api/v1/coupons/validate')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ code: 'SAVE20', courseIds: [courseA1._id.toString()] });
      expect(inactiveValidate.status).toBe(400);

      // 8. Soft-disable when deleting a coupon with usedCount > 0
      await Coupon.findByIdAndUpdate(couponId, { isActive: true, usedCount: 1 });
      const softDeleteRes = await request(app)
        .delete(`/api/v1/coupons/${couponId}`)
        .set('Authorization', `Bearer ${instAToken}`);
      expect(softDeleteRes.status).toBe(200);
      expect(softDeleteRes.body.data.softDisabled).toBe(true);
      const stillInDb = await Coupon.findById(couponId);
      expect(stillInDb).not.toBeNull();
      expect(stillInDb?.isActive).toBe(false);

      // 9. Hard-delete when deleting an unused coupon (usedCount === 0)
      const unusedRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'UNUSED10',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 10,
          maxUses: 10,
          expiresAt,
        });
      expect(unusedRes.status).toBe(201);
      const delUnused = await request(app)
        .delete(`/api/v1/coupons/${unusedRes.body.data._id}`)
        .set('Authorization', `Bearer ${instAToken}`);
      expect(delUnused.status).toBe(200);
      expect(delUnused.body.data.softDisabled).toBe(false);
      expect(await Coupon.findById(unusedRes.body.data._id)).toBeNull();
    });
  });

  describe('2. Concurrency Race Condition & Coupon Reserve/Release Lifecycle', () => {
    it('prevents oversubscription when 2 students checkout concurrently with maxUses=1, prevents reuse by same student, and releases on expiry/IPN failed/VietQR reuse', async () => {
      const { instAToken, stu1Token, stu2Token, student1, courseA1 } = await seedBaseData();
      const expiresAt = futureDateIso();

      // Create coupon with maxUses = 1
      const createRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'FLASH1',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 20,
          maxUses: 1,
          expiresAt,
        });
      expect(createRes.status).toBe(201);
      const couponId = createRes.body.data._id as string;

      // Concurrent checkout by student1 and student2
      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/v1/orders/create-payment')
          .set('Authorization', `Bearer ${stu1Token}`)
          .send({
            courseId: courseA1._id.toString(),
            couponCode: 'FLASH1',
            paymentMethod: 'vietqr',
          }),
        request(app)
          .post('/api/v1/orders/create-payment')
          .set('Authorization', `Bearer ${stu2Token}`)
          .send({
            courseId: courseA1._id.toString(),
            couponCode: 'FLASH1',
            paymentMethod: 'vietqr',
          }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const winnerRes = res1.status === 200 ? res1 : res2;
      const winnerToken = res1.status === 200 ? stu1Token : stu2Token;
      const winnerOrderId = winnerRes.body.data.orderId as string;

      let couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedCount).toBe(1);
      expect(couponDoc?.usedBy).toHaveLength(1);

      // Reusing the exact same pending VietQR order MUST NOT double-increment usedCount
      const reuseRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${winnerToken}`)
        .send({
          courseId: courseA1._id.toString(),
          couponCode: 'FLASH1',
          paymentMethod: 'vietqr',
        });
      expect(reuseRes.status).toBe(200);
      expect(reuseRes.body.data.orderId).toBe(winnerOrderId);
      couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedCount).toBe(1);

      // Backdate pending order > 60 minutes (bypass Mongoose timestamps immutability) and run expireStalePendingOrders
      const orderDocToExpire = await Order.findById(winnerOrderId);
      await Order.collection.updateOne(
        { _id: orderDocToExpire!._id },
        { $set: { createdAt: new Date(Date.now() - 65 * 60 * 1000) } }
      );
      const expiredCount = await OrderService.expireStalePendingOrders();
      expect(expiredCount).toBe(1);

      const expiredOrder = await Order.findById(winnerOrderId);
      expect(expiredOrder?.status).toBe('cancelled');
      expect(expiredOrder?.couponsReserved).toBe(false);

      couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedCount).toBe(0);
      expect(couponDoc?.usedBy).toHaveLength(0);

      // Now student1 creates a VNPay order with FLASH1, then VNPay IPN fails → must release coupon
      const vnpOrderRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({
          courseId: courseA1._id.toString(),
          couponCode: 'FLASH1',
          paymentMethod: 'vnpay',
        });
      expect(vnpOrderRes.status).toBe(200);
      const vnpOrderId = vnpOrderRes.body.data.orderId as string;

      couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedCount).toBe(1);

      const failParams: Record<string, string> = {
        vnp_TxnRef: vnpOrderId,
        vnp_Amount: String(800000 * 100),
        vnp_ResponseCode: '24',
        vnp_TransactionStatus: '02',
        vnp_TransactionNo: 'VNPFAIL999',
      };
      const secureHash = signVnpayParams(failParams, process.env.VNPAY_HASH_SECRET!);
      const ipnFailRes = await request(app)
        .post('/api/v1/orders/ipn/vnpay')
        .send({ ...failParams, vnp_SecureHash: secureHash });
      expect(ipnFailRes.status).toBe(200);

      const failedOrder = await Order.findById(vnpOrderId);
      expect(failedOrder?.status).toBe('failed');
      expect(failedOrder?.couponsReserved).toBe(false);

      couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedCount).toBe(0);
      expect(couponDoc?.usedBy).toHaveLength(0);

      // Increase maxUses to 5 and verify same student cannot reuse the same coupon after already using it
      await Coupon.findByIdAndUpdate(couponId, { maxUses: 5 });
      const firstUse = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({
          courseId: courseA1._id.toString(),
          couponCode: 'FLASH1',
          paymentMethod: 'vietqr',
        });
      expect(firstUse.status).toBe(200);

      // Validate same coupon again by student1 → blocked (400)
      const secondValidate = await request(app)
        .post('/api/v1/coupons/validate')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ code: 'FLASH1', courseIds: [courseA1._id.toString()] });
      expect(secondValidate.status).toBe(400);
      expect(String(secondValidate.body.error?.message || '')).toMatch(/đã sử dụng/i);

      // Ensure student1 is indeed in usedBy
      couponDoc = await Coupon.findById(couponId);
      expect(couponDoc?.usedBy.map((id) => id.toString())).toContain(student1._id.toString());
    });
  });

  describe('3. Revenue Split (95% / 5%) & 100% Coupon (0đ FreeGateway)', () => {
    it('computes 95% instructor / 5% platform on discounted finalAmount and handles 100% coupon while preserving [AUD-P0-01]', async () => {
      const { instructorA, student1, student2, instAToken, stu1Token, stu2Token, courseA1 } = await seedBaseData();
      const expiresAt = futureDateIso();

      // [AUD-P0-01] Paid course with paymentMethod='free' WITHOUT coupon MUST still be blocked (400)
      const freeBypassRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({
          courseId: courseA1._id.toString(),
          paymentMethod: 'free',
        });
      expect(freeBypassRes.status).toBe(400);

      // Create 20% off coupon
      const create20 = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'OFF20',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 20,
          maxUses: 20,
          expiresAt,
        });
      expect(create20.status).toBe(201);

      // Student1 buys 1,000,000đ course with OFF20 → 800,000đ via VietQR
      const payRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({
          courseId: courseA1._id.toString(),
          couponCode: 'OFF20',
          paymentMethod: 'vietqr',
        });
      expect(payRes.status).toBe(200);
      expect(payRes.body.data.amount).toBe(800000);
      const orderId = payRes.body.data.orderId as string;

      // Complete via SePay VietQR IPN
      const ipnRes = await request(app)
        .post('/api/v1/orders/ipn/vietqr')
        .set('Authorization', `Apikey ${process.env.SEPAY_API_KEY}`)
        .send({
          orderId,
          transferType: 'in',
          transferAmount: 800000,
          referenceCode: 'SEPAY_OFF20_001',
        });
      expect(ipnRes.status).toBe(200);

      const enrollment1 = await Enrollment.findOne({ userId: student1._id, courseId: courseA1._id });
      expect(enrollment1).not.toBeNull();
      expect(enrollment1?.status).toBe('active');
      expect(enrollment1?.price).toBe(800000);
      expect(enrollment1?.originalPrice).toBe(1000000);
      expect(enrollment1?.discountAmount).toBe(200000);
      expect(enrollment1?.couponCode).toBe('OFF20');

      // Check PayoutService 95% / 5% revenue split: 800,000 * 95% = 760,000, 5% = 40,000
      const analytics = await PayoutService.getInstructorRevenueAnalytics(instructorA._id.toString());
      expect(analytics.totalGrossSales).toBe(800000);
      expect(analytics.totalInstructorEarned).toBe(760000);
      expect(analytics.totalPlatformFee).toBe(40000);

      // Create 100% off coupon (maxUses = 10 <= 50)
      const create100 = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'GIFT100',
          courseIds: [courseA1._id.toString()],
          discountType: 'percentage',
          discountValue: 100,
          maxUses: 10,
          expiresAt,
        });
      expect(create100.status).toBe(201);

      // Student2 checks out with GIFT100 → auto-enrolls via FreeGateway (0đ)
      const freeCouponRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu2Token}`)
        .send({
          courseId: courseA1._id.toString(),
          couponCode: 'GIFT100',
          paymentMethod: 'vietqr',
        });
      expect(freeCouponRes.status).toBe(200);
      expect(freeCouponRes.body.data.isEnrolled).toBe(true);
      expect(freeCouponRes.body.data.paymentMethod).toBe('free');
      expect(freeCouponRes.body.data.amount).toBe(0);

      const enrollment2 = await Enrollment.findOne({ userId: student2._id, courseId: courseA1._id });
      expect(enrollment2).not.toBeNull();
      expect(enrollment2?.status).toBe('active');
      expect(enrollment2?.price).toBe(0);
      expect(enrollment2?.originalPrice).toBe(1000000);
      expect(enrollment2?.discountAmount).toBe(1000000);
      expect(enrollment2?.couponCode).toBe('GIFT100');
    });
  });

  describe('4. Shopping Cart, Batch Checkout & Multi-Instructor Admin Refund', () => {
    it('enforces cart guards, supports multi-instructor batch checkout with 2 coupons, 1 coupon across 2 same-instructor courses (usedCount=1), and full multi-instructor refund', async () => {
      const {
        instructorA,
        instructorB,
        student1,
        student2,
        admin,
        instAToken,
        instBToken,
        stu1Token,
        stu2Token,
        courseA1,
        courseA2,
        courseB1,
        freeCourseA,
      } = await seedBaseData();
      const expiresAt = futureDateIso();

      // Cart guards: block free course (400), own course (403)
      const addFree = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ courseId: freeCourseA._id.toString() });
      expect(addFree.status).toBe(400);

      const addOwn = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({ courseId: courseA1._id.toString() });
      expect(addOwn.status).toBe(403);

      // Student1 adds courseA1 (Instructor A, 1,000,000đ) and courseB1 (Instructor B, 800,000đ) to cart
      const addA1 = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ courseId: courseA1._id.toString() });
      expect(addA1.status).toBe(200);
      expect(addA1.body.data.itemCount).toBe(1);

      const addB1 = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ courseId: courseB1._id.toString() });
      expect(addB1.status).toBe(200);
      expect(addB1.body.data.itemCount).toBe(2);
      expect(addB1.body.data.subtotal).toBe(1800000);

      // Create 2 coupons from 2 different instructors
      const [cARes, cBRes] = await Promise.all([
        request(app)
          .post('/api/v1/coupons')
          .set('Authorization', `Bearer ${instAToken}`)
          .send({
            code: 'INSTA10',
            courseIds: [courseA1._id.toString(), courseA2._id.toString()],
            discountType: 'percentage',
            discountValue: 10,
            maxUses: 20,
            expiresAt,
          }),
        request(app)
          .post('/api/v1/coupons')
          .set('Authorization', `Bearer ${instBToken}`)
          .send({
            code: 'INSTB100K',
            courseIds: [courseB1._id.toString()],
            discountType: 'fixed',
            discountValue: 100000,
            maxUses: 20,
            expiresAt,
          }),
      ]);
      expect(cARes.status).toBe(201);
      expect(cBRes.status).toBe(201);

      // Batch checkout 2 courses from 2 instructors in 1 transaction
      // courseA1: 1,000,000 - 10% = 900,000; courseB1: 800,000 - 100,000 = 700,000; Total = 1,600,000
      const batchRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({
          items: [
            { courseId: courseA1._id.toString(), couponCode: 'INSTA10' },
            { courseId: courseB1._id.toString(), couponCode: 'INSTB100K' },
          ],
          paymentMethod: 'vietqr',
        });
      expect(batchRes.status).toBe(200);
      expect(batchRes.body.data.amount).toBe(1600000);
      const batchOrderId = batchRes.body.data.orderId as string;

      // Complete via VietQR IPN
      const ipnBatch = await request(app)
        .post('/api/v1/orders/ipn/vietqr')
        .set('Authorization', `Apikey ${process.env.SEPAY_API_KEY}`)
        .send({
          orderId: batchOrderId,
          transferType: 'in',
          transferAmount: 1600000,
          referenceCode: 'SEPAY_BATCH_001',
        });
      expect(ipnBatch.status).toBe(200);

      // Both enrollments active with exact finalAmount
      const enrA1 = await Enrollment.findOne({ userId: student1._id, courseId: courseA1._id });
      const enrB1 = await Enrollment.findOne({ userId: student1._id, courseId: courseB1._id });
      expect(enrA1?.status).toBe('active');
      expect(enrA1?.price).toBe(900000);
      expect(enrB1?.status).toBe('active');
      expect(enrB1?.price).toBe(700000);

      // Purchased courses removed from cart automatically
      const cartAfter = await Cart.findOne({ userId: student1._id });
      expect(cartAfter?.items).toHaveLength(0);

      // Already enrolled course blocked from adding back to cart (409)
      const reAddEnrolled = await request(app)
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${stu1Token}`)
        .send({ courseId: courseA1._id.toString() });
      expect(reAddEnrolled.status).toBe(409);

      // PayoutService credits 95% to each instructor accurately
      const analyticsA = await PayoutService.getInstructorRevenueAnalytics(instructorA._id.toString());
      const analyticsB = await PayoutService.getInstructorRevenueAnalytics(instructorB._id.toString());
      expect(analyticsA.totalInstructorEarned).toBe(855000); // 95% of 900,000
      expect(analyticsB.totalInstructorEarned).toBe(665000); // 95% of 700,000

      // Admin refunds the multi-course / multi-instructor order
      const refundResult = await AdminService.refundOrder(
        admin._id.toString(),
        batchOrderId,
        'Học viên yêu cầu hoàn tiền đơn giỏ hàng'
      );
      expect(refundResult.order.status).toBe('refunded');

      // Both enrollments cancelled & both courses' enrollmentCount decremented to 0
      const [enrA1After, enrB1After, cA1After, cB1After] = await Promise.all([
        Enrollment.findById(enrA1!._id),
        Enrollment.findById(enrB1!._id),
        Course.findById(courseA1._id),
        Course.findById(courseB1._id),
      ]);
      expect(enrA1After?.status).toBe('cancelled');
      expect(enrB1After?.status).toBe('cancelled');
      expect(cA1After?.enrollmentCount).toBe(0);
      expect(cB1After?.enrollmentCount).toBe(0);

      // Coupons usedCount NOT released on refund
      const [couponAAfterRefund, couponBAfterRefund] = await Promise.all([
        Coupon.findById(cARes.body.data._id),
        Coupon.findById(cBRes.body.data._id),
      ]);
      expect(couponAAfterRefund?.usedCount).toBe(1);
      expect(couponBAfterRefund?.usedCount).toBe(1);

      // Test 1 coupon applied to 2 courses of the SAME instructor in 1 order → usedCount increments by 1 ONLY
      const fixedBundleRes = await request(app)
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${instAToken}`)
        .send({
          code: 'BUNDLE300K',
          courseIds: [courseA1._id.toString(), courseA2._id.toString()],
          discountType: 'fixed',
          discountValue: 300000,
          maxUses: 10,
          expiresAt,
        });
      expect(fixedBundleRes.status).toBe(201);

      // Student2 buys courseA1 (1,000,000) + courseA2 (500,000) with BUNDLE300K → subtotal 1,500,000, discount 300,000, final 1,200,000
      const sameInstOrderRes = await request(app)
        .post('/api/v1/orders/create-payment')
        .set('Authorization', `Bearer ${stu2Token}`)
        .send({
          items: [
            { courseId: courseA1._id.toString(), couponCode: 'BUNDLE300K' },
            { courseId: courseA2._id.toString(), couponCode: 'BUNDLE300K' },
          ],
          paymentMethod: 'vietqr',
        });
      expect(sameInstOrderRes.status).toBe(200);
      expect(sameInstOrderRes.body.data.amount).toBe(1200000);

      const bundleOrder = await Order.findById(sameInstOrderRes.body.data.orderId);
      expect(bundleOrder?.items).toHaveLength(2);
      const sumItemFinal = (bundleOrder?.items || []).reduce((acc, it) => acc + it.finalAmount, 0);
      const sumItemDiscount = (bundleOrder?.items || []).reduce((acc, it) => acc + it.discountAmount, 0);
      expect(sumItemFinal).toBe(1200000);
      expect(sumItemDiscount).toBe(300000);

      const bundleCoupon = await Coupon.findById(fixedBundleRes.body.data._id);
      expect(bundleCoupon?.usedCount).toBe(1);
      expect(bundleCoupon?.usedBy).toHaveLength(1);
      expect(bundleCoupon?.usedBy[0].toString()).toBe(student2._id.toString());
    });
  });
});
