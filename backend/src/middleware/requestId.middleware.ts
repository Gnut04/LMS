/**
 * backend/src/middleware/requestId.middleware.ts
 *
 * Assigns a validated X-Request-Id to every request, echoes it in response headers,
 * and binds it to AsyncLocalStorage so all Winston logs correlate automatically.
 */
import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { requestContext } from '../utils/requestContext';

const VALID_REQUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const rawId = typeof incoming === 'string' ? incoming.trim() : '';
  const requestId = VALID_REQUEST_ID_REGEX.test(rawId) ? rawId : crypto.randomUUID();

  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  requestContext.run({ requestId }, () => {
    next();
  });
}
