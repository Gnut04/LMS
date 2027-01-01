import apiClient from './api';

export interface LessonProgressRecord {
  lessonId: string;
  completed: boolean;
  videoProgress?: number;
  lastPosition?: number;
}

export interface SectionQuizUnlockInfo {
  totalContentLessons: number;
  completedContentLessons: number;
  canTakeQuiz: boolean;
}

export interface CourseProgressResponse {
  courseId: string;
  completedLessonIds: string[];
  totalLessons: number;
  completedCount: number;
  percentage: number;
  nonQuizTotalLessons?: number;
  nonQuizCompletedCount?: number;
  canTakeQuiz?: boolean;
  sectionQuizUnlockStatus?: Record<string, SectionQuizUnlockInfo>;
  progressRecords?: LessonProgressRecord[];
  lastAccessedAt?: string;
}

export interface MyCourseItem {
  _id: string;
  userId: string;
  courseId: {
    _id: string;
    title: string;
    slug: string;
    thumbnail?: string;
    shortDescription?: string;
    totalLessons: number;
    level?: string;
    instructorId?: {
      _id: string;
      profile: {
        firstName: string;
        lastName: string;
        avatar?: string;
      };
    };
  };
  status: 'active' | 'completed' | 'cancelled' | 'expired';
  enrolledAt: string;
  lastAccessedAt?: string;
  progress: {
    completedCount: number;
    totalLessons: number;
    percentage: number;
    isCompleted: boolean;
  };
}

export const enrollmentService = {
  getMyCourses: async () => {
    return apiClient.get<any, { success: boolean; data: MyCourseItem[] }>('/enrollments/my-courses');
  },

  checkEnrollment: async (courseId: string) => {
    return apiClient.get<any, { success: boolean; data: { isEnrolled: boolean } }>(`/enrollments/check/${courseId}`);
  },

  getCourseProgress: async (courseId: string) => {
    return apiClient.get<any, { success: boolean; data: CourseProgressResponse }>(`/enrollments/progress/${courseId}`);
  },

  markLessonAsDone: async (courseId: string, lessonId: string) => {
    return apiClient.patch<any, { success: boolean; data: any }>('/enrollments/progress', { courseId, lessonId });
  },

  updateVideoProgress: async (
    courseId: string,
    lessonId: string,
    lastPosition: number,
    duration?: number
  ) => {
    return apiClient.patch<any, { success: boolean; data: LessonProgressRecord }>(
      '/enrollments/video-progress',
      { courseId, lessonId, lastPosition, duration }
    );
  },
};
