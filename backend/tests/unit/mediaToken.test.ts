/**
 * backend/tests/unit/mediaToken.test.ts
 * Unit tests for Signed Media Token (15m), Path Traversal sanitization, and HLS Manifest Rewriting
 */
import {
  signMediaToken,
  verifyMediaToken,
  sanitizeStorageFileKey,
  isProtectedVideoResource,
  rewriteHlsManifestWithToken,
  MEDIA_TOKEN_TTL_SECONDS,
} from '../../src/utils/mediaToken';

describe('Unit: Media Token & HLS Security', () => {
  const baseParams = {
    userId: '65f1a2b3c4d5e6f7a8b9c0d1',
    lessonId: '65f1a2b3c4d5e6f7a8b9c0d2',
    courseId: '65f1a2b3c4d5e6f7a8b9c0d3',
    fileKey: 'courses/65f1a2b3c4d5e6f7a8b9c0d3/171000-lecture1.mp4',
  };

  it('should default media token TTL to 15 minutes (900 seconds)', () => {
    expect(MEDIA_TOKEN_TTL_SECONDS).toBe(900);
    const before = Math.floor(Date.now() / 1000);
    const { token, expiresAt } = signMediaToken(baseParams);
    const result = verifyMediaToken(token, baseParams.fileKey);

    expect(result.valid).toBe(true);
    expect(result.payload?.uid).toBe(baseParams.userId);
    expect(result.payload?.lid).toBe(baseParams.lessonId);
    expect(result.payload?.pur).toBe('video_stream');
    expect(result.payload!.exp - before).toBeGreaterThanOrEqual(895);
    expect(result.payload!.exp - before).toBeLessThanOrEqual(905);
    expect(expiresAt).toBe(result.payload!.exp * 1000);
  });

  it('should reject tampered fileKey (cannot reuse token for a different video)', () => {
    const { token } = signMediaToken(baseParams);
    const tamperedResult = verifyMediaToken(
      token,
      'courses/65f1a2b3c4d5e6f7a8b9c0d3/171000-other-lecture.mp4'
    );

    expect(tamperedResult.valid).toBe(false);
    expect(tamperedResult.reason).toContain('mismatch');
  });

  it('should reject tampered token signature or malformed payload', () => {
    const { token } = signMediaToken(baseParams);
    const [payloadB64, sigB64] = token.split('.');
    const badSigToken = `${payloadB64}.${sigB64.slice(0, -2)}AA`;

    expect(verifyMediaToken(badSigToken, baseParams.fileKey).valid).toBe(false);
    expect(verifyMediaToken('not-a-valid-token', baseParams.fileKey).valid).toBe(false);
    expect(verifyMediaToken('', baseParams.fileKey).valid).toBe(false);
  });

  it('should reject expired media token', () => {
    const { token } = signMediaToken({ ...baseParams, ttlSeconds: -5 });
    const result = verifyMediaToken(token, baseParams.fileKey);

    expect(result.valid).toBe(false);
    expect(result.reason).toContain('expired');
  });

  it('should block path traversal, null bytes, backslashes, and absolute paths', () => {
    expect(sanitizeStorageFileKey('../../.env')).toBeNull();
    expect(sanitizeStorageFileKey('courses/../../secret.json')).toBeNull();
    expect(sanitizeStorageFileKey('courses\\c1\\video.mp4')).toBeNull();
    expect(sanitizeStorageFileKey('/etc/passwd')).toBeNull();
    expect(sanitizeStorageFileKey('courses/video.mp4\0.png')).toBeNull();
    expect(sanitizeStorageFileKey('%2e%2e/%2e%2e/.env')).toBeNull();
    expect(sanitizeStorageFileKey('courses/c1/lecture-1.mp4')).toBe('courses/c1/lecture-1.mp4');
  });

  it('should distinguish protected video/HLS resources from public thumbnails', () => {
    expect(isProtectedVideoResource('courses/c1/video.mp4')).toBe(true);
    expect(isProtectedVideoResource('courses/c1/master.m3u8')).toBe(true);
    expect(isProtectedVideoResource('courses/c1/seg001.ts')).toBe(true);
    expect(isProtectedVideoResource('courses/c1/chunk.m4s')).toBe(true);
    expect(isProtectedVideoResource('courses/c1/thumb.jpg')).toBe(false);
    expect(isProtectedVideoResource('avatars/user1.png')).toBe(false);
  });

  it('should scope HLS token to its directory and rewrite playlist segment/sub-playlist URIs', () => {
    const hlsKey = 'courses/c1/lesson1/master.m3u8';
    const { token } = signMediaToken({
      ...baseParams,
      fileKey: hlsKey,
    });

    // Valid segments in same HLS folder
    expect(verifyMediaToken(token, 'courses/c1/lesson1/seg001.ts').valid).toBe(true);
    expect(verifyMediaToken(token, 'courses/c1/lesson1/720p/index.m3u8').valid).toBe(true);
    expect(verifyMediaToken(token, 'courses/c1/lesson1/init.mp4').valid).toBe(true);

    // Invalid segment in another lesson folder
    expect(verifyMediaToken(token, 'courses/c1/lesson2/seg001.ts').valid).toBe(false);

    const rawM3u8 = [
      '#EXTM3U',
      '#EXT-X-VERSION:6',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:6.0,',
      'seg0.ts',
      '#EXT-X-STREAM-INF:BANDWIDTH=1200000',
      '720p/index.m3u8',
    ].join('\n');

    const rewritten = rewriteHlsManifestWithToken(rawM3u8, hlsKey, token);
    const encodedToken = encodeURIComponent(token);

    expect(rewritten).toContain(`URI="/api/v1/media/courses/c1/lesson1/init.mp4?token=${encodedToken}"`);
    expect(rewritten).toContain(`/api/v1/media/courses/c1/lesson1/seg0.ts?token=${encodedToken}`);
    expect(rewritten).toContain(`/api/v1/media/courses/c1/lesson1/720p/index.m3u8?token=${encodedToken}`);
  });
});
