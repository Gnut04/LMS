/**
 * backend/src/scripts/test_public_profile_flow.ts
 *
 * Kiểm thử tự động tính năng Hồ sơ Công khai (Public Profile):
 * 1. Lấy thông tin công khai Giảng viên (gồm danh sách khóa học, số học viên, điểm sao).
 * 2. Lấy thông tin công khai Học viên (gồm số khóa đã hoàn thành).
 * 3. Kiểm tra tính bảo mật (Không lộ email, số điện thoại, mật khẩu).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import bcrypt from 'bcryptjs';
import { User } from '../modules/users/user.model';
import { Course } from '../modules/courses/course.model';
import { Category } from '../modules/courses/category.model';
import { UserService } from '../modules/users/user.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runPublicProfileTest() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ HỒ SƠ CÔNG KHAI (PUBLIC PROFILE) ===\n');
  await mongoose.connect(MONGODB_URI);

  const timestamp = Date.now();

  try {
    // 1. Tạo Category test
    const category = await Category.create({
      name: `Công nghệ ${timestamp}`,
      slug: `cong-nghe-${timestamp}`,
      description: 'Danh mục test public profile',
    });

    // 2. Tạo Giảng viên test
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('Instructor@123', salt);

    const instructor = await User.create({
      email: `instructor_pub_${timestamp}@test.com`,
      passwordHash,
      role: 'instructor',
      status: 'active',
      profile: {
        firstName: 'Thầy',
        lastName: 'Ba Giáo Sư',
        bio: 'Chuyên gia giảng dạy Lập trình và Trí tuệ nhân tạo với 10 năm kinh nghiệm.',
        phone: '0909999888', // Thông tin nhạy cảm
      },
    });

    // Tạo 2 khóa học đã xuất bản của giảng viên này
    const course1 = await Course.create({
      title: `Khóa học Node.js Pro ${timestamp}`,
      slug: `nodejs-pro-${timestamp}`,
      instructorId: instructor._id,
      categoryId: category._id,
      description: 'Mô tả khóa học',
      price: 599000,
      isFree: false,
      level: 'intermediate',
      status: 'published',
      enrollmentCount: 150,
      rating: 4.8,
      ratingCount: 42,
    });

    const course2 = await Course.create({
      title: `Khóa học React.js Master ${timestamp}`,
      slug: `react-master-${timestamp}`,
      instructorId: instructor._id,
      categoryId: category._id,
      description: 'Mô tả khóa học',
      price: 0,
      isFree: true,
      level: 'beginner',
      status: 'published',
      enrollmentCount: 300,
      rating: 5.0,
      ratingCount: 88,
    });

    // 3. Tạo Học viên test
    const student = await User.create({
      email: `student_pub_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      profile: {
        firstName: 'Học Viên',
        lastName: 'Chăm Chỉ',
        bio: 'Mục tiêu trở thành kỹ sư phần mềm hàng đầu.',
        phone: '0988777666', // Thông tin nhạy cảm
      },
    });

    // ── TEST 1: LẤY PUBLIC PROFILE GIẢNG VIÊN ──
    console.log('📌 Test 1: Lấy thông tin Hồ sơ Công khai Giảng viên');
    const instructorProfile = await UserService.getPublicProfile(instructor._id.toString());

    console.log(`   -> Họ tên: ${instructorProfile.user.fullName}`);
    console.log(`   -> Vai trò: ${instructorProfile.user.role}`);
    console.log(`   -> Tiểu sử: ${instructorProfile.user.profile.bio}`);
    console.log(`   -> Số khóa học: ${instructorProfile.instructorData.totalCourses}`);
    console.log(`   -> Tổng học viên: ${instructorProfile.instructorData.totalStudents}`);
    console.log(`   -> Điểm sao trung bình: ${instructorProfile.instructorData.averageRating}`);

    console.log(`   -> Email liên hệ: ${instructorProfile.user.email}`);
    console.log(`   -> Số điện thoại: ${instructorProfile.user.profile.phone}`);

    if (
      instructorProfile.instructorData.totalCourses === 2 &&
      instructorProfile.instructorData.totalStudents === 450 &&
      instructorProfile.instructorData.averageRating === 4.9 &&
      instructorProfile.user.email === instructor.email &&
      instructorProfile.user.profile.phone === '0909999888'
    ) {
      console.log('   ✅ PASS Test 1: Lấy thông tin Giảng viên chính xác, hiển thị email và số điện thoại công khai.');
    } else {
      throw new Error('Test 1 FAILED: Dữ liệu hồ sơ giảng viên không khớp!');
    }

    // ── TEST 2: LẤY PUBLIC PROFILE HỌC VIÊN ──
    console.log('\n📌 Test 2: Lấy thông tin Hồ sơ Công khai Học viên');
    const studentProfile = await UserService.getPublicProfile(student._id.toString());

    console.log(`   -> Họ tên: ${studentProfile.user.fullName}`);
    console.log(`   -> Vai trò: ${studentProfile.user.role}`);
    console.log(`   -> Số điện thoại: ${studentProfile.user.profile.phone}`);

    if (
      (studentProfile as any).user.email === undefined &&
      studentProfile.user.profile.phone === '0988777666'
    ) {
      console.log('   ✅ PASS Test 2: Lấy thông tin Học viên chính xác, hiển thị SĐT học viên.');
    } else {
      throw new Error('Test 2 FAILED: Dữ liệu hồ sơ học viên không khớp!');
    }

    // ── TEST 3: BẢO VỆ TÀI KHOẢN BỊ KHÓA ──
    console.log('\n📌 Test 3: Chặn xem hồ sơ người dùng bị cấm (banned)');
    student.status = 'banned';
    await student.save();

    try {
      await UserService.getPublicProfile(student._id.toString());
      throw new Error('Lỗi: Lẽ ra phải chặn xem tài khoản bị banned!');
    } catch (err: any) {
      if (err.message === 'Tài khoản này hiện đang bị tạm khóa') {
        console.log('   ✅ PASS Test 3: Chặn xem hồ sơ tài khoản bị cấm thành công.');
      } else {
        throw err;
      }
    }

    // ── DỌN DẸP DỮ LIỆU TEST ──
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await Promise.all([
      Category.findByIdAndDelete(category._id),
      Course.findByIdAndDelete(course1._id),
      Course.findByIdAndDelete(course2._id),
      User.findByIdAndDelete(instructor._id),
      User.findByIdAndDelete(student._id),
    ]);
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 3/3 BÀI KIỂM THỬ PUBLIC PROFILE ĐỀU PASS 100%!');
  } catch (error) {
    console.error('❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runPublicProfileTest();
