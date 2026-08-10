import apiClient from './api';

export interface ReviewUser {
  _id: string;
  email: string;
  profile?: {
    firstName?: string;
    lastName?: string;
  };
  avatar?: string;
}

export interface ReviewItem {
  _id: string;
  userId: ReviewUser;
  courseId: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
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
  getCourseReviews: async (courseId: string, page = 1) => {
    return apiClient.get<any, { success: boolean; data: CourseReviewsResponse }>(
      `/courses/${courseId}/reviews?page=${page}`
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
};
