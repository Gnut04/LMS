import { Request, Response, NextFunction } from 'express';
import path from 'path';
import { uploadBufferToR2, getObjectFromR2, generateVideoPresignedUploadUrl } from '../../utils/s3';
import { validateUploadedFile } from '../../utils/fileSignature';
import {
  sanitizeStorageFileKey,
  isProtectedVideoResource,
  verifyMediaToken,
  rewriteHlsManifestWithToken,
} from '../../utils/mediaToken';
import { Lesson } from '../lessons/lesson.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { User } from '../users/user.model';
import { Readable } from 'stream';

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
   * Tải file lên Cloudflare R2
   */
  static async uploadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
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

      const validation = validateUploadedFile({
        buffer: file.buffer,
        originalname: file.originalname,
        mimetype: file.mimetype,
        folder: safeFolder,
      });
      if (!validation.ok) {
        res.status(validation.status).json({ success: false, error: validation.error });
        return;
      }

      const result = await uploadBufferToR2(
        file.buffer,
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
    }
  }

  /**
   * Stream file từ Cloudflare R2 / Local Disk về trình duyệt
   * - Bảo vệ toàn bộ video bài học (.mp4, .webm, HLS .m3u8, .ts, .m4s) bằng Signed Token 15 phút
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

        const payload = verification.payload;

        // Không cho phép người dùng khác sử dụng token của người dùng này
        if (
          req.user?.userId &&
          payload.uid !== 'guest_preview' &&
          req.user.userId !== payload.uid
        ) {
          res.status(403).json({
            success: false,
            error: 'Token xem video không thuộc về phiên tài khoản hiện tại.',
            code: 'MEDIA_TOKEN_USER_MISMATCH',
          });
          return;
        }

        // Kiểm tra bài học và quyền thực tế trong Database
        const lesson = await Lesson.findById(payload.lid).select('courseId isPreview isPublished').lean();
        if (!lesson) {
          res.status(404).json({ success: false, error: 'Bài học không tồn tại' });
          return;
        }

        if (payload.uid === 'guest_preview') {
          if (!lesson.isPreview) {
            res.status(403).json({
              success: false,
              error: 'Bài học này không cho phép xem thử công khai.',
            });
            return;
          }
        } else {
          const user = await User.findById(payload.uid).select('status role').lean();
          if (!user || user.status === 'banned') {
            res.status(403).json({
              success: false,
              error: 'Tài khoản không hợp lệ hoặc đã bị khóa.',
            });
            return;
          }

          if (!lesson.isPreview) {
            const isAdmin = user.role === 'admin' || (user.role as string) === 'super_admin';
            let hasAccess = isAdmin;

            if (!hasAccess) {
              const course = await Course.findById(lesson.courseId).select('instructorId').lean();
              if (course && course.instructorId.toString() === payload.uid) {
                hasAccess = true;
              } else {
                const enrolled = await Enrollment.exists({
                  userId: payload.uid,
                  courseId: lesson.courseId,
                  status: { $in: ['active', 'completed'] },
                });
                hasAccess = Boolean(enrolled);
              }
            }

            if (!hasAccess) {
              res.status(403).json({
                success: false,
                error: 'Bạn không có quyền xem video bài học này.',
              });
              return;
            }
          }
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

      if (isProtected) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
      res.setHeader('Content-Disposition', 'inline');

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
