/**
 * backend/tests/integration/instructorStudioSecurity.integration.test.ts
 *
 * Integration tests covering Instructor Studio P0/P1/P2 Security, Data Integrity & Finance:
 * 1. [P0-STUDIO-01] Block instructor self-publish bypass; allow unpublish (published -> draft) only.
 * 2. [P0-STUDIO-02] Strip ?token=... from internal media URLs; never delete original R2 file when key matches.
 * 3. [P0-STUDIO-03] & [P0-STUDIO-05] Hide paid lesson content on GET /lessons; block unenrolled Quiz submit; enforce upload folder RBAC.
 * 4. [P0-STUDIO-04] Block cross-course Section IDOR on PATCH/DELETE /courses/:courseId/sections/:id.
 * 5. [P1] Allow completed enrollments to keep full access (even when archived); block hard-deleting sections/lessons when enrolled students exist (409).
 * 6. [P1] Sync price & isFree accurately on Course update.
 * 7. [P2] Atomic cancel pending payout (concurrent requests restore reservedBalance once, cross-instructor blocked with 403).
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { InstructorWallet } from '../../src/modules/payouts/instructorWallet.model';
import * as s3Utils from '../../src/utils/s3';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

// Valid 1x1 PNG binary signature for upload RBAC test
const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Valid minimal MP4 ftyp header for upload RBAC test
const VALID_MP4_BUFFER = Buffer.from(
  '000000186674797069736f6d0000020069736f6d69736f32',
  'hex'
);

describe('Integration: Instructor Studio Security, R2 Data Safety & Payout Cancellation', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createAndLoginUser(email: string, role: 'student' | 'instructor' | 'admin') {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      instructorStatus: role === 'instructor' ? 'approved' : 'none',
      profile: { firstName: role, lastName: 'StudioTest' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  async function createCategory(slug = 'studio-sec-cat') {
    return Category.create({
      name: 'Studio Security Category',
      slug,
      isActive: true,
    });
  }

  it('[P0-STUDIO-01] blocks instructor self-publish on draft/pending_review/rejected and only allows unpublishing published -> draft', async () => {
    const admin = await createAndLoginUser('admin.p01@test.com', 'admin');
    const inst = await createAndLoginUser('inst.p01@test.com', 'instructor');
    const cat = await createCategory('cat-p01');

    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Course Self Publish Guard',
        categoryId: cat._id.toString(),
        price: 300000,
      });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.data._id as string;

    // 1. Draft -> self-publish must be rejected (403)
    const draftPub = await request(app)
      .patch(`/api/v1/courses/${courseId}/publish`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(draftPub.status).toBe(403);

    // Add section + lesson and submit for review
    const secRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ title: 'Section 1', order: 1 });
    const secId = secRes.body.data._id as string;

    await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${secId}/lessons`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Lesson 1',
        type: 'article',
        content: { text: 'Hello content' },
      });

    const submitRes = await request(app)
      .patch(`/api/v1/courses/${courseId}/submit-for-review`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(submitRes.status).toBe(200);

    // 2. pending_review -> self-publish must be rejected (403)
    const pendingPub = await request(app)
      .patch(`/api/v1/courses/${courseId}/publish`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(pendingPub.status).toBe(403);

    // Admin rejects -> rejected -> self-publish must still be rejected (403)
    await request(app)
      .patch(`/api/v1/admin/courses/${courseId}/reject`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Bo sung mo ta chi tiet' });

    const rejectedPub = await request(app)
      .patch(`/api/v1/courses/${courseId}/publish`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(rejectedPub.status).toBe(403);

    // Resubmit & Admin approves -> published
    await request(app)
      .patch(`/api/v1/courses/${courseId}/submit-for-review`)
      .set('Authorization', `Bearer ${inst.token}`);
    const approveRes = await request(app)
      .patch(`/api/v1/admin/courses/${courseId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(approveRes.status).toBe(200);

    // 3. published -> PATCH /publish unpublishes back to draft (200)
    const unpublishRes = await request(app)
      .patch(`/api/v1/courses/${courseId}/publish`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(unpublishRes.status).toBe(200);
    expect(unpublishRes.body.data.status).toBe('draft');
  });

  it('[P0-STUDIO-02] preserves R2 video file when updating lesson with ?token=... query string and strips token in DB', async () => {
    const inst = await createAndLoginUser('inst.p02@test.com', 'instructor');
    const cat = await createCategory('cat-p02');
    const deleteSpy = jest.spyOn(s3Utils, 'deleteFileFromR2').mockResolvedValue(undefined);

    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ title: 'R2 Video Safety Course', categoryId: cat._id.toString(), price: 200000 });
    const courseId = courseRes.body.data._id as string;

    const secRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ title: 'Video Section', order: 1 });
    const secId = secRes.body.data._id as string;

    const createLessonRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${secId}/lessons`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Original Video Title',
        type: 'video',
        content: {
          videoUrl: '/api/v1/media/videos/lecture-original.mp4',
          duration: 185,
        },
      });
    expect(createLessonRes.status).toBe(201);
    const lessonId = createLessonRes.body.data._id as string;

    // Update lesson title while passing signed URL with ?token=...
    const updateRes = await request(app)
      .patch(`/api/v1/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Updated Video Title Only',
        type: 'video',
        content: {
          videoUrl: '/api/v1/media/videos/lecture-original.mp4?token=eyJhbGciOiJIUzI1NiJ9.temp#t=5',
        },
      });
    expect(updateRes.status).toBe(200);

    // Must NOT delete original R2 file!
    expect(deleteSpy).not.toHaveBeenCalled();

    // Stored URL in MongoDB must be clean without ?token=...
    const savedLesson = await Lesson.findById(lessonId).lean();
    expect(savedLesson?.content?.videoUrl).toBe('/api/v1/media/videos/lecture-original.mp4');
    expect(savedLesson?.content?.videoDuration).toBe(185);

    // Now replace with a genuinely DIFFERENT video file -> old file SHOULD be deleted
    const replaceRes = await request(app)
      .patch(`/api/v1/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Replaced Video File',
        type: 'video',
        content: {
          videoUrl: '/api/v1/media/videos/lecture-v2.mp4',
        },
      });
    expect(replaceRes.status).toBe(200);
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledWith('videos/lecture-original.mp4');
  });

  it('[P0-STUDIO-03 & P0-STUDIO-05] hides paid lesson content on GET /lessons, blocks unenrolled quiz submission, and restricts upload folders by role', async () => {
    const admin = await createAndLoginUser('admin.p03@test.com', 'admin');
    const inst = await createAndLoginUser('inst.p03@test.com', 'instructor');
    const unenrolledStudent = await createAndLoginUser('stu.unenrolled@test.com', 'student');
    const enrolledStudent = await createAndLoginUser('stu.enrolled@test.com', 'student');
    const cat = await createCategory('cat-p03');

    jest.spyOn(s3Utils, 'uploadBufferToR2').mockImplementation(async (_buf, name, mime, folder) => ({
      fileKey: `${folder}/mock-${name}`,
      url: `/api/v1/media/${folder}/mock-${name}`,
      fileName: name,
      fileSize: 64,
      contentType: mime,
    }));

    // 1. Upload folder RBAC: regular student blocked on 'videos' (403), allowed on 'avatars' (200)
    const studentVideoUpload = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${unenrolledStudent.token}`)
      .field('folder', 'videos')
      .attach('file', VALID_MP4_BUFFER, { filename: 'hack.mp4', contentType: 'video/mp4' });
    expect(studentVideoUpload.status).toBe(403);

    const studentAvatarUpload = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${unenrolledStudent.token}`)
      .field('folder', 'avatars')
      .attach('file', VALID_PNG_BUFFER, { filename: 'avatar.png', contentType: 'image/png' });
    expect(studentAvatarUpload.status).toBe(200);

    // 2. Paid course with 1 preview lesson, 1 paid article lesson, and 1 quiz lesson
    const course = await Course.create({
      title: 'Paid Security Course',
      slug: 'paid-security-course',
      description: 'Paid course',
      shortDescription: 'Paid',
      thumbnail: 'https://example.com/thumb.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    const section = await Section.create({
      courseId: course._id,
      title: 'Main Section',
      order: 1,
    });

    const previewLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Free Preview Lesson',
      type: 'article',
      isPreview: true,
      order: 1,
      content: { text: 'PUBLIC_PREVIEW_TEXT' },
    });

    const paidLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Paid Secret Lesson',
      type: 'article',
      isPreview: false,
      order: 2,
      content: { text: 'TOP_SECRET_PAID_CONTENT', fileUrl: '/api/v1/media/documents/secret.pdf' },
    });

    const quizLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Final Exam Quiz',
      type: 'quiz',
      isPreview: true, // Even if marked isPreview: true, submitQuiz must still require valid Enrollment
      order: 3,
      content: {},
    });

    const saveQuizRes = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Final Exam',
        passingScore: 80,
        questions: [
          {
            question: 'What is 2 + 2?',
            options: ['3', '4', '5'],
            correctOption: 1,
            explanation: '2 + 2 equals 4',
          },
        ],
      });
    expect(saveQuizRes.status).toBe(200);
    const questionId = saveQuizRes.body.data.questions[0]._id as string;

    // saveQuiz resets published course to draft for Admin re-approval ([AUD-P1-10]); re-approve for guest preview checks below
    await Course.findByIdAndUpdate(course._id, { status: 'published' });

    // Guest / unenrolled student calling GET /courses/:courseId/sections/:sectionId/lessons
    const guestLessonsRes = await request(app).get(
      `/api/v1/courses/${course._id.toString()}/sections/${section._id.toString()}/lessons`
    );
    expect(guestLessonsRes.status).toBe(200);
    const previewItem = guestLessonsRes.body.data.find((l: any) => l.title === 'Free Preview Lesson');
    const paidItem = guestLessonsRes.body.data.find((l: any) => l.title === 'Paid Secret Lesson');
    expect(previewItem.isLocked).toBe(false);
    expect(previewItem.content.text).toBe('PUBLIC_PREVIEW_TEXT');
    expect(paidItem.isLocked).toBe(true);
    expect(paidItem.content).toEqual({});

    // Unenrolled student attempting POST /quizzes/lesson/:lessonId/submit -> 403 (no detailedResults leaked)
    const unenrolledSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${unenrolledStudent.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(unenrolledSubmit.status).toBe(403);
    expect(unenrolledSubmit.body.data).toBeUndefined();

    // Enrolled student gets full lesson content & can submit quiz
    await Enrollment.create({
      userId: enrolledStudent.user._id,
      courseId: course._id,
      price: 500000,
      status: 'active',
    });

    const enrolledLessonsRes = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/sections/${section._id.toString()}/lessons`)
      .set('Authorization', `Bearer ${enrolledStudent.token}`);
    expect(enrolledLessonsRes.status).toBe(200);
    const unlockedPaidItem = enrolledLessonsRes.body.data.find((l: any) => l.title === 'Paid Secret Lesson');
    expect(unlockedPaidItem.isLocked).toBe(false);
    expect(unlockedPaidItem.content.text).toBe('TOP_SECRET_PAID_CONTENT');

    // Before completing all non-quiz lessons, submitting quiz must be blocked with 403 QUIZ_PREREQUISITES_NOT_MET
    const blockedBeforeDone = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${enrolledStudent.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(blockedBeforeDone.status).toBe(403);
    expect(blockedBeforeDone.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');

    // Mark both article lessons as completed, then quiz submission succeeds
    for (const reqLesson of [previewLesson, paidLesson]) {
      const doneRes = await request(app)
        .patch('/api/v1/enrollments/progress')
        .set('Authorization', `Bearer ${enrolledStudent.token}`)
        .send({ courseId: course._id.toString(), lessonId: reqLesson._id.toString() });
      expect(doneRes.status).toBe(200);
    }

    const enrolledSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${enrolledStudent.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(enrolledSubmit.status).toBe(200);
    expect(enrolledSubmit.body.data.passed).toBe(true);

    // Admin also sees unlocked lessons
    const adminLessonsRes = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/sections/${section._id.toString()}/lessons`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminLessonsRes.status).toBe(200);
    expect(
      adminLessonsRes.body.data.find((l: any) => l.title === 'Paid Secret Lesson').content.text
    ).toBe('TOP_SECRET_PAID_CONTENT');
  });

  it('[P0-STUDIO-04] blocks cross-course Section IDOR on PATCH and DELETE /courses/:courseId/sections/:id', async () => {
    const instA = await createAndLoginUser('instA.p04@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.p04@test.com', 'instructor');
    const cat = await createCategory('cat-p04');

    const courseARes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Course A', categoryId: cat._id.toString(), price: 100000 });
    const courseAId = courseARes.body.data._id as string;

    const courseBRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${instB.token}`)
      .send({ title: 'Course B', categoryId: cat._id.toString(), price: 100000 });
    const courseBId = courseBRes.body.data._id as string;

    const secBRes = await request(app)
      .post(`/api/v1/courses/${courseBId}/sections`)
      .set('Authorization', `Bearer ${instB.token}`)
      .send({ title: 'Section Belonging To Instructor B', order: 1 });
    const secBId = secBRes.body.data._id as string;

    // Instructor A tries to edit/delete Instructor B's section via Instructor A's courseId URL!
    const crossPatch = await request(app)
      .patch(`/api/v1/courses/${courseAId}/sections/${secBId}`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Hijacked By Instructor A' });
    expect([403, 404]).toContain(crossPatch.status);

    const crossDelete = await request(app)
      .delete(`/api/v1/courses/${courseAId}/sections/${secBId}`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect([403, 404]).toContain(crossDelete.status);

    const intactSectionB = await Section.findById(secBId).lean();
    expect(intactSectionB?.title).toBe('Section Belonging To Instructor B');
  });

  it('[P1] preserves access for completed enrollments even after archive, and blocks hard-deleting sections/lessons when enrolled students exist (409)', async () => {
    const inst = await createAndLoginUser('inst.p1@test.com', 'instructor');
    const completedStudent = await createAndLoginUser('stu.completed@test.com', 'student');
    const cat = await createCategory('cat-p1');

    const course = await Course.create({
      title: 'Completed Student Protection Course',
      slug: 'completed-student-protection',
      description: 'Course with completed student',
      shortDescription: 'Protection',
      thumbnail: 'https://example.com/thumb.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 400000,
      isFree: false,
      status: 'published',
    });

    const section = await Section.create({
      courseId: course._id,
      title: 'Protected Section',
      order: 1,
    });

    const lesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Protected Lesson',
      type: 'article',
      isPreview: false,
      order: 1,
      content: { text: 'LIFETIME_ACCESS_CONTENT' },
    });

    // Student has completed 100% of the course (status: 'completed')
    await Enrollment.create({
      userId: completedStudent.user._id,
      courseId: course._id,
      price: 400000,
      status: 'completed',
      progress: 100,
    });

    // 1. Instructor cannot hard-delete lesson or section when enrolled/completed student exists -> 409
    const delLessonRes = await request(app)
      .delete(`/api/v1/lessons/${lesson._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(delLessonRes.status).toBe(409);

    const delSectionRes = await request(app)
      .delete(`/api/v1/courses/${course._id.toString()}/sections/${section._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(delSectionRes.status).toBe(409);

    // 2. Deleting course archives it instead of hard-deleting
    const archiveRes = await request(app)
      .delete(`/api/v1/courses/${course._id.toString()}`)
      .set('Authorization', `Bearer ${inst.token}`);
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.isArchived).toBe(true);

    // 3. Student with status: 'completed' can STILL access archived course details & unlocked syllabus content
    const slugRes = await request(app)
      .get(`/api/v1/courses/${course.slug}`)
      .set('Authorization', `Bearer ${completedStudent.token}`);
    expect(slugRes.status).toBe(200);
    expect(slugRes.body.data.status).toBe('archived');

    const sectionsRes = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/sections`)
      .set('Authorization', `Bearer ${completedStudent.token}`);
    expect(sectionsRes.status).toBe(200);
    expect(sectionsRes.body.data[0].lessons[0].isLocked).toBe(false);
    expect(sectionsRes.body.data[0].lessons[0].content.text).toBe('LIFETIME_ACCESS_CONTENT');
  });

  it('[P1] synchronizes price and isFree accurately when updating course pricing', async () => {
    const inst = await createAndLoginUser('inst.price@test.com', 'instructor');
    const cat = await createCategory('cat-price');

    // Create free course (price: 0)
    const createRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Dynamic Pricing Course',
        categoryId: cat._id.toString(),
        price: 0,
        isFree: true,
      });
    expect(createRes.status).toBe(201);
    const courseId = createRes.body.data._id as string;
    expect(createRes.body.data.isFree).toBe(true);
    expect(createRes.body.data.price).toBe(0);

    // Update price to 499000 -> isFree must become false
    const toPaidRes = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ price: 499000, isFree: false });
    expect(toPaidRes.status).toBe(200);
    expect(toPaidRes.body.data.price).toBe(499000);
    expect(toPaidRes.body.data.isFree).toBe(false);

    // Update price even without sending isFree -> still sets isFree: false when price > 0
    const priceOnlyZero = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ price: 0 });
    expect(priceOnlyZero.status).toBe(200);
    expect(priceOnlyZero.body.data.price).toBe(0);
    expect(priceOnlyZero.body.data.isFree).toBe(true);

    const priceOnlyPaid = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ price: 299000 });
    expect(priceOnlyPaid.status).toBe(200);
    expect(priceOnlyPaid.body.data.price).toBe(299000);
    expect(priceOnlyPaid.body.data.isFree).toBe(false);

    // Update isFree: true -> resets price to 0
    const toFreeRes = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({ isFree: true, price: 299000 });
    expect(toFreeRes.status).toBe(200);
    expect(toFreeRes.body.data.price).toBe(0);
    expect(toFreeRes.body.data.isFree).toBe(true);
  });

  it('[P2] atomically cancels pending payout once under concurrency and blocks cross-instructor cancellation', async () => {
    const instA = await createAndLoginUser('instA.payout@test.com', 'instructor');
    const instB = await createAndLoginUser('instB.payout@test.com', 'instructor');
    const student = await createAndLoginUser('stu.payout@test.com', 'student');
    const cat = await createCategory('cat-payout');

    const course = await Course.create({
      title: 'Revenue Course',
      slug: 'revenue-course-cancel-test',
      description: 'Revenue',
      shortDescription: 'Revenue',
      thumbnail: 'https://example.com/thumb.png',
      categoryId: cat._id,
      instructorId: instA.user._id,
      price: 1000000,
      isFree: false,
      status: 'published',
    });

    // 1,000,000 VND gross -> 950,000 VND net share (95%)
    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      price: 1000000,
      status: 'active',
    });

    // Request payout of 300,000 VND with idempotency key
    const reqPayoutRes = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${instA.token}`)
      .set('x-idempotency-key', 'payout-cancel-idem-001')
      .send({
        amount: 300000,
        bankInfo: {
          bankName: 'Vietcombank',
          accountNumber: '0123456789',
          accountHolderName: 'NGUYEN VAN A',
        },
      });
    expect(reqPayoutRes.status).toBe(201);
    const payoutId = reqPayoutRes.body.data._id as string;

    // Verify wallet reservedBalance = 300,000
    const walletBefore = await InstructorWallet.findOne({ instructorId: instA.user._id }).lean();
    expect(walletBefore?.reservedBalance).toBe(300000);

    // Instructor B cannot cancel Instructor A's payout -> 403
    const crossCancel = await request(app)
      .patch(`/api/v1/payouts/instructor/${payoutId}/cancel`)
      .set('Authorization', `Bearer ${instB.token}`);
    expect(crossCancel.status).toBe(403);

    // Fire 2 concurrent cancel requests from Instructor A -> 1 succeeds (200), 1 fails with 409, reservedBalance restored ONCE
    const [cancel1, cancel2] = await Promise.all([
      request(app)
        .patch(`/api/v1/payouts/instructor/${payoutId}/cancel`)
        .set('Authorization', `Bearer ${instA.token}`),
      request(app)
        .patch(`/api/v1/payouts/instructor/${payoutId}/cancel`)
        .set('Authorization', `Bearer ${instA.token}`),
    ]);

    const statuses = [cancel1.status, cancel2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const walletAfter = await InstructorWallet.findOne({ instructorId: instA.user._id }).lean();
    expect(walletAfter?.reservedBalance).toBe(0);

    const analyticsRes = await request(app)
      .get('/api/v1/payouts/instructor/analytics')
      .set('Authorization', `Bearer ${instA.token}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.availableBalance).toBe(950000);
    expect(analyticsRes.body.data.totalPendingPayout).toBe(0);
  });
});
