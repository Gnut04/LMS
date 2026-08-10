/**
 * backend/src/scripts/test_momo_payment_flow.ts
 *
 * Kiểm thử tự động toàn diện luồng Thanh toán MoMo & Khóa học miễn phí:
 * 1. Ghi danh khóa học Miễn phí (0 đ) tức thì.
 * 2. Khởi tạo thanh toán MoMo cho Khóa học có phí (gọi MoMo Sandbox API).
 * 3. Chặn Callback Webhook IPN có chữ ký sai.
 * 4. Xử lý thành công Callback Webhook IPN có chữ ký hợp lệ.
 * 5. Xác thực tính Idempotent khi nhận IPN trùng lặp.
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
import { MomoService } from '../services/momo.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lms';

async function runMomoPaymentTest() {
  console.log('\n💳 === BẮT ĐẦU KIỂM THỬ TOÀN DIỆN CỔNG THANH TOÁN MOMO ===\n');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Đã kết nối MongoDB thành công.');

    const timestamp = Date.now();
    const passwordHash = await bcrypt.hash('TestPass123!', 10);

    // 1. Tạo Giảng viên & Học viên test
    const instructor = await User.create({
      email: `momo_inst_${timestamp}@test.com`,
      passwordHash,
      role: 'instructor',
      status: 'active',
      profile: { firstName: 'Thầy', lastName: 'MoMo' },
    });

    const student = await User.create({
      email: `momo_stud_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      profile: { firstName: 'Học viên', lastName: 'Test' },
    });

    // 2. Tạo 1 khóa học miễn phí và 1 khóa học có phí
    const dummyCategoryId = new mongoose.Types.ObjectId();
    const freeCourse = await Course.create({
      title: `Khóa học Miễn phí ${timestamp}`,
      slug: `khoa-hoc-free-${timestamp}`,
      description: 'Mô tả khóa học miễn phí',
      instructorId: instructor._id,
      categoryId: dummyCategoryId,
      price: 0,
      isFree: true,
      status: 'published',
      category: 'programming',
      level: 'beginner',
      duration: 60,
    });

    const paidCourse = await Course.create({
      title: `Khóa học Lập trình Nâng cao ${timestamp}`,
      slug: `khoa-hoc-paid-${timestamp}`,
      description: 'Khóa học lập trình có phí',
      instructorId: instructor._id,
      categoryId: dummyCategoryId,
      price: 299000,
      isFree: false,
      status: 'published',
      category: 'programming',
      level: 'advanced',
      duration: 120,
    });

    // ── TEST 1: GHI DANH KHÓA HỌC MIỄN PHÍ (0 Đ) ───────────────────
    console.log('\n📌 Test 1: Ghi danh khóa học Miễn phí (0 đ)');
    const freeResult = await OrderService.checkoutFree(student.id, freeCourse.id);
    console.log(`   -> Kết quả: "${freeResult.message}"`);
    
    const freeEnrollment = await Enrollment.findOne({ userId: student._id, courseId: freeCourse._id });
    if (freeEnrollment && freeEnrollment.status === 'active' && freeEnrollment.price === 0) {
      console.log('   ✅ PASS Test 1: Ghi danh khóa học miễn phí thành công tức thì.');
    } else {
      throw new Error('Test 1 FAILED: Không tạo được enrollment cho khóa học miễn phí!');
    }

    // ── TEST 2: TẠO GIAO DỊCH THANH TOÁN MOMO CHO KHÓA HỌC CÓ PHÍ ───
    console.log('\n📌 Test 2: Khởi tạo giao dịch MoMo cho khóa học có phí (299.000 đ)');
    const momoPayment = (await OrderService.createMomoPayment(student.id, paidCourse.id)) as any;
    console.log(`   -> Tạo đơn hàng #${momoPayment.orderId} thành công.`);
    console.log(`   -> Số tiền: ${momoPayment.amount} đ`);
    console.log(`   -> MoMo PayUrl: ${momoPayment.payUrl?.slice(0, 50)}...`);

    const pendingOrder = await Order.findById(momoPayment.orderId);
    if (
      pendingOrder &&
      pendingOrder.status === 'pending' &&
      pendingOrder.amount === 299000 &&
      momoPayment.payUrl
    ) {
      console.log('   ✅ PASS Test 2: Kết nối MoMo Sandbox API thành công và nhận URL thanh toán.');
    } else {
      throw new Error('Test 2 FAILED: Không tạo được giao dịch MoMo hợp lệ!');
    }

    // ── TEST 3: WEBHOOK IPN VỚI CHỮ KÝ SAI (PHẢI BỊ TỪ CHỐI) ───────
    console.log('\n📌 Test 3: Gửi Webhook IPN giả mạo với chữ ký sai');
    const fakeIpnResult = await OrderService.handleMomoIpn({
      partnerCode: 'MOMOBKUN20180529',
      orderId: pendingOrder!.id,
      requestId: `${pendingOrder!.id}_fake`,
      amount: 299000,
      orderInfo: 'Fake IPN',
      orderType: 'momo_wallet',
      transId: 99999999,
      resultCode: 0,
      message: 'Fake Success',
      payType: 'qr',
      responseTime: Date.now(),
      extraData: '',
      signature: 'wrong_fake_signature_hash',
    });

    if (fakeIpnResult.success === false) {
      console.log('   ✅ PASS Test 3: Hệ thống phát hiện và chặn thành công chữ ký IPN giả mạo.');
    } else {
      throw new Error('Test 3 FAILED: Chấp nhận IPN có chữ ký sai!');
    }

    // ── TEST 4: WEBHOOK IPN VỚI CHỮ KÝ CHUẨN XÁC TỪ MOMO ──────────
    console.log('\n📌 Test 4: Gửi Webhook IPN chuẩn với chữ ký HMAC-SHA256 hợp lệ');
    const transId = 1234567890;
    const responseTime = Date.now();
    const requestId = `${pendingOrder!.id}_${Date.now()}`;
    const orderInfo = 'Thanh toan don hang';

    // Tạo chữ ký hợp lệ theo secret key
    const rawSignature = [
      `accessKey=klm05TvNBzhg7h7j`,
      `amount=299000`,
      `extraData=`,
      `message=Thanh cong`,
      `orderId=${pendingOrder!.id}`,
      `orderInfo=${orderInfo}`,
      `orderType=momo_wallet`,
      `partnerCode=MOMOBKUN20180529`,
      `payType=qr`,
      `requestId=${requestId}`,
      `responseTime=${responseTime}`,
      `resultCode=0`,
      `transId=${transId}`,
    ].join('&');

    const validSignature = crypto
      .createHmac('sha256', 'at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa')
      .update(rawSignature)
      .digest('hex');

    const validIpnResult = await OrderService.handleMomoIpn({
      partnerCode: 'MOMOBKUN20180529',
      orderId: pendingOrder!.id,
      requestId,
      amount: 299000,
      orderInfo,
      orderType: 'momo_wallet',
      transId,
      resultCode: 0,
      message: 'Thanh cong',
      payType: 'qr',
      responseTime,
      extraData: '',
      signature: validSignature,
    });

    const completedOrder = await Order.findById(pendingOrder!._id);
    const paidEnrollment = await Enrollment.findOne({ userId: student._id, courseId: paidCourse._id });

    if (
      validIpnResult.success === true &&
      completedOrder?.status === 'completed' &&
      paidEnrollment &&
      paidEnrollment.status === 'active'
    ) {
      console.log('   ✅ PASS Test 4: Xử lý IPN thành công -> Order completed & Enrollment kích hoạt.');
    } else {
      throw new Error('Test 4 FAILED: Không hoàn tất đơn hàng sau khi nhận IPN hợp lệ!');
    }

    // ── TEST 5: IDEMPOTENT KHI NHẬN IPN NHIỀU LẦN ─────────────────
    console.log('\n📌 Test 5: Kiểm tra tính Idempotent khi MoMo gửi lại IPN lần 2');
    await OrderService.handleMomoIpn({
      partnerCode: 'MOMOBKUN20180529',
      orderId: pendingOrder!.id,
      requestId,
      amount: 299000,
      orderInfo,
      orderType: 'momo_wallet',
      transId,
      resultCode: 0,
      message: 'Thanh cong',
      payType: 'qr',
      responseTime,
      extraData: '',
      signature: validSignature,
    });

    const allEnrollments = await Enrollment.find({ userId: student._id, courseId: paidCourse._id });
    if (allEnrollments.length === 1) {
      console.log('   ✅ PASS Test 5: Không sinh trùng lặp bản ghi Enrollment (Idempotent 100%).');
    } else {
      throw new Error(`Test 5 FAILED: Bị tạo trùng ${allEnrollments.length} enrollments!`);
    }

    // Dọn dẹp
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.deleteMany({ _id: { $in: [instructor._id, student._id] } });
    await Course.deleteMany({ _id: { $in: [freeCourse._id, paidCourse._id] } });
    await Order.deleteMany({ _id: { $in: [freeResult.order?._id, pendingOrder!._id] } });
    await Enrollment.deleteMany({ userId: student._id });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 5/5 BÀI KIỂM THỬ MOMO PAYMENT FLOW ĐỀU PASS 100%!\n');
  } catch (error) {
    console.error('\n❌ Lỗi kiểm thử MoMo:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runMomoPaymentTest();
