import { Request, Response, NextFunction } from 'express';

/**
 * Role Based Access Control Middleware
 * Requires `protect` middleware to be called first so `req.user` exists.
 */
export const authorize = (...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authorized, no user context found' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: `User role '${req.user.role}' is not authorized to access this route` });
      return;
    }

    next();
  };
};
