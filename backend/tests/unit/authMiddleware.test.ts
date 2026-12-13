/**
 * backend/tests/unit/authMiddleware.test.ts
 * Unit tests for protect and protectOptional middlewares (session validation, banned check, missing/invalid token)
 */
import { Request, Response, NextFunction } from 'express';
import { protect, protectOptional } from '../../src/middleware/auth.middleware';
import { generateAccessToken } from '../../src/utils/jwt';
import { User } from '../../src/modules/users/user.model';
import { RefreshToken } from '../../src/modules/auth/refreshToken.model';

function createMockRes() {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Unit: Auth Middleware (protect & protectOptional)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('protect should return 401 when Authorization header is missing', async () => {
    const req = { headers: {} } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('protect should return 403 when user is banned', async () => {
    const token = generateAccessToken({
      userId: '65f1a2b3c4d5e6f7a8b9c0d1',
      role: 'student',
      sessionId: '65f1a2b3c4d5e6f7a8b9c0d9',
    });

    jest.spyOn(User, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: '65f1a2b3c4d5e6f7a8b9c0d1', status: 'banned', role: 'student' }),
    } as any);

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('protect should return 401 SESSION_REVOKED when sessionId is missing or revoked in DB', async () => {
    const token = generateAccessToken({
      userId: '65f1a2b3c4d5e6f7a8b9c0d1',
      role: 'student',
      sessionId: '65f1a2b3c4d5e6f7a8b9c0d9',
    });

    jest.spyOn(User, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: '65f1a2b3c4d5e6f7a8b9c0d1', status: 'active', role: 'student' }),
    } as any);
    jest.spyOn(RefreshToken, 'exists').mockResolvedValue(null as any);

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'SESSION_REVOKED' })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('protect should attach req.user and call next() when token and session are active', async () => {
    const userId = '65f1a2b3c4d5e6f7a8b9c0d1';
    const sessionId = '65f1a2b3c4d5e6f7a8b9c0d9';
    const token = generateAccessToken({ userId, role: 'student', sessionId });

    jest.spyOn(User, 'findById').mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: userId, status: 'active', role: 'student' }),
    } as any);
    jest.spyOn(RefreshToken, 'exists').mockResolvedValue({ _id: sessionId } as any);

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await protect(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toEqual({ userId, role: 'student', sessionId });
  });

  it('protectOptional should allow guest request without token to proceed', async () => {
    const req = { headers: {} } as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await protectOptional(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toBeUndefined();
  });
});
