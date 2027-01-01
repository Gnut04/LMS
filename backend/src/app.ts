/**
 * backend/src/app.ts
 *
 * Express Application Setup
 *
 * WHY separate app.ts from server.ts?
 * - app.ts: creates and configures the Express app (pure config, no I/O)
 * - server.ts: connects DB + starts listening on a port
 * - This separation makes testing easy:
 *   → In tests, import `app` directly without starting the server/DB
 *   → supertest(app).get('/health') works without a running port
 *
 * Middleware ORDER matters in Express:
 * 1. Security headers (helmet, cors) → first line of defense
 * 2. Body parsing → needed before routes read req.body
 * 3. Logging → log all requests
 * 4. Routes → actual business logic
 * 5. 404 handler → catch unmatched routes
 * 6. Error handler → must be LAST (Express identifies by 4 args)
 */

import express, { Application } from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import authRoutes from './modules/auth/auth.route';
import categoryRoutes from './modules/courses/category.route';
import courseRoutes from './modules/courses/course.route';
import lessonRoutes from './modules/lessons/lesson.route';
import orderRoutes from './modules/orders/order.route';
import paymentRoutes from './modules/payments/payment.route';
import enrollmentRoutes from './modules/enrollments/enrollment.route';
import uploadRoutes from './modules/upload/upload.route';
import discussionRoutes from './modules/discussions/discussion.route';
import adminRoutes from './modules/admin/admin.route';
import quizRoutes from './modules/quizzes/quiz.route';
import payoutRoutes from './modules/payouts/payout.route';
import notificationRoutes from './modules/notifications/notification.route';
import userRoutes from './modules/users/user.route';
import couponRoutes from './modules/coupons/coupon.route';
import cartRoutes from './modules/cart/cart.route';

import { corsOptions } from './config/cors';
import { env, isDev, isTest } from './config/env';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import { apiRateLimiter } from './middleware/rateLimit.middleware';
import { noSqlSanitize } from './middleware/sanitize.middleware';
import { requestIdMiddleware } from './middleware/requestId.middleware';
import { httpLogStream } from './utils/logger';

const app: Application = express();

// ─── 0. Request ID Correlation ────────────────────────────────────────────────
app.use(requestIdMiddleware);

let serverShuttingDown = false;
export function setServerShuttingDown(value: boolean): void {
  serverShuttingDown = value;
}
export function isServerShuttingDown(): boolean {
  return serverShuttingDown;
}

// ─── 1. Security Headers ──────────────────────────────────────────────────────
// helmet sets: Content-Security-Policy, X-Frame-Options, X-XSS-Protection, etc.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
    },
  },
}));

// ─── 2. CORS ──────────────────────────────────────────────────────────────────
app.use(cors(corsOptions));

// ─── 3. Body Parsing & NoSQL Sanitization ─────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(noSqlSanitize);

// ─── 4. Cookie Parsing ────────────────────────────────────────────────────────
// Required to read req.cookies (refresh token stored in HTTP-only cookie)
app.use(cookieParser());

// ─── 5. HTTP Request Logging ──────────────────────────────────────────────────
// Don't log in test environment (keeps test output clean)
if (env.NODE_ENV !== 'test') {
  app.use(morgan(isDev ? 'dev' : 'combined', { stream: httpLogStream }));
}

// ─── 6. Trust Proxy ───────────────────────────────────────────────────────────
// Required when running behind Nginx/load balancer
// Allows req.ip to return the real client IP instead of proxy IP
if (!isDev) {
  app.set('trust proxy', 1);
}

// ─── 7. Health Checks (Liveness & Readiness) ─────────────────────────────────
app.get(['/health', '/health/live'], (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'LMS API is running',
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      version: '1.0.0',
    },
  });
});

app.get('/health/ready', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  const ready = dbReady && !serverShuttingDown;

  res.status(ready ? 200 : 503).json({
    success: ready,
    message: ready ? 'LMS API is ready' : 'LMS API is not ready',
    data: {
      status: ready ? 'ok' : 'degraded',
      dbConnected: dbReady,
      shuttingDown: serverShuttingDown,
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      version: '1.0.0',
    },
  });
});

// ─── 8. API Routes & Global Rate Limit ────────────────────────────────────────
app.use('/api/v1', apiRateLimiter);
// Routes will be added here as we build each module:
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/categories', categoryRoutes);
app.use('/api/v1/courses', courseRoutes);
app.use('/api/v1/lessons', lessonRoutes);
app.use('/api/v1/orders', orderRoutes);
if (isDev || isTest) {
  app.use('/api/v1/payments', paymentRoutes);
}
app.use('/api/v1/enrollments', enrollmentRoutes);
app.use('/api/v1/discussions', discussionRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/quizzes', quizRoutes);
app.use('/api/v1/payouts', payoutRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/coupons', couponRoutes);
app.use('/api/v1/cart', cartRoutes);
app.use('/api/v1', uploadRoutes);
// app.use('/api/v1/users', userRoutes);
// app.use('/api/v1/courses', courseRoutes);
// ... (more routes added in Phase 4+)

app.get('/api/v1', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'LMS API v1',
    data: {
      version: 'v1',
      docs: '/api/v1/docs',
    },
  });
});

// ─── 9. Error Handlers (MUST be last) ────────────────────────────────────────
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
