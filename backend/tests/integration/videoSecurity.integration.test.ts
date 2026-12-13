/**
 * backend/tests/integration/videoSecurity.integration.test.ts
 * Integration tests: Video stream authorization (Enrolled, Expired, Instructor, Admin, Preview),
 * Signed Token enforcement on /api/v1/media/*, HLS playlist rewriting & segment protection, HTTP 206/416
 */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { hashPassword } from '../../src/utils/hash';
import { signMediaToken } from '../../src/utils/mediaToken';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Video Protection, Signed Stream & HLS/MP4 Streaming', () => {
  const testFolder = 'courses/__jest_video_sec__';
  const uploadsDir = path.resolve(process.cwd(), 'uploads', testFolder);
  const mp4Key = `${testFolder}/lecture.mp4`;
  const otherMp4Key = `${testFolder}/other.mp4`;
  const hlsMasterKey = `${testFolder}/hls/master.m3u8`;
  const hlsSegKey = `${testFolder}/hls/seg0.ts`;

  beforeAll(async () => {
    await connectTestDb();
    fs.mkdirSync(path.join(uploadsDir, 'hls'), { recursive: true });
    fs.writeFileSync(path.resolve(process.cwd(), 'uploads', mp4Key), '0123456789ABCDEFGHIJ', 'utf8');
    fs.writeFileSync(path.resolve(process.cwd(), 'uploads', otherMp4Key), 'OTHER_VIDEO_CONTENT', 'utf8');
    fs.writeFileSync(
      path.resolve(process.cwd(), 'uploads', hlsMasterKey),
      '#EXTM3U\n#EXTINF:5.0,\nseg0.ts\n',
      'utf8'
    );
    fs.writeFileSync(path.resolve(process.cwd(), 'uploads', hlsSegKey), 'FAKE_TS_SEGMENT_BYTES', 'utf8');
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    try {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup lock
    }
    await clearTestDb();
    await disconnectTestDb();
  });

  async function setupScenario() {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);

    const [admin, ownerInst, otherInst, enrolledStu, unEnrolledStu, expiredStu] = await User.insertMany([
      { email: 'admin.vid@test.com', passwordHash, role: 'admin', status: 'active', emailVerified: true, profile: { firstName: 'Admin', lastName: 'V' } },
      { email: 'owner.vid@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Owner', lastName: 'V' } },
      { email: 'other.vid@test.com', passwordHash, role: 'instructor', status: 'active', emailVerified: true, profile: { firstName: 'Other', lastName: 'V' } },
      { email: 'enrolled.vid@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Enrolled', lastName: 'V' } },
      { email: 'unenrolled.vid@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Unenrolled', lastName: 'V' } },
      { email: 'expired.vid@test.com', passwordHash, role: 'student', status: 'active', emailVerified: true, profile: { firstName: 'Expired', lastName: 'V' } },
    ]);

    const login = async (email: string) => {
      const r = await request(app).post('/api/v1/auth/login').send({ email, password });
      return r.body.accessToken as string;
    };

    const [adminTok, ownerTok, otherTok, enrolledTok, unenrolledTok, expiredTok] = await Promise.all([
      login('admin.vid@test.com'),
      login('owner.vid@test.com'),
      login('other.vid@test.com'),
      login('enrolled.vid@test.com'),
      login('unenrolled.vid@test.com'),
      login('expired.vid@test.com'),
    ]);

    const cat = await Category.create({ name: 'Security', slug: 'sec-vid', isActive: true });
    const course = await Course.create({
      title: 'Protected Video Course',
      slug: 'protected-video-course',
      description: 'Desc',
      instructorId: ownerInst._id,
      categoryId: cat._id,
      price: 300000,
      isFree: false,
      status: 'published',
    });
    const section = await Section.create({ courseId: course._id, title: 'Sec 1', order: 1, isPublished: true });

    const paidLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Paid MP4 Lesson',
      type: 'video',
      order: 1,
      isPreview: false,
      isPublished: true,
      content: { videoUrl: `/api/v1/media/${mp4Key}` },
    });

    const previewLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'Public Preview Lesson',
      type: 'video',
      order: 2,
      isPreview: true,
      isPublished: true,
      content: { videoUrl: `/api/v1/media/${mp4Key}` },
    });

    const hlsLesson = await Lesson.create({
      sectionId: section._id,
      courseId: course._id,
      title: 'HLS Lesson',
      type: 'video',
      order: 3,
      isPreview: false,
      isPublished: true,
      content: { videoUrl: `/api/v1/media/${hlsMasterKey}` },
    });

    await Enrollment.create({
      userId: enrolledStu._id,
      courseId: course._id,
      status: 'active',
      price: 300000,
    });

    await Enrollment.create({
      userId: expiredStu._id,
      courseId: course._id,
      status: 'active',
      expiresAt: new Date(Date.now() - 60_000),
      price: 300000,
    });

    return {
      adminTok,
      ownerTok,
      otherTok,
      enrolledTok,
      unenrolledTok,
      expiredTok,
      enrolledStu,
      course,
      paidLesson,
      previewLesson,
      hlsLesson,
    };
  }

  it('should enforce access rules on GET /api/v1/lessons/:id/stream', async () => {
    const ctx = await setupScenario();
    const lid = ctx.paidLesson._id.toString();

    // Enrolled student -> 200
    const rEnrolled = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(rEnrolled.status).toBe(200);
    expect(rEnrolled.body.data.streamUrl).toContain('?token=');

    // Unenrolled student -> 403
    const rUnenrolled = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.unenrolledTok}`);
    expect(rUnenrolled.status).toBe(403);

    // Expired enrollment -> 403
    const rExpired = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.expiredTok}`);
    expect(rExpired.status).toBe(403);

    // Owner instructor -> 200; Other instructor -> 403
    const rOwner = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.ownerTok}`);
    expect(rOwner.status).toBe(200);

    const rOther = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.otherTok}`);
    expect(rOther.status).toBe(403);

    // Admin -> 200
    const rAdmin = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.adminTok}`);
    expect(rAdmin.status).toBe(200);

    // Guest on public preview lesson -> 200
    const rPreview = await request(app).get(`/api/v1/lessons/${ctx.previewLesson._id.toString()}/stream`);
    expect(rPreview.status).toBe(200);
    expect(rPreview.body.data.isPreview).toBe(true);
  });

  it('should block unauthorized /api/v1/media/* access and support HTTP 206 & 416 with valid token', async () => {
    const ctx = await setupScenario();
    const lid = ctx.paidLesson._id.toString();

    // 1. Missing token -> 403
    const noTok = await request(app).get(`/api/v1/media/${mp4Key}`);
    expect(noTok.status).toBe(403);

    // 2. Get valid signed URL as enrolled student
    const streamRes = await request(app)
      .get(`/api/v1/lessons/${lid}/stream`)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    const signedUrl: string = streamRes.body.data.streamUrl;
    const tokenParam = new URL(`http://localhost${signedUrl}`).searchParams.get('token')!;

    // 3. Another user trying to use enrolled student's token -> 403
    const otherUserRes = await request(app)
      .get(signedUrl)
      .set('Authorization', `Bearer ${ctx.unenrolledTok}`);
    expect(otherUserRes.status).toBe(403);

    // 4. Tampered fileKey using valid token -> 403
    const tamperedKeyRes = await request(app)
      .get(`/api/v1/media/${otherMp4Key}?token=${encodeURIComponent(tokenParam)}`)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(tamperedKeyRes.status).toBe(403);

    // 5. Expired token -> 403
    const { token: expTok } = signMediaToken({
      userId: ctx.enrolledStu._id.toString(),
      lessonId: lid,
      courseId: ctx.course._id.toString(),
      fileKey: mp4Key,
      ttlSeconds: -10,
    });
    const expRes = await request(app)
      .get(`/api/v1/media/${mp4Key}?token=${encodeURIComponent(expTok)}`)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(expRes.status).toBe(403);

    // 6. Valid token + Range: bytes=0-9 -> 206 Partial Content
    const rangeRes = await request(app)
      .get(signedUrl)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`)
      .set('Range', 'bytes=0-9');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toBe('bytes 0-9/20');
    expect(rangeRes.body.toString('utf8')).toBe('0123456789');

    // 7. Invalid Range -> 416 Range Not Satisfiable
    const badRangeRes = await request(app)
      .get(signedUrl)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`)
      .set('Range', 'bytes=500-600');
    expect(badRangeRes.status).toBe(416);
  });

  it('should protect HLS playlist and rewrite segment URIs with signed token', async () => {
    const ctx = await setupScenario();

    // Direct segment without token -> 403
    const rawSeg = await request(app).get(`/api/v1/media/${hlsSegKey}`);
    expect(rawSeg.status).toBe(403);

    // Get signed HLS stream URL
    const streamRes = await request(app)
      .get(`/api/v1/lessons/${ctx.hlsLesson._id.toString()}/stream`)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(streamRes.status).toBe(200);
    expect(streamRes.body.data.streamType).toBe('hls');

    const playlistRes = await request(app)
      .get(streamRes.body.data.streamUrl)
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(playlistRes.status).toBe(200);
    expect(playlistRes.headers['content-type']).toContain('application/vnd.apple.mpegurl');
    expect(playlistRes.text).toContain(`/api/v1/media/${hlsSegKey}?token=`);

    // Extract signed segment URL from rewritten playlist and fetch it -> 200
    const segUrlMatch = playlistRes.text.match(/(\/api\/v1\/media\/[^\r\n]+)/);
    expect(segUrlMatch).toBeTruthy();

    const segRes = await request(app)
      .get(segUrlMatch![1])
      .set('Authorization', `Bearer ${ctx.enrolledTok}`);
    expect(segRes.status).toBe(200);
  });
});
