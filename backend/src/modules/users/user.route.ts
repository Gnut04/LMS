/**
 * backend/src/modules/users/user.route.ts
 */

import { Router } from 'express';
import { UserController } from './user.controller';
import { protect } from '../../middleware/auth.middleware';

const router: Router = Router();

// Endpoint công khai tìm kiếm danh sách Giảng viên (đặt TRƯỚC /:id và TRƯỚC protect)
router.get('/instructors', UserController.searchInstructors);

// Endpoint công khai xem thông tin giảng viên / học viên
router.get('/:id/public-profile', UserController.getPublicProfile);

// Các endpoints riêng tư yêu cầu đăng nhập
router.use(protect);

router.get('/profile', UserController.getMyProfile);
router.patch('/profile', UserController.updateProfile);
router.patch('/change-password', UserController.changePassword);
router.post('/apply-instructor', UserController.applyInstructor);

export default router;
