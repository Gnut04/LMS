/**
 * backend/src/modules/notifications/notification.route.ts
 */

import { Router } from 'express';
import { NotificationController } from './notification.controller';
import { protect } from '../../middleware/auth.middleware';

const router: Router = Router();

// Tất cả routes đều yêu cầu đăng nhập
router.use(protect);

router.get('/', NotificationController.getMyNotifications);
router.get('/unread-count', NotificationController.getUnreadCount);
router.patch('/read-all', NotificationController.markAllAsRead);
router.patch('/:id/read', NotificationController.markAsRead);
router.delete('/:id', NotificationController.deleteNotification);

export default router;
