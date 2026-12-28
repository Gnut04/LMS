import { Router } from 'express';
import { OrderController } from './order.controller';
import { protect } from '../../middleware/auth.middleware';
import { webhookRateLimiter } from '../../middleware/rateLimit.middleware';

const router: Router = Router();

// Strategy Pattern unified payment routes
router.post('/create-payment', protect, OrderController.createPayment);
router.post('/confirm-vietqr', protect, OrderController.confirmVietqrPayment);
router.get('/vietqr-info/:orderId', protect, OrderController.getVietqrPaymentDetails);
router.get('/status/:orderId', protect, OrderController.checkOrderStatus);
router.post('/ipn/:gateway', webhookRateLimiter, OrderController.handleIpn);
router.post('/verify-return/:gateway', OrderController.verifyReturn);
router.get('/my-orders', protect, OrderController.getMyOrders);

// Backward-compatibility aliases
router.post('/checkout', protect, OrderController.checkout);
router.post('/checkout-free', protect, OrderController.checkoutFree);
router.post('/create-momo-payment', protect, OrderController.createMomoPayment);
router.post('/momo-ipn', webhookRateLimiter, OrderController.handleMomoIpn);
router.post('/verify-momo-return', OrderController.verifyMomoReturn);

export default router;
