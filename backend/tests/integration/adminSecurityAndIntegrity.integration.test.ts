/**
 * backend/tests/integration/adminSecurityAndIntegrity.integration.test.ts
 *
 * Integration tests covering Admin Portal Phase 1 Security, Data Integrity & Concurrency:
 * 1. [P0-ADM-01] Category deletion guard (409 on both /categories/:id and /admin/categories/:id), whitelist update & duplicate slug (409).
 * 2. [P0-ADM-02] Role escalation guards (403), self-ban/demote block, last-active-admin protection (409), session revocation on role change.
 * 3. [P1-ADM-01] Admin stats Aggregation Pipeline (UTC+7 Vietnam timezone grouping, no orders array in dailyBreakdown, pendingPayoutsCount).
 * 4. [P1-ADM-02] Block empty course approval (400), concurrent approveCourse (200 + 409), SMTP failure tolerance on approveInstructor, rejectionReason persistence.
 * 5. [P1-ADM-03] Safe Regex escaping on /admin/users?q=[test+regex and PII/internal fields stripping (loginAttempts, lockUntil, lastLoginIp).
 * 6. [P1-ADM-04] Mandatory adminNote (>= 3 chars) on payout completion/rejection and concurrent adminProcessPayout atomicity.
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { RefreshToken } from '../../src/modules/auth/refreshToken.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Order } from '../../src/modules/orders/order.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Payout } from '../../src/modules/payouts/payout.model';
import { InstructorWallet } from '../../src/modules/payouts/instructorWallet.model';
import { EmailService } from '../../src/services/email.service';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Admin Portal Security, Data Integrity & Concurrency (Phase 1)', () => {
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
    role: 'student' | 'instructor' | 'admin' | 'super_admin',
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
      profile: { firstName: role, lastName: 'AdminTest' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('[P0-ADM-01] protects category deletion on both /categories/:id and /admin/categories/:id, whitelists updates, and blocks duplicate slugs', async () => {
    const admin = await createAndLoginUser('super.cat@test.com', 'super_admin');
    const inst = await createAndLoginUser('inst.cat@test.com', 'instructor');

    const cat1Res = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Lập Trình Web', description: 'Web dev' });
    expect(cat1Res.status).toBe(201);
    const cat1Id = cat1Res.body.data._id as string;
    expect(cat1Res.body.data.slug).toBe('lap-trinh-web');

    const cat2Res = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Thiết Kế Đồ Họa', slug: 'thiet-ke-do-hoa' });
    expect(cat2Res.status).toBe(201);
    const cat2Id = cat2Res.body.data._id as string;

    // Duplicate slug on update -> 409
    const dupSlugRes = await request(app)
      .patch(`/api/v1/categories/${cat2Id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ slug: 'lap-trinh-web' });
    expect(dupSlugRes.status).toBe(409);

    // Mass assignment field ignored on PATCH /categories/:id
    const massAssignRes = await request(app)
      .patch(`/api/v1/categories/${cat2Id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Thiết Kế UI/UX', injectedAdminFlag: true });
    expect(massAssignRes.status).toBe(200);
    expect(massAssignRes.body.data.name).toBe('Thiết Kế UI/UX');
    expect((massAssignRes.body.data as any).injectedAdminFlag).toBeUndefined();

    // Attach course to cat1 -> both DELETE /categories/:id and DELETE /admin/categories/:id must return 409
    await Course.create({
      title: 'Course In Cat1',
      slug: 'course-in-cat1',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat1Id,
      instructorId: inst.user._id,
      price: 100000,
      status: 'draft',
    });

    const delBackdoor = await request(app)
      .delete(`/api/v1/categories/${cat1Id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delBackdoor.status).toBe(409);

    const delAdmin = await request(app)
      .delete(`/api/v1/admin/categories/${cat1Id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delAdmin.status).toBe(409);

    const stillExists = await Category.findById(cat1Id).lean();
    expect(stillExists).toBeTruthy();
  });

  it('[P0-ADM-02] enforces admin/super_admin privilege boundaries, last-admin guard, and revokes all sessions on role change', async () => {
    const superAdmin = await createAndLoginUser('super.rbac@test.com', 'super_admin');
    const admin1 = await createAndLoginUser('admin1.rbac@test.com', 'admin');
    const admin2 = await createAndLoginUser('admin2.rbac@test.com', 'admin');
    const instructor = await createAndLoginUser('inst.rbac@test.com', 'instructor');
    const student = await createAndLoginUser('stu.rbac@test.com', 'student');

    // Regular admin cannot promote student to admin (403)
    const escRes = await request(app)
      .patch(`/api/v1/admin/users/${student.user._id.toString()}/role`)
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({ role: 'admin' });
    expect(escRes.status).toBe(403);

    // Regular admin cannot ban another admin (403)
    const banPeerAdmin = await request(app)
      .patch(`/api/v1/admin/users/${admin2.user._id.toString()}/ban`)
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({ isBanned: true });
    expect(banPeerAdmin.status).toBe(403);

    // Self-ban and self-demote blocked (403)
    const selfBan = await request(app)
      .patch(`/api/v1/admin/users/${admin1.user._id.toString()}/ban`)
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({ isBanned: true });
    expect(selfBan.status).toBe(403);

    const selfDemote = await request(app)
      .patch(`/api/v1/admin/users/${admin1.user._id.toString()}/role`)
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({ role: 'student' });
    expect(selfDemote.status).toBe(403);

    // Demoting instructor -> student immediately revokes all RefreshToken sessions
    const sessionsBefore = await RefreshToken.countDocuments({
      userId: instructor.user._id,
      isRevoked: false,
    });
    expect(sessionsBefore).toBeGreaterThanOrEqual(1);

    const demoteInst = await request(app)
      .patch(`/api/v1/admin/users/${instructor.user._id.toString()}/role`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ role: 'student' });
    expect(demoteInst.status).toBe(200);

    const sessionsAfter = await RefreshToken.countDocuments({
      userId: instructor.user._id,
      isRevoked: false,
    });
    expect(sessionsAfter).toBe(0);

    // Last active admin protection (409): ban superAdmin temporarily in DB and demote admin2 so only 1 active admin remains
    await User.updateOne({ _id: superAdmin.user._id }, { $set: { status: 'banned' } });
    await User.updateOne({ _id: admin2.user._id }, { $set: { role: 'student' } });
    // Re-enable superAdmin as ONLY active admin via direct DB so superAdmin tries to ban admin1 if admin1 was sole active:
    await User.updateOne({ _id: superAdmin.user._id }, { $set: { status: 'active' } });
    // Now superAdmin + admin1 are active (2). Demote admin1 -> succeeds (1 left).
    const demoteAdmin1 = await request(app)
      .patch(`/api/v1/admin/users/${admin1.user._id.toString()}/role`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ role: 'student' });
    expect(demoteAdmin1.status).toBe(200);

    // Now make admin1 an active admin again and mark superAdmin inactive to test last-active-admin guard via service
    await User.updateOne({ _id: superAdmin.user._id }, { $set: { status: 'inactive' } });
    await User.updateOne({ _id: admin1.user._id }, { $set: { role: 'admin', status: 'active' } });
    // Call AdminService.toggleUserBan directly to verify last-admin conflict guard (409)
    const { AdminService } = await import('../../src/modules/admin/admin.service');
    await expect(
      AdminService.toggleUserBan(superAdmin.user._id.toString(), admin1.user._id.toString(), true)
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('[P1-ADM-01] aggregates stats in Asia/Ho_Chi_Minh timezone without heavy orders arrays and returns pendingPayoutsCount', async () => {
    const admin = await createAndLoginUser('admin.stats@test.com', 'admin');
    const inst = await createAndLoginUser('inst.stats@test.com', 'instructor');
    const stu = await createAndLoginUser('stu.stats@test.com', 'student');

    const cat = await Category.create({ name: 'Stats Cat', slug: 'stats-cat', isActive: true });
    const course = await Course.create({
      title: 'Stats Course',
      slug: 'stats-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 500000,
      status: 'published',
    });

    // Order created at 2026-12-19T18:30:00.000Z => 2026-12-20 01:30:00+07:00 (VN date: 2026-12-20)
    await Order.create({
      userId: stu.user._id,
      courseId: course._id,
      amount: 500000,
      currency: 'VND',
      paymentMethod: 'vietqr',
      status: 'completed',
      transactionId: 'TXN_VN_TZ_001',
      createdAt: new Date('2026-12-19T18:30:00.000Z'),
    });

    await Payout.create({
      instructorId: inst.user._id,
      amount: 300000,
      platformFeeRate: 0.05,
      instructorShareRate: 0.95,
      netAmount: 300000,
      status: 'pending',
      bankInfo: { bankName: 'MB', accountNumber: '123456', accountHolderName: 'INST' },
    });

    const statsRes = await request(app)
      .get('/api/v1/admin/stats?date=2026-12-20')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.stats.totalRevenue).toBe(500000);
    expect(statsRes.body.data.stats.pendingPayoutsCount).toBe(1);
    expect(statsRes.body.data.selectedDateStats).toEqual({
      date: '2026-12-20',
      revenue: 500000,
      count: 1,
    });
    expect(statsRes.body.data.dailyBreakdown[0]).toEqual({
      date: '2026-12-20',
      revenue: 500000,
      count: 1,
    });
    expect(statsRes.body.data.dailyBreakdown[0].orders).toBeUndefined();
  });

  it('[P1-ADM-02] blocks empty course approval, enforces atomic concurrent approveCourse, and tolerates SMTP failure on approveInstructor', async () => {
    const admin = await createAndLoginUser('admin.mod@test.com', 'admin');
    const inst = await createAndLoginUser('inst.mod@test.com', 'instructor');
    const pendingApplicant = await createAndLoginUser('pend.smtp@test.com', 'student', 'pending');
    const rejectApplicant = await createAndLoginUser('rej.smtp@test.com', 'student', 'pending');
    const cat = await Category.create({ name: 'Mod Cat', slug: 'mod-cat', isActive: true });

    // Empty course (0 lessons) -> approveCourse must return 400
    const emptyCourse = await Course.create({
      title: 'Empty Course',
      slug: 'empty-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 100000,
      status: 'pending_review',
    });

    const emptyApprove = await request(app)
      .patch(`/api/v1/admin/courses/${emptyCourse._id.toString()}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(emptyApprove.status).toBe(400);

    // Add 1 lesson -> fire 2 concurrent approveCourse requests -> 1 returns 200, 1 returns 409
    const sec = await Section.create({ courseId: emptyCourse._id, title: 'Sec 1', order: 1 });
    await Lesson.create({
      courseId: emptyCourse._id,
      sectionId: sec._id,
      title: 'Lesson 1',
      type: 'article',
      order: 1,
      content: { text: 'Valid content' },
    });

    const [ap1, ap2] = await Promise.all([
      request(app)
        .patch(`/api/v1/admin/courses/${emptyCourse._id.toString()}/approve`)
        .set('Authorization', `Bearer ${admin.token}`),
      request(app)
        .patch(`/api/v1/admin/courses/${emptyCourse._id.toString()}/approve`)
        .set('Authorization', `Bearer ${admin.token}`),
    ]);
    expect([ap1.status, ap2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Simulate SMTP failure during approveInstructor -> must still return 200 and save approved state in DB
    jest.spyOn(EmailService, 'sendInstructorApprovalEmail').mockRejectedValueOnce(new Error('SMTP connection timeout'));
    const approveInstRes = await request(app)
      .patch(`/api/v1/admin/instructor-requests/${pendingApplicant.user._id.toString()}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(approveInstRes.status).toBe(200);

    const savedApplicant = await User.findById(pendingApplicant.user._id).lean();
    expect(savedApplicant?.instructorStatus).toBe('approved');
    expect(savedApplicant?.role).toBe('instructor');

    // Reject instructor saves instructorRejectionReason
    const rejectInstRes = await request(app)
      .patch(`/api/v1/admin/instructor-requests/${rejectApplicant.user._id.toString()}/reject`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Ho so thieu chung chi chuyen mon' });
    expect(rejectInstRes.status).toBe(200);

    const savedRejected = await User.findById(rejectApplicant.user._id).lean();
    expect(savedRejected?.instructorStatus).toBe('rejected');
    expect(savedRejected?.instructorRejectionReason).toBe('Ho so thieu chung chi chuyen mon');
  });

  it('[P1-ADM-03] prevents Regex Injection on /admin/users and strips internal security fields', async () => {
    const admin = await createAndLoginUser('admin.users@test.com', 'admin');
    await User.updateOne(
      { _id: admin.user._id },
      { $set: { loginAttempts: 3, lastLoginIp: '10.0.0.1' } }
    );

    const res = await request(app)
      .get('/api/v1/admin/users?q=' + encodeURIComponent('[test+regex'))
      .set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);

    const listRes = await request(app)
      .get('/api/v1/admin/users?page=1&limit=10')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(listRes.status).toBe(200);
    const firstUser = listRes.body.data.users[0];
    expect(firstUser.passwordHash).toBeUndefined();
    expect(firstUser.loginAttempts).toBeUndefined();
    expect(firstUser.lockUntil).toBeUndefined();
    expect(firstUser.lastLoginIp).toBeUndefined();
  });

  it('[P1-ADM-04] requires adminNote (>= 3 chars) on payout processing and atomically releases reservedBalance once under concurrency', async () => {
    const admin = await createAndLoginUser('admin.pay@test.com', 'admin');
    const inst = await createAndLoginUser('inst.pay@test.com', 'instructor');
    const stu = await createAndLoginUser('stu.pay@test.com', 'student');
    const cat = await Category.create({ name: 'Pay Cat', slug: 'pay-cat', isActive: true });

    const course = await Course.create({
      title: 'Paid Payout Course',
      slug: 'paid-payout-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: cat._id,
      instructorId: inst.user._id,
      price: 1000000,
      isFree: false,
      status: 'published',
    });

    await Enrollment.create({
      userId: stu.user._id,
      courseId: course._id,
      price: 1000000,
      status: 'active',
    });

    const reqPayout = await request(app)
      .post('/api/v1/payouts/instructor/request')
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        amount: 400000,
        bankInfo: { bankName: 'Vietcombank', accountNumber: '0011223344', accountHolderName: 'INST PAY' },
      });
    expect(reqPayout.status).toBe(201);
    const payoutId = reqPayout.body.data._id as string;

    // Missing or short (< 3 chars) adminNote -> 400
    const missingNote = await request(app)
      .patch(`/api/v1/payouts/admin/${payoutId}/process`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed', adminNote: 'OK' });
    expect(missingNote.status).toBe(400);

    // 2 concurrent valid completion requests -> 1 returns 200, 1 returns 400, reservedBalance released ONCE
    const [p1, p2] = await Promise.all([
      request(app)
        .patch(`/api/v1/payouts/admin/${payoutId}/process`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'completed', adminNote: 'FT20261220001' }),
      request(app)
        .patch(`/api/v1/payouts/admin/${payoutId}/process`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'completed', adminNote: 'FT20261220002' }),
    ]);

    expect([p1.status, p2.status].sort((a, b) => a - b)).toEqual([200, 400]);

    const walletAfter = await InstructorWallet.findOne({ instructorId: inst.user._id }).lean();
    expect(walletAfter?.reservedBalance).toBe(0);
  });
});
