import { Router } from 'express';
import multer from 'multer';
import { UploadController } from './upload.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { mediaRateLimiter } from '../../middleware/rateLimit.middleware';
import { ROLES } from '../../common/constants/roles';

const router: Router = Router();

// Cấu hình Multer lưu vào memory buffer (tối đa 100MB cho fallback upload)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB max ceiling; stricter per-category limits enforced in UploadController
    files: 1,
  },
});

// Endpoint cấp Presigned URL tải video lớn trực tiếp lên Cloudflare R2 (tối đa 2GB)
router.post(
  '/upload/presign-video',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  UploadController.presignVideoUpload
);

// Endpoint upload file lên Cloudflare R2 (Yêu cầu đăng nhập)
router.post('/upload', protect, upload.single('file'), UploadController.uploadFile);

// Endpoint cấp khóa giải mã 16-byte cho luồng HLS AES-128 (phải đặt TRƯỚC /media/*)
router.get('/media/hls-key/:lessonId', mediaRateLimiter, protectOptional, UploadController.getHlsEncryptionKey);

// Endpoint stream file từ Cloudflare R2 (Video bài học bắt buộc có Signed Token 15 phút + ràng buộc phiên)
router.get('/media/*', mediaRateLimiter, protectOptional, UploadController.streamMedia);

export default router;
