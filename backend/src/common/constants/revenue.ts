/**
 * backend/src/common/constants/revenue.ts
 *
 * Hằng số & công thức chia sẻ doanh thu tập trung toàn hệ thống:
 * - Giảng viên thực nhận: 95%
 * - Phí hạ tầng / nền tảng: 5%
 */

export const PLATFORM_FEE_RATE = 0.05;
export const INSTRUCTOR_SHARE_RATE = 0.95;

export function calculateRevenueSplit(grossAmount: number): {
  grossAmount: number;
  platformFee: number;
  instructorEarned: number;
} {
  const safeGross =
    Number.isFinite(grossAmount) && grossAmount > 0 ? Math.round(grossAmount) : 0;
  const platformFee = Math.round(safeGross * PLATFORM_FEE_RATE);
  const instructorEarned = Math.max(0, safeGross - platformFee);
  return { grossAmount: safeGross, platformFee, instructorEarned };
}
