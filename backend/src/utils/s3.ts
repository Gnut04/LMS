import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import https from 'https';
import fs from 'fs';
import path from 'path';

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
  const sanitizedName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_');
  const fileKey = `${folder}/${timestamp}-${sanitizedName}`;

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
      throw new Error('R2 credentials not configured, falling back to local');
    }
  } catch (err: any) {
    console.warn(`[Storage] Cloudflare R2 upload warning (${err.message}). Saving to local disk fallback...`);
    
    // 2. Fallback: Lưu vào ổ đĩa cục bộ uploads/
    const localDir = path.join(process.cwd(), 'uploads', folder);
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const localFilePath = path.join(process.cwd(), 'uploads', fileKey);
    await fs.promises.writeFile(localFilePath, buffer);
  }

  // URL truy cập công khai
  const publicUrl = R2_PUBLIC_DOMAIN
    ? `${R2_PUBLIC_DOMAIN.replace(/\/$/, '')}/${fileKey}`
    : `/api/v1/media/${fileKey}`;

  return {
    fileKey,
    url: publicUrl,
    fileName,
    contentType,
    fileSize: buffer.length,
  };
};

/**
 * Get object stream from Cloudflare R2 or local disk (with full HTTP Range 206 seeking support)
 */
export const getObjectFromR2 = async (fileKey: string, rangeHeader?: string) => {
  // 1. Kiểm tra nếu có file trong thư mục uploads cục bộ
  const localFilePath = path.join(process.cwd(), 'uploads', fileKey);
  if (fs.existsSync(localFilePath)) {
    const stats = fs.statSync(localFilePath);
    const fileSize = stats.size;
    const contentType = getMimeType(fileKey);

    if (rangeHeader) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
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

  const response = await s3Client.send(command);
  const detectedType = response.ContentType || getMimeType(fileKey);
  return {
    Body: response.Body,
    ContentLength: response.ContentLength,
    ContentType: detectedType,
    ContentRange: response.ContentRange,
    statusCode: response.$metadata?.httpStatusCode || (rangeHeader ? 206 : 200),
    isLocal: false,
  };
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
  };
  return map[ext] || 'application/octet-stream';
}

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

  // Trường hợp endpoint streaming nội bộ: /api/v1/media/...
  const mediaPrefix = '/api/v1/media/';
  const mediaIndex = url.indexOf(mediaPrefix);
  if (mediaIndex !== -1) {
    return url.substring(mediaIndex + mediaPrefix.length).trim();
  }

  // Trường hợp custom R2 domain
  if (R2_PUBLIC_DOMAIN && url.startsWith(R2_PUBLIC_DOMAIN)) {
    return url.replace(R2_PUBLIC_DOMAIN, '').replace(/^\/+/, '').trim();
  }

  // Trường hợp URL trực tiếp R2 cloudflarestorage.com
  const r2Domain = `.r2.cloudflarestorage.com/${R2_BUCKET_NAME}/`;
  const r2Index = url.indexOf(r2Domain);
  if (r2Index !== -1) {
    return url.substring(r2Index + r2Domain.length).trim();
  }

  // Nếu lưu dạng key thuần (e.g. videos/... hoặc uploads/...)
  if (url.startsWith('videos/') || url.startsWith('uploads/') || url.startsWith('courses/') || url.startsWith('documents/')) {
    return url;
  }

  return null;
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

