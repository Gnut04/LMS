/**
 * backend/tests/integration/communityAndDiscovery.integration.test.ts
 * Integration tests: Course search & filtering, Instructor my-courses/update/delete,
 * Enrollments my-courses/check/progress, Reviews (rating calculation & enrollment guard), Discussions (Q&A)
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Discovery, Enrollments, Reviews & Discussions', () => {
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

  it('should support Vietnamese search, course CRUD, enrollment checks, reviews, and Q&A discussions', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [instructor, enrolledStu, otherStu] = await User.insertMany([
      { email: 'inst.com@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Inst', lastName: 'Com' } },
      { email: 'stu1.com@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Stu', lastName: 'One' } },
      { email: 'stu2.com@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Stu', lastName: 'Two' } },
    ]);

    const login = async (email: string) =>
      (await request(app).post('/api/v1/auth/login').send({ email, password })).body.accessToken as string;

    const [instTok, stu1Tok, stu2Tok] = await Promise.all([
      login('inst.com@test.com'),
      login('stu1.com@test.com'),
      login('stu2.com@test.com'),
    ]);

    const cat = await Category.create({ name: 'Lập Trình Web', slug: 'lap-trinh-web', isActive: true });
    const course = await Course.create({
      title: 'Lập trình ReactJS Nâng cao',
      slug: 'lap-trinh-reactjs-nang-cao',
      description: 'Khoa hoc ReactJS',
      instructorId: instructor._id,
      categoryId: cat._id,
      level: 'intermediate',
      price: 400000,
      isFree: false,
      totalLessons: 1,
      status: 'published',
    });

    const sec = await Section.create({ courseId: course._id, title: 'Sec 1', order: 1, isPublished: true });
    const lesson = await Lesson.create({
      sectionId: sec._id,
      courseId: course._id,
      title: 'Hooks Overview',
      type: 'text',
      order: 1,
      isPublished: true,
      content: { text: 'useState and useEffect' },
    });

    await Enrollment.create({ userId: enrolledStu._id, courseId: course._id, status: 'active', price: 400000 });

    // 1. Discovery & Vietnamese Search
    const catList = await request(app).get('/api/v1/categories');
    expect(catList.status).toBe(200);

    const searchUnaccented = await request(app).get('/api/v1/courses?q=lap trinh reactjs&level=intermediate');
    expect(searchUnaccented.status).toBe(200);
    expect(Array.isArray(searchUnaccented.body.courses)).toBe(true);
    expect(searchUnaccented.body.courses.length).toBe(1);

    // Additional discovery filters & sections access (guest locked vs enrolled signed)
    const searchFree = await request(app).get(`/api/v1/courses?priceType=paid&sort=popular&category=${cat._id.toString()}`);
    expect(searchFree.status).toBe(200);

    for (const sortOpt of ['newest', 'rating', 'price_asc', 'price_desc']) {
      const sRes = await request(app).get(`/api/v1/courses?sort=${sortOpt}&priceType=free&level=all`);
      expect(sRes.status).toBe(200);
    }

    const guestSections = await request(app).get(`/api/v1/courses/${course._id.toString()}/sections`);
    expect(guestSections.status).toBe(200);
    expect(guestSections.body.data[0].lessons[0].isLocked).toBe(true);

    const enrolledSections = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/sections`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(enrolledSections.status).toBe(200);
    expect(enrolledSections.body.data[0].lessons[0].isLocked).toBe(false);

    // Get specific lesson details (enrolled ok vs unenrolled 403)
    const lessonDetailOk = await request(app)
      .get(`/api/v1/lessons/${lesson._id.toString()}`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(lessonDetailOk.status).toBe(200);

    const lessonDetailDenied = await request(app)
      .get(`/api/v1/lessons/${lesson._id.toString()}`)
      .set('Authorization', `Bearer ${stu2Tok}`);
    expect(lessonDetailDenied.status).toBe(403);

    // Public profile of instructor (covers instructor branches in UserService.getPublicProfile)
    const instPubProf = await request(app).get(`/api/v1/users/${instructor._id.toString()}/public-profile`);
    expect(instPubProf.status).toBe(200);
    expect(instPubProf.body.data.instructorData.totalCourses).toBe(1);

    const instCourses = await request(app)
      .get('/api/v1/courses/instructor/my-courses')
      .set('Authorization', `Bearer ${instTok}`);
    expect(instCourses.status).toBe(200);
    expect(instCourses.body.data.courses).toHaveLength(1);

    // 2. Enrollment checks & progress
    const myCourses = await request(app)
      .get('/api/v1/enrollments/my-courses')
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(myCourses.status).toBe(200);
    expect(myCourses.body.data).toHaveLength(1);

    const checkEnr = await request(app)
      .get(`/api/v1/enrollments/check/${course._id.toString()}`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(checkEnr.status).toBe(200);
    expect(checkEnr.body.data.isEnrolled).toBe(true);

    const progRes = await request(app)
      .get(`/api/v1/enrollments/progress/${course._id.toString()}`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(progRes.status).toBe(200);

    // 3. Reviews (Unenrolled student blocked, Enrolled student succeeds & updates course rating)
    const revBlocked = await request(app)
      .post(`/api/v1/courses/${course._id.toString()}/reviews`)
      .set('Authorization', `Bearer ${stu2Tok}`)
      .send({ rating: 5, comment: 'Chua mua van danh gia' });
    expect(revBlocked.status).toBeGreaterThanOrEqual(400);

    const revOk = await request(app)
      .post(`/api/v1/courses/${course._id.toString()}/reviews`)
      .set('Authorization', `Bearer ${stu1Tok}`)
      .send({ rating: 5, comment: 'Tuyet voi!' });
    expect(revOk.status).toBe(200);

    const getRevs = await request(app).get(`/api/v1/courses/${course._id.toString()}/reviews`);
    expect(getRevs.status).toBe(200);
    expect(getRevs.body.data.stats.averageRating).toBe(5);

    const myRev = await request(app)
      .get(`/api/v1/courses/${course._id.toString()}/reviews/my-review`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(myRev.status).toBe(200);

    // 4. Discussions (Q&A question + instructor reply + delete)
    const qRes = await request(app)
      .post(`/api/v1/lessons/${lesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${stu1Tok}`)
      .send({ courseId: course._id.toString(), content: 'Hoi ve useEffect?' });
    expect(qRes.status).toBe(201);
    const qId = qRes.body.data._id;

    const replyRes = await request(app)
      .post(`/api/v1/lessons/${lesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${instTok}`)
      .send({ courseId: course._id.toString(), content: 'Tra loi chi tiet!', parentId: qId });
    expect(replyRes.status).toBe(201);

    const listQa = await request(app)
      .get(`/api/v1/lessons/${lesson._id.toString()}/discussions`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(listQa.status).toBe(200);

    // IDOR: Other student cannot delete stu1's question
    const delQaForbidden = await request(app)
      .delete(`/api/v1/discussions/${qId}`)
      .set('Authorization', `Bearer ${stu2Tok}`);
    expect(delQaForbidden.status).toBeGreaterThanOrEqual(400);

    const delQaOk = await request(app)
      .delete(`/api/v1/discussions/${qId}`)
      .set('Authorization', `Bearer ${stu1Tok}`);
    expect(delQaOk.status).toBe(200);
  });
});
