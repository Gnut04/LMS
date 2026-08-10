import apiClient from './api';

export interface Category {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  icon?: string;
  courseCount?: number;
}

export interface Course {
  _id: string;
  title: string;
  slug: string;
  thumbnail: string;
  shortDescription?: string;
  description?: string;
  instructorId: {
    _id: string;
    profile: {
      firstName: string;
      lastName: string;
      avatar?: string;
      bio?: string;
    };
  };
  categoryId: Category;
  price: number;
  isFree?: boolean;
  level?: 'beginner' | 'intermediate' | 'advanced' | 'all_levels';
  status?: 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';
  rejectionReason?: string;
  rating?: number;
  averageRating?: number;
  ratingCount?: number;
  totalRatings?: number;
  totalStudents?: number;
  totalLessons: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface GetPublishedCoursesResponse {
  success: boolean;
  courses: Course[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface SearchCoursesParams {
  page?: number;
  limit?: number;
  category?: string;
  level?: string;
  priceType?: 'all' | 'free' | 'paid';
  sort?: string;
  q?: string;
  search?: string;
}

export const courseService = {
  getPublishedCourses: async (params?: SearchCoursesParams): Promise<GetPublishedCoursesResponse> => {
    return apiClient.get('/courses', { params });
  },

  getCategories: async (): Promise<{ success: boolean; data: Category[] }> => {
    return apiClient.get('/courses/categories/list');
  },

  getCourseDetails: async (slug: string) => {
    return apiClient.get(`/courses/${slug}`);
  },

  submitForReview: async (courseId: string) => {
    return apiClient.patch<any, { success: boolean; data: Course; message: string }>(`/courses/${courseId}/submit-for-review`);
  }
};
