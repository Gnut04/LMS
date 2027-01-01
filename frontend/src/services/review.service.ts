import apiClient from './api';

export interface ReviewUser {
  _id: string;
  email?: string;
  profile?: {
    firstName?: string;
    lastName?: string;
    avatar?: string;
  };
  avatar?: string;
}

export interface InstructorReviewReply {
  content: string;
  repliedAt: string;
  repliedBy?: ReviewUser;
}

export interface ReviewItem {
  _id: string;
  userId: ReviewUser;
  courseId: string | { _id: string; title: string; slug: string; thumbnail?: string };
  rating: number;
  comment: string;
  instructorReply?: InstructorReviewReply | null;
  createdAt: string;
  updatedAt: string;
}

export interface InstructorReviewsResponse {
  reviews: ReviewItem[];
  courses: Array<{ _id: string; title: string; slug: string; thumbnail?: string }>;
  summary: {
    totalAll: number;
    repliedCount: number;
    unrepliedCount: number;
    averageRating: number;
  };
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CourseReviewsStats {
  totalReviews: number;
  averageRating: number;
  breakdown: Record<number, number>;
}

export interface CourseReviewsResponse {
  reviews: ReviewItem[];
  stats: CourseReviewsStats;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export const reviewService = {
  getCourseReviews: async (courseId: string, page = 1, focusId?: string) => {
    const search = new URLSearchParams();
    search.set('page', String(page));
    if (focusId) search.set('focusId', focusId);
    return apiClient.get<any, { success: boolean; data: CourseReviewsResponse }>(
      `/courses/${courseId}/reviews?${search.toString()}`
    );
  },

  getMyReview: async (courseId: string) => {
    return apiClient.get<any, { success: boolean; data: ReviewItem | null }>(
      `/courses/${courseId}/reviews/my-review`
    );
  },

  submitReview: async (courseId: string, data: { rating: number; comment?: string }) => {
    return apiClient.post<any, { success: boolean; data: any }>(
      `/courses/${courseId}/reviews`,
      data
    );
  },

  getInstructorReviews: async (params?: {
    courseId?: string;
    rating?: number;
    replied?: 'true' | 'false' | 'all';
    page?: number;
    limit?: number;
    focusId?: string;
  }) => {
    const search = new URLSearchParams();
    if (params?.courseId && params.courseId !== 'all') search.set('courseId', params.courseId);
    if (params?.rating) search.set('rating', String(params.rating));
    if (params?.replied && params.replied !== 'all') search.set('replied', params.replied);
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.focusId) search.set('focusId', params.focusId);
    const qs = search.toString();
    return apiClient.get<any, { success: boolean; data: InstructorReviewsResponse }>(
      `/courses/instructor/reviews${qs ? `?${qs}` : ''}`
    );
  },

  replyToReview: async (courseId: string, reviewId: string, content: string) => {
    return apiClient.patch<any, { success: boolean; message: string; data: ReviewItem }>(
      `/courses/${courseId}/reviews/${reviewId}/reply`,
      { content }
    );
  },
};
