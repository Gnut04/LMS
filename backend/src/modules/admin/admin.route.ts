import { Router } from 'express';
import { AdminController } from './admin.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { ROLES } from '@/common/constants/roles';

const router: Router = Router();

// Tất cả routes admin đều yêu cầu đăng nhập và có role admin hoặc super_admin
router.use(protect);
router.use(authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN));

// Thống kê hệ thống
router.get('/stats', AdminController.getStats);

// Nhật ký kiểm toán (chỉ Super Admin)
router.get('/audit-logs', authorize(ROLES.SUPER_ADMIN), AdminController.getAuditLogs);

// Quản lý đơn hàng & hoàn tiền
router.get('/orders', AdminController.getOrders);
router.post('/orders/:id/refund', AdminController.refundOrder);

// Kiểm duyệt đánh giá khóa học
router.delete('/reviews/:id', AdminController.deleteReview);

// Quản lý & kiểm duyệt khóa học
router.get('/courses', AdminController.getCourses);
router.patch('/courses/:id/approve', AdminController.approveCourse);
router.patch('/courses/:id/reject', AdminController.rejectCourse);
router.patch('/courses/:id/unpublish', AdminController.unpublishCourse);

// Quản lý người dùng
router.get('/users', AdminController.getUsers);
router.patch('/users/:id/role', AdminController.updateUserRole);
router.patch('/users/:id/ban', AdminController.toggleUserBan);

// Quản lý danh mục
router.get('/categories/:id/courses', AdminController.getCategoryCourses);
router.post('/categories', AdminController.createCategory);
router.patch('/categories/:id/reassign-and-delete', AdminController.reassignAndDeleteCategory);
router.patch('/categories/:id', AdminController.updateCategory);
router.delete('/categories/:id', AdminController.deleteCategory);

// Xét duyệt đăng ký Giảng viên
router.get('/instructor-requests', AdminController.getInstructorRequests);
router.patch('/instructor-requests/:id/approve', AdminController.approveInstructor);
router.patch('/instructor-requests/:id/reject', AdminController.rejectInstructor);

export default router;
