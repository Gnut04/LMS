/**
 * backend/src/modules/progress/progress.model.ts
 *
 * Tracking tiến độ học từng bài của user.
 *
 * WHY track per-lesson instead of course-level only?
 * - Resume từ đúng bài đang học
 * - Show percentage per section
 * - Course: verify 100% completion
 *
 * WHY store courseId (denormalized)?
 * - "Tất cả lessons hoàn thành trong course X" là query phổ biến
 * - Không cần join lesson → section → course
 *
 * Progress percentage calculation:
 *   courseProgress = (completedLessons / totalLessons) * 100
 *   Calculated in service layer, not stored (avoid stale data)
 *
 * WHY videoProgress and lastPosition?
 * - Video resume: "Tiếp tục từ 1:23:45"
 * - videoProgress: 0-100 percentage
 * - lastPosition: giây cuối đã xem (để resume)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IProgress extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;     // Denormalized for efficient queries
  lessonId: Types.ObjectId;
  completed: boolean;
  completedAt?: Date;
  videoProgress?: number;       // 0-100 percentage watched
  lastPosition?: number;        // Video position in seconds
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const ProgressSchema = new Schema<IProgress>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
    videoProgress: { type: Number, default: 0, min: 0, max: 100 },
    lastPosition: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

// CRITICAL: unique — one progress record per user per lesson
ProgressSchema.index({ userId: 1, courseId: 1, lessonId: 1 }, { unique: true });

ProgressSchema.index({ userId: 1, courseId: 1 });   // User's progress in course
ProgressSchema.index({ lessonId: 1 });               // All users' progress on lesson
// Count completed lessons in course efficiently
ProgressSchema.index({ userId: 1, courseId: 1, completed: 1 });

// ─── Model ────────────────────────────────────────────────────────────────────

export const Progress = model<IProgress>('Progress', ProgressSchema);
