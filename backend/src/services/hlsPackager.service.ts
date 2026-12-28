/**
 * backend/src/services/hlsPackager.service.ts
 *
 * Đóng gói ngầm video MP4 bài giảng sang HLS (.m3u8 + .ts) mã hóa AES-128 bằng FFmpeg (-c copy).
 * - Không re-encode hình ảnh -> cực nhẹ CPU cho VPS nhỏ, hoàn tất nhanh.
 * - Mã hóa khóa giải mã 16-byte bằng AES-256-GCM trước khi lưu vào MongoDB.
 * - Tự động fallback an toàn về luồng MP4 Lớp 1 nếu máy chủ chưa cài ffmpeg hoặc file nguồn không tương thích.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Types } from 'mongoose';
import { Lesson } from '../modules/lessons/lesson.model';
import { getMediaSecret } from '../utils/mediaToken';
import {
  extractFileKeyFromUrl,
  getObjectFromR2,
  uploadFileToR2ByKey,
  deleteFileFromR2,
  deletePrefixFromR2,
  getMimeType,
} from '../utils/s3';
import { logger } from '../utils/logger';

const execFileAsync = promisify(execFile);

let ffmpegAvailableCache: boolean | null = null;
const queuedLessonIds = new Set<string>();
const pendingQueue: string[] = [];
let activeWorkers = 0;
const MAX_CONCURRENT_PACKAGERS = 1;

function deriveMasterKey(): Buffer {
  return crypto.createHash('sha256').update(`hls_aes_master:${getMediaSecret()}`).digest();
}

export function encryptHlsKey(rawKey16: Buffer): string {
  if (!Buffer.isBuffer(rawKey16) || rawKey16.length !== 16) {
    throw new Error('HLS AES-128 key must be exactly 16 bytes');
  }
  const masterKey = deriveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  const ciphertext = Buffer.concat([cipher.update(rawKey16), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptHlsKey(encoded: string): Buffer {
  if (!encoded || typeof encoded !== 'string') {
    throw new Error('Missing encrypted HLS key');
  }
  const parts = encoded.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted HLS key');
  }
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ctB64, 'base64url');
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error('Invalid encrypted HLS key envelope');
  }

  const masterKey = deriveMasterKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(authTag);
  const rawKey = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  if (rawKey.length !== 16) {
    throw new Error('Decrypted HLS key length mismatch');
  }
  return rawKey;
}

export async function isFfmpegAvailable(): Promise<boolean> {
  if (ffmpegAvailableCache !== null) {
    return ffmpegAvailableCache;
  }
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    ffmpegAvailableCache = true;
  } catch {
    ffmpegAvailableCache = false;
  }
  return ffmpegAvailableCache;
}

export function resetFfmpegAvailabilityCache(overrideValue: boolean | null = null): void {
  ffmpegAvailableCache = overrideValue;
}

async function writeBodyToLocalFile(body: any, targetPath: string): Promise<void> {
  if (!body) {
    throw new Error('Empty source media stream');
  }
  if (body instanceof Readable || typeof body.pipe === 'function') {
    const writeStream = fs.createWriteStream(targetPath);
    await pipeline(body as Readable, writeStream);
    return;
  }
  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    await fs.promises.writeFile(targetPath, Buffer.from(bytes));
    return;
  }
  if (Buffer.isBuffer(body)) {
    await fs.promises.writeFile(targetPath, body);
    return;
  }
  throw new Error('Unsupported source media stream format');
}

export class HlsPackagerService {
  /**
   * Đưa bài giảng vào hàng đợi đóng gói HLS AES-128 bất đồng bộ (không chặn request API)
   * Tự động bỏ qua trong NODE_ENV === 'test' để không sinh open handles ngoài ý muốn.
   */
  static schedulePackaging(lessonId: string): void {
    if (process.env.NODE_ENV === 'test') return;
    if (!lessonId || !Types.ObjectId.isValid(lessonId)) return;
    if (queuedLessonIds.has(lessonId)) return;

    queuedLessonIds.add(lessonId);
    pendingQueue.push(lessonId);
    this.drainQueue();
  }

  private static drainQueue(): void {
    while (activeWorkers < MAX_CONCURRENT_PACKAGERS && pendingQueue.length > 0) {
      const nextLessonId = pendingQueue.shift()!;
      activeWorkers += 1;

      this.packageLessonVideoToHls(nextLessonId)
        .catch((err) => {
          logger.warn(
            `[HlsPackager] Background packaging unhandled warning for lesson ${nextLessonId}: ${err?.message || err}`
          );
        })
        .finally(() => {
          queuedLessonIds.delete(nextLessonId);
          activeWorkers = Math.max(0, activeWorkers - 1);
          this.drainQueue();
        });
    }
  }

  /**
   * Thực thi đóng gói 1 bài giảng video (.mp4) sang HLS mã hóa AES-128 với fallback an toàn
   */
  static async packageLessonVideoToHls(lessonId: string): Promise<boolean> {
    if (!lessonId || !Types.ObjectId.isValid(lessonId)) {
      return false;
    }

    const lesson = await Lesson.findById(lessonId).lean();
    if (!lesson || lesson.type !== 'video' || lesson.content?.videoProvider !== 'upload') {
      return false;
    }

    const sourceVideoUrl = lesson.content?.videoUrl || '';
    const sourceFileKey = extractFileKeyFromUrl(sourceVideoUrl);
    if (!sourceFileKey || !sourceFileKey.toLowerCase().endsWith('.mp4')) {
      return false;
    }

    const hasFfmpeg = await isFfmpegAvailable();
    if (!hasFfmpeg) {
      return false;
    }

    await Lesson.updateOne(
      { _id: lessonId, 'content.videoUrl': sourceVideoUrl },
      { $set: { 'content.hlsStatus': 'processing' } }
    );

    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lms-hls-'));
    try {
      const inputPath = path.join(tmpDir, 'input.mp4');
      const r2Object = await getObjectFromR2(sourceFileKey);
      await writeBodyToLocalFile(r2Object.Body, inputPath);

      const rawAesKey = crypto.randomBytes(16);
      const ivHex = crypto.randomBytes(16).toString('hex');
      const keyFilePath = path.join(tmpDir, 'enc.key');
      const keyInfoPath = path.join(tmpDir, 'keyinfo.txt');
      const hlsOutDir = path.join(tmpDir, 'out');
      await fs.promises.mkdir(hlsOutDir, { recursive: true });

      await fs.promises.writeFile(keyFilePath, rawAesKey);
      const keyUri = `/api/v1/media/hls-key/${lessonId}`;
      await fs.promises.writeFile(keyInfoPath, `${keyUri}\n${keyFilePath}\n${ivHex}\n`, 'utf8');

      const outputM3u8Path = path.join(hlsOutDir, 'index.m3u8');
      const segmentPattern = path.join(hlsOutDir, 'seg_%04d.ts');

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-c',
          'copy',
          '-hls_time',
          '10',
          '-hls_playlist_type',
          'vod',
          '-hls_key_info_file',
          keyInfoPath,
          '-hls_segment_filename',
          segmentPattern,
          outputM3u8Path,
        ],
        {
          timeout: 10 * 60 * 1000,
          maxBuffer: 10 * 1024 * 1024,
        }
      );

      const generatedFiles = await fs.promises.readdir(hlsOutDir);
      const hasPlaylist = generatedFiles.includes('index.m3u8');
      const hasSegments = generatedFiles.some((f) => f.endsWith('.ts'));
      if (!hasPlaylist || !hasSegments) {
        throw new Error('FFmpeg finished without producing HLS playlist/segments');
      }

      const hlsPrefix = `hls/${lessonId}`;
      await deletePrefixFromR2(hlsPrefix);

      for (const fileName of generatedFiles) {
        const localOutFile = path.join(hlsOutDir, fileName);
        const targetKey = `${hlsPrefix}/${fileName}`;
        await uploadFileToR2ByKey(targetKey, localOutFile, getMimeType(fileName));
      }

      const hlsCanonicalUrl = `/api/v1/media/${hlsPrefix}/index.m3u8`;
      const encryptedKey = encryptHlsKey(rawAesKey);

      // Conditional atomic update: chống race condition nếu giảng viên đã xóa/đổi video khác trong lúc FFmpeg chạy
      const updatedLesson = await Lesson.findOneAndUpdate(
        { _id: lessonId, 'content.videoUrl': sourceVideoUrl },
        {
          $set: {
            'content.hlsUrl': hlsCanonicalUrl,
            'content.hlsKeyEnc': encryptedKey,
            'content.hlsIvHex': ivHex,
            'content.hlsStatus': 'ready',
          },
        },
        { new: true }
      );

      if (!updatedLesson) {
        await deletePrefixFromR2(hlsPrefix);
        return false;
      }

      // Chỉ xóa file MP4 gốc sau khi toàn bộ HLS đã upload và cập nhật DB thành công
      await deleteFileFromR2(sourceVideoUrl);
      logger.info(`[HlsPackager] Đóng gói HLS AES-128 thành công cho bài học ${lessonId}`);
      return true;
    } catch (err: any) {
      logger.warn(
        `[HlsPackager] Không thể đóng gói HLS AES-128 cho bài học ${lessonId}, giữ nguyên fallback MP4 Lớp 1: ${err?.message || err}`
      );
      await Lesson.updateOne(
        { _id: lessonId, 'content.videoUrl': sourceVideoUrl },
        { $set: { 'content.hlsStatus': 'failed' } }
      ).catch(() => {});
      return false;
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
