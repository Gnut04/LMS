import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import https from 'https';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { sanitizeStorageFileKey } from './mediaToken';

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID?.replace(/"/g, '').trim() || '';
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID?.replace(/"/g, '').trim() || '';
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY?.replace(/"/g, '').trim() || '';
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME?.replace(/"/g, '').trim() || 'lms-assets';
const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN?.replace(/"/g, '').trim() || '';

// Configure S3 Client for Cloudflare R2 with explicit HTTPS Agent
export const s3Client = new S3Client({
  region: 'auto',
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
  requestHandler: new NodeHttpHandler({
    httpsAgent: new https.Agent({
      keepAlive: true,
      minVersion: 'TLSv1.2',
    }),
    connectionTimeout: 10000,
    requestTimeout: 60000,
  }),
});

/**
 * Upload a file directly to Cloudflare R2 (with automatic local disk fallback)
 */
export const uploadBufferToR2 = async (
  buffer: Buffer,
  fileName: string,
  contentType: string,
  folder = 'uploads'
) => {
  const timestamp = Date.now();
  const safeExt = path.extname(fileName || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  const randomId = crypto.randomUUID();
  const fileKey = `${folder}/${timestamp}-${randomId}${safeExt}`;

  try {
    // 1. Cố gắng tải lên Cloudflare R2
    if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
          Body: buffer,
          ContentType: contentType,
        })
      );
    } else {
      throw new Error('R2 credentials not configured');
    }
  } catch (err: any) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Cloud storage upload failed in production: ${err.message}`);
    }

    console.warn(`[Storage] Cloudflare R2 upload warning (${err.message}). Saving to local disk fallback...`);
    
    // 2. Fallback (chỉ cho phép ở Development/Test): Lưu vào ổ đĩa cục bộ uploads/
    const localDir = path.join(process.cwd(), 'uploads', folder);
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const localFilePath = path.join(process.cwd(), 'uploads', fileKey);
    await fs.promises.writeFile(localFilePath, buffer);
  }

  // Luôn trả về đường dẫn nội bộ /api/v1/media/... để không làm lộ R2 domain gốc
  const internalUrl = `/api/v1/media/${fileKey}`;

  return {
    fileKey,
    url: internalUrl,
    fileName,
    contentType,
    fileSize: buffer.length,
  };
};

/**
 * Get object stream from Cloudflare R2 or local disk (with full HTTP Range 206 & 416 support)
 */
export const getObjectFromR2 = async (rawFileKey: string, rangeHeader?: string) => {
  const fileKey = sanitizeStorageFileKey(rawFileKey);
  if (!fileKey) {
    const err: any = new Error('Invalid file key');
    err.statusCode = 400;
    throw err;
  }

  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  const localFilePath = path.resolve(uploadsRoot, fileKey);

  // Chống Path Traversal tuyệt đối trên ổ đĩa cục bộ
  if (!localFilePath.startsWith(uploadsRoot + path.sep)) {
    const err: any = new Error('Forbidden path traversal');
    err.statusCode = 403;
    throw err;
  }

  // 1. Kiểm tra nếu có file trong thư mục uploads cục bộ
  if (fs.existsSync(localFilePath)) {
    const stats = fs.statSync(localFilePath);
    if (!stats.isFile()) {
      const err: any = new Error('Not a file');
      err.statusCode = 404;
      throw err;
    }
    const fileSize = stats.size;
    const contentType = getMimeType(fileKey);

    if (rangeHeader) {
      if (!rangeHeader.startsWith('bytes=')) {
        return {
          Body: null,
          ContentLength: 0,
          ContentType: contentType,
          ContentRange: `bytes */${fileSize}`,
          statusCode: 416,
          isLocal: true,
        };
      }

      const rangeSpec = rangeHeader.replace(/bytes=/, '').split(',')[0].trim();
      const parts = rangeSpec.split('-');
      let start: number;
      let end: number;

      if (parts[0] === '') {
        // Suffix byte-range-spec: bytes=-500 (500 bytes cuối)
        const suffixLength = parseInt(parts[1], 10);
        if (isNaN(suffixLength) || suffixLength <= 0) {
          return {
            Body: null,
            ContentLength: 0,
            ContentType: contentType,
            ContentRange: `bytes */${fileSize}`,
            statusCode: 416,
            isLocal: true,
          };
        }
        start = Math.max(0, fileSize - suffixLength);
        end = fileSize - 1;
      } else {
        start = parseInt(parts[0], 10);
        end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      }

      if (
        isNaN(start) ||
        isNaN(end) ||
        start < 0 ||
        end < 0 ||
        start >= fileSize ||
        start > end
      ) {
        return {
          Body: null,
          ContentLength: 0,
          ContentType: contentType,
          ContentRange: `bytes */${fileSize}`,
          statusCode: 416,
          isLocal: true,
        };
      }

      // Clamp end to fileSize - 1 per RFC 7233
      if (end >= fileSize) {
        end = fileSize - 1;
      }

      const chunksize = end - start + 1;
      const fileStream = fs.createReadStream(localFilePath, { start, end });

      return {
        Body: fileStream,
        ContentLength: chunksize,
        ContentType: contentType,
        ContentRange: `bytes ${start}-${end}/${fileSize}`,
        statusCode: 206,
        isLocal: true,
      };
    }

    const readStream = fs.createReadStream(localFilePath);
    return {
      Body: readStream,
      ContentLength: fileSize,
      ContentType: contentType,
      statusCode: 200,
      isLocal: true,
    };
  }

  // 2. Lấy từ Cloudflare R2
  const commandInput: any = {
    Bucket: R2_BUCKET_NAME,
    Key: fileKey,
  };
  if (rangeHeader) {
    commandInput.Range = rangeHeader;
  }
  const command = new GetObjectCommand(commandInput);

  try {
    const response = await s3Client.send(command);
    const detectedType = getMimeType(fileKey) !== 'application/octet-stream'
      ? getMimeType(fileKey)
      : (response.ContentType || 'application/octet-stream');
    return {
      Body: response.Body,
      ContentLength: response.ContentLength,
      ContentType: detectedType,
      ContentRange: response.ContentRange,
      statusCode: response.$metadata?.httpStatusCode || (rangeHeader ? 206 : 200),
      isLocal: false,
    };
  } catch (err: any) {
    if (err?.name === 'InvalidRange' || err?.$metadata?.httpStatusCode === 416) {
      return {
        Body: null,
        ContentLength: 0,
        ContentType: getMimeType(fileKey),
        ContentRange: 'bytes */*',
        statusCode: 416,
        isLocal: false,
      };
    }
    throw err;
  }
};

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.txt': 'text/plain',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.m3u8': 'application/vnd.apple.mpegurl',
    '.ts': 'video/mp2t',
    '.m4s': 'video/iso.segment',
    '.aac': 'audio/aac',
    '.vtt': 'text/vtt',
  };
  return map[ext] || 'application/octet-stream';
}

/**
 * Kiểm tra cấu hình Cloudflare R2 có đầy đủ hay không (đọc động từ env để hỗ trợ dev/test)
 */
export const isR2Configured = (): boolean => {
  const accountId = process.env.R2_ACCOUNT_ID?.replace(/"/g, '').trim() || R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.replace(/"/g, '').trim() || R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.replace(/"/g, '').trim() || R2_SECRET_ACCESS_KEY;
  return Boolean(accountId && accessKeyId && secretAccessKey);
};

/**
 * Generate a Pre-signed URL for direct frontend video upload to Cloudflare R2 (up to 2GB).
 * Falls back to { mode: 'local' } when R2 credentials are not configured in dev/test.
 */
export const generateVideoPresignedUploadUrl = async (params: {
  fileName: string;
  contentType: string;
  courseId?: string;
}): Promise<
  | {
      mode: 'r2';
      presignedUrl: string;
      fileKey: string;
      canonicalUrl: string;
      expiresIn: number;
    }
  | { mode: 'local' }
> => {
  if (!isR2Configured()) {
    return { mode: 'local' };
  }

  const timestamp = Date.now();
  const safeExt = path.extname(params.fileName || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.mp4';
  const randomId = crypto.randomUUID();
  const prefix = params.courseId ? `videos/${params.courseId}` : 'videos';
  const fileKey = `${prefix}/${timestamp}-${randomId}${safeExt}`;
  const expiresIn = 3600; // 60 phút cho file lớn (500MB - 2GB)

  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: fileKey,
    ContentType: params.contentType,
  });

  const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn });

  return {
    mode: 'r2',
    presignedUrl,
    fileKey,
    canonicalUrl: `/api/v1/media/${fileKey}`,
    expiresIn,
  };
};

/**
 * Generate a Pre-signed URL for direct frontend upload to Cloudflare R2
 */
export const generateUploadUrl = async (
  fileName: string,
  contentType: string,
  courseId: string
) => {
  const timestamp = Date.now();
  const sanitizedName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_');
  const fileKey = `courses/${courseId}/${timestamp}-${sanitizedName}`;

  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: fileKey,
    ContentType: contentType,
  });

  const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 900 });

  return { presignedUrl, fileKey };
};

/**
 * Extract storage fileKey from relative or absolute media URL
 * e.g. "/api/v1/media/videos/123-abc.mp4" -> "videos/123-abc.mp4"
 * e.g. "https://pub-domain.r2.dev/videos/123-abc.mp4" -> "videos/123-abc.mp4"
 */
export const extractFileKeyFromUrl = (url?: string): string | null => {
  if (!url || typeof url !== 'string') return null;

  // Cắt bỏ hoàn toàn query string (?token=...) và hash (#...) trước khi phân tích fileKey
  const cleanUrl = url.split('#')[0].split('?')[0].trim();
  if (!cleanUrl) return null;

  // Trường hợp endpoint streaming nội bộ: /api/v1/media/...
  const mediaPrefix = '/api/v1/media/';
  const mediaIndex = cleanUrl.indexOf(mediaPrefix);
  if (mediaIndex !== -1) {
    const key = cleanUrl.substring(mediaIndex + mediaPrefix.length).replace(/^\/+/, '').trim();
    return key || null;
  }

  // Trường hợp custom R2 domain
  if (R2_PUBLIC_DOMAIN && cleanUrl.startsWith(R2_PUBLIC_DOMAIN)) {
    const key = cleanUrl.replace(R2_PUBLIC_DOMAIN, '').replace(/^\/+/, '').trim();
    return key || null;
  }

  // Trường hợp URL trực tiếp R2 cloudflarestorage.com
  const r2Domain = `.r2.cloudflarestorage.com/${R2_BUCKET_NAME}/`;
  const r2Index = cleanUrl.indexOf(r2Domain);
  if (r2Index !== -1) {
    const key = cleanUrl.substring(r2Index + r2Domain.length).replace(/^\/+/, '').trim();
    return key || null;
  }

  // Nếu lưu dạng key thuần (e.g. videos/..., hls/..., courses/..., documents/..., thumbnails/..., avatars/...)
  if (
    cleanUrl.startsWith('videos/') ||
    cleanUrl.startsWith('hls/') ||
    cleanUrl.startsWith('uploads/') ||
    cleanUrl.startsWith('courses/') ||
    cleanUrl.startsWith('documents/') ||
    cleanUrl.startsWith('thumbnails/') ||
    cleanUrl.startsWith('avatars/') ||
    cleanUrl.startsWith('media/')
  ) {
    return cleanUrl;
  }

  return null;
};

/**
 * Chuẩn hóa URL media nội bộ (loại bỏ ?token=... tạm thời trước khi lưu vào Database)
 * Giữ nguyên link bên ngoài (YouTube, Vimeo, Unsplash...)
 */
export const normalizeInternalMediaUrl = (url?: string): string | undefined => {
  if (url === undefined || url === null) return url as undefined;
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return '';

  const extractedKey = extractFileKeyFromUrl(trimmed);
  if (!extractedKey) {
    return trimmed;
  }

  if (trimmed.includes('/api/v1/media/')) {
    return `/api/v1/media/${extractedKey}`;
  }
  return extractedKey;
};

/**
 * Delete a file from Cloudflare R2 and/or local disk storage
 */
export const deleteFileFromR2 = async (fileKeyOrUrl?: string) => {
  if (!fileKeyOrUrl) return;

  const fileKey = extractFileKeyFromUrl(fileKeyOrUrl);
  if (!fileKey) return; // Nếu là YouTube, Vimeo, hoặc link ngoài -> không làm gì

  try {
    // 1. Xóa trên Cloudflare R2
    if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
      await s3Client.send(
        new DeleteObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
        })
      );
      console.log(`[Storage] Deleted file from Cloudflare R2: ${fileKey}`);
    }
  } catch (err: any) {
    console.warn(`[Storage] Could not delete file from Cloudflare R2 (${err.message}): ${fileKey}`);
  }

  try {
    // 2. Xóa trên ổ đĩa cục bộ (nếu có tồn tại)
    const localFilePath = path.join(process.cwd(), 'uploads', fileKey);
    if (fs.existsSync(localFilePath)) {
      await fs.promises.unlink(localFilePath);
      console.log(`[Storage] Deleted local file: ${localFilePath}`);
    }
  } catch (err: any) {
    console.warn(`[Storage] Could not delete local file (${err.message}): ${fileKey}`);
  }
};

/**
 * Upload một file từ ổ đĩa tạm lên Cloudflare R2 theo đúng fileKey cố định (dùng cho HLS .m3u8 & .ts),
 * tự động fallback lưu vào uploads/<fileKey> ở môi trường dev/test khi R2 chưa cấu hình.
 */
export const uploadFileToR2ByKey = async (
  rawFileKey: string,
  localSourcePath: string,
  contentType: string
) => {
  const fileKey = sanitizeStorageFileKey(rawFileKey);
  if (!fileKey) {
    const err: any = new Error('Invalid storage fileKey');
    err.statusCode = 400;
    throw err;
  }

  try {
    if (isR2Configured()) {
      const stat = await fs.promises.stat(localSourcePath);
      const readStream = fs.createReadStream(localSourcePath);
      await s3Client.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: fileKey,
          Body: readStream,
          ContentLength: stat.size,
          ContentType: contentType,
        })
      );
    } else {
      throw new Error('R2 credentials not configured');
    }
  } catch (err: any) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Cloud storage upload by key failed in production: ${err.message}`);
    }

    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    const destPath = path.resolve(uploadsRoot, fileKey);
    if (!destPath.startsWith(uploadsRoot + path.sep)) {
      const pErr: any = new Error('Forbidden path traversal');
      pErr.statusCode = 403;
      throw pErr;
    }

    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
    await fs.promises.copyFile(localSourcePath, destPath);
  }

  return {
    fileKey,
    url: `/api/v1/media/${fileKey}`,
    contentType,
  };
};

