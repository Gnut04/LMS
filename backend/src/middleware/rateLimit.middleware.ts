/**
 * backend/src/middleware/rateLimit.middleware.ts
 *
 * 4-Tier Rate Limiting Architecture for SPA + HLS/MP4 Video Streaming + Payment Webhooks + Auth Security:
 * - Lane 1 (`mediaRateLimiter`): Dedicated high-throughput bucket for GET/HEAD `/media/*` (images, MP4 206 Range, HLS .m3u8/.ts/key).
 * - Lane 2 (`webhookRateLimiter`): Dedicated bucket for payment gateway IPN callbacks (`/orders/ipn/:gateway`, `/orders/momo-ipn`).
 * - Lane 3 (`apiRateLimiter`): General REST API limiter (skips OPTIONS, Media Lane 1, and Webhook Lane 2; guards against legacy low `.env` values).
 * - Lane 4 (`authIpRateLimiter`, `authAccountRateLimiter`, `loginIpRateLimiter`, `loginAccountRateLimiter`): Strict brute-force & OTP abuse protection.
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

function resolveTestLimitOverride(req: Request): number | null {
  if (process.env.NODE_ENV !== 'test') return null;
  const rawHeader = req.headers['x-rate-limit-test-max'];
  const rawValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof rawValue !== 'string' || !/^\d+$/.test(rawValue.trim())) {
    return null;
  }
  const parsed = Number.parseInt(rawValue.trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function isMediaStreamingRequest(req: Request): boolean {
  return (req.method === 'GET' || req.method === 'HEAD') && /^\/media(\/|$)/.test(req.path);
}

function isPaymentWebhookRequest(req: Request): boolean {
  return (
    req.method === 'POST' &&
    (/^\/orders\/ipn\/[^/]+\/?$/.test(req.path) || /^\/orders\/momo-ipn\/?$/.test(req.path))
  );
}

function resolveEffectiveApiLimit(req: Request): number {
  const testOverride = resolveTestLimitOverride(req);
  if (testOverride !== null) return testOverride;

  if (process.env.NODE_ENV === 'development') {
    return Math.max(env.RATE_LIMIT_MAX_REQUESTS, 3000);
  }
  if (process.env.NODE_ENV === 'production') {
    return Math.max(env.RATE_LIMIT_MAX_REQUESTS, 600);
  }
  return env.RATE_LIMIT_MAX_REQUESTS;
}

function resolveEffectiveMediaLimit(req: Request): number {
  const testOverride = resolveTestLimitOverride(req);
  if (testOverride !== null) return testOverride;

  if (process.env.NODE_ENV === 'development') {
    return Math.max(env.MEDIA_RATE_LIMIT_MAX_REQUESTS, 15000);
  }
  return env.MEDIA_RATE_LIMIT_MAX_REQUESTS;
}

// ─── Lane 1: Media & HLS/MP4 Video Streaming ─────────────────────────────────
export const mediaRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: (req) => resolveEffectiveMediaLimit(req),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => shouldSkipInTest(req) || req.method === 'OPTIONS',
  keyGenerator: (req) => `media:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'MEDIA_RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu tải tài nguyên đa phương tiện. Vui lòng thử lại sau ít phút.',
    },
  },
});

// ─── Lane 2: Payment Gateway Webhooks / IPN ──────────────────────────────────
export const webhookRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 phút
  limit: (req) => resolveTestLimitOverride(req) ?? 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => shouldSkipInTest(req) || req.method === 'OPTIONS',
  keyGenerator: (req) => `webhook:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'WEBHOOK_RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu đối soát webhook trong thời gian ngắn. Vui lòng thử lại sau.',
    },
  },
});

// ─── Lane 2B: Coupon Validate Anti-Brute-Force ───────────────────────────────
export const couponValidateRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: (req) => resolveTestLimitOverride(req) ?? 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => shouldSkipInTest(req) || req.method === 'OPTIONS',
  keyGenerator: (req) => `coupon_validate:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'COUPON_RATE_LIMIT_EXCEEDED',
      message: 'Bạn đã thử quá nhiều mã giảm giá trong thời gian ngắn. Vui lòng thử lại sau.',
    },
  },
});

// ─── Lane 3: General REST API ────────────────────────────────────────────────
export const apiRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: (req) => resolveEffectiveApiLimit(req),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) =>
    shouldSkipInTest(req) ||
    req.method === 'OPTIONS' ||
    isMediaStreamingRequest(req) ||
    isPaymentWebhookRequest(req),
  keyGenerator: (req) => `api:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu từ địa chỉ IP này. Vui lòng thử lại sau.',
    },
  },
});

// ─── Lane 4A: Strict Auth & OTP Endpoints (Register, OTP, Forgot/Reset) ──────
export const authIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: false,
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
  skipSuccessfulRequests: false,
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

// ─── Lane 4B: Login Anti-Brute-Force (Only Failed Attempts Count Against Quota)
export const loginIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: shouldSkipInTest,
  keyGenerator: (req) => `login_ip:${getClientIp(req)}`,
  message: {
    success: false,
    error: {
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Bạn đã thực hiện quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 15 phút.',
    },
  },
});

export const loginAccountRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: shouldSkipInTest,
  keyGenerator: (req) => {
    const ip = getClientIp(req);
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail) return `login_acc:${ip}`;
    return `login_acc:${ip}:${hashIdentifier(rawEmail)}`;
  },
  message: {
    success: false,
    error: {
      code: 'AUTH_ACCOUNT_RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều yêu cầu cho tài khoản này. Vui lòng thử lại sau 15 phút.',
    },
  },
});
