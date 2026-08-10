import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtPayload } from '../utils/jwt';
import { User } from '../modules/users/user.model';

// Extend Express Request interface to include user
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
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
    
    // Kiểm tra trạng thái tài khoản trong DB (ngăn chặn tài khoản bị khóa)
    const user = await User.findById(decoded.userId).select('status');
    if (!user || user.status === 'banned') {
      res.status(403).json({ error: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.' });
      return;
    }

    req.user = decoded;
    next();
  } catch (err) {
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
    const user = await User.findById(decoded.userId).select('status');
    if (user && user.status !== 'banned') {
      req.user = decoded;
    }
    next();
  } catch (err) {
    // If token invalid, proceed without req.user
    next();
  }
};
