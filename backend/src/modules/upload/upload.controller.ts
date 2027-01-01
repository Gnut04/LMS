import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import { Types } from 'mongoose';
import { uploadBufferToR2, getObjectFromR2, generateVideoPresignedUploadUrl } from '../../utils/s3';
import fs from 'fs';
import { validateUploadedFile, getMaxFileSizeForFolder } from '../../utils/fileSignature';
import {
  MediaTokenPayload,
  sanitizeStorageFileKey,
  isProtectedVideoResource,
  verifyMediaToken,
  verifyMediaTokenForLesson,
  rewriteHlsManifestWithToken,
} from '../../utils/mediaToken';
import { decryptHlsKey } from '../../services/hlsPackager.service';
import { RefreshToken } from '../auth/refreshToken.model';
import { Lesson } from '../lessons/lesson.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { User } from '../users/user.model';
import { Readable } from 'stream';

function safeTimingEqualHex(a?: string | null, b?: string | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

async function verifyMediaSessionAndClient(
  req: Request,
  payload: MediaTokenPayload
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  // 1. Chặn nhúng/hotlink chéo trang (Sec-Fetch-Site: cross-site)
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    return {
      ok: false,
      status: 403,
      code: 'MEDIA_CROSS_SITE_BLOCKED',
      error: 'Truy cập video từ nguồn ngoài (cross-site) bị từ chối.',
    };
  }

  // 2. Nếu request có đính kèm JWT của user khác với uid trong mediaToken -> chặn ngay
  if (req.user?.userId && payload.uid !== 'guest_preview' && req.user.userId !== payload.uid) {
    return {
      ok: false,
      status: 403,
      code: 'MEDIA_TOKEN_USER_MISMATCH',
      error: 'Token xem video không thuộc về phiên tài khoản hiện tại.',
    };
  }

  // 3. Kiểm tra phiên đăng nhập còn sống (0-second revocation) & ràng buộc thiết bị (chống IDM/chia sẻ link)
  if (payload.uid !== 'guest_preview' && payload.sid) {
    if (!Types.ObjectId.isValid(payload.sid)) {
      return {
        ok: false,
        status: 403,
        code: 'MEDIA_SESSION_REVOKED',
        error: 'Phiên đăng nhập không hợp lệ hoặc đã kết thúc.',
      };
    }

    const sessionDoc = await RefreshToken.findOne({
      _id: payload.sid,
      userId: payload.uid,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('+tokenHash +previousTokenHash')
      .lean();

    if (!sessionDoc) {
      return {
        ok: false,
        status: 403,
        code: 'MEDIA_SESSION_REVOKED',
        error: 'Phiên đăng nhập đã đăng xuất hoặc bị thu hồi.',
      };
    }

    if (payload.cb === true) {
      const bearerMatches = Boolean(req.user?.sessionId && req.user.sessionId === payload.sid);
      let cookieMatches = false;
      const rawRefreshCookie = req.cookies?.refreshToken;

      if (typeof rawRefreshCookie === 'string' && rawRefreshCookie.trim()) {
        const cookieHash = crypto
          .createHash('sha256')
          .update(rawRefreshCookie.trim())
          .digest('hex');
        cookieMatches =
          safeTimingEqualHex(cookieHash, sessionDoc.tokenHash) ||
          safeTimingEqualHex(cookieHash, sessionDoc.previousTokenHash);
      }

      if (!bearerMatches && !cookieMatches) {
        return {
          ok: false,
          status: 403,
          code: 'MEDIA_DEVICE_MISMATCH',
          error: 'Đường dẫn phát video chỉ có hiệu lực trên trình duyệt và phiên đăng nhập đã cấp.',
        };
      }
    }
  }

  return { ok: true };
}

async function verifyLessonPlaybackAccess(
  payload: MediaTokenPayload
): Promise<
  | { ok: true; lesson: any }
  | { ok: false; status: number; code?: string; error: string }
> {
  const lesson = await Lesson.findById(payload.lid)
    .select('courseId isPreview isPublished')
    .lean();
  if (!lesson) {
    return { ok: false, status: 404, error: 'Bài học không tồn tại' };
  }

  if (payload.uid === 'guest_preview') {
    const course = await Course.findById(lesson.courseId).select('status').lean();
    if (!lesson.isPreview || course?.status !== 'published') {
      return {
        ok: false,
        status: 403,
        error: 'Bài học này không cho phép xem thử công khai.',
      };
    }
    return { ok: true, lesson };
  }

  const user = await User.findById(payload.uid).select('status role deletedAt').lean();
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Tài khoản không tồn tại hoặc không hợp lệ.',
    };
  }
  if (user.status === 'banned') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_BANNED',
      error: 'Tài khoản không hợp lệ hoặc đã bị khóa.',
    };
  }
  if (Boolean(user.deletedAt) || user.status !== 'active') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_INACTIVE',
      error: 'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
    };
  }

  if (!lesson.isPreview) {
    const isAdmin = user.role === 'admin' || (user.role as string) === 'super_admin';
    let hasAccess = isAdmin;

    if (!hasAccess) {
      const course = await Course.findById(lesson.courseId).select('instructorId').lean();
      if (course && course.instructorId.toString() === payload.uid) {
        hasAccess = true;
      } else {
        const now = new Date();
        const enrolled = await Enrollment.exists({
          userId: payload.uid,
          courseId: lesson.courseId,
          status: { $in: ['active', 'completed'] },
          $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
        });
        hasAccess = Boolean(enrolled);
      }
    }

    if (!hasAccess) {
      return {
        ok: false,
        status: 403,
        error: 'Bạn không có quyền xem video bài học này.',
      };
    }
  }

  return { ok: true, lesson };
}

