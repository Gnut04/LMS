/**
 * backend/src/middlewares/error.middleware.ts
 *
 * Global Error Handler — must be registered LAST in app.ts
 *
 * WHY a global error handler?
 * - Without it: unhandled errors crash the Node process or send raw stack traces to clients
 * - With it: all errors are caught, logged appropriately, and return a clean JSON response
 *
 * SECURITY CRITICAL:
 * - In PRODUCTION: NEVER send stack trace or internal error details to clients
 * - Stack traces reveal: file paths, line numbers, library versions → helps attackers
 * - In DEVELOPMENT: we can show more details for debugging
 *
 * Express identifies a function as an error handler by its 4-argument signature:
 * (err, req, res, next) — the `err` first argument is the key
 */

import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../common/errors/AppError';
import { logger } from '../utils/logger';
import { env } from '../config/env';

export const errorHandler = (
  error: Error,
  req: Request,
  res: Response,
  _next: NextFunction, // Must be declared even if unused — Express requires 4 args
): void => {

  // ─── Case 1: Known operational errors (AppError) ───────────────────────────
  // These are errors we deliberately throw (user not found, validation fail, etc.)
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details && { details: error.details }),
      },
    });
    return;
  }

  // ─── Case 2: Zod validation errors ────────────────────────────────────────
  // When Zod schema.parse() fails — transform into our standard format
  if (error instanceof ZodError) {
    const details: Record<string, string[]> = {};
    error.errors.forEach((err) => {
      const field = err.path.join('.');
      details[field] = details[field] ?? [];
      details[field].push(err.message);
    });

    res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details,
      },
    });
    return;
  }

  if ((error as any).type === 'entity.too.large' || (error as any).status === 413) {
    res.status(413).json({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên vượt quá giới hạn cho phép.' },
    });
    return;
  }

  // Multer upload errors (size limit / invalid multipart field)
  if (error.name === 'MulterError') {
    const multerCode = (error as { code?: string }).code;
    if (multerCode === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Dung lượng tệp tải lên vượt quá giới hạn cho phép.',
        },
      });
      return;
    }
    res.status(400).json({
      success: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: error.message || 'Lỗi tải tệp lên.',
      },
    });
    return;
  }

  // ─── Case 3: Mongoose errors ───────────────────────────────────────────────
  if (error.name === 'ValidationError' && 'errors' in error && (error as any).errors) {
    const details: Record<string, string[]> = {};
    const mongooseErrors = (error as { errors: Record<string, { message?: string }> }).errors;
    for (const [field, errObj] of Object.entries(mongooseErrors)) {
      details[field] = [errObj?.message || 'Giá trị không hợp lệ'];
    }
    res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details,
      },
    });
    return;
  }

  if (error.name === 'CastError') {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid ID format' },
    });
    return;
  }

  if (error.name === 'MongoServerError' && (error as { code?: number }).code === 11000) {
    res.status(409).json({
      success: false,
      error: { code: 'DUPLICATE_KEY', message: 'Resource already exists' },
    });
    return;
  }

  // ─── Case 4: Unexpected errors ────────────────────────────────────────────
  // These are bugs — log full details but NEVER send to client in production
  logger.error('Unexpected error', {
    message: error.message,
    stack: error.stack,
    url: req.originalUrl,
    method: req.method,
    ip: req.ip,
  });

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      // Show details in development, hide in production
      message: env.NODE_ENV === 'production'
        ? 'An unexpected error occurred. Please try again later.'
        : error.message,
    },
  });
};

// ─── 404 Handler ─────────────────────────────────────────────────────────────
// Called when no route matches — must be registered before errorHandler
export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`,
    },
  });
};
