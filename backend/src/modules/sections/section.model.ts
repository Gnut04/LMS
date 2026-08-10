/**
 * backend/src/modules/sections/section.model.ts
 *
 * Section (Module) là nhóm bài học trong một khóa học.
 *
 * Course
 *  └── Section 1: "Giới thiệu"
 *       ├── Lesson 1.1: "Cài đặt môi trường"
 *       └── Lesson 1.2: "Hello World"
 *  └── Section 2: "Căn bản"
 *       └── ...
 *
 * WHY separate collection instead of embedded in Course?
 * - Section có thể được reorder độc lập
 * - Khi thêm section, không cần update toàn bộ course document
 * - Query "tất cả sections của course X" rất phổ biến → index riêng
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface ISection extends Document {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  title: string;
  description?: string;
  order: number;          // Position within course (1, 2, 3...)
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const SectionSchema = new Schema<ISection>(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, maxlength: 500, default: null },
    order: { type: Number, required: true, min: 1 },
    isPublished: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

SectionSchema.index({ courseId: 1, order: 1 }); // Get sections of course, sorted
SectionSchema.index({ courseId: 1 });            // All sections of course

// ─── Model ────────────────────────────────────────────────────────────────────

export const Section = model<ISection>('Section', SectionSchema);
