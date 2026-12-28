/**
 * backend/tests/integration/videoCopyrightProtection.integration.test.ts
 *
 * Integration & Security tests for 2-Layer Video Copyright Protection:
 * 1. Layer 1 — 0-second Session Revocation (MEDIA_SESSION_REVOKED on logout/session revoke).
 * 2. Layer 1 — Cookie-Bound Device Enforcement (blocks IDM/VLC/curl without cookie, blocks other user's cookie,
 *    blocks Sec-Fetch-Site: cross-site, and survives refresh token rotation via tokenHash/previousTokenHash).
 * 3. Layer 2 — HLS AES-128 key encryption, #EXT-X-KEY manifest token rewriting, /media/hls-key/:lessonId security,
 *    strict hiding of hlsKeyEnc on lesson/course responses, and preservation of HLS metadata on title edits.
 * 4. Layer 2 — Safe fallback of HlsPackagerService when ffmpeg is unavailable or source file fails.
 */
import crypto from 'crypto';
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
import { rewriteHlsManifestWithToken } from '../../src/utils/mediaToken';
import {
  HlsPackagerService,
  encryptHlsKey,
  decryptHlsKey,
  resetFfmpegAvailabilityCache,
} from '../../src/services/hlsPackager.service';
import { deleteFileFromR2, deletePrefixFromR2 } from '../../src/utils/s3';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: 2-Layer Video Copyright Protection (Session-Bound Token + HLS AES-128)', () => {
  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  const testMp4RelKey = 'videos/copyright-demo-test.mp4';
  const testMp4AbsPath = path.resolve(uploadsRoot, testMp4RelKey);
  const createdLessonIds: string[] = [];

  beforeAll(async () => {
    await connectTestDb();
    await fs.promises.mkdir(path.dirname(testMp4AbsPath), { recursive: true });
    // Minimal synthetic MP4 header + payload bytes for streaming tests
    const fakeMp4 = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
      crypto.randomBytes(2048),
    ]);
    await fs.promises.writeFile(testMp4AbsPath, fakeMp4);
  });

  beforeEach(async () => {
    await clearTestDb();
    resetFfmpegAvailabilityCache(null);
  });

  afterAll(async () => {
    resetFfmpegAvailabilityCache(null);
    await deleteFileFromR2(testMp4RelKey);
    for (const lid of createdLessonIds) {
      await deletePrefixFromR2(`hls/${lid}`);
    }
    await clearTestDb();
    await disconnectTestDb();
  });

  function extractRefreshCookie(setCookieHeader?: string[] | string): string {
    const list = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : setCookieHeader
      ? [setCookieHeader]
      : [];
    const found = list.find((c) => c.startsWith('refreshToken='));
    expect(found).toBeDefined();
    return found!.split(';')[0]; // "refreshToken=..."
  }

  async function createAndLoginWithCookie(
    email: string,
    role: 'student' | 'instructor' | 'admin' = 'student'
  ) {
    const password = 'Password123!';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      instructorStatus: role === 'instructor' ? 'approved' : 'none',
      profile: { firstName: role, lastName: 'VideoGuard' },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    const cookie = extractRefreshCookie(loginRes.headers['set-cookie']);
    return {
      user,
      token: loginRes.body.accessToken as string,
      cookie,
    };
  }

  async function seedEnrolledVideoCourse(instId: any, studentId: any) {
    const cat = await Category.create({ name: 'Streaming', slug: `streaming-${Date.now()}` });
    const course = await Course.create({
      title: 'Khóa học Bảo mật Video',
      slug: `khoa-hoc-bao-mat-video-${Date.now()}`,
      description: 'Desc',
      instructorId: instId,
      categoryId: cat._id,
      price: 500000,
      isFree: false,
      status: 'published',
      totalLessons: 1,
    });
    const section = await Section.create({ courseId: course._id, title: 'Chương 1', order: 1 });
    const lesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Bài giảng Video Bảo mật',
      type: 'video',
      order: 1,
      isPreview: false,
      isPublished: true,
      content: {
        videoUrl: `/api/v1/media/${testMp4RelKey}`,
        videoProvider: 'upload',
        videoDuration: 120,
      },
    });
    createdLessonIds.push(lesson._id.toString());

    await Enrollment.create({
      userId: studentId,
      courseId: course._id,
      status: 'active',
      price: 500000,
    });

    return { course, section, lesson };
  }

  it('1. enforces 0-second session revocation immediately upon logout even while 15-min mediaToken is unexpired', async () => {
    const inst = await createAndLoginWithCookie('inst.rev0@test.com', 'instructor');
    const student = await createAndLoginWithCookie('stu.rev0@test.com', 'student');
    const { lesson } = await seedEnrolledVideoCourse(inst.user._id, student.user._id);

    const streamInfoRes = await request(app)
      .get(`/api/v1/lessons/${lesson._id}/stream`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Cookie', student.cookie);
    expect(streamInfoRes.status).toBe(200);
    const streamUrl: string = streamInfoRes.body.data.streamUrl;

    // Playback succeeds with active session cookie & sets strict anti-cache headers
    const playOk = await request(app)
      .get(streamUrl)
      .set('Cookie', student.cookie)
      .set('Range', 'bytes=0-127');
    expect(playOk.status).toBe(206);
    expect(playOk.headers['cache-control']).toContain('private');
    expect(playOk.headers['cache-control']).toContain('no-store');

    // Student logs out -> session is revoked immediately
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${student.token}`)
      .set('Cookie', student.cookie)
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(logoutRes.status).toBe(200);

    // Replaying the exact same unexpired streamUrl fails immediately with 403 MEDIA_SESSION_REVOKED
    const playAfterLogout = await request(app)
      .get(streamUrl)
      .set('Cookie', student.cookie);
    expect(playAfterLogout.status).toBe(403);
    expect(playAfterLogout.body.code).toBe('MEDIA_SESSION_REVOKED');
  });

  it('2. blocks IDM/curl without cookie, other user cookies, and cross-site hotlinks while surviving refresh token rotation', async () => {
    const inst = await createAndLoginWithCookie('inst.cb@test.com', 'instructor');
    const studentA = await createAndLoginWithCookie('stuA.cb@test.com', 'student');
    const studentB = await createAndLoginWithCookie('stuB.cb@test.com', 'student');
    const { lesson } = await seedEnrolledVideoCourse(inst.user._id, studentA.user._id);

    const streamInfoRes = await request(app)
      .get(`/api/v1/lessons/${lesson._id}/stream`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .set('Cookie', studentA.cookie);
    expect(streamInfoRes.status).toBe(200);
    const streamUrl: string = streamInfoRes.body.data.streamUrl;

    // 2a. Copy-paste streamUrl into IDM / VLC / curl (no cookie, no Bearer) -> 403 MEDIA_DEVICE_MISMATCH
    const idmRes = await request(app).get(streamUrl);
    expect(idmRes.status).toBe(403);
    expect(idmRes.body.code).toBe('MEDIA_DEVICE_MISMATCH');

    // 2b. Another logged-in user tries to open Student A's streamUrl with Student B's cookie -> 403
    const otherUserRes = await request(app).get(streamUrl).set('Cookie', studentB.cookie);
    expect(otherUserRes.status).toBe(403);
    expect(otherUserRes.body.code).toBe('MEDIA_DEVICE_MISMATCH');

    // 2c. Cross-site embed / hotlink (Sec-Fetch-Site: cross-site) -> 403
    const crossSiteRes = await request(app)
      .get(streamUrl)
      .set('Cookie', studentA.cookie)
      .set('Sec-Fetch-Site', 'cross-site');
    expect(crossSiteRes.status).toBe(403);
    expect(crossSiteRes.body.code).toBe('MEDIA_CROSS_SITE_BLOCKED');

    // 2d. Student A rotates refresh token mid-video -> playback continues seamlessly with rotated cookie
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', studentA.cookie)
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(refreshRes.status).toBe(200);
    const rotatedCookie = extractRefreshCookie(refreshRes.headers['set-cookie']);

    const playWithNewCookie = await request(app)
      .get(streamUrl)
      .set('Cookie', rotatedCookie)
      .set('Range', 'bytes=0-63');
    expect(playWithNewCookie.status).toBe(206);
  });

  it('3. protects HLS AES-128 decryption key, rewrites #EXT-X-KEY URI, hides hlsKeyEnc, and preserves HLS metadata on title edits', async () => {
    // 3a. Unit check encryptHlsKey <-> decryptHlsKey
    const rawKey = crypto.randomBytes(16);
    const encrypted = encryptHlsKey(rawKey);
    expect(decryptHlsKey(encrypted).equals(rawKey)).toBe(true);

    const inst = await createAndLoginWithCookie('inst.hls@test.com', 'instructor');
    const student = await createAndLoginWithCookie('stu.hls@test.com', 'student');
    const { course, lesson } = await seedEnrolledVideoCourse(inst.user._id, student.user._id);
    const lessonIdStr = lesson._id.toString();

    // 3b. Verify rewriteHlsManifestWithToken attaches ?token=... to both #EXT-X-KEY and segments
    const sampleManifest = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:10',
      `#EXT-X-KEY:METHOD=AES-128,URI="/api/v1/media/hls-key/${lessonIdStr}",IV=0x0123456789abcdef0123456789abcdef`,
      '#EXTINF:10.0,',
      'seg_0000.ts',
      '#EXT-X-ENDLIST',
    ].join('\n');

    const rewrittenSample = rewriteHlsManifestWithToken(
      sampleManifest,
      `hls/${lessonIdStr}/index.m3u8`,
      'sample.tok'
    );
    expect(rewrittenSample).toContain(
      `URI="/api/v1/media/hls-key/${lessonIdStr}?token=sample.tok"`
    );
    expect(rewrittenSample).toContain(
      `/api/v1/media/hls/${lessonIdStr}/seg_0000.ts?token=sample.tok`
    );

    // 3c. Seed local HLS files + encrypted key on lesson
    const hlsLocalDir = path.resolve(uploadsRoot, 'hls', lessonIdStr);
    await fs.promises.mkdir(hlsLocalDir, { recursive: true });
    await fs.promises.writeFile(path.join(hlsLocalDir, 'index.m3u8'), sampleManifest, 'utf8');
    await fs.promises.writeFile(path.join(hlsLocalDir, 'seg_0000.ts'), crypto.randomBytes(512));

    await Lesson.findByIdAndUpdate(lesson._id, {
      $set: {
        'content.hlsUrl': `/api/v1/media/hls/${lessonIdStr}/index.m3u8`,
        'content.hlsKeyEnc': encrypted,
        'content.hlsIvHex': '0123456789abcdef0123456789abcdef',
        'content.hlsStatus': 'ready',
      },
    });

    // Request stream info -> must prefer HLS streamType
    const streamRes = await request(app)
      .get(`/api/v1/lessons/${lessonIdStr}/stream`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Cookie', student.cookie);
    expect(streamRes.status).toBe(200);
    expect(streamRes.body.data.streamType).toBe('hls');
    const hlsStreamUrl: string = streamRes.body.data.streamUrl;

    // Fetch playlist -> #EXT-X-KEY URI includes live signed token
    const m3u8Res = await request(app).get(hlsStreamUrl).set('Cookie', student.cookie);
    expect(m3u8Res.status).toBe(200);
    const keyUriMatch = m3u8Res.text.match(/URI="([^"]+)"/);
    expect(keyUriMatch).not.toBeNull();
    const signedKeyUri = keyUriMatch![1];
    expect(signedKeyUri).toContain(`/api/v1/media/hls-key/${lessonIdStr}?token=`);

    // Legitimate browser fetch of AES-128 key -> exact 16 bytes
    const keyRes = await request(app)
      .get(signedKeyUri)
      .set('Cookie', student.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(keyRes.status).toBe(200);
    expect(keyRes.headers['content-type']).toContain('application/octet-stream');
    expect(keyRes.headers['cache-control']).toContain('no-store');
    expect(Buffer.isBuffer(keyRes.body)).toBe(true);
    expect((keyRes.body as Buffer).length).toBe(16);
    expect((keyRes.body as Buffer).equals(rawKey)).toBe(true);

    // Block key fetch without token (403) and without device cookie (403 MEDIA_DEVICE_MISMATCH)
    const noTokenKeyRes = await request(app).get(`/api/v1/media/hls-key/${lessonIdStr}`);
    expect(noTokenKeyRes.status).toBe(403);

    const idmKeyRes = await request(app).get(signedKeyUri);
    expect(idmKeyRes.status).toBe(403);
    expect(idmKeyRes.body.code).toBe('MEDIA_DEVICE_MISMATCH');

    // Lesson & Course endpoints must NEVER expose hlsKeyEnc
    const getLessonRes = await request(app)
      .get(`/api/v1/lessons/${lessonIdStr}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(getLessonRes.status).toBe(200);
    expect(getLessonRes.body.data?.content?.hlsKeyEnc).toBeUndefined();
    expect(JSON.stringify(getLessonRes.body)).not.toContain(encrypted);

    const getCourseRes = await request(app).get(`/api/v1/courses/${course.slug}`);
    expect(getCourseRes.status).toBe(200);
    expect(JSON.stringify(getCourseRes.body)).not.toContain(encrypted);

    // Updating lesson title (even with content payload keeping same videoUrl) must preserve hlsUrl, hlsStatus & hlsKeyEnc
    const updateTitleRes = await request(app)
      .patch(`/api/v1/lessons/${lessonIdStr}`)
      .set('Authorization', `Bearer ${inst.token}`)
      .send({
        title: 'Bài giảng Video Bảo mật (Đã đổi tên)',
        type: 'video',
        content: {
          videoUrl: `/api/v1/media/${testMp4RelKey}?token=temp_ignored_token`,
          videoDuration: 125,
        },
      });
    expect(updateTitleRes.status).toBe(200);
    expect(updateTitleRes.body.data?.content?.hlsKeyEnc).toBeUndefined();

    const reloadedLesson = await Lesson.findById(lessonIdStr).select('+content.hlsKeyEnc').lean();
    expect(reloadedLesson?.content?.hlsStatus).toBe('ready');
    expect(reloadedLesson?.content?.hlsUrl).toBe(`/api/v1/media/hls/${lessonIdStr}/index.m3u8`);
    expect(reloadedLesson?.content?.hlsKeyEnc).toBe(encrypted);
  });

  it('4. falls back safely to Layer 1 MP4 streaming when ffmpeg is unavailable or source media fails packaging', async () => {
    const inst = await createAndLoginWithCookie('inst.fb@test.com', 'instructor');
    const student = await createAndLoginWithCookie('stu.fb@test.com', 'student');
    const { lesson } = await seedEnrolledVideoCourse(inst.user._id, student.user._id);
    const lessonIdStr = lesson._id.toString();

    // Case A: ffmpeg unavailable on host -> returns false cleanly without modifying MP4 fallback
    resetFfmpegAvailabilityCache(false);
    const packagedNoFfmpeg = await HlsPackagerService.packageLessonVideoToHls(lessonIdStr);
    expect(packagedNoFfmpeg).toBe(false);

    // Case B: ffmpeg flagged available, but source video is non-existent/invalid -> sets hlsStatus = 'failed' without crashing
    await Lesson.findByIdAndUpdate(lesson._id, {
      $set: { 'content.videoUrl': '/api/v1/media/videos/non-existent-source.mp4' },
    });
    resetFfmpegAvailabilityCache(true);
    const packagedMissingFile = await HlsPackagerService.packageLessonVideoToHls(lessonIdStr);
    expect(packagedMissingFile).toBe(false);

    const afterFail = await Lesson.findById(lessonIdStr).lean();
    expect(afterFail?.content?.hlsStatus).toBe('failed');

    // Restore valid MP4 url -> getStreamInfo still serves Layer 1 MP4 stream seamlessly
    await Lesson.findByIdAndUpdate(lesson._id, {
      $set: { 'content.videoUrl': `/api/v1/media/${testMp4RelKey}` },
    });

    const streamInfo = await request(app)
      .get(`/api/v1/lessons/${lessonIdStr}/stream`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Cookie', student.cookie);
    expect(streamInfo.status).toBe(200);
    expect(streamInfo.body.data.streamType).toBe('video');
    expect(streamInfo.body.data.streamUrl).toContain(testMp4RelKey);
  });
});
