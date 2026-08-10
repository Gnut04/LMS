/**
 * backend/src/modules/users/user.route.ts
 */

import { Router } from 'express';
import { UserController } from './user.controller';
import { protect } from '../../middleware/auth.middleware';

const router = Router();

// Endpoint công khai xem thông tin giảng viên / học viên
router.get('/:id/public-profile', UserController.getPublicProfile);

// Các endpoints riêng tư yêu cầu đăng nhập
router.use(protect);

router.get('/profile', UserController.getMyProfile);
router.patch('/profile', UserController.updateProfile);
router.patch('/change-password', UserController.changePassword);

export default router;
