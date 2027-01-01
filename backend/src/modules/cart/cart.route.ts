/**
 * backend/src/modules/cart/cart.route.ts
 */

import { Router } from 'express';
import { CartController } from './cart.controller';
import { protect } from '../../middleware/auth.middleware';

const router: Router = Router();

router.get('/', protect, CartController.getCart);
router.post('/items', protect, CartController.addItem);
router.delete('/items/:courseId', protect, CartController.removeItem);
router.delete('/', protect, CartController.clearCart);

export default router;
