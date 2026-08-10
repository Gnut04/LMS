import apiClient from './api';

export interface UploadResponse {
  url: string;
  fileKey: string;
  fileName: string;
  fileSize: number;
  fileType: string;
}

export const uploadService = {
  /**
   * Tải file lên Cloudflare R2 thông qua Backend API
   */
  uploadFile: async (
    file: File, 
    folder = 'media',
    onProgress?: (percent: number) => void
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
};
