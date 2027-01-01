/**
 * backend/src/modules/coupons/coupon.route.ts
 */

import { Router } from 'express';
import { CouponController } from './coupon.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { couponValidateRateLimiter } from '../../middleware/rateLimit.middleware';
import { ROLES } from '../../common/constants/roles';

const router: Router = Router();

// Static routes trước dynamic route /:id
router.get(
  '/my-coupons',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  CouponController.getMyCoupons
);

router.post('/validate', protect, couponValidateRateLimiter, CouponController.validate);

router.post(
  '/',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  CouponController.create
);

router.patch(
  '/:id',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  CouponController.update
);

router.delete(
  '/:id',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  CouponController.remove
);

export default router;
