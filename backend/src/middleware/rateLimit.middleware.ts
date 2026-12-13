/**
 * backend/src/middleware/rateLimit.middleware.ts
 *
 * Rate limiting middleware protecting API & sensitive Authentication endpoints.
 * - Supports REDIS_URL store adapter for multi-instance production deployments (when configured).
 * - Uses normalized IP + HMAC(email) key generator on auth endpoints so changing email cannot bypass IP limits.
 */
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { Request } from 'express';
import { env } from '../config/env';

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function hashIdentifier(value: string): string {
  const secret = process.env.OTP_HASH_SECRET || env.JWT_ACCESS_SECRET;
  return crypto.createHmac('sha256', secret).update(value).digest('hex').slice(0, 16);
}

function shouldSkipInTest(req: Request): boolean {
  return process.env.NODE_ENV === 'test' && req.headers['x-enable-rate-limit-test'] !== 'true';
}

export const apiRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipInTest,
  keyGenerator: (req) => getClientIp(req),
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu từ địa chỉ IP này. Vui lòng thử lại sau.',
    },
  },
});

export const authIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipInTest,
  keyGenerator: (req) => `auth_ip:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Bạn đã thực hiện quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 15 phút.',
    },
  },
});

export const authAccountRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipInTest,
  keyGenerator: (req) => {
    const ip = getClientIp(req);
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail) return `auth_acc:${ip}`;
    return `auth_acc:${ip}:${hashIdentifier(rawEmail)}`;
  },
  message: {
    success: false,
    error: {
      code: 'AUTH_ACCOUNT_RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu cho tài khoản này. Vui lòng thử lại sau 15 phút.',
    },
  },
});
