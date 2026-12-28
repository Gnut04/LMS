/**
 * backend/src/config/cors.ts
 *
 * WHY strict CORS matters:
 * - Without CORS: Any website can make requests to our API on behalf of logged-in users
 * - With credentials (cookies): CORS must be explicitly configured — "origin: *" won't work
 * - credentials: true → allows cookies to be sent cross-origin
 * - origin: CLIENT_URL → only our frontend can call the API
 *
 * COMMON MISTAKE: Setting origin: '*' with credentials: true → browsers block it
 */

import { CorsOptions } from 'cors';
import { env, isDev } from './env';
import { AppError } from '../common/errors/AppError';

export const corsOptions: CorsOptions = {
  // Only allow our frontend origin
  // In development, you may add localhost variants if needed
  origin: (origin, callback) => {
    const allowedOrigins = [env.CLIENT_URL];

    // Allow requests with no origin (curl, Postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin) || (isDev && origin.startsWith('http://localhost:'))) {
      callback(null, true);
    } else {
      if (isDev) {
        // In development, log the blocked origin for debugging
        console.warn(`CORS blocked request from origin: ${origin}`);
      }
      callback(new AppError(`CORS: Origin ${origin} not allowed`, 403, 'CORS_ORIGIN_FORBIDDEN'));
    }
  },

  // REQUIRED for cookies to be sent cross-origin
  credentials: true,

  // Allowed HTTP methods
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

  // Allowed request headers
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],

  // Headers exposed to browser (for pagination, request correlation & rate-limit retry UX)
  exposedHeaders: ['X-Total-Count', 'X-Request-Id', 'Retry-After', 'RateLimit', 'RateLimit-Policy'],

  // Cache preflight response for 24 hours
  maxAge: 86400,
};
