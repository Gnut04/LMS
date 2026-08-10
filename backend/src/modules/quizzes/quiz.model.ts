/**
 * backend/src/modules/quizzes/quiz.model.ts
 *
 * Lưu trữ bộ câu hỏi trắc nghiệm của bài học loại Quiz
 */

import { Schema, model, Document, Types } from 'mongoose';

export interface IQuizQuestion {
  _id?: Types.ObjectId;
  question: string;
  options: string[]; // 4 lựa chọn A, B, C, D
  correctOption: number; // 0, 1, 2, 3
  explanation?: string;
}

export interface IQuiz extends Document {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  title: string;
  description?: string;
  passingScore: number; // 90%
  questions: IQuizQuestion[];
  createdAt: Date;
  updatedAt: Date;
}

const QuizQuestionSchema = new Schema<IQuizQuestion>(
  {
    question: { type: String, required: true, trim: true },
    options: { type: [String], required: true },
    correctOption: { type: Number, required: true, min: 0 },
    explanation: { type: String, default: '' },
  },
  { _id: true }
);

const QuizSchema = new Schema<IQuiz>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    passingScore: { type: Number, default: 90 }, // Yêu cầu 90%
    questions: { type: [QuizQuestionSchema], default: [] },
  },
  { timestamps: true }
);

export const Quiz = model<IQuiz>('Quiz', QuizSchema);
