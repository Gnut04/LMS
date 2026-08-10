import apiClient from './api';

export interface LessonDetail {
  _id: string;
  sectionId: string;
  courseId: string;
  title: string;
  type: 'video' | 'document' | 'text' | 'quiz' | 'assignment';
  order: number;
  isPreview: boolean;
  isPublished: boolean;
  content: {
    videoUrl?: string;
    videoProvider?: 'upload' | 'youtube' | 'vimeo';
    videoDuration?: number;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    text?: string;
    quizId?: string;
    assignmentId?: string;
  };
}

export const lessonService = {
  getLessonById: async (lessonId: string) => {
    return apiClient.get<any, { success: boolean; data: LessonDetail }>(`/lessons/${lessonId}`);
  }
};
