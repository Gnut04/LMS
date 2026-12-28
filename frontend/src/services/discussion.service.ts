import apiClient from './api';

export interface DiscussionUser {
  _id: string;
  email?: string;
  role: 'student' | 'instructor' | 'admin' | 'super_admin';
  profile?: {
    firstName?: string;
    lastName?: string;
    avatar?: string;
  };
  avatar?: string;
}

export interface DiscussionItem {
  _id: string;
  courseId: string;
  lessonId: string;
  userId: DiscussionUser;
  content: string;
  parentId?: string | null;
  isPinned: boolean;
  replies?: DiscussionItem[];
  replyCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface LessonDiscussionsResponse {
  discussions: DiscussionItem[];
  totalQuestions: number;
  totalCount: number;
}

export interface InstructorInboxItem extends Omit<DiscussionItem, 'courseId' | 'lessonId'> {
  courseId: { _id: string; title: string; slug: string; instructorId?: string } | string;
  lessonId: { _id: string; title: string; order?: number } | string;
  isAnswered: boolean;
}

export interface InstructorInboxResponse {
  items: InstructorInboxItem[];
  courses: Array<{ _id: string; title: string; slug: string }>;
  summary: {
    totalAll: number;
    unansweredCount: number;
    answeredCount: number;
  };
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export const discussionService = {
  getLessonDiscussions: async (lessonId: string) => {
    return apiClient.get<any, { success: boolean; data: LessonDiscussionsResponse }>(
      `/lessons/${lessonId}/discussions`
    );
  },

  getInstructorInbox: async (params?: {
    courseId?: string;
    status?: 'unanswered' | 'answered' | 'all';
    page?: number;
    limit?: number;
  }) => {
    const search = new URLSearchParams();
    if (params?.courseId && params.courseId !== 'all') search.set('courseId', params.courseId);
    if (params?.status) search.set('status', params.status);
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    return apiClient.get<any, { success: boolean; data: InstructorInboxResponse }>(
      `/discussions/instructor/inbox${qs ? `?${qs}` : ''}`
    );
  },

  togglePinDiscussion: async (discussionId: string) => {
    return apiClient.patch<any, { success: boolean; data: DiscussionItem }>(
      `/discussions/${discussionId}/pin`
    );
  },

  createDiscussion: async (
    lessonId: string,
    data: { courseId: string; content: string; parentId?: string }
  ) => {
    return apiClient.post<any, { success: boolean; data: DiscussionItem }>(
      `/lessons/${lessonId}/discussions`,
      data
    );
  },

  deleteDiscussion: async (discussionId: string) => {
    return apiClient.delete<any, { success: boolean; message: string }>(
      `/discussions/${discussionId}`
    );
  },
};
