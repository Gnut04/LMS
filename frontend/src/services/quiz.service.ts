/**
 * frontend/src/services/quiz.service.ts
 */

import apiClient from './api';

export interface QuizQuestionItem {
  _id?: string;
  question: string;
  options: string[];
  correctOption?: number;
  explanation?: string;
}

export interface QuizData {
  _id: string;
  courseId: string;
  lessonId: string;
  title: string;
  description?: string;
  passingScore: number;
  questions: QuizQuestionItem[];
}

export interface QuizSubmitResult {
  attemptId?: string;
  attemptNumber?: number;
  scorePercentage: number;
  passed: boolean;
  courseCompleted?: boolean;
  correctCount: number;
  totalQuestions: number;
  passingScore?: number;
  completedAt?: string;
  canRevealAnswers?: boolean;
  detailedResults: Array<{
    questionId: string;
    question: string;
    options: string[];
    userOption: number;
    correctOption?: number;
    isCorrect: boolean;
    explanation?: string;
  }>;
}

export interface QuizAttemptItem {
  _id: string;
  attemptNumber: number;
  score: number;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  completedAt?: string;
  createdAt: string;
}

export interface QuizAttemptsResponse {
  attempts: QuizAttemptItem[];
  summary: {
    totalAttempts: number;
    bestScore: number;
    hasPassed: boolean;
  };
  latestAttemptId?: string | null;
  latestPassedAttemptId?: string | null;
}

export const quizService = {
  /**
   * Lấy bộ câu hỏi bài kiểm tra
   */
  async getQuiz(lessonId: string): Promise<QuizData> {
    const res: any = await apiClient.get(`/quizzes/lesson/${lessonId}`);
    return res?.data || res;
  },

  /**
   * Giảng viên lưu bộ câu hỏi
   */
  async saveQuiz(
    lessonId: string,
    data: {
      title?: string;
      description?: string;
      passingScore?: number;
      questions: QuizQuestionItem[];
    }
  ): Promise<any> {
    const res: any = await apiClient.post(`/quizzes/lesson/${lessonId}`, data);
    return res?.data || res;
  },

  /**
   * Học viên nộp bài làm trắc nghiệm
   */
  async submitQuiz(
    lessonId: string,
    answers: Record<string, number>
  ): Promise<QuizSubmitResult> {
    const res: any = await apiClient.post(`/quizzes/lesson/${lessonId}/submit`, { answers });
    return res?.data || res;
  },

  /**
   * Học viên xem lịch sử các lượt làm bài kiểm tra của chính mình
   */
  async getMyAttempts(lessonId: string): Promise<QuizAttemptsResponse> {
    const res: any = await apiClient.get(`/quizzes/lesson/${lessonId}/my-attempts`);
    return (
      res?.data || {
        attempts: [],
        summary: { totalAttempts: 0, bestScore: 0, hasPassed: false },
        latestAttemptId: null,
        latestPassedAttemptId: null,
      }
    );
  },

  /**
   * Học viên xem chi tiết 1 lượt làm bài kiểm tra của chính mình (Strict Answer Reveal)
   */
  async getMyAttemptDetail(lessonId: string, attemptId: string): Promise<QuizSubmitResult> {
    const res: any = await apiClient.get(`/quizzes/lesson/${lessonId}/my-attempts/${attemptId}`);
    return res?.data || res;
  },
};
