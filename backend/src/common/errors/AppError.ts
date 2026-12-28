/**
 * backend/src/common/errors/AppError.ts
 *
 * WHY a custom error class?
 * - Allows us to distinguish between "expected" errors (user not found, validation fail)
 *   and "unexpected" errors (database crash, null pointer)
 * - The global error handler can check instanceof AppError to decide:
 *   - AppError → safe to show to client (structured response)
 *   - Other Error → hide details in production (stack trace is dangerous)
 *
 * isOperational = true means: "This error is expected, not a bug"
 */

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    this.details = details;

    // Restore prototype chain (needed when extending built-ins in TypeScript)
    Object.setPrototypeOf(this, AppError.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

// ─── Predefined Error Factories ───────────────────────────────────────────────
// These make it easy to throw common errors consistently across the codebase

export const Errors = {
  // 400 Bad Request
  badRequest: (message: string, details?: Record<string, string[]>) =>
    new AppError(message, 400, 'BAD_REQUEST', details),

  // 401 Unauthorized (not authenticated)
  unauthorized: (message = 'Authentication required') =>
    new AppError(message, 401, 'UNAUTHORIZED'),

  // 403 Forbidden (authenticated but not allowed)
  forbidden: (message = 'You do not have permission to perform this action') =>
    new AppError(message, 403, 'FORBIDDEN'),

  // 403 Account Banned
  accountBanned: (message = 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.') =>
    new AppError(message, 403, 'ACCOUNT_BANNED'),

  // 404 Not Found
  notFound: (resource: string) =>
    new AppError(`${resource} not found`, 404, `${resource.toUpperCase().replace(' ', '_')}_NOT_FOUND`),

  // 409 Conflict
  conflict: (message: string) =>
    new AppError(message, 409, 'CONFLICT'),

  // 422 Validation Error
  validation: (message: string, details?: Record<string, string[]>) =>
    new AppError(message, 422, 'VALIDATION_ERROR', details),

  // 429 Too Many Requests
  tooManyRequests: (message = 'Too many requests, please try again later') =>
    new AppError(message, 429, 'TOO_MANY_REQUESTS'),
} as const;
