/**
 * backend/src/scripts/test_payment_strategy_pattern.ts
 *
 * Kiểm thử tự động tính linh hoạt của Payment Strategy & Factory Pattern:
 * 1. Thanh toán qua FreeGateway (Khóa học 0 đ).
 * 2. Thanh toán qua MomoGateway (MoMo Sandbox v2).
 * 3. Đăng ký Cổng thanh toán MỚI động tại runtime (MockZaloPayGateway) -> Xác thực khả năng mở rộng không sửa code.
 * 4. Xử lý IPN qua Factory & Strategy.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

import { User } from '../modules/users/user.model';
import { Course } from '../modules/courses/course.model';
import { Order } from '../modules/orders/order.model';
import { Enrollment } from '../modules/enrollments/enrollment.model';
import { OrderService } from '../modules/orders/order.service';
import { PaymentFactory } from '../services/payment/payment.factory';
import {
  IPaymentGateway,
  PaymentRequest,
  PaymentResult,
  IpnVerificationResult,
  ReturnVerificationResult,
} from '../services/payment/payment.interface';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lms';

// ── ĐỊNH NGHĨA MỘT CỔNG THANH TOÁN MỚI ĐỂ TEST KHẢ NĂNG MỞ RỘNG ─────
class MockZaloPayGateway implements IPaymentGateway {
  readonly name = 'zalopay';

  async createPayment(params: PaymentRequest): Promise<PaymentResult> {
    return {
      success: true,
      orderId: params.orderId,
      amount: params.amount,
      payUrl: `https://qcgateway.zalopay.vn/pay?apptransid=${params.orderId}`,
      qrCodeUrl: `https://qcgateway.zalopay.vn/qr/${params.orderId}`,
      resultCode: 1,
      message: 'Khởi tạo đơn hàng ZaloPay thành công',
      isDirectComplete: false,
    };
  }

  async verifyIpn(body: any): Promise<IpnVerificationResult> {
    const isSuccess = body?.return_code === 1;
    return {
      isValid: true,
      isSuccess,
      orderId: body?.app_trans_id,
      transactionId: body?.zp_trans_id || `zp_${Date.now()}`,
      amount: Number(body?.amount) || 0,
      message: isSuccess ? 'Thanh toán ZaloPay thành công' : 'Thất bại',
      raw: body,
    };
  }

  async verifyReturn(query: any): Promise<ReturnVerificationResult> {
    return {
      isSuccess: query?.status === '1',
      orderId: query?.apptransid,
      transactionId: query?.zptransid,
      amount: Number(query?.amount),
      message: 'ZaloPay return verification',
    };
  }
}

async function runPaymentStrategyTest() {
  console.log('\n🏛️ === BẮT ĐẦU KIỂM THỬ PAYMENT STRATEGY & FACTORY PATTERN ===\n');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Đã kết nối MongoDB thành công.');

    const timestamp = Date.now();
    const passwordHash = await bcrypt.hash('TestPass123!', 10);

    const instructor = await User.create({
      email: `strat_inst_${timestamp}@test.com`,
      passwordHash,
      role: 'instructor',
      status: 'active',
      profile: { firstName: 'Giảng viên', lastName: 'Strategy' },
    });

    const student = await User.create({
      email: `strat_stud_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      profile: { firstName: 'Học viên', lastName: 'Pattern' },
    });

    const categoryId = new mongoose.Types.ObjectId();

    const freeCourse = await Course.create({
      title: `Khóa học Free Strategy ${timestamp}`,
      slug: `free-strategy-${timestamp}`,
      description: 'Test Strategy Free',
      instructorId: instructor._id,
      categoryId,
      price: 0,
      isFree: true,
      status: 'published',
      category: 'programming',
      level: 'beginner',
      duration: 30,
    });

    const paidCourse = await Course.create({
      title: `Khóa học Paid Strategy ${timestamp}`,
      slug: `paid-strategy-${timestamp}`,
      description: 'Test Strategy Paid',
      instructorId: instructor._id,
      categoryId,
      price: 199000,
      isFree: false,
      status: 'published',
      category: 'programming',
      level: 'intermediate',
      duration: 90,
    });

    // ── TEST 1: THANH TOÁN QUA FREE GATEWAY ─────────────────────────
    console.log('\n📌 Test 1: Khởi tạo thanh toán khóa học 0 đ (FreeGateway)');
    const freeRes = await OrderService.createPayment(student.id, freeCourse.id, 'free');
    console.log(`   -> Gateway sử dụng: [ ${freeRes.paymentMethod} ]`);
    console.log(`   -> Kết quả: "${freeRes.message}"`);

    const freeEnrollment = await Enrollment.findOne({ userId: student._id, courseId: freeCourse._id });
    if (freeRes.isEnrolled && freeEnrollment && freeRes.paymentMethod === 'free') {
      console.log('   ✅ PASS Test 1: FreeGateway xử lý hoàn tất đơn hàng và ghi danh tức thì.');
    } else {
      throw new Error('Test 1 FAILED: FreeGateway không hoạt động đúng!');
    }

    // ── TEST 2: THANH TOÁN QUA MOMO GATEWAY ─────────────────────────
    console.log('\n📌 Test 2: Khởi tạo thanh toán qua MomoGateway (Ví MoMo)');
    const momoRes = (await OrderService.createPayment(student.id, paidCourse.id, 'momo')) as any;
    console.log(`   -> Gateway sử dụng: [ ${momoRes.paymentMethod} ]`);
    console.log(`   -> MoMo PayUrl: ${momoRes.payUrl?.slice(0, 50)}...`);

    if (momoRes.success && momoRes.payUrl && momoRes.paymentMethod === 'momo') {
      console.log('   ✅ PASS Test 2: MomoGateway kết nối API và sinh PayUrl thành công.');
    } else {
      throw new Error('Test 2 FAILED: MomoGateway không trả về PayUrl!');
    }

    // ── TEST 3: ĐĂNG KÝ VÀ SỬ DỤNG CỔNG MỚI ĐỘNG (ZALOPAY) ─────────
    console.log('\n📌 Test 3: Đăng ký Cổng ZaloPay mới vào Factory mà KHÔNG cần sửa OrderService');
    PaymentFactory.registerGateway('zalopay', new MockZaloPayGateway());
    console.log(`   -> Các cổng hiện có trong Factory: [ ${PaymentFactory.getAvailableGateways().join(', ')} ]`);

    const zalopayRes = (await OrderService.createPayment(student.id, paidCourse.id, 'zalopay')) as any;
    console.log(`   -> Gateway sử dụng: [ ${zalopayRes.paymentMethod} ]`);
    console.log(`   -> ZaloPay PayUrl: ${zalopayRes.payUrl}`);

    if (zalopayRes.paymentMethod === 'zalopay' && zalopayRes.payUrl?.includes('zalopay.vn')) {
      console.log('   ✅ PASS Test 3: Đăng ký và gọi Cổng mới thành công 100% (Open-Closed Principle).');
    } else {
      throw new Error('Test 3 FAILED: Không gọi được Gateway mới vừa đăng ký!');
    }

    // ── TEST 4: XỬ LÝ IPN CHO CỔNG MỚI (ZALOPAY IPN) ───────────────
    console.log('\n📌 Test 4: Xử lý Webhook IPN cho cổng ZaloPay qua Factory');
    const zalopayIpn = await OrderService.handleIpn('zalopay', {
      app_trans_id: zalopayRes.orderId,
      zp_trans_id: 'ZP_2026_999888',
      amount: 199000,
      return_code: 1,
    });

    const zalopayOrder = await Order.findById(zalopayRes.orderId);
    const zalopayEnrollment = await Enrollment.findOne({ userId: student._id, courseId: paidCourse._id });

    if (
      zalopayIpn.success &&
      zalopayOrder?.status === 'completed' &&
      zalopayEnrollment &&
      zalopayEnrollment.status === 'active'
    ) {
      console.log('   ✅ PASS Test 4: Dynamic IPN xử lý hoàn tất đơn hàng và ghi danh cho cổng mới.');
    } else {
      throw new Error('Test 4 FAILED: Lỗi xử lý IPN cho gateway mới!');
    }

    // Dọn dẹp
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.deleteMany({ _id: { $in: [instructor._id, student._id] } });
    await Course.deleteMany({ _id: { $in: [freeCourse._id, paidCourse._id] } });
    await Order.deleteMany({ _id: { $in: [freeRes.order?._id, momoRes.orderId, zalopayRes.orderId] } });
    await Enrollment.deleteMany({ userId: student._id });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 4/4 BÀI KIỂM THỬ PAYMENT STRATEGY PATTERN ĐỀU PASS 100%!\n');
  } catch (error) {
    console.error('\n❌ Lỗi kiểm thử Strategy Pattern:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runPaymentStrategyTest();
