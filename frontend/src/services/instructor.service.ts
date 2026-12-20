import apiClient from './api';
import { type Course } from './course.service';

export interface InstructorStats {
  totalCourses: number;
  activeCoursesCount?: number;
  archivedCoursesCount?: number;
  totalStudents: number;
  totalEnrollments?: number;
  totalGrossRevenue?: number;
  totalNetRevenue?: number;
  totalRevenue: number;
  hasRatings?: boolean;
  averageRating: number;
}

export interface InstructorCoursesResponse {
  courses: Course[];
  stats: InstructorStats;
}

export interface CreateCoursePayload {
  title: string;
  slug?: string;
  categoryId: string;
  level?: string;
  price?: number;
  isFree?: boolean;
  thumbnail?: string;
  shortDescription?: string;
  description?: string;
}

export interface CreateSectionPayload {
  title: string;
  description?: string;
  order?: number;
}

export interface CreateLessonPayload {
  title: string;
  type: 'video' | 'article' | 'document' | 'text' | 'quiz';
  order?: number;
  content: {
    videoUrl?: string;
    videoDuration?: number;
    duration?: number;
    text?: string;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
  };
  isPreview?: boolean;
}

export interface InstructorLearningCourseStat {
  courseId: string;
  title: string;
  slug: string;
  status: string;
  totalLessons: number;
  totalDuration: number;
  activeStudents: number;
  completedStudents: number;
  totalEnrollments: number;
  completionRate: number;
  quizAttemptsCount: number;
  avgQuizScore: number;
  quizPassRate: number;
}

export interface InstructorLearningAnalyticsResponse {
  summary: {
    totalCourses: number;
    activeStudents: number;
    completedStudents: number;
    totalEnrollments: number;
    completionRate: number;
    quizAttemptsCount: number;
    avgQuizScore: number;
    quizPassRate: number;
  };
  courses: InstructorLearningCourseStat[];
}

export const instructorService = {
  getMyCourses: async () => {
    return apiClient.get<any, { success: boolean; data: InstructorCoursesResponse }>('/courses/instructor/my-courses');
  },

  getLearningAnalytics: async () => {
    const res = await apiClient.get<any, { success: boolean; data: InstructorLearningAnalyticsResponse }>(
      '/courses/instructor/analytics'
    );
    return res.data;
  },

  reorderCurriculum: async (
    courseId: string,
    payload: {
      sections: Array<{ id: string; order: number }>;
      lessons: Array<{ id: string; sectionId: string; order: number }>;
    }
  ) => {
    return apiClient.patch<any, { success: boolean; data: { updatedSections: number; updatedLessons: number } }>(
      `/courses/${courseId}/sections/reorder`,
      payload
    );
  },

  createCourse: async (data: CreateCoursePayload) => {
    return apiClient.post<any, { success: boolean; data: Course }>('/courses', data);
  },

  updateCourse: async (id: string, data: Partial<CreateCoursePayload>) => {
    return apiClient.patch<any, { success: boolean; data: Course }>(`/courses/${id}`, data);
  },

  publishCourse: async (id: string) => {
    return apiClient.patch<any, { success: boolean; data: Course }>(`/courses/${id}/publish`);
  },

  submitForReview: async (id: string) => {
    return apiClient.patch<any, { success: boolean; data: Course; message: string }>(`/courses/${id}/submit-for-review`);
  },

  deleteCourse: async (id: string) => {
    return apiClient.delete<any, { success: boolean; isArchived?: boolean; message: string }>(`/courses/${id}`);
  },

  // Section APIs
  createSection: async (courseId: string, data: CreateSectionPayload) => {
    return apiClient.post<any, { success: boolean; data: any }>(`/courses/${courseId}/sections`, data);
  },

  updateSection: async (courseId: string, sectionId: string, data: Partial<CreateSectionPayload>) => {
    return apiClient.patch<any, { success: boolean; data: any }>(`/courses/${courseId}/sections/${sectionId}`, data);
  },

  deleteSection: async (courseId: string, sectionId: string) => {
    return apiClient.delete<any, { success: boolean; message: string }>(`/courses/${courseId}/sections/${sectionId}`);
  },

  // Lesson APIs
  createLesson: async (courseId: string, sectionId: string, data: CreateLessonPayload) => {
    return apiClient.post<any, { success: boolean; data: any }>(`/courses/${courseId}/sections/${sectionId}/lessons`, data);
  },

  updateLesson: async (lessonId: string, data: Partial<CreateLessonPayload>) => {
    return apiClient.patch<any, { success: boolean; data: any }>(`/lessons/${lessonId}`, data);
  },

  deleteLesson: async (lessonId: string) => {
    return apiClient.delete<any, { success: boolean; message: string }>(`/lessons/${lessonId}`);
  }
};
