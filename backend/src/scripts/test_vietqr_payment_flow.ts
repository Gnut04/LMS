/**
 * backend/src/scripts/test_vietqr_payment_flow.ts
 *
 * Kiểm thử Toàn diện Cổng thanh toán VietQR (MB Bank - HA THANH TUNG):
 * 1. Ghi danh khóa học Miễn phí (0 đ).
 * 2. Khởi tạo thanh toán VietQR cho khóa học có phí (299.000 đ) -> Tạo mã QR chuẩn MB Bank 0363556904.
 * 3. Lấy thông tin chi tiết VietQR (Số tài khoản, Chủ tài khoản, Số tiền, Nội dung CK).
 * 4. Kiểm tra Cơ chế Chống Gian lận: Học viên bấm xác nhận khi CHƯA có tiền -> Bị CHẶN.
 * 5. SePay Webhook thông báo tiền đã vào MB Bank -> Tự động kích hoạt khóa học sau 2s.
 * 6. Kiểm tra Bảo mật API Key của Webhook SePay (Từ chối request giả mạo).
 * 7. Kiểm tra tính Idempotent (chống trùng lặp).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import bcrypt from 'bcryptjs';

import { User } from '../modules/users/user.model';
import { Course } from '../modules/courses/course.model';
import { Order } from '../modules/orders/order.model';
import { Enrollment } from '../modules/enrollments/enrollment.model';
import { OrderService } from '../modules/orders/order.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lms';

async function runVietqrTestFlow() {
  console.log('\n💳 === BẮT ĐẦU KIỂM THỬ TOÀN DIỆN CỔNG THANH TOÁN VIETQR & SEPAY (MB BANK) ===\n');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ Đã kết nối MongoDB thành công.');

    const timestamp = Date.now();
    const passwordHash = await bcrypt.hash('TestPass123!', 10);

    const instructor = await User.create({
      email: `vqr_inst_${timestamp}@test.com`,
      passwordHash,
      role: 'instructor',
      status: 'active',
      profile: { firstName: 'Giảng viên', lastName: 'VietQR' },
    });

    const student = await User.create({
      email: `vqr_stud_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      profile: { firstName: 'Học viên', lastName: 'MBBank' },
    });

    const categoryId = new mongoose.Types.ObjectId();

    const freeCourse = await Course.create({
      title: `Khóa học Free VietQR ${timestamp}`,
      slug: `free-course-vqr-${timestamp}`,
      description: 'Khóa học 0 đ test VietQR',
      instructorId: instructor._id,
      categoryId,
      price: 0,
      isFree: true,
      status: 'published',
      category: 'web-dev',
      level: 'beginner',
      duration: 45,
    });

    const paidCourse = await Course.create({
      title: `Khóa học Pro MB Bank ${timestamp}`,
      slug: `paid-course-vqr-${timestamp}`,
      description: 'Khóa học 299.000 đ thanh toán qua VietQR MB Bank',
      instructorId: instructor._id,
      categoryId,
      price: 299000,
      isFree: false,
      status: 'published',
      category: 'programming',
      level: 'intermediate',
      duration: 120,
    });

    const webhookCourse = await Course.create({
      title: `Khóa học Webhook SePay ${timestamp}`,
      slug: `webhook-course-vqr-${timestamp}`,
      description: 'Khóa học test SePay Webhook',
      instructorId: instructor._id,
      categoryId,
      price: 199000,
      isFree: false,
      status: 'published',
      category: 'programming',
      level: 'intermediate',
      duration: 60,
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

    // ── TEST 2: KHỞI TẠO THANH TOÁN VIETQR CHO KHÓA HỌC CÓ PHÍ ───────
    console.log('\n📌 Test 2: Khởi tạo giao dịch VietQR cho khóa học có phí (299.000 đ)');
    const vqrPayment = (await OrderService.createPayment(student.id, paidCourse.id, 'vietqr')) as any;
    console.log(`   -> Tạo đơn hàng #${vqrPayment.orderId} thành công.`);
    console.log(`   -> Số tiền: ${vqrPayment.amount} đ`);
    console.log(`   -> VietQR Image URL: ${vqrPayment.qrCodeUrl?.slice(0, 65)}...`);

    const pendingOrder = await Order.findById(vqrPayment.orderId);
    if (
      vqrPayment.success &&
      vqrPayment.qrCodeUrl?.includes('img.vietqr.io') &&
      vqrPayment.qrCodeUrl?.includes('MB-0363556904') &&
      pendingOrder?.status === 'pending'
    ) {
      console.log('   ✅ PASS Test 2: Khởi tạo mã VietQR MB Bank (0363556904 - HA THANH TUNG) thành công.');
    } else {
      throw new Error('Test 2 FAILED: Không tạo được mã VietQR hợp lệ!');
    }

    // ── TEST 3: LẤY CHI TIẾT THÔNG TIN CHUYỂN KHOẢN VIETQR ───────────
    console.log('\n📌 Test 3: Lấy chi tiết thông tin chuyển khoản VietQR cho học viên');
    const paymentDetails = await OrderService.getVietqrPaymentDetails(vqrPayment.orderId, student.id);
    console.log(`   -> Ngân hàng: ${paymentDetails.bankDetails.bankName}`);
    console.log(`   -> Số tài khoản: ${paymentDetails.bankDetails.accountNo}`);
    console.log(`   -> Chủ tài khoản: ${paymentDetails.bankDetails.accountName}`);
    console.log(`   -> Số tiền: ${paymentDetails.bankDetails.amount.toLocaleString('vi-VN')} đ`);
    console.log(`   -> Nội dung chuyển khoản: "${paymentDetails.bankDetails.transferContent}"`);

    if (
      paymentDetails.bankDetails.accountNo === '0363556904' &&
      paymentDetails.bankDetails.accountName === 'HA THANH TUNG' &&
      paymentDetails.bankDetails.bankId === 'MB'
    ) {
      console.log('   ✅ PASS Test 3: Trả về đầy đủ thông tin tài khoản MB Bank chính xác 100%.');
    } else {
      throw new Error('Test 3 FAILED: Thông tin tài khoản MB Bank không khớp!');
    }

    // ── TEST 4: CHỐNG GIAN LẬN (CHƯA CHUYỂN TIỀN MÀ BẤM XÁC NHẬN) ────
    console.log('\n📌 Test 4: Kiểm tra Chống gian lận (Chưa chuyển tiền mà bấm xác nhận)');
    const fraudAttempt = await OrderService.confirmVietqrPayment(vqrPayment.orderId, student.id);
    console.log(`   -> Phản hồi hệ thống: "${fraudAttempt.message}"`);

    const blockedEnrollment = await Enrollment.findOne({ userId: student._id, courseId: paidCourse._id });
    if (!fraudAttempt.success && !blockedEnrollment) {
      console.log('   ✅ PASS Test 4: Chống gian lận 100% - Hệ thống từ chối mở khóa học khi MB Bank chưa nhận tiền.');
    } else {
      throw new Error('Test 4 FAILED: Lỗ hổng gian lận! Chưa nhận tiền nhưng vẫn mở khóa học!');
    }

    // ── TEST 5: SEPAY WEBHOOK BÁO TIỀN VỀ MB BANK -> TỰ ĐỘNG KÍCH HOẠT
    console.log('\n📌 Test 5: Giả lập SePay Webhook báo biến động số dư MB Bank');
    const validIpn = await OrderService.handleIpn(
      'vietqr',
      {
        gateway: 'MB',
        accountNumber: '0363556904',
        transferType: 'in',
        transferAmount: 299000,
        content: `LMS ${vqrPayment.orderId}`,
        referenceCode: 'FT262339998811',
      },
      { authorization: 'Apikey sepay_lms_secret_2026' }
    );

    const completedOrder = await Order.findById(vqrPayment.orderId);
    const paidEnrollment = await Enrollment.findOne({ userId: student._id, courseId: paidCourse._id });

    if (validIpn.success && completedOrder?.status === 'completed' && paidEnrollment?.status === 'active') {
      console.log('   ✅ PASS Test 5: Nhận SePay Webhook và tự động kích hoạt khóa học thành công.');
    } else {
      throw new Error('Test 5 FAILED: Webhook không kích hoạt được khóa học!');
    }

    // ── TEST 6: BẢO MẬT WEBHOOK API KEY (TỪ CHỐI REQUEST GIẢ MẠO) ─────
    console.log('\n📌 Test 6: Kiểm tra bảo mật API Key của Webhook SePay');
    const fakeWebhookOrder = (await OrderService.createPayment(student.id, webhookCourse.id, 'vietqr')) as any;
    const fakeIpn = await OrderService.handleIpn(
      'vietqr',
      {
        gateway: 'MB',
        accountNumber: '0363556904',
        transferType: 'in',
        transferAmount: 199000,
        content: `LMS ${fakeWebhookOrder.orderId}`,
        referenceCode: 'FT_FAKE_123456',
      },
      { authorization: 'Apikey WRONG_FAKE_KEY' }
    );

    const fakeOrderInDb = await Order.findById(fakeWebhookOrder.orderId);
    if (!fakeIpn.success && fakeOrderInDb?.status === 'pending') {
      console.log('   ✅ PASS Test 6: Bảo mật tuyệt đối - Từ chối Webhook giả mạo không đúng API Key.');
    } else {
      throw new Error('Test 6 FAILED: Chấp nhận Webhook giả mạo!');
    }

    // ── TEST 7: KIỂM TRA TÍNH IDEMPOTENT (CHỐNG TRÙNG LẶP) ──────────
    console.log('\n📌 Test 7: Kiểm tra tính Idempotent khi xác nhận lại đơn hàng đã thanh toán');
    const duplicateConfirm = await OrderService.confirmVietqrPayment(vqrPayment.orderId, student.id);
    const enrollmentsCount = await Enrollment.countDocuments({ userId: student._id, courseId: paidCourse._id });

    if (duplicateConfirm.success && duplicateConfirm.isEnrolled && enrollmentsCount === 1) {
      console.log('   ✅ PASS Test 7: Idempotent 100% - Không sinh trùng lặp bản ghi Enrollment.');
    } else {
      throw new Error(`Test 7 FAILED: Sinh trùng ${enrollmentsCount} enrollments!`);
    }

    // Dọn dẹp
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.deleteMany({ _id: { $in: [instructor._id, student._id] } });
    await Course.deleteMany({ _id: { $in: [freeCourse._id, paidCourse._id, webhookCourse._id] } });
    await Order.deleteMany({ _id: { $in: [freeResult.order?._id, vqrPayment.orderId, fakeWebhookOrder.orderId] } });
    await Enrollment.deleteMany({ userId: student._id });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 7/7 BÀI KIỂM THỬ VIETQR & SEPAY ĐỀU PASS 100%!\n');
  } catch (error) {
    console.error('\n❌ Lỗi kiểm thử VietQR flow:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runVietqrTestFlow();
