/**
 * backend/src/modules/assignments/assignment.model.ts
 *
 * Assignment (bài tập) khác Quiz:
 * - Quiz: auto-graded, multiple choice
 * - Assignment: instructor-graded, file/text submission
 *
 * submissionType:
 * - 'file': nộp file (PDF, code zip, etc.)
 * - 'text': viết trực tiếp trong trình soạn thảo
 * - 'both': có thể nộp cả hai
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export type SubmissionType = 'file' | 'text' | 'both';

export interface IAssignment extends Document {
  _id: Types.ObjectId;
  lessonId: Types.ObjectId;
  courseId: Types.ObjectId;     // Denormalized
  title: string;
  description: string;
  instructions?: string;        // Detailed instructions (rich text)
  deadline?: Date;
  maxScore: number;
  submissionType: SubmissionType;
  allowedFileTypes?: string[];  // e.g., ['.pdf', '.zip', '.py']
  maxFileSize?: number;         // MB
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const AssignmentSchema = new Schema<IAssignment>(
  {
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, maxlength: 2000 },
    instructions: { type: String, maxlength: 10000, default: null },
    deadline: { type: Date, default: null },
    maxScore: { type: Number, default: 100, min: 1 },
    submissionType: {
      type: String,
      enum: ['file', 'text', 'both'],
      default: 'both',
    },
    allowedFileTypes: { type: [String], default: null },
    maxFileSize: { type: Number, default: 50 }, // 50MB default
    isPublished: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

AssignmentSchema.index({ lessonId: 1 });
AssignmentSchema.index({ courseId: 1 });
AssignmentSchema.index({ deadline: 1 }, { sparse: true }); // Upcoming deadlines

// ─── Model ────────────────────────────────────────────────────────────────────

export const Assignment = model<IAssignment>('Assignment', AssignmentSchema);
