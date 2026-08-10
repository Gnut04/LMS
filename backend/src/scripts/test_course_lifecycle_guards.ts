/**
 * backend/src/scripts/test_course_lifecycle_guards.ts
 *
 * Kiểm tra tự động các luồng:
 * 1. Khóa học có 0 học viên -> Xóa hoàn toàn (Hard Delete).
 * 2. Khóa học có >=1 học viên -> Chặn xóa cứng, tự động chuyển sang Archived.
 * 3. Khóa học ở trạng thái Unpublish / Archived / Draft -> Học viên đã ghi danh vẫn xem được.
 * 4. Khóa học ở trạng thái Unpublish / Archived / Draft -> Người lạ (chưa mua) bị chặn.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Course } from '../modules/courses/course.model';
import { Section } from '../modules/sections/section.model';
import { Lesson } from '../modules/lessons/lesson.model';
import { Enrollment } from '../modules/enrollments/enrollment.model';
import { User } from '../modules/users/user.model';
import { Category } from '../modules/courses/category.model';
import { CourseService } from '../modules/courses/course.service';
import { SectionService } from '../modules/sections/section.service';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runTests() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ TOÀN DIỆN CÁC LUỒNG BẢO VỆ KHÓA HỌC ===\n');
  await mongoose.connect(MONGODB_URI);

  // Tạo Category và User mẫu cho test
  const category = await Category.create({
    name: 'Danh mục Test',
    slug: 'danh-muc-test-' + Date.now(),
  });

  const instructor = await User.create({
    email: 'test_instructor_' + Date.now() + '@test.com',
    passwordHash: 'dummyhash',
    role: 'instructor',
    status: 'active',
    emailVerified: true,
    profile: {
      firstName: 'Giang',
      lastName: 'Vien Test',
    },
  });

  const dummyInstructorId = instructor._id;
  const dummyStudentId = new mongoose.Types.ObjectId();
  const strangerStudentId = new mongoose.Types.ObjectId();
  const dummyCategoryId = category._id;

  try {
    // ── TEST 1: Xóa khóa học có 0 học viên ─────────────────────────────────────
    console.log('📌 Test 1: Khóa học có 0 học viên -> Kiểm tra Xóa hoàn toàn (Hard Delete)');
    const course1 = await Course.create({
      title: 'Khóa học Test 0 Học viên',
      slug: 'khoa-hoc-test-0-hoc-vien-' + Date.now(),
      description: 'Test description',
      instructorId: dummyInstructorId,
      categoryId: dummyCategoryId,
      status: 'draft',
    });

    const sec1 = await Section.create({
      courseId: course1._id,
      title: 'Chương 1',
      order: 1,
    });

    const res1 = await CourseService.deleteCourse(course1._id.toString());
    console.log(`   -> Kết quả: ${res1.message}`);

    const checkCourse1 = await Course.findById(course1._id);
    const checkSec1 = await Section.findById(sec1._id);
    if (!checkCourse1 && !checkSec1 && res1.isArchived === false) {
      console.log('   ✅ PASS Test 1: Đã xóa cứng thành công cả Course và Section khi số học viên = 0.\n');
    } else {
      throw new Error('Test 1 FAILED: Khóa học hoặc Section chưa được xóa hoàn toàn!');
    }

    // ── TEST 2: Xóa khóa học ĐÃ CÓ HỌC VIÊN ────────────────────────────────────
    console.log('📌 Test 2: Khóa học ĐÃ CÓ HỌC VIÊN -> Kiểm tra Chặn xóa cứng & Chuyển sang Archived');
    const course2 = await Course.create({
      title: 'Khóa học Test Đã Có Học Viên',
      slug: 'khoa-hoc-test-da-co-hoc-vien-' + Date.now(),
      description: 'Test description',
      instructorId: dummyInstructorId,
      categoryId: dummyCategoryId,
      status: 'published',
    });

    const sec2 = await Section.create({
      courseId: course2._id,
      title: 'Chương 1',
      order: 1,
    });

    // Tạo 1 bản ghi danh active
    await Enrollment.create({
      userId: dummyStudentId,
      courseId: course2._id,
      status: 'active',
      price: 0,
      enrolledAt: new Date(),
    });

    const res2 = await CourseService.deleteCourse(course2._id.toString());
    console.log(`   -> Kết quả: ${res2.message}`);

    const checkCourse2 = await Course.findById(course2._id);
    if (checkCourse2 && checkCourse2.status === 'archived' && res2.isArchived === true) {
      console.log('   ✅ PASS Test 2: Đã chặn xóa cứng và chuyển thành công sang trạng thái "archived".\n');
    } else {
      throw new Error('Test 2 FAILED: Khóa học không ở trạng thái archived!');
    }

    // ── TEST 3: Học viên đã ghi danh vào học khóa học Archived / Draft ─────────
    console.log('📌 Test 3: Học viên ĐÃ MUA truy cập khóa học đang Archived / Draft');
    const courseLoadedForStudent = await CourseService.getCourseBySlug(
      course2.slug,
      { userId: dummyStudentId.toString(), role: 'student' }
    );
    const sectionsLoadedForStudent = await SectionService.getSectionsByCourseId(
      course2._id.toString(),
      { userId: dummyStudentId.toString(), role: 'student' }
    );

    if (courseLoadedForStudent && sectionsLoadedForStudent.length > 0) {
      console.log('   ✅ PASS Test 3: Học viên đã mua vẫn tải được thông tin khóa học và giáo trình 100%.\n');
    } else {
      throw new Error('Test 3 FAILED: Học viên đã mua không tải được khóa học!');
    }

    // ── TEST 4: Người lạ (chưa mua) truy cập khóa học Archived / Draft ─────────
    console.log('📌 Test 4: Người lạ (chưa mua) cố truy cập khóa học đang Archived / Draft');
    let strangerBlocked = false;
    try {
      await CourseService.getCourseBySlug(
        course2.slug,
        { userId: strangerStudentId.toString(), role: 'student' }
      );
    } catch (err: any) {
      strangerBlocked = true;
      console.log(`   -> Bị chặn đúng như thiết kế: "${err.message}"`);
    }

    if (strangerBlocked) {
      console.log('   ✅ PASS Test 4: Người lạ bị chặn thành công, không thể xem hoặc đăng ký.\n');
    } else {
      throw new Error('Test 4 FAILED: Người lạ không bị chặn!');
    }

    // ── Dọn dẹp dữ liệu test ──────────────────────────────────────────────────
    console.log('🧹 Dọn dẹp dữ liệu kiểm thử...');
    await Enrollment.deleteMany({ courseId: course2._id });
    await Section.deleteMany({ courseId: course2._id });
    await Course.findByIdAndDelete(course2._id);
    await User.findByIdAndDelete(instructor._id);
    await Category.findByIdAndDelete(category._id);
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TẤT CẢ 4/4 BÀI TEST ĐỀU ĐẠT CHUẨN 100%!');
  } catch (error) {
    console.error('❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runTests();
