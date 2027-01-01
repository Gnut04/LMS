import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtPayload } from '../utils/jwt';
import { User } from '../modules/users/user.model';
import { RefreshToken } from '../modules/auth/refreshToken.model';

// Extend Express Request interface to include user
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

/**
 * Kiểm tra phiên đăng nhập (sessionId) trong DB còn hợp lệ và chưa bị thu hồi hay không
 */
async function isSessionActive(userId: string, sessionId?: string): Promise<boolean> {
  if (!sessionId || !/^[0-9a-fA-F]{24}$/.test(sessionId)) {
    return false;
  }
  const activeSession = await RefreshToken.exists({
    _id: sessionId,
    userId,
    isRevoked: false,
    expiresAt: { $gt: new Date() },
  });
  return Boolean(activeSession);
}

/**
 * Middleware to protect routes. 
 * Expects header: Authorization: Bearer <token>
 */
export const protect = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    res.status(401).json({ error: 'Not authorized to access this route, no token provided' });
    return;
  }

  try {
    const decoded = verifyAccessToken(token);

    // 1. Kiểm tra trạng thái tài khoản trong DB (chặn banned, inactive, pending_verification và soft-deleted)
    const user = await User.findById(decoded.userId).select('status role deletedAt');
    if (!user) {
      res.status(401).json({
        error: 'Tài khoản không tồn tại hoặc không hợp lệ.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    if (user.status === 'banned') {
      res.status(403).json({
        error: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.',
        code: 'ACCOUNT_BANNED',
      });
      return;
    }
    if (user.deletedAt !== null && user.deletedAt !== undefined || user.status !== 'active') {
      res.status(403).json({
        error: 'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
        code: 'ACCOUNT_INACTIVE',
      });
      return;
    }

    // 2. Kiểm tra phiên đăng nhập (sessionId) trong DB
    const sessionValid = await isSessionActive(decoded.userId, decoded.sessionId);
    if (!sessionValid) {
      res.status(401).json({
        error: 'Phiên đăng nhập đã hết hiệu lực hoặc tài khoản đã đăng nhập trên thiết bị khác (tối đa 3 phiên).',
        code: 'SESSION_REVOKED',
      });
      return;
    }

    req.user = {
      userId: decoded.userId,
      role: user.role || decoded.role,
      sessionId: decoded.sessionId,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Not authorized to access this route, token invalid or expired' });
    return;
  }
};

/**
 * Middleware: protectOptional
 * Same as protect, but does not throw an error if the user is not logged in.
 * Useful for routes that have public access but behave differently if logged in.
 */
export const protectOptional = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return next();
  }

  try {
    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.userId).select('status role deletedAt');
    if (user && user.status === 'active' && (user.deletedAt === null || user.deletedAt === undefined)) {
      const sessionValid = await isSessionActive(decoded.userId, decoded.sessionId);
      if (sessionValid) {
        req.user = {
          userId: decoded.userId,
          role: user.role || decoded.role,
          sessionId: decoded.sessionId,
        };
      }
    }
    next();
  } catch {
    // If token invalid, proceed without req.user
    next();
  }
};
