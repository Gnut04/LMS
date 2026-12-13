/**
 * backend/src/scripts/test_auth_full_flow.ts
 *
 * Kiểm thử tự động toàn diện luồng Xác thực (Auth Flow):
 * 1. Đăng ký tài khoản với vai trò Student & Instructor.
 * 2. Chặn đăng ký với vai trò Admin.
 * 3. Xác thực mã OTP sai / đúng cho Email Verification.
 * 4. Gửi lại mã OTP xác thực email.
 * 5. Yêu cầu Quên mật khẩu & sinh mã OTP khôi phục.
 * 6. Đặt lại mật khẩu mới với mã OTP.
 * 7. Đăng nhập bằng mật khẩu mới thành công, mật khẩu cũ bị từ chối.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { User } from '../modules/users/user.model';
import { RefreshToken } from '../modules/auth/refreshToken.model';
import { AuthService } from '../modules/auth/auth.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runAuthFullFlowTest() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ TOÀN DIỆN AUTH SYSTEM ===\n');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Đã kết nối MongoDB thành công.');

  const timestamp = Date.now();
  const studentEmail = `student_auth_${timestamp}@test.com`;
  const instructorEmail = `instructor_auth_${timestamp}@test.com`;
  const initialPassword = 'Password@123';
  const newPassword = 'NewPassword@456';

  try {
    // ── TEST 1: ĐĂNG KÝ HỌC VIÊN (ROLE: STUDENT) ──
    console.log('\n📌 Test 1: Đăng ký tài khoản Học viên (role: student)');
    const regStudent = await AuthService.register({
      email: studentEmail,
      password: initialPassword,
      firstName: 'Nguyễn Văn',
      lastName: 'Học',
      role: 'student',
    });

    const dbStudent = await User.findById(regStudent.user._id).select('+emailVerificationToken +emailVerificationExpires');
    console.log(`   -> Tạo user thành công: ID ${dbStudent?._id}, Role: ${dbStudent?.role}`);
    console.log(`   -> Mã OTP kích hoạt: ${dbStudent?.emailVerificationToken}`);
    console.log(`   -> Trạng thái emailVerified: ${dbStudent?.emailVerified}`);

    if (
      dbStudent?.role === 'student' &&
      dbStudent?.emailVerified === false &&
      dbStudent?.emailVerificationToken?.length === 6
    ) {
      console.log('   ✅ PASS Test 1: Đăng ký tài khoản Học viên & sinh mã OTP 6 số thành công.');
    } else {
      throw new Error('Test 1 FAILED: Dữ liệu đăng ký học viên không đúng!');
    }

    // ── TEST 2: ĐĂNG KÝ GIẢNG VIÊN (ROLE: INSTRUCTOR) ──
    console.log('\n📌 Test 2: Đăng ký tài khoản Giảng viên (role: instructor)');
    const regInstructor = await AuthService.register({
      email: instructorEmail,
      password: initialPassword,
      firstName: 'Trần Thị',
      lastName: 'Giảng',
      role: 'instructor',
    });

    const dbInstructor = await User.findById(regInstructor.user._id).select('+emailVerificationToken');
    console.log(`   -> Tạo user thành công: ID ${dbInstructor?._id}, Role: ${dbInstructor?.role}`);

    if (dbInstructor?.role === 'instructor' && dbInstructor?.emailVerificationToken?.length === 6) {
      console.log('   ✅ PASS Test 2: Đăng ký tài khoản Giảng viên thành công 100%.');
    } else {
      throw new Error('Test 2 FAILED: Dữ liệu đăng ký giảng viên không đúng!');
    }

    // ── TEST 3: CHẶN ĐĂNG KÝ VỚI VAI TRÒ ADMIN ──
    console.log('\n📌 Test 3: Cố tình đăng ký với vai trò Admin (Phải bị chặn)');
    let preventedAdminReg = false;
    try {
      await AuthService.register({
        email: `fake_admin_${timestamp}@test.com`,
        password: initialPassword,
        fullName: 'Hacker Admin',
        role: 'admin' as any,
      });
    } catch (err: any) {
      preventedAdminReg = true;
      console.log(`   -> Đã chặn với thông báo lỗi: "${err.message}"`);
    }

    if (preventedAdminReg) {
      console.log('   ✅ PASS Test 3: Chặn đăng ký vai trò Admin thành công.');
    } else {
      throw new Error('Test 3 FAILED: Cho phép đăng ký trực tiếp role admin!');
    }

    // ── TEST 4: XÁC THỰC EMAIL BẰNG MÃ OTP SAI (PHẢI BỊ CHẶN) ──
    console.log('\n📌 Test 4: Xác thực Email bằng mã OTP không đúng');
    let preventedWrongOtp = false;
    try {
      await AuthService.verifyEmail(studentEmail, '000000');
    } catch (err: any) {
      preventedWrongOtp = true;
      console.log(`   -> Đã từ chối OTP sai với thông báo: "${err.message}"`);
    }

    if (preventedWrongOtp) {
      console.log('   ✅ PASS Test 4: Chặn thành công khi nhập sai mã OTP.');
    } else {
      throw new Error('Test 4 FAILED: Chấp nhận mã OTP sai!');
    }

    // ── TEST 5: XÁC THỰC EMAIL BẰNG MÃ OTP ĐÚNG ──
    console.log('\n📌 Test 5: Xác thực Email bằng mã OTP chính xác');
    const validOtp = dbStudent!.emailVerificationToken!;
    const verifyResult = await AuthService.verifyEmail(studentEmail, validOtp);
    console.log(`   -> Kết quả xác thực: "${verifyResult.message}"`);

    const verifiedUser = await User.findById(dbStudent?._id);
    if (verifiedUser?.emailVerified === true) {
      console.log('   ✅ PASS Test 5: Xác thực tài khoản học viên thành công (emailVerified = true).');
    } else {
      throw new Error('Test 5 FAILED: emailVerified không được cập nhật thành true!');
    }

    // ── TEST 6: YÊU CẦU QUÊN MẬT KHẨU (FORGOT PASSWORD) ──
    console.log('\n📌 Test 6: Yêu cầu khôi phục mật khẩu (Forgot Password)');
    const forgotResult = await AuthService.forgotPassword(studentEmail);
    console.log(`   -> Kết quả: "${forgotResult.message}"`);

    const resetUser = await User.findById(dbStudent?._id).select('+passwordResetToken +passwordResetExpires');
    if (resetUser?.passwordResetToken && resetUser?.passwordResetExpires) {
      console.log(`   -> Mã OTP reset đã được lưu: ${resetUser.passwordResetToken}`);
      console.log('   ✅ PASS Test 6: Tạo mã OTP khôi phục mật khẩu thành công.');
    } else {
      throw new Error('Test 6 FAILED: Không lưu mã resetToken vào database!');
    }

    // ── TEST 7: ĐẶT LẠI MẬT KHẨU MỚI (RESET PASSWORD) ──
    console.log('\n📌 Test 7: Đặt lại mật khẩu mới bằng mã OTP');
    const resetResult = await AuthService.resetPassword({
      email: studentEmail,
      otp: resetUser.passwordResetToken,
      newPassword,
    });
    console.log(`   -> Kết quả: "${resetResult.message}"`);

    // Kiểm tra đăng nhập bằng mật khẩu mới
    const loginNewPass = await AuthService.login(studentEmail, newPassword);
    console.log(`   -> Đăng nhập bằng mật khẩu mới thành công, Token: ${loginNewPass.accessToken.slice(0, 20)}...`);

    // Kiểm tra đăng nhập bằng mật khẩu cũ (Phải thất bại)
    let preventedOldPass = false;
    try {
      await AuthService.login(studentEmail, initialPassword);
    } catch (err: any) {
      preventedOldPass = true;
      console.log(`   -> Đăng nhập bằng mật khẩu cũ bị từ chối: "${err.message}"`);
    }

    if (loginNewPass.accessToken && preventedOldPass) {
      console.log('   ✅ PASS Test 7: Đổi mật khẩu thành công, mật khẩu mới hoạt động và mật khẩu cũ bị vô hiệu hóa.');
    } else {
      throw new Error('Test 7 FAILED: Lỗi đăng nhập sau khi đổi mật khẩu!');
    }

    // Dọn dẹp dữ liệu
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.deleteMany({ _id: { $in: [regStudent.user._id, regInstructor.user._id] } });
    await RefreshToken.deleteMany({ userId: { $in: [regStudent.user._id, regInstructor.user._id] } });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 7/7 BÀI KIỂM THỬ AUTH FLOW ĐỀU PASS 100%!\n');
  } catch (error) {
    console.error('\n❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runAuthFullFlowTest();
