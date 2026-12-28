/**
 * backend/src/utils/mediaToken.ts
 *
 * Cơ chế tạo và xác thực Signed Media Token (thời hạn 15 phút)
 * để bảo vệ tài nguyên video bài giảng (MP4, WebM, HLS .m3u8 / .ts / .m4s).
 */

import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env';

export function getMediaSecret(): string {
  const configured = env.MEDIA_STREAM_SECRET || process.env.MEDIA_STREAM_SECRET;
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MEDIA_STREAM_SECRET is required and must be at least 32 characters in production');
  }
  // Dev/Test ephemeral derivation (never hardcoded fallback string, never used in production)
  return crypto.createHash('sha256').update(`dev_media:${env.JWT_ACCESS_SECRET}`).digest('hex');
}

const MEDIA_SECRET = getMediaSecret();

export const MEDIA_TOKEN_TTL_SECONDS = 15 * 60; // 15 phút

export interface MediaTokenPayload {
  uid: string;               // userId (hoặc 'guest_preview' cho bài học preview công khai)
  lid: string;               // lessonId
  cid: string;               // courseId
  fk: string;                // fileKey gốc của bài học
  hd?: string;               // Thư mục HLS hợp lệ (chỉ có khi fk là .m3u8)
  sid?: string;              // sessionId (_id của bản ghi RefreshToken) để thu hồi quyền 0 giây
  cb?: boolean;              // cookieBound: ràng buộc với HttpOnly cookie / Bearer phiên hiện tại
  pur: 'video_stream';       // Mục đích sử dụng cố định
  exp: number;               // Thời điểm hết hạn (Unix timestamp giây)
}

/**
 * Làm sạch và kiểm tra chống Path Traversal cho fileKey
 * Trả về null nếu phát hiện ký tự nguy hiểm hoặc đường dẫn ngoài phạm vi
 */
export function sanitizeStorageFileKey(rawKey?: string): string | null {
  if (!rawKey || typeof rawKey !== 'string') return null;

  let decoded = rawKey.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return null;
  }

  // Chặn null byte, backslash, đường dẫn tuyệt đối hoặc traversal '..'
  if (
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.startsWith('/') ||
    decoded.includes('..')
  ) {
    return null;
  }

  const normalized = path.posix.normalize(decoded).replace(/^\/+/, '');
  if (
    !normalized ||
    normalized === '.' ||
    normalized.startsWith('..') ||
    normalized.includes('/../')
  ) {
    return null;
  }

  return normalized;
}

/**
 * Kiểm tra một fileKey có phải là file video/HLS cần bảo vệ nghiêm ngặt hay không
 */
export function isProtectedVideoResource(fileKey: string): boolean {
  const lower = fileKey.toLowerCase();
  const videoExtensions = ['.mp4', '.webm', '.mkv', '.mov', '.m3u8', '.ts', '.m4s'];
  if (videoExtensions.some((ext) => lower.endsWith(ext))) {
    return true;
  }
  if (lower.startsWith('documents/')) {
    return true;
  }
  if (lower.startsWith('videos/') || lower.startsWith('courses/') || lower.startsWith('hls/')) {
    // Trong thư mục courses/, chỉ ảnh raster an toàn (.jpg, .png, .webp, .gif) hiển thị công khai;
    // tuyệt đối KHÔNG xếp .svg vào nhóm công khai (chống Same-Origin Stored XSS)
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    if (imageExtensions.some((ext) => lower.endsWith(ext))) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Ký tạo Signed Token có thời hạn (mặc định 15 phút)
 */
export function signMediaToken(params: {
  userId: string;
  lessonId: string;
  courseId: string;
  fileKey: string;
  sessionId?: string;
  cookieBound?: boolean;
  ttlSeconds?: number;
}): { token: string; expiresAt: number } {
  const cleanKey = sanitizeStorageFileKey(params.fileKey);
  if (!cleanKey) {
    throw new Error('Invalid media fileKey');
  }

  const ttl = params.ttlSeconds ?? MEDIA_TOKEN_TTL_SECONDS;
  const exp = Math.floor(Date.now() / 1000) + ttl;

  // Nếu là HLS playlist (.m3u8), cho phép phạm vi thư mục con chứa segments của chính bài học đó
  let hlsDir: string | undefined;
  if (cleanKey.toLowerCase().endsWith('.m3u8')) {
    const dir = path.posix.dirname(cleanKey);
    hlsDir = dir === '.' ? '' : `${dir}/`;
  }

  const payload: MediaTokenPayload = {
    uid: params.userId,
    lid: params.lessonId,
    cid: params.courseId,
    fk: cleanKey,
    ...(hlsDir !== undefined ? { hd: hlsDir } : {}),
    ...(params.sessionId ? { sid: params.sessionId } : {}),
    ...(params.cookieBound ? { cb: true } : {}),
    pur: 'video_stream',
    exp,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signatureB64 = crypto
    .createHmac('sha256', MEDIA_SECRET)
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `${payloadB64}.${signatureB64}`,
    expiresAt: exp * 1000,
  };
}

/**
 * Xác thực Signed Token và đối chiếu với fileKey đang được yêu cầu
 */
export function verifyMediaToken(
  token: string,
  requestedFileKey: string
): { valid: boolean; reason?: string; payload?: MediaTokenPayload } {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Missing media token' };
  }

  const cleanRequestedKey = sanitizeStorageFileKey(requestedFileKey);
  if (!cleanRequestedKey) {
    return { valid: false, reason: 'Invalid file path' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed media token' };
  }

  const [payloadB64, providedSigB64] = parts;
  if (!payloadB64 || !providedSigB64) {
    return { valid: false, reason: 'Malformed media token parts' };
  }

  const expectedSigB64 = crypto
    .createHmac('sha256', MEDIA_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'Invalid media token signature' };
  }

  let payload: MediaTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'Invalid media token payload' };
  }

  if (payload.pur !== 'video_stream' || !payload.uid || !payload.fk || !payload.exp) {
    return { valid: false, reason: 'Invalid token purpose or claims' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp < nowSec) {
    return { valid: false, reason: 'Media token has expired' };
  }

  // Kiểm tra khớp fileKey hoặc phạm vi HLS segment
  if (cleanRequestedKey === payload.fk) {
    return { valid: true, payload };
  }

  // Nếu bài học là HLS (.m3u8), cho phép truy cập các sub-playlist và segment (.ts, .m4s, init.mp4) trong cùng thư mục HLS
  if (payload.hd !== undefined) {
    const allowedHlsExts = ['.m3u8', '.ts', '.m4s', '.mp4', '.aac', '.vtt'];
    const lowerReq = cleanRequestedKey.toLowerCase();
    const hasAllowedExt = allowedHlsExts.some((ext) => lowerReq.endsWith(ext));
    const isInsideHlsDir =
      payload.hd === ''
        ? !cleanRequestedKey.includes('/')
        : cleanRequestedKey.startsWith(payload.hd);

    if (hasAllowedExt && isInsideHlsDir) {
      return { valid: true, payload };
    }
  }

  return { valid: false, reason: 'File key mismatch with signed token' };
}

