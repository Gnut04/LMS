/**
 * backend/tests/integration/notificationDeepLink.integration.test.ts
 * Verifies standardized Notification Deep-Links across Discussion, Review, Course, Payout, Order, Admin
 * and focusId pagination anti-miss + AdminService.getInstructorRequests(status='all') on isolated lms_test.
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Notification } from '../../src/modules/notifications/notification.model';
import { ReviewService } from '../../src/modules/reviews/review.service';
import { AdminService } from '../../src/modules/admin/admin.service';
import { PayoutService } from '../../src/modules/payouts/payout.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Notification Deep-Linking & focusId Anti-Miss', () => {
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

  async function loginAs(email: string, password = 'Password123!') {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.accessToken as string;
  }

  async function seedFixture() {
    const passwordHash = await hashPassword('Password123!');
    const [admin, instructor, student1, student2] = await Promise.all([
      User.create({
        email: 'admin.dl@test.com',
        passwordHash,
        role: 'admin',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'Admin', lastName: 'DL' },
      }),
      User.create({
        email: 'inst.dl@test.com',
        passwordHash,
        role: 'instructor',
        status: 'active',
        emailVerified: true,
        instructorStatus: 'approved',
        profile: { firstName: 'GiangVien', lastName: 'DL' },
      }),
      User.create({
        email: 'stu1.dl@test.com',
        passwordHash,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'HocVien', lastName: 'Mot' },
      }),
      User.create({
        email: 'stu2.dl@test.com',
        passwordHash,
        role: 'student',
        status: 'active',
        emailVerified: true,
        profile: { firstName: 'HocVien', lastName: 'Hai' },
      }),
    ]);

    const category = await Category.create({
      name: 'Backend Architecture',
      slug: 'backend-arch-dl',
      isActive: true,
    });

    const course = await Course.create({
      title: 'Deep Link Course',
      slug: 'deep-link-course',
      description: 'Course for deep link verification',
      instructorId: instructor._id,
      categoryId: category._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    const section = await Section.create({
      courseId: course._id,
      title: 'Chương 1',
      order: 1,
    });

    const lesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Bài 1: Express Middleware',
      type: 'article',
      order: 1,
      content: { text: 'Nội dung bài học' },
    });

    await Enrollment.create([
      {
        userId: student1._id,
        courseId: course._id,
        price: 500000,
        status: 'active',
      },
      {
        userId: student2._id,
        courseId: course._id,
        price: 500000,
        status: 'active',
      },
    ]);

    const [adminToken, instToken, stu1Token, stu2Token] = await Promise.all([
      loginAs('admin.dl@test.com'),
      loginAs('inst.dl@test.com'),
      loginAs('stu1.dl@test.com'),
      loginAs('stu2.dl@test.com'),
    ]);

    return {
      admin,
      instructor,
      student1,
      student2,
      course,
      lesson,
      adminToken,
      instToken,
      stu1Token,
      stu2Token,
    };
  }

  it('generates exact deep-links for Q&A questions/replies and course reviews without spamming on review update', async () => {
    const { instructor, student1, course, lesson, instToken, stu1Token } = await seedFixture();

    // 1. Student asks a question -> instructor gets qa_question with lessonId, tab=qa, discussionId + lesson title
    const qRes = await request(app)
      .post(`/api/v1/lessons/${lesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${stu1Token}`)
      .send({ content: 'Thầy cho em hỏi về next(err) trong Express?' });
    expect(qRes.status).toBe(201);
    const questionId = qRes.body.data._id as string;

    const qNotif = await Notification.findOne({
      userId: instructor._id,
      type: 'qa_question',
    }).lean();
    expect(qNotif).not.toBeNull();
    expect(qNotif?.link).toBe(
      `/courses/${course.slug}/learn?lessonId=${lesson._id.toString()}&tab=qa&discussionId=${questionId}`
    );
    expect(qNotif?.message).toContain('Bài 1: Express Middleware');

    // 2. Instructor replies -> student gets qa_reply with lessonId, tab=qa, discussionId, replyId
    const rRes = await request(app)
      .post(`/api/v1/lessons/${lesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({ content: 'Khi gọi next(err), Express sẽ chuyển tới error middleware.', parentId: questionId });
    expect(rRes.status).toBe(201);
    const replyId = rRes.body.data._id as string;

    const rNotif = await Notification.findOne({
      userId: student1._id,
      type: 'qa_reply',
    }).lean();
    expect(rNotif).not.toBeNull();
    expect(rNotif?.link).toBe(
      `/courses/${course.slug}/learn?lessonId=${lesson._id.toString()}&tab=qa&discussionId=${questionId}&replyId=${replyId}`
    );
    expect(rNotif?.message).toContain('Bài 1: Express Middleware');

    // 3. Student creates review -> instructor gets 1 course_review notification with /instructor/reviews?reviewId=...
    const rev1 = await ReviewService.createOrUpdateReview(student1._id.toString(), course._id.toString(), {
      rating: 5,
      comment: 'Khóa học rất dễ hiểu!',
    });
    const reviewId = rev1.review._id.toString();

    // Update same review -> MUST NOT create duplicate notification
    await ReviewService.createOrUpdateReview(student1._id.toString(), course._id.toString(), {
      rating: 4,
      comment: 'Cập nhật lại nhận xét.',
    });

    const instReviewNotifs = await Notification.find({
      userId: instructor._id,
      type: 'course_review',
    }).lean();
    expect(instReviewNotifs).toHaveLength(1);
    expect(instReviewNotifs[0].link).toBe(`/instructor/reviews?reviewId=${reviewId}`);

    // 4. Instructor replies to review -> student gets course_review notification with /courses/:slug?reviewId=...
    await ReviewService.replyToReview(
      instructor._id.toString(),
      'instructor',
      course._id.toString(),
      reviewId,
      'Cảm ơn bạn đã góp ý!'
    );

    const stuReviewNotif = await Notification.findOne({
      userId: student1._id,
      type: 'course_review',
    }).lean();
    expect(stuReviewNotif).not.toBeNull();
    expect(stuReviewNotif?.link).toBe(`/courses/${course.slug}?reviewId=${reviewId}`);
  });

  it('supports focusId pagination anti-miss and AdminService.getInstructorRequests(status="all")', async () => {
    const { instructor, student1, student2, course } = await seedFixture();

    // Create 2 reviews, request page=1&limit=1 with focusId pointing to the older review
    const revOld = await ReviewService.createOrUpdateReview(student1._id.toString(), course._id.toString(), {
      rating: 5,
      comment: 'Old review',
    });
    await new Promise((r) => setTimeout(r, 20));
    await ReviewService.createOrUpdateReview(student2._id.toString(), course._id.toString(), {
      rating: 4,
      comment: 'New review',
    });

    const oldReviewId = revOld.review._id.toString();
    const courseReviewsPage1 = await ReviewService.getCourseReviews(course._id.toString(), 1, 1, oldReviewId);
    expect(courseReviewsPage1.reviews.some((r: any) => r._id.toString() === oldReviewId)).toBe(true);

    const instReviewsPage1 = await ReviewService.getInstructorReviews(instructor._id.toString(), {
      page: 1,
      limit: 1,
      focusId: oldReviewId,
    });
    expect(instReviewsPage1.reviews.some((r: any) => r._id.toString() === oldReviewId)).toBe(true);

    // AdminService.getInstructorRequests supports status='all' + focusId
    const reqRes = await AdminService.getInstructorRequests({
      status: 'all',
      page: 1,
      limit: 1,
      focusId: instructor._id.toString(),
    });
    expect(reqRes.users.some((u: any) => u._id.toString() === instructor._id.toString())).toBe(true);

    // PayoutService.getInstructorTransactions supports focusId
    const enrollments = await Enrollment.find({ courseId: course._id }).sort({ createdAt: 1 }).lean();
    const oldestEnrollmentId = enrollments[0]._id.toString();
    const txRes = await PayoutService.getInstructorTransactions(instructor._id.toString(), {
      page: 1,
      limit: 1,
      focusId: oldestEnrollmentId,
    });
    expect(txRes.transactions.some((t) => t._id === oldestEnrollmentId)).toBe(true);
  });
});
