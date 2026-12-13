/**
 * backend/tests/unit/rbacMiddleware.test.ts
 * Unit tests for RBAC authorize middleware
 */
import { Request, Response, NextFunction } from 'express';
import { authorize } from '../../src/middleware/rbac.middleware';

function createMockRes() {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Unit: RBAC Middleware (authorize)', () => {
  it('should reject request with 401 when req.user is missing', () => {
    const req = {} as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    authorize('admin')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('should reject request with 403 when user role is not authorized', () => {
    const req = { user: { userId: 'u1', role: 'student' } } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    authorize('instructor', 'admin')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('should call next() when user role matches allowed roles', () => {
    const req = { user: { userId: 'u2', role: 'instructor' } } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    authorize('instructor', 'admin')(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});
