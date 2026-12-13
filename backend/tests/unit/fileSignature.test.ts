/**
 * backend/tests/unit/fileSignature.test.ts
 * Unit tests for magic-byte file signature validation and per-folder size limits.
 */
import { validateUploadedFile, getMaxFileSizeForFolder } from '../../src/utils/fileSignature';

describe('Unit: File Signature & Upload Size Validation', () => {
  it('should enforce per-folder size limits', () => {
    expect(getMaxFileSizeForFolder('avatars')).toBe(5 * 1024 * 1024);
    expect(getMaxFileSizeForFolder('thumbnails')).toBe(5 * 1024 * 1024);
    expect(getMaxFileSizeForFolder('lesson-images')).toBe(10 * 1024 * 1024);
    expect(getMaxFileSizeForFolder('documents')).toBe(20 * 1024 * 1024);
    expect(getMaxFileSizeForFolder('videos')).toBe(100 * 1024 * 1024);

    const oversizedAvatar = Buffer.alloc(5 * 1024 * 1024 + 10);
    oversizedAvatar[0] = 0xff;
    oversizedAvatar[1] = 0xd8;
    oversizedAvatar[2] = 0xff;
    const res = validateUploadedFile({
      buffer: oversizedAvatar,
      originalname: 'big.jpg',
      mimetype: 'image/jpeg',
      folder: 'avatars',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(413);
  });

  it('should accept valid magic bytes for supported formats and reject spoofed/forbidden files', () => {
    const validCases: Array<{ name: string; mime: string; buf: Buffer }> = [
      { name: 'a.jpg', mime: 'image/jpeg', buf: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) },
      { name: 'a.gif', mime: 'image/gif', buf: Buffer.from('GIF89a') },
      { name: 'a.webp', mime: 'image/webp', buf: Buffer.from('RIFF1234WEBP') },
      { name: 'a.pdf', mime: 'application/pdf', buf: Buffer.from('%PDF-1.4') },
      { name: 'a.mp4', mime: 'video/mp4', buf: Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]) },
      { name: 'a.webm', mime: 'video/webm', buf: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]) },
      { name: 'a.mp3', mime: 'audio/mpeg', buf: Buffer.from('ID3\x03\x00') },
      { name: 'a.zip', mime: 'application/zip', buf: Buffer.from([0x50, 0x4b, 0x03, 0x04]) },
      { name: 'a.m3u8', mime: 'application/vnd.apple.mpegurl', buf: Buffer.from('#EXTM3U\n') },
      { name: 'a.ts', mime: 'video/mp2t', buf: Buffer.from([0x47, 0x40, 0x00]) },
      { name: 'a.txt', mime: 'text/plain', buf: Buffer.from('hello') },
    ];

    for (const c of validCases) {
      const res = validateUploadedFile({
        buffer: c.buf,
        originalname: c.name,
        mimetype: c.mime,
        folder: 'media',
      });
      expect(res.ok).toBe(true);
    }

    // Forbidden extension (.html) & spoofed magic bytes (.pdf with text)
    expect(
      validateUploadedFile({
        buffer: Buffer.from('<script>1</script>'),
        originalname: 'x.html',
        mimetype: 'text/html',
        folder: 'media',
      }).ok
    ).toBe(false);

    expect(
      validateUploadedFile({
        buffer: Buffer.from('not-a-pdf'),
        originalname: 'fake.pdf',
        mimetype: 'application/pdf',
        folder: 'documents',
      }).ok
    ).toBe(false);
  });
});