async function streamToString(body: any): Promise<string> {
  if (!body) return '';
  if (typeof body.transformToString === 'function') {
    return body.transformToString('utf-8');
  }
  if (body instanceof Readable || typeof body.pipe === 'function') {
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }
  return '';
}

export class UploadController {
  /**
   * Cấp Presigned URL để tải video bài giảng lớn (tối đa 2GB) trực tiếp từ trình duyệt lên Cloudflare R2
   * Fallback sang { mode: 'local' } khi chưa cấu hình R2 ở môi trường dev/test
   */
  static async presignVideoUpload(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { fileName, contentType, fileSize, courseId } = req.body || {};

      if (!fileName || typeof fileName !== 'string' || !fileName.trim()) {
        res.status(400).json({ success: false, error: 'Thiếu tên file video (fileName)' });
        return;
      }

      const ext = path.extname(fileName.trim()).toLowerCase();
      const ALLOWED_VIDEO_EXTS = ['.mp4', '.webm', '.mov'];
      if (!ALLOWED_VIDEO_EXTS.includes(ext)) {
        res.status(400).json({
          success: false,
          error: 'Định dạng video không hỗ trợ. Chỉ chấp nhận .mp4, .webm, .mov',
        });
        return;
      }

      const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/quicktime'];
      if (!contentType || typeof contentType !== 'string' || !ALLOWED_VIDEO_MIMES.includes(contentType.toLowerCase())) {
        res.status(400).json({
          success: false,
          error: 'MIME type video không hợp lệ. Chỉ chấp nhận video/mp4, video/webm, video/quicktime',
        });
        return;
      }

      const MAX_VIDEO_SIZE = 2 * 1024 * 1024 * 1024; // 2GB
      const numericSize = Number(fileSize);
      if (!Number.isFinite(numericSize) || numericSize <= 0) {
        res.status(400).json({ success: false, error: 'Kích thước file video (fileSize) không hợp lệ' });
        return;
      }
      if (numericSize > MAX_VIDEO_SIZE) {
        res.status(413).json({
          success: false,
          error: 'Kích thước video vượt quá giới hạn cho phép (tối đa 2GB)',
        });
        return;
      }

      let verifiedCourseId: string | undefined;
      if (courseId !== undefined && courseId !== null && String(courseId).trim() !== '') {
        const cid = String(courseId).trim();
        if (!/^[0-9a-fA-F]{24}$/.test(cid)) {
          res.status(400).json({ success: false, error: 'Mã khóa học (courseId) không hợp lệ' });
          return;
        }
        const course = await Course.findById(cid).select('instructorId').lean();
        if (!course) {
          res.status(404).json({ success: false, error: 'Khóa học không tồn tại' });
          return;
        }
        const isAdmin = req.user?.role === 'admin' || (req.user?.role as string) === 'super_admin';
        if (!isAdmin && course.instructorId.toString() !== req.user?.userId) {
          res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            error: 'Bạn không có quyền tải video lên khóa học này',
          });
          return;
        }
        verifiedCourseId = cid;
      }

      const presignData = await generateVideoPresignedUploadUrl({
        fileName: fileName.trim(),
        contentType: contentType.toLowerCase(),
        courseId: verifiedCourseId,
      });

      res.status(200).json({
        success: true,
        data: presignData,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Tải file lên Cloudflare R2 (đọc 512 byte header từ diskStorage, luôn xóa tệp tạm trong finally)
   */
  static async uploadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    const file = req.file;
    try {
      if (!file) {
        res.status(400).json({ success: false, error: 'Không tìm thấy file tải lên' });
        return;
      }

      const rawFolder = (req.body.folder as string) || 'media';
      const safeFolder = rawFolder.replace(/[^a-zA-Z0-9_-]/g, '') || 'media';

      // Phân quyền theo thư mục: Học viên thường chỉ được tải lên ảnh đại diện (avatars)
      const userRole = req.user?.role;
      const isInstructorOrAdmin =
        userRole === 'instructor' || userRole === 'admin' || userRole === 'super_admin';
      if (safeFolder.toLowerCase() !== 'avatars' && !isInstructorOrAdmin) {
        res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Chỉ Giảng viên hoặc Quản trị viên mới có quyền tải lên học liệu khóa học.',
        });
        return;
      }

      const effectiveSize = typeof file.size === 'number' ? file.size : (file.buffer?.length || 0);
      const maxBytes = getMaxFileSizeForFolder(safeFolder);
      if (effectiveSize > maxBytes) {
        res.status(413).json({
          success: false,
          error: `Dung lượng tệp vượt quá giới hạn cho phép (${Math.round(maxBytes / (1024 * 1024))}MB).`,
        });
        return;
      }

      // Chỉ đọc tối đa 512 byte đầu tiên từ đĩa để kiểm định magic bytes trước khi nạp toàn bộ tệp
      let headBuffer: Buffer;
      if (file.buffer) {
        headBuffer = file.buffer.subarray(0, 512);
      } else if (file.path) {
        const fh = await fs.promises.open(file.path, 'r');
        try {
          const slice = Buffer.alloc(Math.min(512, Math.max(effectiveSize, 512)));
          const { bytesRead } = await fh.read(slice, 0, slice.length, 0);
          headBuffer = slice.subarray(0, bytesRead);
        } finally {
          await fh.close();
        }
      } else {
        res.status(400).json({ success: false, error: 'Không thể đọc dữ liệu file tải lên' });
        return;
      }

      const validation = validateUploadedFile({
        buffer: headBuffer,
        fileSize: effectiveSize,
        originalname: file.originalname,
        mimetype: file.mimetype,
        folder: safeFolder,
      });
      if (!validation.ok) {
        res.status(validation.status).json({ success: false, error: validation.error });
        return;
      }

      const fullBuffer = file.buffer ?? (await fs.promises.readFile(file.path));
      const result = await uploadBufferToR2(
        fullBuffer,
        file.originalname,
        file.mimetype,
        safeFolder
      );

      res.status(200).json({
        success: true,
        data: {
          url: result.url,
          fileKey: result.fileKey,
          fileName: result.fileName,
          fileSize: result.fileSize,
          fileType: result.contentType,
        },
      });
    } catch (error) {
      next(error);
    } finally {
      if (file?.path) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
    }
  }

  /**
   * Cấp khóa giải mã 16-byte cho luồng HLS AES-128 sau khi kiểm tra mediaToken + phiên sống + quyền học tập
   */
  static async getHlsEncryptionKey(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '').trim();
      if (!lessonId || !Types.ObjectId.isValid(lessonId)) {
        res.status(400).json({ success: false, error: 'Mã bài học không hợp lệ' });
        return;
      }

      const token =
        (req.query.token as string) || (req.headers['x-media-token'] as string) || '';
      const verification = verifyMediaTokenForLesson(token, lessonId);
      if (!verification.valid || !verification.payload) {
        res.status(403).json({
          success: false,
          error: 'Truy cập khóa giải mã bị từ chối: Token không hợp lệ hoặc đã hết hạn.',
          code: 'MEDIA_TOKEN_INVALID',
        });
        return;
      }

      const sessionCheck = await verifyMediaSessionAndClient(req, verification.payload);
      if (!sessionCheck.ok) {
        res.status(sessionCheck.status).json({
          success: false,
          error: sessionCheck.error,
          code: sessionCheck.code,
        });
        return;
      }

      const accessCheck = await verifyLessonPlaybackAccess(verification.payload);
      if (!accessCheck.ok) {
        res.status(accessCheck.status).json({
          success: false,
          error: accessCheck.error,
          ...(accessCheck.code ? { code: accessCheck.code } : {}),
        });
        return;
      }

      const lessonWithKey = await Lesson.findById(lessonId)
        .select('+content.hlsKeyEnc content.hlsStatus')
        .lean();

      if (!lessonWithKey?.content?.hlsKeyEnc) {
        res.status(404).json({
          success: false,
          error: 'Bài học chưa có khóa mã hóa HLS.',
        });
        return;
      }

      const rawKey16 = decryptHlsKey(lessonWithKey.content.hlsKeyEnc);

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', rawKey16.length);
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(rawKey16);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Stream file từ Cloudflare R2 / Local Disk về trình duyệt
   * - Bảo vệ toàn bộ video bài học (.mp4, .webm, HLS .m3u8, .ts, .m4s) bằng Signed Token 15 phút + ràng buộc phiên
   * - Hỗ trợ HTTP Range 206 Partial Content & 416 Range Not Satisfiable
   */
  static async streamMedia(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawKey = (req.params as any)[0] || req.params.fileKey;
      const fileKey = sanitizeStorageFileKey(rawKey);
      if (!fileKey) {
        res.status(400).json({ success: false, error: 'Đường dẫn tài nguyên không hợp lệ' });
        return;
      }

      const isProtected = isProtectedVideoResource(fileKey);
      const token = (req.query.token as string) || (req.headers['x-media-token'] as string) || '';

      if (isProtected) {
        const verification = verifyMediaToken(token, fileKey);
        if (!verification.valid || !verification.payload) {
          res.status(403).json({
            success: false,
            error: 'Truy cập video bị từ chối: Token không hợp lệ hoặc đã hết hạn.',
            code: 'MEDIA_TOKEN_INVALID',
          });
          return;
        }

        const sessionCheck = await verifyMediaSessionAndClient(req, verification.payload);
        if (!sessionCheck.ok) {
          res.status(sessionCheck.status).json({
            success: false,
            error: sessionCheck.error,
            code: sessionCheck.code,
          });
          return;
        }

        const accessCheck = await verifyLessonPlaybackAccess(verification.payload);
        if (!accessCheck.ok) {
          res.status(accessCheck.status).json({
            success: false,
            error: accessCheck.error,
            ...(accessCheck.code ? { code: accessCheck.code } : {}),
          });
          return;
        }
      }

      const isHlsPlaylist = fileKey.toLowerCase().endsWith('.m3u8');
      const rangeHeader = isHlsPlaylist ? undefined : (req.headers.range as string | undefined);
      const r2Object = await getObjectFromR2(fileKey, rangeHeader);

      // Xử lý Range không hợp lệ (HTTP 416)
      if (r2Object.statusCode === 416) {
        if (r2Object.ContentRange) {
          res.setHeader('Content-Range', r2Object.ContentRange);
        }
        res.setHeader('Accept-Ranges', 'bytes');
        res.status(416).end();
        return;
      }

      // Nếu là HLS Playlist (.m3u8), gắn Signed Token vào từng segment/sub-playlist URI ở Backend
      if (isHlsPlaylist && r2Object.Body) {
        const rawManifest = await streamToString(r2Object.Body);
        const signedManifest = token
          ? rewriteHlsManifestWithToken(rawManifest, fileKey, token)
          : rawManifest;
        const manifestBuffer = Buffer.from(signedManifest, 'utf-8');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Content-Length', manifestBuffer.length);
        res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
        res.status(200).send(manifestBuffer);
        return;
      }

      if (r2Object.ContentType) {
        res.setHeader('Content-Type', r2Object.ContentType);
      }
      if (r2Object.ContentLength !== undefined) {
        res.setHeader('Content-Length', r2Object.ContentLength);
      }
      if (r2Object.ContentRange) {
        res.setHeader('Content-Range', r2Object.ContentRange);
      }
      res.setHeader('Accept-Ranges', 'bytes');

      // Luôn bật nosniff cho mọi response media (chống MIME sniffing & Stored XSS)
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (isProtected) {
        res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }

      const lowerKey = fileKey.toLowerCase();
      const isInlineSafeMedia =
        ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.webm', '.mkv', '.mov', '.m3u8', '.ts', '.m4s'].some(
          (ext) => lowerKey.endsWith(ext)
        );
      const isPdfFile = lowerKey.endsWith('.pdf');

      if (isInlineSafeMedia || isPdfFile) {
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
      } else {
        // Ép tải về và sandbox mọi tệp tài liệu Office/ZIP/SVG/HTML khác để chặn thực thi script cùng origin
        res.setHeader('Content-Disposition', 'attachment');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      }

      res.status(r2Object.statusCode || 200);

      if (r2Object.Body instanceof Readable) {
        req.on('close', () => {
          if (typeof (r2Object.Body as Readable).destroy === 'function') {
            (r2Object.Body as Readable).destroy();
          }
        });
        r2Object.Body.pipe(res);
      } else if (r2Object.Body) {
        const stream = r2Object.Body as any;
        if (typeof stream.pipe === 'function') {
          req.on('close', () => {
            if (typeof stream.destroy === 'function') {
              stream.destroy();
            }
          });
          stream.pipe(res);
        } else {
          const bytes = await r2Object.Body.transformToByteArray();
          res.end(Buffer.from(bytes));
        }
      } else {
        res.status(404).json({ success: false, error: 'Tài nguyên không tồn tại' });
      }
    } catch (error: any) {
      if (error.statusCode === 400 || error.statusCode === 403) {
        res.status(error.statusCode).json({ success: false, error: error.message });
        return;
      }
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404 || error.statusCode === 404) {
        res.status(404).json({ success: false, error: 'Tài nguyên không tồn tại' });
        return;
      }
      next(error);
    }
  }
}
