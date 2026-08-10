/**
 * backend/src/common/constants/roles.ts
 *
 * User roles for Role-Based Access Control (RBAC).
 *
 * WHY use `as const`?
 * - Without: Role = string → not type-safe
 * - With `as const`: Role = 'student' | 'instructor' | 'admin' | 'super_admin'
 * - TypeScript will catch typos: requireRole('admn') → compile error ✅
 */

export const ROLES = {
  STUDENT: 'student',
  INSTRUCTOR: 'instructor',
  ADMIN: 'admin',
  SUPER_ADMIN: 'super_admin',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

// Role hierarchy — higher index = more permissions
export const ROLE_HIERARCHY: Role[] = [
  ROLES.STUDENT,
  ROLES.INSTRUCTOR,
  ROLES.ADMIN,
  ROLES.SUPER_ADMIN,
];

/**
 * Check if a role has at least the required level of permissions
 * Example: hasAtLeastRole('admin', 'instructor') → true (admin > instructor)
 */
export const hasAtLeastRole = (userRole: Role, requiredRole: Role): boolean => {
  return ROLE_HIERARCHY.indexOf(userRole) >= ROLE_HIERARCHY.indexOf(requiredRole);
};
