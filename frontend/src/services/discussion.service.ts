import apiClient from './api';

export interface DiscussionUser {
  _id: string;
  email: string;
  role: 'student' | 'instructor' | 'admin' | 'super_admin';
  profile?: {
    firstName?: string;
    lastName?: string;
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

export const discussionService = {
  getLessonDiscussions: async (lessonId: string) => {
    return apiClient.get<any, { success: boolean; data: LessonDiscussionsResponse }>(
      `/lessons/${lessonId}/discussions`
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
