import apiClient from './api';

export interface Section {
  _id: string;
  title: string;
  order: number;
  isPublished: boolean;
  lessons: Lesson[];
}

export interface Lesson {
  _id: string;
  title: string;
  type: 'video' | 'article' | 'quiz';
  order: number;
  isPublished: boolean;
  isFreePreview: boolean;
  duration?: number;
}

export const sectionService = {
  getSectionsByCourse: async (courseId: string) => {
    return apiClient.get<any, { success: boolean; data: Section[] }>(`/courses/${courseId}/sections`);
  }
};
