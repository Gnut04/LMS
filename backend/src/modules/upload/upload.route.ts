import { Router } from 'express';
import multer from 'multer';
import { UploadController } from './upload.controller';
import { protect } from '../../middleware/auth.middleware';

const router = Router();

// Cấu hình Multer lưu vào memory buffer (tối đa 100MB cho video)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB
  },
});

// Endpoint upload file lên Cloudflare R2 (Yêu cầu đăng nhập)
router.post('/upload', protect, upload.single('file'), UploadController.uploadFile);

// Endpoint stream file công khai từ Cloudflare R2
router.get('/media/*', UploadController.streamMedia);

export default router;
