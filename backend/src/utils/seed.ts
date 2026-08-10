/**
 * backend/src/utils/seed.ts
 *
 * Database Seeder — tạo dữ liệu mẫu cho development
 *
 * CÁCH CHẠY:
 *   npx tsx src/utils/seed.ts
 *
 * Seed data tạo:
 * - 1 Super Admin
 * - 1 Admin
 * - 2 Instructors
 * - 3 Students
 * - 2 Categories
 * - 2 Courses (1 per instructor)
 *
 * WHY seed?
 * - Không cần tạo dữ liệu thủ công khi start fresh
 * - Consistent test data
 * - Demo the system quickly
 *
 * SECURITY: Chỉ chạy ở development — có check NODE_ENV
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config();

// Import models (registers them with Mongoose)
import { User } from '../modules/users/user.model';
import { Category } from '../modules/courses/category.model';
import { Course } from '../modules/courses/course.model';
import { Section } from '../modules/sections/section.model';
import { Lesson } from '../modules/lessons/lesson.model';
import { Enrollment } from '../modules/enrollments/enrollment.model';

import { hashPassword } from './hash';

// Default password for all seed accounts
const DEFAULT_PASSWORD = 'Password123!';

// ─── Seed Data ────────────────────────────────────────────────────────────────

const seed = async (): Promise<void> => {
  if (process.env['NODE_ENV'] === 'production') {
    console.error('❌ Cannot run seed in production!');
    process.exit(1);
  }

  const MONGODB_URI = process.env['MONGODB_URI'] ?? 'mongodb://localhost:27017/lms_dev';

  console.log('🌱 Connecting to database...');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB');

  // Clear existing data
  console.log('🗑️  Clearing existing data...');
  await Promise.all([
    User.deleteMany({}),
    Category.deleteMany({}),
    Course.deleteMany({}),
    Section.deleteMany({}),
    Lesson.deleteMany({}),
    Enrollment.deleteMany({}),
  ]);

  // ─── Create Users ─────────────────────────────────────────────────────────

  console.log('👤 Creating users...');
  const SEED_PASSWORD_HASH = await hashPassword(DEFAULT_PASSWORD);
  
  const users = await User.insertMany([
    // Destructured below after insertMany
      {
        email: 'superadmin@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'super_admin',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Super', lastName: 'Admin' },
      },
      {
        email: 'admin@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'admin',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Nguyễn', lastName: 'Admin' },
      },
      {
        email: 'instructor1@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        profile: {
          firstName: 'Trần',
          lastName: 'Văn Minh',
          bio: 'Senior Software Engineer với 10 năm kinh nghiệm',
        },
      },
      {
        email: 'instructor2@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        profile: {
          firstName: 'Lê',
          lastName: 'Thị Hoa',
          bio: 'UI/UX Designer và Frontend Developer',
        },
      },
      {
        email: 'student1@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Phạm', lastName: 'Minh Tuấn' },
      },
      {
        email: 'student2@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Hoàng', lastName: 'Thị Mai' },
      },
      {
        email: 'student3@lms.dev',
        passwordHash: SEED_PASSWORD_HASH,
        role: 'student',
        status: 'pending_verification',
        emailVerified: false,
        profile: { firstName: 'Đỗ', lastName: 'Quang Huy' },
      },
    ]);
  const instructor1 = users[2]!;
  const instructor2 = users[3]!;
  const student1 = users[4]!;
  const student2 = users[5]!;

  console.log(`   ✅ Created ${7} users`);

  // ─── Create Categories ────────────────────────────────────────────────────

  console.log('📂 Creating categories...');
  const categories = await Category.insertMany([
    {
      name: 'Lập Trình',
      slug: 'lap-trinh',
      description: 'Các khóa học lập trình và phát triển phần mềm',
      icon: 'code',
      order: 1,
    },
    {
      name: 'Thiết Kế',
      slug: 'thiet-ke',
      description: 'UI/UX Design và thiết kế đồ họa',
      icon: 'palette',
      order: 2,
    },
  ]);
  const catProgramming = categories[0]!;
  const catDesign = categories[1]!;

  // Subcategories
  await Category.insertMany([
    {
      name: 'JavaScript',
      slug: 'javascript',
      parentId: catProgramming._id,
      order: 1,
    },
    {
      name: 'Python',
      slug: 'python',
      parentId: catProgramming._id,
      order: 2,
    },
    {
      name: 'UI/UX Design',
      slug: 'ui-ux-design',
      parentId: catDesign._id,
      order: 1,
    },
  ]);

  console.log(`   ✅ Created ${5} categories`);

  // ─── Create Courses ───────────────────────────────────────────────────────

  console.log('📚 Creating courses...');
  const [course1, course2] = await Course.insertMany([
    {
      title: 'Node.js & Express từ Cơ Bản đến Nâng Cao',
      slug: 'nodejs-express-co-ban-den-nang-cao',
      description:
        'Học lập trình backend với Node.js và Express.js. Bao gồm REST API, authentication, database, deployment.',
      shortDescription: 'Master backend development với Node.js',
      instructorId: instructor1!._id,
      categoryId: catProgramming._id,
      level: 'beginner',
      language: 'vi',
      price: 299000,
      isFree: false,
      status: 'published',
      requirements: ['Biết HTML, CSS cơ bản', 'Biết JavaScript cơ bản'],
      learningObjectives: [
        'Xây dựng REST API với Express',
        'Kết nối MongoDB',
        'Authentication với JWT',
        'Deploy lên cloud',
      ],
      tags: ['nodejs', 'express', 'javascript', 'backend', 'api'],
      publishedAt: new Date(),
      enrollmentCount: 2,
      rating: 4.5,
      ratingCount: 2,
      totalLessons: 3,
    },
    {
      title: 'UI/UX Design với Figma',
      slug: 'ui-ux-design-voi-figma',
      description: 'Học thiết kế UI/UX chuyên nghiệp với Figma từ cơ bản đến nâng cao.',
      shortDescription: 'Trở thành UI/UX Designer với Figma',
      instructorId: instructor2!._id,
      categoryId: catDesign._id,
      level: 'all_levels',
      language: 'vi',
      price: 0,
      isFree: true,
      status: 'published',
      requirements: ['Không cần kinh nghiệm thiết kế'],
      learningObjectives: [
        'Hiểu nguyên tắc UI/UX',
        'Sử dụng Figma thành thạo',
        'Tạo prototype tương tác',
      ],
      tags: ['ui', 'ux', 'figma', 'design'],
      publishedAt: new Date(),
      enrollmentCount: 1,
      rating: 5.0,
      ratingCount: 1,
      totalLessons: 2,
    },
  ]);

  console.log(`   ✅ Created ${2} courses`);

  // ─── Create Sections & Lessons for Course 1 (Node.js & Express) ─────────
  console.log('📖 Creating sections and lessons for Course 1...');

  const section1_1 = await Section.create({
    courseId: course1!._id,
    title: 'Chương 1: Tổng quan và Cài đặt môi trường',
    order: 1,
    isPublished: true,
  });

  const section1_2 = await Section.create({
    courseId: course1!._id,
    title: 'Chương 2: Xây dựng RESTful API với Express.js',
    order: 2,
    isPublished: true,
  });

  const section1_3 = await Section.create({
    courseId: course1!._id,
    title: 'Chương 3: Xác thực người dùng (Authentication & JWT)',
    order: 3,
    isPublished: true,
  });

  await Lesson.insertMany([
    {
      sectionId: section1_1._id,
      courseId: course1!._id,
      title: '1. Giới thiệu tổng quan về Node.js và Event Loop',
      type: 'video',
      order: 1,
      content: {
        videoUrl: 'https://www.youtube.com/watch?v=TlB_eWDSMt4', // Video Node.js Architecture & Event Loop
        videoProvider: 'youtube',
        videoDuration: 600,
      },
      isPreview: true,
      isPublished: true,
    },
    {
      sectionId: section1_1._id,
      courseId: course1!._id,
      title: '2. Cài đặt Node.js, NPM và Khởi tạo dự án Express',
      type: 'text',
      order: 2,
      content: {
        text: `<h3>Hướng dẫn cài đặt Node.js và khởi tạo dự án</h3>
<p>Để bắt đầu phát triển ứng dụng Backend với Node.js, bạn cần cài đặt môi trường như sau:</p>
<ol>
  <li>Tải và cài đặt Node.js bản LTS từ trang chủ: <code>https://nodejs.org</code></li>
  <li>Kiểm tra cài đặt: Mở terminal và gõ <code>node -v</code> và <code>npm -v</code></li>
  <li>Khởi tạo package.json: <code>npm init -y</code></li>
  <li>Cài đặt Express: <code>npm install express</code></li>
  <li>Cài đặt công cụ development: <code>npm install -D typescript tsx @types/node @types/express</code></li>
</ol>
<p>Chúc mừng bạn đã hoàn thành cài đặt môi trường cơ bản!</p>`,
      },
      isPreview: true,
      isPublished: true,
    },
    {
      sectionId: section1_2._id,
      courseId: course1!._id,
      title: '3. Xây dựng Route và Controller đầu tiên',
      type: 'video',
      order: 1,
      content: {
        videoUrl: 'https://www.youtube.com/watch?v=SccSCuHhOw0', // Video Express.js routing tutorial
        videoProvider: 'youtube',
        videoDuration: 720,
      },
      isPreview: false,
      isPublished: true,
    },
    {
      sectionId: section1_2._id,
      courseId: course1!._id,
      title: '4. Xử lý Middleware và Request Validation với Zod',
      type: 'text',
      order: 2,
      content: {
        text: `<h3>Kiểm tra dữ liệu đầu vào với Zod</h3>
<p>Middleware đóng vai trò như các bộ lọc trung gian xử lý request trước khi đến controller. Zod là thư viện validation mạnh mẽ hàng đầu cho TypeScript:</p>
<pre><code>import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1),
});
</code></pre>
<p>Việc kết hợp Zod với Express Middleware giúp bắt lỗi tự động và trả về HTTP 400 Bad Request một cách rõ ràng.</p>`,
      },
      isPreview: false,
      isPublished: true,
    },
    {
      sectionId: section1_3._id,
      courseId: course1!._id,
      title: '5. Cơ chế xác thực Token (Access Token & Refresh Token)',
      type: 'video',
      order: 1,
      content: {
        videoUrl: 'https://www.youtube.com/watch?v=mbsmsi7l3r4', // Video JWT Authentication tutorial
        videoProvider: 'youtube',
        videoDuration: 900,
      },
      isPreview: false,
      isPublished: true,
    },
  ]);

  // ─── Create Sections & Lessons for Course 2 (UI/UX Design với Figma) ────
  console.log('📖 Creating sections and lessons for Course 2...');

  const section2_1 = await Section.create({
    courseId: course2!._id,
    title: 'Chương 1: Làm quen với giao diện Figma',
    order: 1,
    isPublished: true,
  });

  const section2_2 = await Section.create({
    courseId: course2!._id,
    title: 'Chương 2: Thiết kế hệ thống Design System & Auto Layout',
    order: 2,
    isPublished: true,
  });

  await Lesson.insertMany([
    {
      sectionId: section2_1._id,
      courseId: course2!._id,
      title: '1. Giới thiệu công cụ Figma và các phím tắt cốt lõi',
      type: 'video',
      order: 1,
      content: {
        videoUrl: 'https://www.youtube.com/watch?v=c9Wg6Cb_YlU', // Video Figma tutorial
        videoProvider: 'youtube',
        videoDuration: 480,
      },
      isPreview: true,
      isPublished: true,
    },
    {
      sectionId: section2_1._id,
      courseId: course2!._id,
      title: '2. Nguyên lý màu sắc và Typography trong UI Design',
      type: 'text',
      order: 2,
      content: {
        text: `<h3>Nguyên tắc phối màu 60-30-10 trong UI/UX</h3>
<p>Một giao diện chuẩn UX cần sự cân bằng màu sắc:</p>
<ul>
  <li><strong>60% Màu chủ đạo (Dominant color):</strong> Thường là màu nền trắng/xám nhẹ hoặc dark mode slate.</li>
  <li><strong>30% Màu thứ cấp (Secondary color):</strong> Khung viền, thẻ card, văn bản và menu điều hướng.</li>
  <li><strong>10% Màu điểm nhấn (Accent color):</strong> Các nút Call to Action (CTA), nút mua sắm, trạng thái quan trọng.</li>
</ul>`,
      },
      isPreview: true,
      isPublished: true,
    },
    {
      sectionId: section2_2._id,
      courseId: course2!._id,
      title: '3. Thành thạo Auto Layout 5.0 và Responsive Design',
      type: 'video',
      order: 1,
      content: {
        videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
        videoProvider: 'upload',
        videoDuration: 780,
      },
      isPreview: false,
      isPublished: true,
    },
  ]);

  // Cập nhật lại số lượng bài học cho 2 khóa học
  await Course.findByIdAndUpdate(course1!._id, { totalLessons: 5 });
  await Course.findByIdAndUpdate(course2!._id, { totalLessons: 3 });

  console.log(`   ✅ Created sections and lessons`);

  // ─── Create Enrollments ───────────────────────────────────────────────────

  console.log('🎓 Creating enrollments...');

  await Enrollment.insertMany([
    {
      userId: student1!._id,
      courseId: course1!._id,
      status: 'active',
      price: 299000,
      enrolledAt: new Date(),
    },
    {
      userId: student2!._id,
      courseId: course1!._id,
      status: 'active',
      price: 299000,
      enrolledAt: new Date(),
    },
    {
      userId: student1!._id,
      courseId: course2!._id,
      status: 'active',
      price: 0,
      enrolledAt: new Date(),
    },
  ]);

  console.log(`   ✅ Created ${3} enrollments`);

  // ─── Summary ──────────────────────────────────────────────────────────────

  console.log('');
  console.log('🎉 Seed completed successfully!');
  console.log('');
  console.log('📧 Test Accounts (all passwords are NOT functional yet):');
  console.log('   superadmin@lms.dev — Super Admin');
  console.log('   admin@lms.dev      — Admin');
  console.log('   instructor1@lms.dev — Instructor (Trần Văn Minh)');
  console.log('   instructor2@lms.dev — Instructor (Lê Thị Hoa)');
  console.log('   student1@lms.dev   — Student (active)');
  console.log('   student2@lms.dev   — Student (active)');
  console.log('   student3@lms.dev   — Student (pending verification)');
  console.log('');
  console.log(`⚠️  NOTE: Passwords for all accounts are set to: ${DEFAULT_PASSWORD}`);

  await mongoose.connection.close();
  process.exit(0);
};

seed().catch((error: Error) => {
  console.error('❌ Seed failed:', error.message);
  mongoose.connection.close().catch(() => {});
  process.exit(1);
});
