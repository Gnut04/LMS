import { Router } from 'express';
import { CategoryController } from './category.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { ROLES } from '@/common/constants/roles';

const router: Router = Router();

// Public routes
router.get('/', CategoryController.getAll);
router.get('/:slug', CategoryController.getBySlug);

// Admin only routes
router.post('/', protect, authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN), CategoryController.create);
router.patch('/:id', protect, authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN), CategoryController.update);
router.delete('/:id', protect, authorize(ROLES.ADMIN, ROLES.SUPER_ADMIN), CategoryController.delete);

export default router;
