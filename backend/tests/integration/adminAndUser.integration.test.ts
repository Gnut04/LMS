/**
 * backend/tests/integration/adminAndUser.integration.test.ts
 * Integration tests: User profile & password management, Admin dashboard stats,
 * User management (ban/unban revokes sessions, role updates), Categories CRUD,
 * Course reject/unpublish, Instructor reject, Notifications CRUD
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { RefreshToken } from '../../src/modules/auth/refreshToken.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { EmailService } from '../../src/services/email.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Admin Management, User Profile & Notifications', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.spyOn(EmailService, 'sendInstructorApprovalEmail').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  it('should manage user profile, public profile, change password, and notifications', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const user = await User.create({
      email: 'profile.stu@test.com',
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Nguyen', lastName: 'An' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'profile.stu@test.com',
      password,
    });
    const token = loginRes.body.accessToken as string;

    // 1. Get & Update profile
    const getProf = await request(app)
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${token}`);
    expect(getProf.status).toBe(200);
    expect(getProf.body.data.user.email).toBe('profile.stu@test.com');

    const updProf = await request(app)
      .patch('/api/v1/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ firstName: 'Tran', lastName: 'Binh', bio: 'Yeu lap trinh' });
    expect(updProf.status).toBe(200);
    expect(updProf.body.data.profile.firstName).toBe('Tran');

    // 2. Public profile
    const pubProf = await request(app).get(`/api/v1/users/${user._id.toString()}/public-profile`);
    expect(pubProf.status).toBe(200);
    expect(pubProf.body.data.user.email).toBeUndefined(); // Student email must not leak publicly

    // 3. Change password (wrong current -> 400, valid -> 200)
    const badPwd = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword123!' });
    expect(badPwd.status).toBeGreaterThanOrEqual(400);

    const okPwd = await request(app)
      .patch('/api/v1/users/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: password, newPassword: 'NewPassword123!' });
    expect(okPwd.status).toBe(200);

    // 4. Notifications lifecycle
    const n1 = await NotificationService.createNotification({
      userId: user._id.toString(),
      title: 'Welcome',
      message: 'Chao mung ban den voi LMS',
      type: 'system',
    });
    expect(n1).toBeTruthy();
    const n1Id = n1!._id.toString();
    await NotificationService.createNotification({
      userId: user._id.toString(),
      title: 'Notice 2',
      message: 'Thong bao 2',
      type: 'system',
    });

    const listNotif = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`);
    expect(listNotif.status).toBe(200);
    expect(listNotif.body.data).toHaveLength(2);

    const unreadCount = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`);
    expect(unreadCount.status).toBe(200);
    expect(unreadCount.body.data.unreadCount).toBe(2);

    const markOne = await request(app)
      .patch(`/api/v1/notifications/${n1Id}/read`)
      .set('Authorization', `Bearer ${token}`);
    expect(markOne.status).toBe(200);

    const markAll = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${token}`);
    expect(markAll.status).toBe(200);

    const delOne = await request(app)
      .delete(`/api/v1/notifications/${n1Id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delOne.status).toBe(200);
  });

  it('should handle Admin stats, user ban (revoking all sessions), role change, category CRUD, and course reject/unpublish', async () => {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [superAdmin, student, pendingInst] = await User.insertMany([
      { email: 'super.adm@test.com', passwordHash, role: 'super_admin', status: 'active', emailVerified: true, profile: { firstName: 'Super', lastName: 'Admin' } },
      { email: 'stu.adm@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Stu', lastName: 'Adm' } },
      { email: 'pend.inst@test.com', passwordHash, role: 'student', instructorStatus: 'pending', status: 'active', emailVerified: true, profile: { firstName: 'Pend', lastName: 'Inst' } },
    ]);

    const adminTok = (await request(app).post('/api/v1/auth/login').send({ email: 'super.adm@test.com', password })).body.accessToken as string;
    const stuTok = (await request(app).post('/api/v1/auth/login').send({ email: 'stu.adm@test.com', password })).body.accessToken as string;

    // Stats & Users list (including date filter, courses filter, instructor-requests)
    const todayStr = new Date().toISOString().split('T')[0];
    const statsRes = await request(app)
      .get(`/api/v1/admin/stats?date=${todayStr}`)
      .set('Authorization', `Bearer ${adminTok}`);
    expect(statsRes.status).toBe(200);

    const adminCourses = await request(app)
      .get('/api/v1/admin/courses?status=all&q=test')
      .set('Authorization', `Bearer ${adminTok}`);
    expect(adminCourses.status).toBe(200);

    const instReqs = await request(app)
      .get('/api/v1/admin/instructor-requests?status=pending')
      .set('Authorization', `Bearer ${adminTok}`);
    expect(instReqs.status).toBe(200);

    const usersRes = await request(app)
      .get('/api/v1/admin/users?q=stu&role=student&status=active')
      .set('Authorization', `Bearer ${adminTok}`);
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.data.users.length).toBeGreaterThanOrEqual(1);

    // Ban student -> immediately revokes active sessions
    const banRes = await request(app)
      .patch(`/api/v1/admin/users/${student._id.toString()}/ban`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ isBanned: true });
    expect(banRes.status).toBe(200);

    const stuActiveSessions = await RefreshToken.countDocuments({ userId: student._id, isRevoked: false });
    expect(stuActiveSessions).toBe(0);

    const bannedAccess = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${stuTok}`);
    expect(bannedAccess.status).toBe(403);

    // Unban and promote role to instructor
    await request(app)
      .patch(`/api/v1/admin/users/${student._id.toString()}/ban`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ isBanned: false });

    const roleRes = await request(app)
      .patch(`/api/v1/admin/users/${student._id.toString()}/role`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ role: 'instructor' });
    expect(roleRes.status).toBe(200);

    // Demote back to student & test role/ban guards
    const demoteRes = await request(app)
      .patch(`/api/v1/admin/users/${student._id.toString()}/role`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ role: 'student' });
    expect(demoteRes.status).toBe(200);

    const invalidRoleRes = await request(app)
      .patch(`/api/v1/admin/users/${student._id.toString()}/role`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ role: 'super_admin' });
    expect(invalidRoleRes.status).toBeGreaterThanOrEqual(400);

    const selfBanRes = await request(app)
      .patch(`/api/v1/admin/users/${superAdmin._id.toString()}/ban`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ isBanned: true });
    expect(selfBanRes.status).toBeGreaterThanOrEqual(400);

    // Reject pending instructor request
    const rejInst = await request(app)
      .patch(`/api/v1/admin/instructor-requests/${pendingInst._id.toString()}/reject`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ reason: 'Thieu ho so kinh nghiem' });
    expect(rejInst.status).toBe(200);

    // Category CRUD via admin
    const catCreate = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ name: 'Data Science', slug: 'data-science', description: 'AI & ML' });
    expect(catCreate.status).toBe(201);
    const catId = catCreate.body.data._id;

    const catUpd = await request(app)
      .patch(`/api/v1/admin/categories/${catId}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ name: 'Data & AI' });
    expect(catUpd.status).toBe(200);

    // Course reject & unpublish
    const course = await Course.create({
      title: 'Test Reject Course',
      slug: 'test-reject-course',
      description: 'Desc',
      instructorId: student._id,
      categoryId: catId,
      price: 100000,
      status: 'pending_review',
    });
    const sec = await Section.create({ courseId: course._id, title: 'S1', order: 1, isPublished: true });
    await Lesson.create({ sectionId: sec._id, courseId: course._id, title: 'L1', type: 'text', order: 1, content: { text: 'Hi' } });

    const rejCourse = await request(app)
      .patch(`/api/v1/admin/courses/${course._id.toString()}/reject`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ reason: 'Noi dung chua dat chuan' });
    expect(rejCourse.status).toBe(200);

    // Approve then unpublish (update DB directly since in-memory `course.status` was never mutated after reject)
    await Course.updateOne({ _id: course._id }, { $set: { status: 'pending_review' } });
    const appCourse = await request(app)
      .patch(`/api/v1/admin/courses/${course._id.toString()}/approve`)
      .set('Authorization', `Bearer ${adminTok}`);
    expect(appCourse.status).toBe(200);

    const unpubCourse = await request(app)
      .patch(`/api/v1/admin/courses/${course._id.toString()}/unpublish`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ reason: 'Tam an kiem tra' });
    expect(unpubCourse.status).toBe(200);

    // Cannot delete category while course exists -> delete course first then delete category
    const delCatFail = await request(app)
      .delete(`/api/v1/admin/categories/${catId}`)
      .set('Authorization', `Bearer ${adminTok}`);
    expect(delCatFail.status).toBeGreaterThanOrEqual(400);

    await Course.findByIdAndDelete(course._id);
    const delCatOk = await request(app)
      .delete(`/api/v1/admin/categories/${catId}`)
      .set('Authorization', `Bearer ${adminTok}`);
    expect(delCatOk.status).toBe(200);
  });
});
