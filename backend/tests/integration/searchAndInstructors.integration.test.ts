/**
 * backend/tests/integration/searchAndInstructors.integration.test.ts
 *
 * Integration tests for:
 * 1. GET /api/v1/users/instructors (Vietnamese 2-way search, bio search, active/instructor filtering, PII protection, stats & sorting)
 * 2. GET /api/v1/courses (search by instructor name, draft/archived exclusion, special regex characters like "c++ (2026)")
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Instructor Discovery & Hardened Course Search', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function seedDataset() {
    const passwordHash = await hashPassword('Password123!');
    const category = await Category.create({
      name: 'Lập trình',
      slug: 'lap-trinh',
      isActive: true,
    });

    // 1. Active approved Instructor A (popular + rated)
    const instA = await User.create({
      email: 'nguyenvana@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      instructorStatus: 'approved',
      profile: {
        firstName: 'Nguyễn Văn',
        lastName: 'An',
        bio: 'Chuyên gia Node.js và TypeScript thực chiến',
        phone: '0901112222',
        avatar: 'https://example.com/an.png',
      },
    });

    // 2. Active approved Instructor B (more courses, no ratings yet -> averageRating must be 0, NOT 5.0)
    const instB = await User.create({
      email: 'tranthib@test.com',
      passwordHash,
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      instructorStatus: 'approved',
      profile: {
        firstName: 'Trần Thị',
        lastName: 'Bình',
        bio: 'Giảng viên thiết kế UI/UX và Figma',
        phone: '0903334444',
      },
    });

    // 3. Hidden accounts: student, banned instructor, pending instructor, rejected instructor, soft-deleted instructor
    await User.create([
      {
        email: 'student.hidden@test.com',
        passwordHash,
        role: 'student',
        status: 'active',
        emailVerified: true,
        instructorStatus: 'none',
        profile: { firstName: 'Nguyễn Văn', lastName: 'Học Viên' },
      },
      {
        email: 'banned.inst@test.com',
        passwordHash,
        role: 'instructor',
        status: 'banned',
        emailVerified: true,
        instructorStatus: 'approved',
        profile: { firstName: 'Nguyễn Văn', lastName: 'Bị Khóa' },
      },
      {
        email: 'pending.inst@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        instructorStatus: 'pending',
        profile: { firstName: 'Nguyễn Văn', lastName: 'Chờ Duyệt' },
      },
      {
        email: 'rejected.inst@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        instructorStatus: 'rejected',
        profile: { firstName: 'Nguyễn Văn', lastName: 'Từ Chối' },
      },
      {
        email: 'deleted.inst@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        instructorStatus: 'approved',
        deletedAt: new Date(),
        profile: { firstName: 'Nguyễn Văn', lastName: 'Đã Xóa' },
      },
    ]);

    // Courses for Instructor A: 1 published (120 students, rating 4.8 with 10 reviews) + 1 draft
    await Course.create([
      {
        title: 'Node.js & C++ (2026) Backend Mastery',
        slug: 'nodejs-cpp-2026-backend-mastery',
        description: 'Xây dựng hệ thống Backend hiệu năng cao',
        shortDescription: 'Backend thực chiến',
        thumbnail: 'https://example.com/c1.png',
        categoryId: category._id,
        instructorId: instA._id,
        price: 500000,
        isFree: false,
        status: 'published',
        enrollmentCount: 120,
        rating: 4.8,
        ratingCount: 10,
      },
      {
        title: 'Draft Secret Course by An',
        slug: 'draft-secret-course-an',
        description: 'Chưa xuất bản',
        shortDescription: 'Draft',
        thumbnail: 'https://example.com/c2.png',
        categoryId: category._id,
        instructorId: instA._id,
        price: 500000,
        isFree: false,
        status: 'draft',
        enrollmentCount: 999,
      },
    ]);

    // Courses for Instructor B: 2 published (15 students total, 0 reviews)
    await Course.create([
      {
        title: 'Figma UI Cơ Bản',
        slug: 'figma-ui-co-ban',
        description: 'Thiết kế giao diện với Figma',
        shortDescription: 'Figma',
        thumbnail: 'https://example.com/b1.png',
        categoryId: category._id,
        instructorId: instB._id,
        price: 0,
        isFree: true,
        status: 'published',
        enrollmentCount: 10,
        rating: 0,
        ratingCount: 0,
      },
      {
        title: 'Design System Chuyên Sâu',
        slug: 'design-system-chuyen-sau',
        description: 'Xây dựng Design System',
        shortDescription: 'Design System',
        thumbnail: 'https://example.com/b2.png',
        categoryId: category._id,
        instructorId: instB._id,
        price: 300000,
        isFree: false,
        status: 'published',
        enrollmentCount: 5,
        rating: 0,
        ratingCount: 0,
      },
    ]);

    return { instA, instB, category };
  }

  it('searches instructors with Vietnamese accent-insensitive matching, filters out non-active/non-approved accounts, protects PII, and computes accurate stats/sorting', async () => {
    const { instA, instB } = await seedDataset();

    // 1. List all eligible instructors (default sort: popular -> instA first with 120 students, instB second with 15)
    const allRes = await request(app).get('/api/v1/users/instructors');
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.pagination.total).toBe(2);
    const list = allRes.body.data.instructors;
    expect(list.length).toBe(2);
    expect(list[0].id).toBe(instA._id.toString());
    expect(list[0].publishedCoursesCount).toBe(1); // Draft course excluded!
    expect(list[0].totalStudents).toBe(120);
    expect(list[0].averageRating).toBe(4.8);

    // Instructor B has 2 published courses, 15 students, and 0 reviews -> averageRating must be 0 (not fake 5.0)
    expect(list[1].id).toBe(instB._id.toString());
    expect(list[1].publishedCoursesCount).toBe(2);
    expect(list[1].totalStudents).toBe(15);
    expect(list[1].averageRating).toBe(0);

    // PII protection: must NEVER expose passwordHash, phone, emailVerificationToken, dateOfBirth
    expect(list[0].passwordHash).toBeUndefined();
    expect(list[0].profile?.phone).toBeUndefined();
    expect(list[0].email).toBeUndefined();

    // 2. Sort by courses -> instB (2 courses) comes first
    const byCoursesRes = await request(app).get('/api/v1/users/instructors?sort=courses');
    expect(byCoursesRes.status).toBe(200);
    expect(byCoursesRes.body.data.instructors[0].id).toBe(instB._id.toString());

    // 3. Vietnamese accent-insensitive search by name ("Nguyen Van An" -> matches "Nguyễn Văn An")
    const byNameRes = await request(app).get('/api/v1/users/instructors?q=Nguyen+Van+An');
    expect(byNameRes.status).toBe(200);
    expect(byNameRes.body.data.instructors.length).toBe(1);
    expect(byNameRes.body.data.instructors[0].id).toBe(instA._id.toString());

    // 4. Search by bio ("figma" -> matches Trần Thị Bình)
    const byBioRes = await request(app).get('/api/v1/users/instructors?q=figma');
    expect(byBioRes.status).toBe(200);
    expect(byBioRes.body.data.instructors.length).toBe(1);
    expect(byBioRes.body.data.instructors[0].id).toBe(instB._id.toString());
  });

  it('finds published courses by instructor name and handles special regex characters safely without 500 error', async () => {
    await seedDataset();

    // 1. Search courses by instructor name ("Nguyen Van An") -> returns ONLY published course by An (draft excluded)
    const byInstructorName = await request(app).get('/api/v1/courses?q=Nguyen+Van+An');
    expect(byInstructorName.status).toBe(200);
    expect(byInstructorName.body.courses.length).toBe(1);
    expect(byInstructorName.body.courses[0].slug).toBe('nodejs-cpp-2026-backend-mastery');
    expect(byInstructorName.body.courses[0].instructorId?.profile?.avatar).toBe('https://example.com/an.png');

    // 2. Special Regex characters ("c++ (2026)") -> 200 OK, no MongoServerError regex crash
    const specialCharsRes = await request(app).get('/api/v1/courses?q=' + encodeURIComponent('c++ (2026)'));
    expect(specialCharsRes.status).toBe(200);
    expect(specialCharsRes.body.courses.length).toBe(1);
    expect(specialCharsRes.body.courses[0].slug).toBe('nodejs-cpp-2026-backend-mastery');

    // 3. Malformed pagination params (?page=abc&limit=9999) safely clamped
    const badPageRes = await request(app).get('/api/v1/courses?page=abc&limit=9999');
    expect(badPageRes.status).toBe(200);
    expect(badPageRes.body.pagination.page).toBe(1);
    expect(badPageRes.body.pagination.limit).toBe(50);
  });
});