/**
 * Xóa toàn bộ object thuộc một prefix (ví dụ hls/<lessonId>/) trên cả Cloudflare R2 và ổ đĩa cục bộ
 */
export const deletePrefixFromR2 = async (rawPrefix?: string) => {
  if (!rawPrefix || typeof rawPrefix !== 'string') return;

  const trimmed = rawPrefix.trim().replace(/\/+$/, '');
  const cleanPrefix = sanitizeStorageFileKey(trimmed);
  if (!cleanPrefix) return;

  const prefixWithSlash = `${cleanPrefix}/`;

  if (isR2Configured()) {
    try {
      let continuationToken: string | undefined;
      do {
        const listRes = await s3Client.send(
          new ListObjectsV2Command({
            Bucket: R2_BUCKET_NAME,
            Prefix: prefixWithSlash,
            ContinuationToken: continuationToken,
          })
        );

        const keys = (listRes.Contents || [])
          .map((item) => item.Key)
          .filter((k): k is string => Boolean(k));

        if (keys.length > 0) {
          await s3Client.send(
            new DeleteObjectsCommand({
              Bucket: R2_BUCKET_NAME,
              Delete: {
                Objects: keys.map((Key) => ({ Key })),
                Quiet: true,
              },
            })
          );
        }

        continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
      } while (continuationToken);
    } catch (err: any) {
      console.warn(`[Storage] Could not delete prefix from R2 (${err.message}): ${prefixWithSlash}`);
    }
  }

  try {
    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    const localDir = path.resolve(uploadsRoot, cleanPrefix);
    if (localDir.startsWith(uploadsRoot + path.sep) && fs.existsSync(localDir)) {
      await fs.promises.rm(localDir, { recursive: true, force: true });
    }
  } catch (err: any) {
    console.warn(`[Storage] Could not delete local prefix (${err.message}): ${prefixWithSlash}`);
  }
};

