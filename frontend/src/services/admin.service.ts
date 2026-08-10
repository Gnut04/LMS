import apiClient from './api';

export interface AdminStats {
  totalRevenue: number;
  totalEnrollments: number;
  totalUsers: number;
  studentsCount: number;
  instructorsCount: number;
  adminsCount: number;
  totalCourses: number;
  publishedCoursesCount: number;
  draftCoursesCount: number;
  pendingCoursesCount?: number;
  rejectedCoursesCount?: number;
}

export interface DailyBreakdownItem {
  date: string;
  revenue: number;
  count: number;
  orders: any[];
}

export interface AdminDashboardData {
  stats: AdminStats;
  selectedDateStats: {
    date: string;
    revenue: number;
    count: number;
  } | null;
  dailyBreakdown: DailyBreakdownItem[];
  filteredOrders: any[];
  recentOrders: any[];
  categoriesStats: any[];
}

export interface AdminUserItem {
  _id: string;
  email: string;
  role: 'student' | 'instructor' | 'admin' | 'super_admin';
  status: 'active' | 'inactive' | 'banned';
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  profile?: {
    firstName?: string;
    lastName?: string;
  };
  avatar?: string;
  createdAt: string;
}

export interface InstructorRequestItem {
  _id: string;
  email: string;
  role: string;
  status: string;
  instructorStatus: 'pending' | 'approved' | 'rejected';
  profile?: {
    firstName?: string;
    lastName?: string;
  };
  createdAt: string;
}

export interface AdminUsersResponse {
  users: AdminUserItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface AdminCourseItem {
  _id: string;
  title: string;
  slug: string;
  thumbnail?: string;
  price: number;
  level: string;
  status: 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';
  rejectionReason?: string;
  totalLessons: number;
  enrollmentCount?: number;
  rating?: number;
  instructorId?: {
    _id: string;
    email: string;
    profile?: {
      firstName?: string;
      lastName?: string;
    };
    avatar?: string;
  };
  categoryId?: {
    _id: string;
    name: string;
    slug: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AdminCoursesResponse {
  courses: AdminCourseItem[];
  pendingCount: number;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CategoryCourseItem {
  _id: string;
  title: string;
  slug: string;
  thumbnail?: string;
  thumbnailUrl?: string;
  price: number;
  level: string;
  status: 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';
  enrollmentCount?: number;
  ratingAverage?: number;
  ratingCount?: number;
  instructorId?: {
    _id: string;
    email: string;
    profile?: {
      firstName?: string;
      lastName?: string;
    };
    avatar?: string;
  };
  createdAt: string;
}

export interface CategoryCoursesResponse {
  category: {
    _id: string;
    name: string;
    slug: string;
    description?: string;
  };
  courses: CategoryCourseItem[];
  totalCourses: number;
}

export const adminService = {
  getStats: async (params?: { date?: string }) => {
    return apiClient.get<any, { success: boolean; data: AdminDashboardData }>('/admin/stats', { params });
  },

  // Courses moderation APIs
  getCourses: async (params?: { q?: string; status?: string; categoryId?: string; page?: number; limit?: number }) => {
    return apiClient.get<any, { success: boolean; data: AdminCoursesResponse }>('/admin/courses', { params });
  },

  approveCourse: async (courseId: string) => {
    return apiClient.patch<any, { success: boolean; message: string; course: any }>(`/admin/courses/${courseId}/approve`);
  },

  rejectCourse: async (courseId: string, reason: string) => {
    return apiClient.patch<any, { success: boolean; message: string; course: any }>(`/admin/courses/${courseId}/reject`, { reason });
  },

  unpublishCourse: async (courseId: string) => {
    return apiClient.patch<any, { success: boolean; message: string; course: any }>(`/admin/courses/${courseId}/unpublish`);
  },

  getCategoryCourses: async (categoryId: string) => {
    return apiClient.get<any, { success: boolean; data: CategoryCoursesResponse }>(`/admin/categories/${categoryId}/courses`);
  },

  getUsers: async (params?: { q?: string; role?: string; status?: string; page?: number; limit?: number }) => {
    return apiClient.get<any, { success: boolean; data: AdminUsersResponse }>('/admin/users', { params });
  },

  updateUserRole: async (userId: string, role: string) => {
    return apiClient.patch<any, { success: boolean; message: string; user: any }>(`/admin/users/${userId}/role`, { role });
  },

  toggleUserBan: async (userId: string, isBanned: boolean) => {
    return apiClient.patch<any, { success: boolean; message: string; user: any }>(`/admin/users/${userId}/ban`, { isBanned });
  },

  createCategory: async (data: { name: string; slug?: string; description?: string; icon?: string }) => {
    return apiClient.post<any, { success: boolean; data: any }>('/admin/categories', data);
  },

  updateCategory: async (id: string, data: { name?: string; slug?: string; description?: string; icon?: string }) => {
    return apiClient.patch<any, { success: boolean; data: any }>(`/admin/categories/${id}`, data);
  },

  deleteCategory: async (id: string) => {
    return apiClient.delete<any, { success: boolean; message: string }>(`/admin/categories/${id}`);
  },

  // Instructor Approval APIs
  getInstructorRequests: async (params?: { status?: 'pending' | 'approved' | 'rejected'; page?: number; limit?: number }) => {
    return apiClient.get<any, { success: boolean; data: { users: InstructorRequestItem[]; pagination: any } }>('/admin/instructor-requests', { params });
  },

  approveInstructor: async (userId: string) => {
    return apiClient.patch<any, { success: boolean; message: string }>(`/admin/instructor-requests/${userId}/approve`);
  },

  rejectInstructor: async (userId: string, reason?: string) => {
    return apiClient.patch<any, { success: boolean; message: string }>(`/admin/instructor-requests/${userId}/reject`, { reason });
  },
};
