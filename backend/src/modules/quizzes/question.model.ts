/**
 * backend/src/modules/quizzes/question.model.ts
 *
 * Question types:
 * - multiple_choice: 1 đáp án đúng trong nhiều lựa chọn
 * - multiple_answer: nhiều đáp án đúng (checkbox)
 * - true_false: True hoặc False
 * - short_answer: trả lời văn bản ngắn (chấm thủ công)
 *
 * WHY store correctAnswer separately from options?
 * - API response cho students: trả về options nhưng KHÔNG trả về correctAnswer
 *   (chỉ trả về sau khi submit/show results)
 * - select: false trên correctAnswer giúp ẩn khỏi response
 *
 * correctAnswer type:
 * - multiple_choice: string (option id, e.g., "A")
 * - multiple_answer: string[] (["A", "C"])
 * - true_false: boolean
 * - short_answer: string (acceptable answer)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interfaces ────────────────────────────────────────────────────

export type QuestionType = 'multiple_choice' | 'multiple_answer' | 'true_false' | 'short_answer';

export interface IQuestionOption {
  id: string;    // e.g., "A", "B", "C", "D"
  text: string;
}

export interface IQuestion extends Document {
  _id: Types.ObjectId;
  quizId: Types.ObjectId;
  type: QuestionType;
  question: string;
  options?: IQuestionOption[];         // null for true_false, short_answer
  correctAnswer: string | string[] | boolean; // select: false
  explanation?: string;                // Shown after submission
  points: number;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const QuestionOptionSchema = new Schema<IQuestionOption>(
  {
    id: { type: String, required: true },
    text: { type: String, required: true, maxlength: 500 },
  },
  { _id: false },
);

const QuestionSchema = new Schema<IQuestion>(
  {
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
    type: {
      type: String,
      enum: ['multiple_choice', 'multiple_answer', 'true_false', 'short_answer'],
      required: true,
    },
    question: { type: String, required: true, maxlength: 2000 },
    options: { type: [QuestionOptionSchema], default: null },
    correctAnswer: {
      type: Schema.Types.Mixed, // Can be string, string[], or boolean
      required: true,
      select: false, // ← NEVER return correct answer to students in normal queries
    },
    explanation: { type: String, maxlength: 1000, default: null },
    points: { type: Number, default: 1, min: 0 },
    order: { type: Number, required: true, min: 1 },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

QuestionSchema.index({ quizId: 1, order: 1 }); // Questions in quiz, sorted

// ─── Model ────────────────────────────────────────────────────────────────────

export const Question = model<IQuestion>('Question', QuestionSchema);
