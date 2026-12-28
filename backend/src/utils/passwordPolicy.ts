/**
 * backend/src/utils/passwordPolicy.ts
 *
 * Chính sách mật khẩu thống nhất toàn hệ thống:
 * - Tối thiểu 6 ký tự
 * - Bắt buộc chứa cả chữ cái (A-Z / a-z) và chữ số (0-9)
 */

export const PASSWORD_POLICY_MESSAGE =
  'Mật khẩu phải có ít nhất 6 ký tự và bao gồm cả chữ cái lẫn chữ số';

export function isValidPasswordPolicy(password: unknown): password is string {
  if (typeof password !== 'string') return false;
  return password.length >= 6 && /[A-Za-z]/.test(password) && /\d/.test(password);
}
