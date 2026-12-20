/**
 * frontend/src/utils/duration.ts
 * Định dạng thời lượng video / khóa học (đơn vị: giây) thành chuỗi dễ đọc (Xh Ym hoặc mm:ss)
 */

export function formatCourseDuration(totalSeconds?: number | null): string {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (secs === 0) return '0m';

  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const remainingSeconds = secs % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds > 0 ? `${remainingSeconds}s` : ''}`.trim();
  }
  return `0:${String(remainingSeconds).padStart(2, '0')}`;
}

export function formatLessonDuration(seconds?: number | null): string {
  const secs = Math.max(0, Math.round(Number(seconds) || 0));
  if (secs === 0) return '';
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${minutes}:${String(rem).padStart(2, '0')}`;
}
