/**
 * backend/src/modules/quizzes/quizAttempt.model.ts
 *
 * Lưu từng lần làm quiz của user.
 *
 * WHY store answers embedded (not referenced)?
 * - Answers thuộc về attempt này, không share
 * - Luôn query cùng với attempt
 * - Bounded size: max 100 questions × 1 answer mỗi
 *
 * WHY store isCorrect và points trong answer?
 * - Denormalize: tính điểm tại write time, không phải read time
 * - Grade calculation: sum(answer.points) → nhanh hơn tính lại
 *
 * Score = (totalPointsEarned / totalPossiblePoints) × 100
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interfaces ────────────────────────────────────────────────────

export interface IAttemptAnswer {
  questionId: Types.ObjectId;
  answer: string | string[] | number | boolean | null;
  isCorrect?: boolean;    // null for short_answer (manual grading)
  pointsEarned: number;
}

export interface IQuizAttempt extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  quizId: Types.ObjectId;
  courseId: Types.ObjectId;   // Denormalized
  lessonId?: Types.ObjectId;
  answers: IAttemptAnswer[];
  score: number;              // 0-100 percentage
  passed: boolean;
  startedAt: Date;
  completedAt?: Date;
  timeSpent?: number;         // Seconds
  attemptNumber: number;      // 1st, 2nd, 3rd attempt
  createdAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const AttemptAnswerSchema = new Schema<IAttemptAnswer>(
  {
    questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },
    answer: { type: Schema.Types.Mixed, default: null },
    isCorrect: { type: Boolean, default: null },
    pointsEarned: { type: Number, default: 0 },
  },
  { _id: false },
);

const QuizAttemptSchema = new Schema<IQuizAttempt>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', default: null },
    answers: { type: [AttemptAnswerSchema], default: [] },
    score: { type: Number, default: 0, min: 0, max: 100 },
    passed: { type: Boolean, default: false },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    timeSpent: { type: Number, default: null },
    attemptNumber: { type: Number, required: true, min: 1 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

QuizAttemptSchema.index({ userId: 1, quizId: 1 });              // User's attempts on quiz
QuizAttemptSchema.index({ userId: 1, quizId: 1, attemptNumber: -1 }); // Latest attempt
QuizAttemptSchema.index({ quizId: 1, score: -1 });              // Leaderboard
QuizAttemptSchema.index({ courseId: 1, lessonId: 1 });          // Course/Lesson analytics

// ─── Model ────────────────────────────────────────────────────────────────────

export const QuizAttempt = model<IQuizAttempt>('QuizAttempt', QuizAttemptSchema);
