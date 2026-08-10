import { Router } from 'express';
import { AuthController } from './auth.controller';
import { protect } from '../../middleware/auth.middleware';

const router = Router();

router.post('/register', AuthController.register);
router.post('/login', AuthController.login);
router.get('/me', protect, AuthController.getMe);
router.post('/refresh', AuthController.refresh);
router.post('/logout', protect, AuthController.logout);

// Email verification & Password recovery routes
router.post('/verify-email', AuthController.verifyEmail);
router.post('/resend-verification-otp', AuthController.resendVerificationOtp);
router.post('/forgot-password', AuthController.forgotPassword);
router.post('/reset-password', AuthController.resetPassword);

export default router;
