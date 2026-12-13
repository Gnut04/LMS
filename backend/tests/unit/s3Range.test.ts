/**
 * backend/tests/unit/s3Range.test.ts
 * Unit tests for local fallback Range Request (HTTP 206, suffix range, 416) and path traversal protection
 */
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { getObjectFromR2, getMimeType } from '../../src/utils/s3';

async function streamToString(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

describe('Unit: S3 / Local Range Streaming & Security', () => {
  const testFolder = '__jest_range_test__';
  const testFileName = 'sample.mp4';
  const fileKey = `${testFolder}/${testFileName}`;
  const uploadsDir = path.resolve(process.cwd(), 'uploads', testFolder);
  const fullPath = path.join(uploadsDir, testFileName);
  const samplePayload = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; // 36 bytes

  beforeAll(() => {
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(fullPath, samplePayload, 'utf8');
  });

  afterAll(() => {
    try {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('should return full 200 stream when no Range header is provided', async () => {
    const res = await getObjectFromR2(fileKey);
    expect(res.statusCode).toBe(200);
    expect(res.ContentLength).toBe(36);
    expect(res.ContentType).toBe('video/mp4');
    const bodyText = await streamToString(res.Body as Readable);
    expect(bodyText).toBe(samplePayload);
  });

  it('should return 206 Partial Content with exact Content-Range for valid byte range', async () => {
    const res = await getObjectFromR2(fileKey, 'bytes=0-9');
    expect(res.statusCode).toBe(206);
    expect(res.ContentLength).toBe(10);
    expect(res.ContentRange).toBe('bytes 0-9/36');
    const bodyText = await streamToString(res.Body as Readable);
    expect(bodyText).toBe('0123456789');
  });

  it('should clamp end byte when requested end exceeds file size', async () => {
    const res = await getObjectFromR2(fileKey, 'bytes=30-999');
    expect(res.statusCode).toBe(206);
    expect(res.ContentLength).toBe(6);
    expect(res.ContentRange).toBe('bytes 30-35/36');
    const bodyText = await streamToString(res.Body as Readable);
    expect(bodyText).toBe('UVWXYZ');
  });

  it('should support suffix byte-range (bytes=-5)', async () => {
    const res = await getObjectFromR2(fileKey, 'bytes=-5');
    expect(res.statusCode).toBe(206);
    expect(res.ContentLength).toBe(5);
    expect(res.ContentRange).toBe('bytes 31-35/36');
    const bodyText = await streamToString(res.Body as Readable);
    expect(bodyText).toBe('VWXYZ');
  });

  it('should return 416 Range Not Satisfiable when start >= fileSize or start > end', async () => {
    const outOfBounds = await getObjectFromR2(fileKey, 'bytes=100-200');
    expect(outOfBounds.statusCode).toBe(416);
    expect(outOfBounds.ContentRange).toBe('bytes */36');

    const inverted = await getObjectFromR2(fileKey, 'bytes=20-10');
    expect(inverted.statusCode).toBe(416);
    expect(inverted.ContentRange).toBe('bytes */36');

    const invalidUnit = await getObjectFromR2(fileKey, 'items=0-5');
    expect(invalidUnit.statusCode).toBe(416);
  });

  it('should reject path traversal attempts with 400 error', async () => {
    await expect(getObjectFromR2('../../.env')).rejects.toMatchObject({ statusCode: 400 });
    await expect(getObjectFromR2('../package.json')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should resolve accurate MIME types for HLS (.m3u8, .ts, .m4s) and MP4/WebM', () => {
    expect(getMimeType('master.m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(getMimeType('seg001.ts')).toBe('video/mp2t');
    expect(getMimeType('chunk.m4s')).toBe('video/iso.segment');
    expect(getMimeType('lecture.mp4')).toBe('video/mp4');
    expect(getMimeType('lecture.webm')).toBe('video/webm');
  });
});
