/**
 * backend/src/scripts/test_vnpay_payment_flow.ts
 *
 * Kiểm thử Toàn diện Cổng Thanh toán VNPAY (VNPay v2.1.0 Gateway Flow):
 * 1. Ghi danh khóa học Miễn phí (0 đ).
 * 2. Khởi tạo thanh toán VNPAY cho khóa học có phí (299.000 đ) -> Tạo PayUrl có HMAC-SHA512 chuẩn.
 * 3. Chặn Webhook IPN giả mạo (chữ ký sai).
 * 4. Xử lý Webhook IPN chuẩn thành công từ VNPAY -> Hoàn tất Order & kích hoạt Enrollment.
 * 5. Kiểm tra Idempotent khi nhận IPN nhiều lần.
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

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lms';
const VNPAY_HASH_SECRET = process.env.VNPAY_HASH_SECRET || 'XNBCJFAKAZQSGTARRLQCHVZWCIOXNGAF';

function sortObject(obj: Record<string, any>): Record<string, string> {
  const sorted: Record<string, string> = {};
  const keys = Object.keys(obj).sort();
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      sorted[key] = String(obj[key]);
    }
  }
  return sorted;
}

function generateVnpaySignature(params: Record<string, any>, secretKey: string): string {
  const sorted = sortObject(params);
  const signDataArray: string[] = [];
  for (const [key, value] of Object.entries(sorted)) {
    signDataArray.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  const signData = signDataArray.join('&');
  return crypto.createHmac('sha512', secretKey).update(Buffer.from(signData, 'utf-8')).digest('hex');
}

async function runVnpayTestFlow() {
  console.log('\n💳 === BẮT ĐẦU KIỂM THỬ TOÀN DIỆN CỔNG THANH TOÁN VNPAY ===\n');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Đã kết nối MongoDB thành công.');

    const timestamp = Date.now();
    const passwordHash = await bcrypt.hash('TestPass123!', 10);

    const instructor = await User.create({
      email: `vnpay_inst_${timestamp}@test.com`,
      passwordHash,
      role: 'instructor',
      status: 'active',
      profile: { firstName: 'Giảng viên', lastName: 'VNPAY' },
    });

    const student = await User.create({
      email: `vnpay_stud_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      profile: { firstName: 'Học viên', lastName: 'VNPAY' },
    });

    const categoryId = new mongoose.Types.ObjectId();

    const freeCourse = await Course.create({
      title: `Khóa học Miễn phí ${timestamp}`,
      slug: `free-course-vnpay-${timestamp}`,
      description: 'Khóa học 0 đ test VNPAY flow',
      instructorId: instructor._id,
      categoryId,
      price: 0,
      isFree: true,
      status: 'published',
      category: 'web-dev',
      level: 'beginner',
      duration: 60,
    });

    const paidCourse = await Course.create({
      title: `Khóa học Chuyên sâu ${timestamp}`,
      slug: `paid-course-vnpay-${timestamp}`,
      description: 'Khóa học 299.000 đ thanh toán qua VNPAY',
      instructorId: instructor._id,
      categoryId,
      price: 299000,
      isFree: false,
      status: 'published',
      category: 'mobile-dev',
      level: 'intermediate',
      duration: 180,
    });

    // ── TEST 1: GHI DANH KHÓA HỌC MIỄN PHÍ (0 đ) ─────────────────
    console.log('\n📌 Test 1: Ghi danh khóa học Miễn phí (0 đ)');
    const freeResult = await OrderService.createPayment(student.id, freeCourse.id);
    console.log(`   -> Kết quả: "${freeResult.message}"`);

    const freeEnrollment = await Enrollment.findOne({ userId: student._id, courseId: freeCourse._id });
    if (freeResult.isEnrolled && freeEnrollment) {
      console.log('   ✅ PASS Test 1: Ghi danh khóa học miễn phí thành công tức thì.');
    } else {
      throw new Error('Test 1 FAILED: Không thể ghi danh khóa học miễn phí!');
    }

    // ── TEST 2: KHỞI TẠO THANH TOÁN VNPAY CHO KHÓA HỌC CÓ PHÍ ───────
    console.log('\n📌 Test 2: Khởi tạo giao dịch VNPAY cho khóa học có phí (299.000 đ)');
    const vnpayPayment = (await OrderService.createPayment(student.id, paidCourse.id, 'vnpay')) as any;
    console.log(`   -> Tạo đơn hàng #${vnpayPayment.orderId} thành công.`);
    console.log(`   -> Số tiền: ${vnpayPayment.amount} đ`);
    console.log(`   -> VNPAY PayUrl: ${vnpayPayment.payUrl?.slice(0, 60)}...`);

    const pendingOrder = await Order.findById(vnpayPayment.orderId);
    if (
      vnpayPayment.success &&
      vnpayPayment.payUrl?.includes('sandbox.vnpayment.vn') &&
      vnpayPayment.payUrl?.includes('vnp_SecureHash=') &&
      pendingOrder?.status === 'pending'
    ) {
      console.log('   ✅ PASS Test 2: Khởi tạo URL VNPAY v2.1.0 và ký HMAC-SHA512 thành công.');
    } else {
      throw new Error('Test 2 FAILED: Không tạo được URL thanh toán VNPAY hợp lệ!');
    }

    // ── TEST 3: WEBHOOK IPN VỚI CHỮ KÝ SAI (PHẢI BỊ TỪ CHỐI) ───────
    console.log('\n📌 Test 3: Gửi Webhook IPN VNPAY giả mạo với chữ ký sai');
    const fakeIpnResult = await OrderService.handleIpn('vnpay', {
      vnp_TmnCode: 'CGXZPL01',
      vnp_Amount: '29900000',
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'VNP12345678',
      vnp_CardType: 'ATM',
      vnp_OrderInfo: 'Thanh toan khoa hoc',
      vnp_PayDate: '20260817160000',
      vnp_ResponseCode: '00',
      vnp_TransactionNo: '14567890',
      vnp_TransactionStatus: '00',
      vnp_TxnRef: pendingOrder!.id,
      vnp_SecureHash: 'invalid_fake_hash_sha512',
    });

    if (fakeIpnResult.success === false) {
      console.log('   ✅ PASS Test 3: Hệ thống phát hiện và chặn thành công chữ ký IPN VNPAY giả mạo.');
    } else {
      throw new Error('Test 3 FAILED: Chấp nhận IPN có chữ ký sai!');
    }

    // ── TEST 4: WEBHOOK IPN VỚI CHỮ KÝ HMAC-SHA512 CHUẨN TỪ VNPAY ───
    console.log('\n📌 Test 4: Gửi Webhook IPN VNPAY chuẩn với chữ ký HMAC-SHA512 hợp lệ');
    const vnpParams: Record<string, any> = {
      vnp_Amount: '29900000',
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'VNP14889922',
      vnp_CardType: 'ATM',
      vnp_OrderInfo: 'Thanh toan don hang LMS',
      vnp_PayDate: '20260817160000',
      vnp_ResponseCode: '00',
      vnp_TmnCode: 'CGXZPL01',
      vnp_TransactionNo: '14889922',
      vnp_TransactionStatus: '00',
      vnp_TxnRef: pendingOrder!.id,
    };

    const validHash = generateVnpaySignature(vnpParams, VNPAY_HASH_SECRET);

    const validIpnResult = await OrderService.handleIpn('vnpay', {
      ...vnpParams,
      vnp_SecureHash: validHash,
    });

    const completedOrder = await Order.findById(pendingOrder!._id);
    const paidEnrollment = await Enrollment.findOne({ userId: student._id, courseId: paidCourse._id });

    if (
      validIpnResult.success === true &&
      completedOrder?.status === 'completed' &&
      completedOrder?.transactionId === '14889922' &&
      paidEnrollment &&
      paidEnrollment.status === 'active'
    ) {
      console.log('   ✅ PASS Test 4: Xử lý IPN VNPAY thành công -> Order completed & Enrollment kích hoạt.');
    } else {
      throw new Error('Test 4 FAILED: Không hoàn tất đơn hàng sau khi nhận IPN VNPAY hợp lệ!');
    }

    // ── TEST 5: IDEMPOTENT KHI NHẬN IPN NHIỀU LẦN ─────────────────
    console.log('\n📌 Test 5: Kiểm tra tính Idempotent khi VNPAY gửi lại IPN lần 2');
    await OrderService.handleIpn('vnpay', {
      ...vnpParams,
      vnp_SecureHash: validHash,
    });

    const allEnrollments = await Enrollment.find({ userId: student._id, courseId: paidCourse._id });
    if (allEnrollments.length === 1) {
      console.log('   ✅ PASS Test 5: Không sinh trùng lặp bản ghi Enrollment (Idempotent 100%).');
    } else {
      throw new Error(`Test 5 FAILED: Bị tạo trùng ${allEnrollments.length} enrollments!`);
    }

    // ── TEST 6: XÁC THỰC RETURN URL KHI USER QUAY LẠI TỪ VNPAY ──────
    console.log('\n📌 Test 6: Kiểm tra xác thực Return Callback khi học viên redirect về');
    const returnVerification = await OrderService.verifyReturn('vnpay', {
      ...vnpParams,
      vnp_SecureHash: validHash,
    });

    if (returnVerification.success && returnVerification.order?.status === 'completed') {
      console.log('   ✅ PASS Test 6: Xác thực Return Callback VNPAY thành công.');
    } else {
      throw new Error('Test 6 FAILED: Lỗi xác thực Return Callback!');
    }

    // Dọn dẹp
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.deleteMany({ _id: { $in: [instructor._id, student._id] } });
    await Course.deleteMany({ _id: { $in: [freeCourse._id, paidCourse._id] } });
    await Order.deleteMany({ _id: { $in: [freeResult.order?._id, pendingOrder!._id] } });
    await Enrollment.deleteMany({ userId: student._id });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 6/6 BÀI KIỂM THỬ VNPAY PAYMENT FLOW ĐỀU PASS 100%!\n');
  } catch (error) {
    console.error('\n❌ Lỗi kiểm thử VNPAY flow:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runVnpayTestFlow();
