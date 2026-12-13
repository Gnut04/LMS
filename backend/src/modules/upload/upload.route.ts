import { Router } from 'express';
import multer from 'multer';
import { UploadController } from './upload.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';

const router = Router();

// Cấu hình Multer lưu vào memory buffer (tối đa 100MB cho video)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB max ceiling; stricter per-category limits enforced in UploadController
    files: 1,
  },
});

// Endpoint upload file lên Cloudflare R2 (Yêu cầu đăng nhập)
router.post('/upload', protect, upload.single('file'), UploadController.uploadFile);

// Endpoint stream file từ Cloudflare R2 (Video bài học bắt buộc có Signed Token 15 phút)
router.get('/media/*', protectOptional, UploadController.streamMedia);

export default router;
