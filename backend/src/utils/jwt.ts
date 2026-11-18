import jwt from 'jsonwebtoken';

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'fallback_access_secret_123';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'fallback_refresh_secret_456';
const JWT_ACCESS_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || '15m';

export interface JwtPayload {
  userId: string;
  role: string;
  sessionId?: string;
}

/**
 * Generates an Access Token
 */
export const generateAccessToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, JWT_ACCESS_SECRET, {
    expiresIn: JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
};

/**
 * Generates a random Refresh Token (Can use crypto or JWT, using JWT with long life here for simplicity)
 * Optionally, you can just use `crypto.randomBytes(40).toString('hex')` for opaque tokens.
 * Here we use an opaque random string as recommended for refresh tokens to store in DB as hash.
 */
import crypto from 'crypto';
export const generateRefreshToken = (): string => {
  return crypto.randomBytes(40).toString('hex');
};

/**
 * Verifies an Access Token
 */
export const verifyAccessToken = (token: string): JwtPayload => {
  return jwt.verify(token, JWT_ACCESS_SECRET) as JwtPayload;
};
