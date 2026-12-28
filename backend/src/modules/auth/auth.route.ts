import { Router } from 'express';
import { AuthController, verifyCookieCsrf } from './auth.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import {
  authIpRateLimiter,
  authAccountRateLimiter,
  loginIpRateLimiter,
  loginAccountRateLimiter,
} from '../../middleware/rateLimit.middleware';

const router: Router = Router();

router.post('/register', authIpRateLimiter, AuthController.register);
router.post('/login', loginIpRateLimiter, loginAccountRateLimiter, AuthController.login);
router.get('/me', protect, AuthController.getMe);
router.get('/sessions', protect, AuthController.getSessions);
router.delete('/sessions/:sessionId', protect, AuthController.revokeSession);
router.post('/refresh', verifyCookieCsrf, AuthController.refresh);
router.post('/logout', verifyCookieCsrf, protectOptional, AuthController.logout);
router.post('/logout-all', verifyCookieCsrf, protect, AuthController.logoutAll);

// Email verification & Password recovery routes
router.post('/verify-email', authIpRateLimiter, authAccountRateLimiter, AuthController.verifyEmail);
router.post('/resend-verification-otp', authIpRateLimiter, authAccountRateLimiter, AuthController.resendVerificationOtp);
router.post('/forgot-password', authIpRateLimiter, authAccountRateLimiter, AuthController.forgotPassword);
router.post('/reset-password', authIpRateLimiter, authAccountRateLimiter, AuthController.resetPassword);

export default router;
