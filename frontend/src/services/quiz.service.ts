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
  scorePercentage: number;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  detailedResults: Array<{
    questionId: string;
    question: string;
    options: string[];
    userOption: number;
    correctOption: number;
    isCorrect: boolean;
    explanation?: string;
  }>;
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
};
