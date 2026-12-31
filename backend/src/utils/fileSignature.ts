/**
 * backend/src/utils/fileSignature.ts
 *
 * Magic-byte file signature validation & per-category upload size limits.
 * Prevents MIME spoofing, executable/HTML/SVG XSS uploads, and oversized payloads.
 */
import path from 'path';

const FORBIDDEN_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.cjs',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.php',
  '.py',
  '.rb',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.pdf',
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
  '.mkv',
  '.mp3',
  '.m3u8',
  '.ts',
  '.m4s',
  '.zip',
  '.docx',
  '.xlsx',
  '.pptx',
  '.txt',
]);

export function getMaxFileSizeForFolder(folder: string): number {
  const lower = folder.toLowerCase();
  if (lower.includes('avatar') || lower.includes('thumbnail')) {
    return 5 * 1024 * 1024; // 5MB
  }
  if (lower.includes('image')) {
    return 10 * 1024 * 1024; // 10MB
  }
  if (lower.includes('doc') || lower.includes('document')) {
    return 20 * 1024 * 1024; // 20MB
  }
  return 100 * 1024 * 1024; // 100MB for video/media
}

function matchesSignature(buffer: Buffer, ext: string): boolean {
  if (buffer.length === 0) return false;

  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case '.png':
      return (
        buffer.length >= 4 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case '.gif':
      return buffer.subarray(0, 4).toString('ascii') === 'GIF8';
    case '.webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case '.pdf':
      return buffer.subarray(0, 4).toString('ascii') === '%PDF';
    case '.mp4':
    case '.mov':
    case '.m4v':
    case '.m4s':
      return (
        buffer.length >= 8 &&
        (buffer.subarray(4, 8).toString('ascii') === 'ftyp' ||
          buffer.subarray(4, 8).toString('ascii') === 'styp' ||
          buffer.subarray(4, 8).toString('ascii') === 'moof')
      );
    case '.webm':
    case '.mkv':
      return (
        buffer.length >= 4 &&
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3
      );
    case '.mp3':
      return (
        buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
      );
    case '.zip':
    case '.docx':
    case '.xlsx':
    case '.pptx':
      return (
        buffer.length >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        buffer[2] === 0x03 &&
        buffer[3] === 0x04
      );
    case '.m3u8':
      return buffer.subarray(0, 7).toString('utf8').startsWith('#EXTM3U');
    case '.ts':
      return buffer[0] === 0x47;
    case '.txt':
      return !buffer.subarray(0, 256).includes(0x00);
    default:
      return false;
  }
}

export function validateUploadedFile(params: {
  buffer: Buffer;
  fileSize?: number;
  originalname: string;
  mimetype: string;
  folder: string;
}): { ok: true; ext: string } | { ok: false; status: number; error: string } {
  const ext = path.extname(params.originalname || '').toLowerCase();

  if (!ext || FORBIDDEN_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 400,
      error: `Định dạng tệp "${ext || 'unknown'}" không được phép tải lên.`,
    };
  }

  if (params.mimetype === 'image/svg+xml' || params.mimetype === 'text/html') {
    return {
      ok: false,
      status: 400,
      error: 'Định dạng MIME không được phép vì lý do bảo mật.',
    };
  }

  const maxBytes = getMaxFileSizeForFolder(params.folder);
  const effectiveSize = params.fileSize ?? params.buffer.length;
  if (effectiveSize > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Dung lượng tệp vượt quá giới hạn cho phép (${Math.round(maxBytes / (1024 * 1024))}MB).`,
    };
  }

  if (!matchesSignature(params.buffer, ext)) {
    return {
      ok: false,
      status: 400,
      error: 'Nội dung tệp không khớp với định dạng khai báo (nghi ngờ giả mạo MIME/extension).',
    };
  }

  return { ok: true, ext };
}
