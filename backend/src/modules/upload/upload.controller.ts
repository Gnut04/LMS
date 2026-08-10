import { Request, Response, NextFunction } from 'express';
import { uploadBufferToR2, getObjectFromR2 } from '../../utils/s3';
import { Readable } from 'stream';

export class UploadController {
  /**
   * Tải file lên Cloudflare R2
   */
  static async uploadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ success: false, error: 'Không tìm thấy file tải lên' });
        return;
      }

      const folder = (req.body.folder as string) || 'media';
      const result = await uploadBufferToR2(
        file.buffer,
        file.originalname,
        file.mimetype,
        folder
      );

      res.status(200).json({
        success: true,
        data: {
          url: result.url,
          fileKey: result.fileKey,
          fileName: result.fileName,
          fileSize: result.fileSize,
          fileType: result.contentType,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Stream file trực tiếp từ Cloudflare R2 về trình duyệt
   */
  static async streamMedia(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const fileKey = (req.params as any)[0] || req.params.fileKey;
      if (!fileKey) {
        res.status(400).json({ success: false, error: 'Thiếu file key' });
        return;
      }

      const rangeHeader = req.headers.range as string | undefined;
      const r2Object = await getObjectFromR2(fileKey, rangeHeader);

      if (r2Object.ContentType) {
        res.setHeader('Content-Type', r2Object.ContentType);
      }
      if (r2Object.ContentLength) {
        res.setHeader('Content-Length', r2Object.ContentLength);
      }
      if (r2Object.ContentRange) {
        res.setHeader('Content-Range', r2Object.ContentRange);
      }
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      // Cho phép hiển thị inline trong iframe/embed (PDF, audio, video, text, image)
      res.setHeader('Content-Disposition', 'inline');

      res.status(r2Object.statusCode || 200);

      if (r2Object.Body instanceof Readable) {
        r2Object.Body.pipe(res);
      } else if (r2Object.Body) {
        const stream = r2Object.Body as any;
        if (typeof stream.pipe === 'function') {
          stream.pipe(res);
        } else {
          const bytes = await r2Object.Body.transformToByteArray();
          res.end(Buffer.from(bytes));
        }
      } else {
        res.status(404).json({ success: false, error: 'File không tồn tại trên Cloudflare R2' });
      }
    } catch (error: any) {
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, error: 'File không tồn tại trên Cloudflare R2' });
        return;
      }
      next(error);
    }
  }
}