/**
 * Xác thực Signed Token cho yêu cầu lấy khóa giải mã HLS AES-128 của một bài học cụ thể
 */
export function verifyMediaTokenForLesson(
  token: string,
  lessonId: string
): { valid: boolean; reason?: string; payload?: MediaTokenPayload } {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Missing media token' };
  }
  if (!lessonId || typeof lessonId !== 'string') {
    return { valid: false, reason: 'Invalid lessonId' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed media token' };
  }

  const [payloadB64, providedSigB64] = parts;
  if (!payloadB64 || !providedSigB64) {
    return { valid: false, reason: 'Malformed media token parts' };
  }

  const expectedSigB64 = crypto
    .createHmac('sha256', MEDIA_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'Invalid media token signature' };
  }

  let payload: MediaTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'Invalid media token payload' };
  }

  if (
    payload.pur !== 'video_stream' ||
    !payload.uid ||
    !payload.lid ||
    !payload.fk ||
    !payload.exp
  ) {
    return { valid: false, reason: 'Invalid token purpose or claims' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp < nowSec) {
    return { valid: false, reason: 'Media token has expired' };
  }

  if (payload.lid !== lessonId) {
    return { valid: false, reason: 'Lesson mismatch with signed token' };
  }

  return { valid: true, payload };
}

/**
 * Rewrite nội dung file HLS playlist (.m3u8) để tự động đính kèm Signed Token vào từng URI
 * (Bao gồm master playlist, media playlist, segment .ts/.m4s, EXT-X-MAP init segment)
 */
export function rewriteHlsManifestWithToken(
  manifestContent: string,
  playlistFileKey: string,
  token: string
): string {
  const baseDir = path.posix.dirname(playlistFileKey);
  const resolveRelativeKey = (uri: string): string | null => {
    const trimmed = uri.trim();
    if (!trimmed || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return null;
    }
    // Bỏ query string cũ nếu có
    const cleanUri = trimmed.split('?')[0];
    const joined = baseDir === '.' ? cleanUri : path.posix.join(baseDir, cleanUri);
    return sanitizeStorageFileKey(joined);
  };

  const lines = manifestContent.split(/\r?\n/);
  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    // Xử lý các thẻ HLS có chứa URI="..." (ví dụ: #EXT-X-MAP:URI="init.mp4", #EXT-X-KEY:METHOD=AES-128,URI="/api/v1/media/hls-key/...")
    if (trimmed.startsWith('#')) {
      if (trimmed.includes('URI="')) {
        return line.replace(/URI="([^"]+)"/g, (match, uriVal) => {
          const cleanUri = String(uriVal || '').trim().split('?')[0];
          if (cleanUri.startsWith('/api/v1/media/hls-key/')) {
            return `URI="${cleanUri}?token=${encodeURIComponent(token)}"`;
          }
          const resolvedKey = resolveRelativeKey(uriVal);
          if (!resolvedKey) return match;
          return `URI="/api/v1/media/${resolvedKey}?token=${encodeURIComponent(token)}"`;
        });
      }
      return line;
    }

    // Dòng URI của segment (.ts, .m4s) hoặc sub-playlist (.m3u8)
    const resolvedKey = resolveRelativeKey(trimmed);
    if (!resolvedKey) return line;

    return `/api/v1/media/${resolvedKey}?token=${encodeURIComponent(token)}`;
  });

  return rewrittenLines.join('\n');
}
