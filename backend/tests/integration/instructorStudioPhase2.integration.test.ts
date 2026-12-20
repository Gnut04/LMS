/**
 * backend/tests/integration/instructorStudioPhase2.integration.test.ts
 *
 * Integration tests for Instructor Studio Phase 2:
 * 1. Direct-to-R2 presign-video (RBAC, validation, local fallback, R2 presign) & auto course.totalDuration
 * 2. Curriculum reorder (PATCH /courses/:courseId/sections/reorder) + cross-course IDOR block
 * 3. Instructor onboarding rejection reason & re-apply (POST /users/apply-instructor, no self-promotion)
 * 4. Instructor Q&A Inbox (unanswered/answered/courseId) & Pin (cross-course IDOR block)
 * 5. Instructor Reviews Center (GET /courses/instructor/reviews & PATCH /:courseId/reviews/:reviewId/reply + IDOR block)
 * 6. QuizAttempt persistence (attemptNumber 1 -> 2), Learning Analytics & Paid Transactions reconciliation
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { QuizAttempt } from '../../src/modules/quizzes/quizAttempt.model';
import { EmailService } from '../../src/services/email.service';
import * as s3Utils from '../../src/utils/s3';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Instructor Studio Phase 2 (R2 Presign, Reorder, Onboarding, Q&A, Reviews, Analytics)', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
    jest.spyOn(EmailService, 'sendInstructorApprovalEmail').mockResolvedValue(undefined as any);
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createAndLoginUser(
    email: string,
    role: 'student' | 'instructor' | 'admin',
    instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected'
  ) {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      instructorStatus: instructorStatus ?? (role === 'instructor' ? 'approved' : 'none'),
      profile: { firstName: role, lastName: 'Phase2' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  async function createCategory(slug = 'phase2-cat') {
    return Category.create({
      name: 'Phase 2 Category',
      slug,
      isActive: true,
    });
  }

  it('1. validates presign-video RBAC/file checks/fallback and auto-recalculates course.totalDuration on lesson CRUD', async () => {
    const instA = await createAndLoginUser('instA.r2@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.r2@test.com', 'instructor');
    const student = await createAndLoginUser('stu.r2@test.com', 'student');
    const cat = await createCategory('cat-r2');

    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'R2 & Duration Course', categoryId: cat._id.toString(), price: 300000 });
    const courseId = courseRes.body.data._id as string;

    // Student blocked (403)
    const stuPresign = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ fileName: 'vid.mp4', contentType: 'video/mp4', fileSize: 1024 });
    expect(stuPresign.status).toBe(403);

    // Invalid extension (400)
    const badExt = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ fileName: 'malware.exe', contentType: 'video/mp4', fileSize: 1024 });
    expect(badExt.status).toBe(400);

    // Oversized > 2GB (413)
    const tooBig = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ fileName: 'huge.mp4', contentType: 'video/mp4', fileSize: 3 * 1024 * 1024 * 1024 });
    expect(tooBig.status).toBe(413);

    // Cross-instructor courseId blocked (403)
    const idorPresign = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${instB.token}`)
      .send({ fileName: 'vid.mp4', contentType: 'video/mp4', fileSize: 5000, courseId });
    expect(idorPresign.status).toBe(403);

    // Fallback { mode: 'local' } when R2 not configured
    jest.spyOn(s3Utils, 'generateVideoPresignedUploadUrl').mockResolvedValueOnce({ mode: 'local' });
    const localRes = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ fileName: 'lecture.mp4', contentType: 'video/mp4', fileSize: 5000, courseId });
    expect(localRes.status).toBe(200);
    expect(localRes.body.data.mode).toBe('local');

    // Direct R2 mode
    jest.spyOn(s3Utils, 'generateVideoPresignedUploadUrl').mockResolvedValueOnce({
      mode: 'r2',
      presignedUrl: 'https://r2.example.com/signed-put',
      fileKey: `videos/${courseId}/123-lecture.mp4`,
      canonicalUrl: `/api/v1/media/videos/${courseId}/123-lecture.mp4`,
      expiresIn: 3600,
    });
    const r2Res = await request(app)
      .post('/api/v1/upload/presign-video')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ fileName: 'lecture.mp4', contentType: 'video/mp4', fileSize: 5000, courseId });
    expect(r2Res.status).toBe(200);
    expect(r2Res.body.data.mode).toBe('r2');
    expect(r2Res.body.data.canonicalUrl).toBe(`/api/v1/media/videos/${courseId}/123-lecture.mp4`);

    // Auto totalDuration calculation across create / update / delete
    const secRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Section 1', order: 1 });
    const secId = secRes.body.data._id as string;

    const l1 = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${secId}/lessons`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Vid 1', type: 'video', content: { videoUrl: '/api/v1/media/videos/1.mp4', videoDuration: 120 } });
    const l2 = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${secId}/lessons`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Vid 2', type: 'video', content: { videoUrl: '/api/v1/media/videos/2.mp4', videoDuration: 180 } });
    expect(l1.status).toBe(201);
    expect(l2.status).toBe(201);

    let courseDoc = await Course.findById(courseId).lean();
    expect(courseDoc?.totalDuration).toBe(300);

    // Update l2 duration 180 -> 240 => 360
    await request(app)
      .patch(`/api/v1/lessons/${l2.body.data._id}`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ content: { videoUrl: '/api/v1/media/videos/2.mp4', videoDuration: 240 } });

    courseDoc = await Course.findById(courseId).lean();
    expect(courseDoc?.totalDuration).toBe(360);

    // Delete l2 => 120
    jest.spyOn(s3Utils, 'deleteFileFromR2').mockResolvedValue(undefined);
    await request(app)
      .delete(`/api/v1/lessons/${l2.body.data._id}`)
      .set('Authorization', `Bearer ${instA.token}`);

    courseDoc = await Course.findById(courseId).lean();
    expect(courseDoc?.totalDuration).toBe(120);
  });

  it('2. reorders sections and lessons cleanly and blocks cross-course IDOR', async () => {
    const instA = await createAndLoginUser('instA.reorder@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.reorder@test.com', 'instructor');
    const cat = await createCategory('cat-reorder');

    const cA = await Course.create({
      title: 'Course A',
      slug: 'course-a-reorder',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: instA.user._id,
      price: 100000,
      status: 'draft',
    });
    const cB = await Course.create({
      title: 'Course B',
      slug: 'course-b-reorder',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: instB.user._id,
      price: 100000,
      status: 'draft',
    });

    const secA1 = await Section.create({ courseId: cA._id, title: 'A1', order: 1 });
    const secA2 = await Section.create({ courseId: cA._id, title: 'A2', order: 2 });
    const secB1 = await Section.create({ courseId: cB._id, title: 'B1', order: 1 });

    const lesA1 = await Lesson.create({ courseId: cA._id, sectionId: secA1._id, title: 'L1', type: 'article', order: 1, content: { text: '1' } });
    const lesA2 = await Lesson.create({ courseId: cA._id, sectionId: secA1._id, title: 'L2', type: 'article', order: 2, content: { text: '2' } });
    const lesB1 = await Lesson.create({ courseId: cB._id, sectionId: secB1._id, title: 'LB1', type: 'article', order: 1, content: { text: 'b' } });

    // Valid reorder: swap sections and swap lessons
    const okReorder = await request(app)
      .patch(`/api/v1/courses/${cA._id.toString()}/sections/reorder`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        sections: [
          { id: secA2._id.toString(), order: 1 },
          { id: secA1._id.toString(), order: 2 },
        ],
        lessons: [
          { id: lesA2._id.toString(), sectionId: secA1._id.toString(), order: 1 },
          { id: lesA1._id.toString(), sectionId: secA1._id.toString(), order: 2 },
        ],
      });
    expect(okReorder.status).toBe(200);

    const updatedSecA2 = await Section.findById(secA2._id).lean();
    const updatedLesA2 = await Lesson.findById(lesA2._id).lean();
    expect(updatedSecA2?.order).toBe(1);
    expect(updatedLesA2?.order).toBe(1);

    // IDOR: Instructor A tries to include Instructor B's sectionId -> 403
    const idorSec = await request(app)
      .patch(`/api/v1/courses/${cA._id.toString()}/sections/reorder`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        sections: [{ id: secB1._id.toString(), order: 99 }],
      });
    expect(idorSec.status).toBe(403);

    // IDOR: Instructor A tries to include Instructor B's lessonId -> 403
    const idorLes = await request(app)
      .patch(`/api/v1/courses/${cA._id.toString()}/sections/reorder`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        lessons: [{ id: lesB1._id.toString(), sectionId: secA1._id.toString(), order: 99 }],
      });
    expect(idorLes.status).toBe(403);

    const intactLesB1 = await Lesson.findById(lesB1._id).lean();
    expect(intactLesB1?.order).toBe(1);
    expect(intactLesB1?.sectionId.toString()).toBe(secB1._id.toString());
  });

  it('3. persists instructorRejectionReason and allows re-apply without self-promoting role', async () => {
    const admin = await createAndLoginUser('admin.onboard@test.com', 'admin');
    const applicant = await createAndLoginUser('applicant@test.com', 'student', 'pending');

    // Admin rejects with reason
    const rejectRes = await request(app)
      .patch(`/api/v1/admin/instructor-requests/${applicant.user._id.toString()}/reject`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Can bo sung kinh nghiem giang day va portfolio' });
    expect(rejectRes.status).toBe(200);

    // /auth/me exposes instructorRejectionReason
    const meRejected = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${applicant.token}`);
    expect(meRejected.status).toBe(200);
    expect(meRejected.body.user.instructorStatus).toBe('rejected');
    expect(meRejected.body.user.instructorRejectionReason).toBe('Can bo sung kinh nghiem giang day va portfolio');

    // Applicant re-applies via POST /users/apply-instructor
    const reapplyRes = await request(app)
      .post('/api/v1/users/apply-instructor')
      .set('Authorization', `Bearer ${applicant.token}`)
      .send({
        bio: '5 nam kinh nghiem giang day TypeScript & React',
        phone: '0909123456',
        role: 'instructor', // Attempted privilege escalation must be ignored!
      });
    expect(reapplyRes.status).toBe(200);
    expect(reapplyRes.body.data.instructorStatus).toBe('pending');
    expect(reapplyRes.body.data.instructorRejectionReason).toBeNull();
    expect(reapplyRes.body.data.role).toBe('student');

    // Duplicate apply while pending -> 409
    const dupApply = await request(app)
      .post('/api/v1/users/apply-instructor')
      .set('Authorization', `Bearer ${applicant.token}`)
      .send({ bio: 'Duplicate' });
    expect(dupApply.status).toBe(409);

    // Admin cannot apply -> 400
    const adminApply = await request(app)
      .post('/api/v1/users/apply-instructor')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ bio: 'Admin' });
    expect(adminApply.status).toBe(400);
  });

  it('4. supports Instructor Q&A Inbox filters and Pin ownership checks', async () => {
    const instA = await createAndLoginUser('instA.qa@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.qa@test.com', 'instructor');
    const student = await createAndLoginUser('stu.qa@test.com', 'student');
    const cat = await createCategory('cat-qa');

    const courseA = await Course.create({
      title: 'QA Course A',
      slug: 'qa-course-a',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: instA.user._id,
      price: 0,
      isFree: true,
      status: 'published',
    });
    const secA = await Section.create({ courseId: courseA._id, title: 'Sec 1', order: 1 });
    const lesA = await Lesson.create({
      courseId: courseA._id,
      sectionId: secA._id,
      title: 'Lesson QA',
      type: 'article',
      order: 1,
      isPreview: true,
      content: { text: 'Hello' },
    });

    await Enrollment.create({ userId: student.user._id, courseId: courseA._id, price: 0, status: 'active' });

    // Student asks 2 questions
    const q1 = await request(app)
      .post(`/api/v1/lessons/${lesA._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: courseA._id.toString(), content: 'Cau hoi 1 chua tra loi?' });
    const q2 = await request(app)
      .post(`/api/v1/lessons/${lesA._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: courseA._id.toString(), content: 'Cau hoi 2 se duoc tra loi?' });
    expect(q1.status).toBe(201);
    expect(q2.status).toBe(201);

    // Instructor A replies to q2
    const replyRes = await request(app)
      .post(`/api/v1/lessons/${lesA._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        courseId: courseA._id.toString(),
        parentId: q2.body.data._id,
        content: 'Day la cau tra loi tu giang vien!',
      });
    expect(replyRes.status).toBe(201);

    // Inbox unanswered filter -> returns only q1
    const unansweredRes = await request(app)
      .get(`/api/v1/discussions/instructor/inbox?status=unanswered&courseId=${courseA._id.toString()}`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(unansweredRes.status).toBe(200);
    expect(unansweredRes.body.data.items.length).toBe(1);
    expect(unansweredRes.body.data.items[0]._id).toBe(q1.body.data._id);
    expect(unansweredRes.body.data.summary).toEqual({
      totalAll: 2,
      unansweredCount: 1,
      answeredCount: 1,
    });

    // Inbox answered filter -> returns only q2
    const answeredRes = await request(app)
      .get('/api/v1/discussions/instructor/inbox?status=answered')
      .set('Authorization', `Bearer ${instA.token}`);
    expect(answeredRes.status).toBe(200);
    expect(answeredRes.body.data.items.length).toBe(1);
    expect(answeredRes.body.data.items[0]._id).toBe(q2.body.data._id);

    // Pin ownership: Instructor B blocked (403); Instructor A succeeds (200)
    const idorPin = await request(app)
      .patch(`/api/v1/discussions/${q1.body.data._id}/pin`)
      .set('Authorization', `Bearer ${instB.token}`);
    expect(idorPin.status).toBe(403);

    const ownerPin = await request(app)
      .patch(`/api/v1/discussions/${q1.body.data._id}/pin`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(ownerPin.status).toBe(200);
    expect(ownerPin.body.data.isPinned).toBe(true);
  });

  it('5. supports Instructor Reviews Center filters and official reply with IDOR protection', async () => {
    const instA = await createAndLoginUser('instA.rev@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.rev@test.com', 'instructor');
    const student = await createAndLoginUser('stu.rev@test.com', 'student');
    const cat = await createCategory('cat-rev');

    const courseA = await Course.create({
      title: 'Reviews Course A',
      slug: 'reviews-course-a',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: instA.user._id,
      price: 200000,
      status: 'published',
    });

    await Enrollment.create({ userId: student.user._id, courseId: courseA._id, price: 200000, status: 'active' });

    const submitRev = await request(app)
      .post(`/api/v1/courses/${courseA._id.toString()}/reviews`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ rating: 5, comment: 'Khoa hoc rat hay va de hieu!' });
    expect(submitRev.status).toBe(200);
    const reviewId = submitRev.body.data.review._id as string;

    // Unreplied filter
    const unrepliedList = await request(app)
      .get('/api/v1/courses/instructor/reviews?replied=false&rating=5')
      .set('Authorization', `Bearer ${instA.token}`);
    expect(unrepliedList.status).toBe(200);
    expect(unrepliedList.body.data.reviews.length).toBe(1);
    expect(unrepliedList.body.data.summary.unrepliedCount).toBe(1);

    // IDOR: Instructor B cannot reply to Instructor A's course review (403)
    const idorReply = await request(app)
      .patch(`/api/v1/courses/${courseA._id.toString()}/reviews/${reviewId}/reply`)
      .set('Authorization', `Bearer ${instB.token}`)
      .send({ content: 'Fake reply' });
    expect(idorReply.status).toBe(403);

    // Owner replies cleanly
    const okReply = await request(app)
      .patch(`/api/v1/courses/${courseA._id.toString()}/reviews/${reviewId}/reply`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ content: 'Cam on ban da danh gia 5 sao!' });
    expect(okReply.status).toBe(200);
    expect(okReply.body.data.instructorReply.content).toBe('Cam on ban da danh gia 5 sao!');

    // Replied filter now includes it
    const repliedList = await request(app)
      .get('/api/v1/courses/instructor/reviews?replied=true')
      .set('Authorization', `Bearer ${instA.token}`);
    expect(repliedList.status).toBe(200);
    expect(repliedList.body.data.reviews.length).toBe(1);
    expect(repliedList.body.data.summary.repliedCount).toBe(1);
  });

  it('6. persists QuizAttempt with incrementing attemptNumber and returns accurate Learning Analytics & Transactions', async () => {
    const inst = await createAndLoginUser('inst.analytics@test.com', 'instructor');
    const stu1 = await createAndLoginUser('stu1.analytics@test.com', 'student');
    const stu2 = await createAndLoginUser('stu2.analytics@test.com', 'student');
    const cat = await createCategory('cat-analytics');

    const course = await Course.create({
      title: 'Analytics & Transactions Course',
      slug: 'analytics-tx-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 500000,
      isFree: false,
      status: 'published',
      totalLessons: 1,
    });

    const sec = await Section.create({ courseId: course._id, title: 'Exam Section', order: 1 });
    const quizLesson = await Lesson.create({
      courseId: course._id,
      sectionId: sec._id,
      title: 'Final Quiz',
      type: 'quiz',
      order: 1,
      content: {},
    });

    const saveQuiz = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Final Exam',
        passingScore: 80,
        questions: [
          { question: '1+1=?', options: ['1', '2'], correctOption: 1 },
        ],
      });
    const qId = saveQuiz.body.data.questions[0]._id as string;

    // 2 paid enrollments: stu1 (active -> will pass quiz -> completed), stu2 (active)
    await Enrollment.create({ userId: stu1.user._id, courseId: course._id, price: 500000, status: 'active' });
    await Enrollment.create({ userId: stu2.user._id, courseId: course._id, price: 500000, status: 'active' });

    // Attempt 1: stu1 fails (0%)
    const attempt1 = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${stu1.token}`)
      .send({ answers: { [qId]: 0 } });
    expect(attempt1.status).toBe(200);
    expect(attempt1.body.data.passed).toBe(false);

    // Attempt 2: stu1 passes (100%) -> marks course completed
    const attempt2 = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${stu1.token}`)
      .send({ answers: { [qId]: 1 } });
    expect(attempt2.status).toBe(200);
    expect(attempt2.body.data.passed).toBe(true);

    // Verify 2 QuizAttempt docs saved in MongoDB
    const attempts = await QuizAttempt.find({ userId: stu1.user._id, courseId: course._id })
      .sort({ attemptNumber: 1 })
      .lean();
    expect(attempts.length).toBe(2);
    expect(attempts[0].attemptNumber).toBe(1);
    expect(attempts[0].score).toBe(0);
    expect(attempts[0].passed).toBe(false);
    expect(attempts[1].attemptNumber).toBe(2);
    expect(attempts[1].score).toBe(100);
    expect(attempts[1].passed).toBe(true);
    expect(attempts[1].lessonId?.toString()).toBe(quizLesson._id.toString());

    // Learning Analytics API
    const analyticsRes = await request(app)
      .get('/api/v1/courses/instructor/analytics')
      .set('Authorization', `Bearer ${inst.token}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.summary.totalEnrollments).toBe(2);
    expect(analyticsRes.body.data.summary.completedStudents).toBe(1);
    expect(analyticsRes.body.data.summary.activeStudents).toBe(1);
    expect(analyticsRes.body.data.summary.completionRate).toBe(50);
    expect(analyticsRes.body.data.summary.quizAttemptsCount).toBe(2);
    expect(analyticsRes.body.data.summary.avgQuizScore).toBe(50);
    expect(analyticsRes.body.data.summary.quizPassRate).toBe(50);

    // Instructor Paid Transactions API matches PayoutService revenue analytics 100%
    const [txRes, revRes] = await Promise.all([
      request(app)
        .get(`/api/v1/payouts/instructor/transactions?page=1&limit=10&courseId=${course._id.toString()}`)
        .set('Authorization', `Bearer ${inst.token}`),
      request(app)
        .get('/api/v1/payouts/instructor/analytics')
        .set('Authorization', `Bearer ${inst.token}`),
    ]);
    expect(txRes.status).toBe(200);
    expect(revRes.status).toBe(200);
    expect(txRes.body.data.transactions.length).toBe(2);
    expect(txRes.body.data.summary.totalGross).toBe(1000000);
    expect(txRes.body.data.summary.totalPlatformFee).toBe(200000);
    expect(txRes.body.data.summary.totalInstructorEarned).toBe(800000);
    expect(txRes.body.data.summary.totalInstructorEarned).toBe(revRes.body.data.totalInstructorEarned);
  });
});
