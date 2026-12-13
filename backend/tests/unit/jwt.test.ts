/**
 * backend/tests/unit/jwt.test.ts
 * Unit tests for JWT Access/Refresh token generation and verification (including sessionId)
 */
import jwt from 'jsonwebtoken';
import { generateAccessToken, generateRefreshToken, verifyAccessToken } from '../../src/utils/jwt';

describe('Unit: JWT Utilities', () => {
  it('should generate and verify Access Token containing userId, role, and sessionId', () => {
    const payload = {
      userId: '65f1a2b3c4d5e6f7a8b9c0d1',
      role: 'student',
      sessionId: '65f1a2b3c4d5e6f7a8b9c0d9',
    };

    const token = generateAccessToken(payload);
    expect(typeof token).toBe('string');
    expect(token.split('.')).toHaveLength(3);

    const decoded = verifyAccessToken(token);
    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.role).toBe(payload.role);
    expect(decoded.sessionId).toBe(payload.sessionId);
  });

  it('should reject an access token signed with a wrong secret', () => {
    const forgedToken = jwt.sign(
      { userId: '65f1a2b3c4d5e6f7a8b9c0d1', role: 'admin', sessionId: '65f1a2b3c4d5e6f7a8b9c0d9' },
      'wrong_secret_key_xyz',
      { expiresIn: '15m' }
    );

    expect(() => verifyAccessToken(forgedToken)).toThrow();
  });

  it('should reject an expired access token', () => {
    const secret = process.env.JWT_ACCESS_SECRET || 'fallback_access_secret_123';
    const expiredToken = jwt.sign(
      { userId: '65f1a2b3c4d5e6f7a8b9c0d1', role: 'student', sessionId: '65f1a2b3c4d5e6f7a8b9c0d9' },
      secret,
      { expiresIn: -10 }
    );

    expect(() => verifyAccessToken(expiredToken)).toThrow();
  });

  it('should generate unique 80-char hex refresh tokens', () => {
    const rt1 = generateRefreshToken();
    const rt2 = generateRefreshToken();

    expect(rt1).toMatch(/^[a-f0-9]{80}$/);
    expect(rt2).toMatch(/^[a-f0-9]{80}$/);
    expect(rt1).not.toBe(rt2);
  });
});
