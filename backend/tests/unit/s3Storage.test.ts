/**
 * backend/tests/unit/s3Storage.test.ts
 * Unit tests for Cloudflare R2 S3 client paths, fallback upload, generateUploadUrl,
 * extractFileKeyFromUrl, and deleteFileFromR2 (mocking only AWS SDK external calls)
 */
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';

const mockGetSignedUrl = jest.fn();
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: any[]) => mockGetSignedUrl(...args),
}));

// Đảm bảo unit test chạy độc lập trên CI không có file .env (s3.ts đọc env ở top-level khi import)
process.env.R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID || 'ci-mock-r2-account-id';
process.env.R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || 'ci-mock-r2-access-key';
process.env.R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || 'ci-mock-r2-secret-key';
process.env.R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || 'lms-assets';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  s3Client,
  uploadBufferToR2,
  getObjectFromR2,
  generateUploadUrl,
  extractFileKeyFromUrl,
  deleteFileFromR2,
} = require('../../src/utils/s3') as typeof import('../../src/utils/s3');

describe('Unit: S3 / Cloudflare R2 Storage Helpers', () => {
  const createdLocalFolders: string[] = [];

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    for (const folder of createdLocalFolders) {
      const target = path.resolve(process.cwd(), 'uploads', folder);
      if (fs.existsSync(target)) {
        try {
          fs.rmSync(target, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  });

  it('should upload buffer to R2 when s3Client.send succeeds and fall back to local disk when R2 fails', async () => {
    const sendSpy = jest.spyOn(s3Client as any, 'send').mockResolvedValueOnce({});

    const r2Ok = await uploadBufferToR2(
      Buffer.from('hello-r2'),
      'my video.mp4',
      'video/mp4',
      '__jest_s3_ok__'
    );
    expect(r2Ok.fileKey).toContain('__jest_s3_ok__/');
    expect(r2Ok.url).toContain('/api/v1/media/__jest_s3_ok__/');
    expect(sendSpy).toHaveBeenCalledTimes(1);

    // Fallback to local disk on R2 error
    sendSpy.mockRejectedValueOnce(new Error('R2 network error'));
    const fallbackFolder = '__jest_s3_fallback__';
    createdLocalFolders.push(fallbackFolder);

    const localRes = await uploadBufferToR2(
      Buffer.from('fallback-bytes'),
      'doc.pdf',
      'application/pdf',
      fallbackFolder
    );
    expect(localRes.fileKey).toContain(`${fallbackFolder}/`);
    expect(localRes.fileSize).toBe(14);
    const localPath = path.resolve(process.cwd(), 'uploads', localRes.fileKey);
    expect(fs.existsSync(localPath)).toBe(true);
  });

  it('should fetch object stream from R2 and handle InvalidRange (416)', async () => {
    const mockStream = Readable.from(['r2-stream-chunk']);
    const sendSpy = jest.spyOn(s3Client as any, 'send').mockResolvedValueOnce({
      Body: mockStream,
      ContentLength: 15,
      ContentType: 'video/mp4',
      ContentRange: 'bytes 0-14/15',
      $metadata: { httpStatusCode: 206 },
    } as any);

    const res = await getObjectFromR2('courses/remote-nonexistent-local/vid.mp4', 'bytes=0-14');
    expect(res.isLocal).toBe(false);
    expect(res.statusCode).toBe(206);
    expect(res.ContentLength).toBe(15);

    const invalidRangeErr: any = new Error('InvalidRange');
    invalidRangeErr.name = 'InvalidRange';
    sendSpy.mockRejectedValueOnce(invalidRangeErr);

    const res416 = await getObjectFromR2('courses/remote-nonexistent-local/vid.mp4', 'bytes=9999-10000');
    expect(res416.statusCode).toBe(416);
    expect(res416.isLocal).toBe(false);
  });

  it('should generate presigned upload URL using getSignedUrl', async () => {
    mockGetSignedUrl.mockResolvedValueOnce('https://r2.example.com/presigned-put');

    const { presignedUrl, fileKey } = await generateUploadUrl('lesson 1.mp4', 'video/mp4', 'course123');
    expect(presignedUrl).toBe('https://r2.example.com/presigned-put');
    expect(fileKey).toMatch(/^courses\/course123\/\d+-lesson_1\.mp4$/);
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
  });

  it('should extract fileKey from internal media URL (including ?token= and #hash), R2 URL, raw key, and return null for external links', () => {
    expect(extractFileKeyFromUrl('/api/v1/media/courses/c1/v1.mp4')).toBe('courses/c1/v1.mp4');
    expect(extractFileKeyFromUrl('/api/v1/media/videos/v1.mp4?token=signed_jwt_token#t=15')).toBe('videos/v1.mp4');
    expect(extractFileKeyFromUrl('https://acc.r2.cloudflarestorage.com/lms-assets/videos/v.mp4?X-Amz-Signature=123')).toBe('videos/v.mp4');
    expect(extractFileKeyFromUrl('videos/demo.mp4?token=abc')).toBe('videos/demo.mp4');
    expect(extractFileKeyFromUrl('thumbnails/cover.png?cache=1')).toBe('thumbnails/cover.png');
    expect(extractFileKeyFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractFileKeyFromUrl(undefined)).toBeNull();
  });

  it('should delete file from R2 and local disk cleanly', async () => {
    const delFolder = '__jest_s3_del__';
    const delDir = path.resolve(process.cwd(), 'uploads', delFolder);
    fs.mkdirSync(delDir, { recursive: true });
    createdLocalFolders.push(delFolder);
    const localFile = path.join(delDir, 'temp.mp4');
    fs.writeFileSync(localFile, 'temp-data');

    const sendSpy = jest.spyOn(s3Client as any, 'send').mockResolvedValue({});
    await deleteFileFromR2(`/api/v1/media/${delFolder}/temp.mp4`);

    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(localFile)).toBe(false);

    // External URL should do nothing
    await deleteFileFromR2('https://youtube.com/watch?v=abc');
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });
});
