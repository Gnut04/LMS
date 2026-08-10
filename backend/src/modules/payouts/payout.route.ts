/**
 * backend/src/modules/payouts/payout.route.ts
 */

import { Router } from 'express';
import { PayoutController } from './payout.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { ROLES } from '../../common/constants/roles';

const router = Router();

// Giảng viên APIs
router.get(
  '/instructor/analytics',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  PayoutController.getInstructorAnalytics
);

router.post(
  '/instructor/request',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  PayoutController.requestPayout
);

// Admin APIs
router.get(
  '/admin',
  protect,
  authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  PayoutController.adminGetPayouts
);

router.patch(
  '/admin/:id/process',
  protect,
  authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  PayoutController.adminProcessPayout
);

export default router;
