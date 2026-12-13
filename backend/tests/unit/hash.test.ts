/**
 * backend/tests/unit/hash.test.ts
 * Unit tests for password hashing and random token utilities
 */
import { hashPassword, comparePassword, generateRandomToken } from '../../src/utils/hash';

describe('Unit: Hash Utilities', () => {
  it('should hash password and verify matching plaintext password', async () => {
    const plain = 'StrongPass@2026!';
    const hashed = await hashPassword(plain);

    expect(hashed).not.toBe(plain);
    expect(hashed.startsWith('$2')).toBe(true);
    await expect(comparePassword(plain, hashed)).resolves.toBe(true);
  });

  it('should return false when comparing wrong password', async () => {
    const hashed = await hashPassword('CorrectPass123!');
    await expect(comparePassword('WrongPass123!', hashed)).resolves.toBe(false);
  });

  it('should generate cryptographically random hex tokens of requested byte length', () => {
    const token32 = generateRandomToken(32);
    const token16 = generateRandomToken(16);

    expect(token32).toHaveLength(64);
    expect(token16).toHaveLength(32);
    expect(token32).not.toBe(generateRandomToken(32));
  });
});
