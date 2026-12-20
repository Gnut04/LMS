import axios from 'axios';
import apiClient from './api';

export interface UploadResponse {
  url: string;
  fileKey: string;
  fileName: string;
  fileSize: number;
  fileType: string;
}

export interface PresignVideoResponse {
  mode: 'r2' | 'local';
  presignedUrl?: string;
  fileKey?: string;
  canonicalUrl?: string;
  expiresIn?: number;
}

export const uploadService = {
  /**
   * Tải file lên Cloudflare R2 thông qua Backend API
   */
  uploadFile: async (
    file: File,
    folder = 'media',
    onProgress?: (percent: number) => void,
    signal?: AbortSignal
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('folder', folder);

    const res = await apiClient.post<any, { success: boolean; data: UploadResponse }>(
      '/upload',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        signal,
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            onProgress(percent);
          }
        },
      }
    );

    return res.data;
  },

  /**
   * Tải video lớn (tối đa 2GB) trực tiếp lên Cloudflare R2 bằng Presigned PUT URL.
   * Tự động fallback sang POST /upload ở môi trường dev khi chưa cấu hình R2.
   */
  uploadVideoDirectToR2: async (
    file: File,
    courseId?: string,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal
  ): Promise<UploadResponse & { mode: 'r2' | 'local' }> => {
    const contentType = file.type || 'video/mp4';
    const presignRes = await apiClient.post<any, { success: boolean; data: PresignVideoResponse }>(
      '/upload/presign-video',
      {
        fileName: file.name,
        contentType,
        fileSize: file.size,
        courseId: courseId && courseId !== 'new' ? courseId : undefined,
      },
      { signal }
    );

    const presignData = presignRes.data;

    if (presignData.mode === 'r2' && presignData.presignedUrl && presignData.canonicalUrl && presignData.fileKey) {
      // PUT trực tiếp lên Cloudflare R2 — tuyệt đối KHÔNG gửi Authorization header của app
      await axios.put(presignData.presignedUrl, file, {
        headers: {
          'Content-Type': contentType,
        },
        signal,
        onUploadProgress: (progressEvent) => {
          const total = progressEvent.total || file.size;
          if (total && onProgress) {
            const percent = Math.min(100, Math.round((progressEvent.loaded * 100) / total));
            onProgress(percent);
          }
        },
      });

      return {
        mode: 'r2',
        url: presignData.canonicalUrl,
        fileKey: presignData.fileKey,
        fileName: file.name,
        fileSize: file.size,
        fileType: contentType,
      };
    }

    // Fallback an toàn ở môi trường dev chưa cấu hình R2 credentials
    const fallbackRes = await uploadService.uploadFile(file, 'videos', onProgress, signal);
    return {
      mode: 'local',
      ...fallbackRes,
    };
  },
};
