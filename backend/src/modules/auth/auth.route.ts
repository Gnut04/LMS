import { Router } from 'express';
import { AuthController } from './auth.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authIpRateLimiter, authAccountRateLimiter } from '../../middleware/rateLimit.middleware';

const router = Router();

router.post('/register', authIpRateLimiter, AuthController.register);
router.post('/login', authIpRateLimiter, authAccountRateLimiter, AuthController.login);
router.get('/me', protect, AuthController.getMe);
router.post('/refresh', AuthController.refresh);
router.post('/logout', protectOptional, AuthController.logout);
router.post('/logout-all', protect, AuthController.logoutAll);

// Email verification & Password recovery routes
router.post('/verify-email', authIpRateLimiter, authAccountRateLimiter, AuthController.verifyEmail);
router.post('/resend-verification-otp', authIpRateLimiter, authAccountRateLimiter, AuthController.resendVerificationOtp);
router.post('/forgot-password', authIpRateLimiter, authAccountRateLimiter, AuthController.forgotPassword);
router.post('/reset-password', authIpRateLimiter, authAccountRateLimiter, AuthController.resetPassword);

export default router;
