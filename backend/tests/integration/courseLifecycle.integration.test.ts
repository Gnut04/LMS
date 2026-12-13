/**
 * backend/tests/integration/courseLifecycle.integration.test.ts
 * Integration tests: Course creation, Section/Lesson lifecycle guards,
 * Admin approval/rejection, RBAC & IDOR protection, Input validation
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import * as s3Utils from '../../src/utils/s3';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Course Lifecycle, RBAC & IDOR Protection', () => {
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
      profile: { firstName: role, lastName: 'Test' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('should enforce full course lifecycle guards, admin approval, RBAC, and IDOR checks', async () => {
    const admin = await createAndLoginUser('admin.course@test.com', 'admin');
    const instA = await createAndLoginUser('instA@test.com', 'instructor');
    const instB = await createAndLoginUser('instB@test.com', 'instructor');
    const student = await createAndLoginUser('stu.course@test.com', 'student');

    const category = await Category.create({
      name: 'Web Development',
      slug: 'web-development',
      isActive: true,
    });

    // Student cannot create course (RBAC -> 403)
    const stuCreate = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ title: 'Blocked Course', categoryId: category._id });
    expect(stuCreate.status).toBe(403);

    // Instructor A creates draft course
    const createRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        title: 'NodeJS Security Mastery',
        categoryId: category._id.toString(),
        price: 500000,
        description: 'Khoa hoc bao mat NodeJS',
      });
    expect(createRes.status).toBe(201);
    const courseId = createRes.body.data._id;
    expect(createRes.body.data.status).toBe('draft');

    // IDOR: Instructor B cannot update or delete Instructor A's course
    const idorUpdate = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${instB.token}`)
      .send({ title: 'Hacked Title' });
    expect(idorUpdate.status).toBe(403);

    const idorDelete = await request(app)
      .delete(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${instB.token}`);
    expect(idorDelete.status).toBe(403);

    // Guard: Cannot submit empty course (0 lessons) for review
    const submitEmpty = await request(app)
      .patch(`/api/v1/courses/${courseId}/submit-for-review`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(submitEmpty.status).toBeGreaterThanOrEqual(400);

    // Add Section and Lesson
    const secRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Chuong 1: Gioi thieu' });
    expect(secRes.status).toBe(201);
    const sectionId = secRes.body.data._id;

    const lessonRes = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${sectionId}/lessons`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        title: 'Bai 1: Tong quan',
        type: 'video',
        isPreview: true,
        content: { videoUrl: 'courses/c1/intro.mp4', videoDuration: 120 },
      });
    expect(lessonRes.status).toBe(201);

    // Now submit for review succeeds -> status becomes pending_review
    const submitOk = await request(app)
      .patch(`/api/v1/courses/${courseId}/submit-for-review`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(submitOk.status).toBe(200);
    expect(submitOk.body.data.status).toBe('pending_review');

    // Student cannot access Admin approve endpoint
    const stuApprove = await request(app)
      .patch(`/api/v1/admin/courses/${courseId}/approve`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ action: 'approve' });
    expect(stuApprove.status).toBe(403);

    // Admin approves course -> published
    const approveRes = await request(app)
      .patch(`/api/v1/admin/courses/${courseId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ action: 'approve' });
    expect(approveRes.status).toBe(200);

    const publishedCourse = await Course.findById(courseId).lean();
    expect(publishedCourse?.status).toBe('published');

    // Lifecycle guard: Adding a new lesson to a published course reverts it back to draft
    const lesson2Res = await request(app)
      .post(`/api/v1/courses/${courseId}/sections/${sectionId}/lessons`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({
        title: 'Bai 2: Nang cao',
        type: 'text',
        content: { text: 'Noi dung bai hoc 2' },
      });
    expect(lesson2Res.status).toBe(201);

    const revertedCourse = await Course.findById(courseId).lean();
    expect(revertedCourse?.status).toBe('draft');

    // Update course details, get upload-url (mocked presigner), update/delete section & lesson, delete course
    const catBySlug = await request(app).get(`/api/v1/categories/${category.slug}`);
    expect(catBySlug.status).toBe(200);

    const updCourse = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ price: 599000, level: 'advanced', shortDescription: 'Updated short desc' });
    expect(updCourse.status).toBe(200);

    const presignSpy = jest
      .spyOn(s3Utils, 'generateUploadUrl')
      .mockResolvedValueOnce({ presignedUrl: 'https://r2.test/put', fileKey: `courses/${courseId}/vid.mp4` });
    const uploadUrlRes = await request(app)
      .get(`/api/v1/courses/${courseId}/upload-url?fileName=vid.mp4&contentType=video/mp4`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(uploadUrlRes.status).toBe(200);
    expect(uploadUrlRes.body.data.presignedUrl).toBe('https://r2.test/put');
    presignSpy.mockRestore();

    const updSec = await request(app)
      .patch(`/api/v1/courses/${courseId}/sections/${sectionId}`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Chuong 1 (Da cap nhat)' });
    expect(updSec.status).toBe(200);

    const lesson2Id = lesson2Res.body.data._id;
    const updLes = await request(app)
      .patch(`/api/v1/lessons/${lesson2Id}`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ title: 'Bai 2 (Updated)' });
    expect(updLes.status).toBe(200);

    const updLesMedia = await request(app)
      .patch(`/api/v1/lessons/${lesson2Id}/media`)
      .set('Authorization', `Bearer ${instA.token}`)
      .send({ fileKey: `courses/${courseId}/doc.pdf` });
    expect(updLesMedia.status).toBe(200);

    const delLes = await request(app)
      .delete(`/api/v1/lessons/${lesson2Id}`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(delLes.status).toBe(200);

    const delSec = await request(app)
      .delete(`/api/v1/courses/${courseId}/sections/${sectionId}`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(delSec.status).toBe(200);
    expect(await Section.countDocuments({ courseId })).toBe(0);
    expect(await Lesson.countDocuments({ courseId })).toBe(0);

    const delCourse = await request(app)
      .delete(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${instA.token}`);
    expect(delCourse.status).toBe(200);
  });

  it('should handle invalid ObjectId gracefully without leaking stack trace', async () => {
    const res = await request(app).get('/api/v1/courses/not-a-valid-slug-or-id-123456');
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.stack).toBeUndefined();
  });
});
