/**
 * backend/src/modules/courses/course.model.ts
 *
 * WHY denormalize enrollmentCount, rating, totalLessons?
 * - Tránh N+1 query: mỗi lần load danh sách courses không cần count
 * - Trade-off: phải update khi có enrollment/rating mới
 * - Pattern: "Calculated at write, read fast"
 *
 * WHY store price at enrollment time (in Enrollment model)?
 * - Giá có thể thay đổi sau này
 * - Enrollment phải lưu giá lúc đăng ký → audit, refund
 *
 * Status flow:
 *   draft → pending_review → published
 *                          → archived
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export type CourseLevel = 'beginner' | 'intermediate' | 'advanced' | 'all_levels';
export type CourseStatus = 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';

export interface ICourse extends Document {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  description: string;
  shortDescription?: string;
  thumbnail?: string;
  previewVideo?: string;
  instructorId: Types.ObjectId;
  categoryId: Types.ObjectId;
  level: CourseLevel;
  language: string;
  price: number;
  isFree: boolean;
  status: CourseStatus;
  rejectionReason?: string;
  requirements: string[];
  learningObjectives: string[];
  tags: string[];
  // Denormalized counters (updated on events)
  totalDuration: number;     // Total video duration in seconds
  totalLessons: number;
  enrollmentCount: number;
  rating: number;            // Average rating (0-5)
  ratingCount: number;
  // Timestamps
  publishedAt?: Date;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const CourseSchema = new Schema<ICourse>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, required: true, maxlength: 5000 },
    shortDescription: { type: String, maxlength: 300, default: null },
    thumbnail: { type: String, default: null },
    previewVideo: { type: String, default: null },

    instructorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },

    level: {
      type: String,
      enum: ['beginner', 'intermediate', 'advanced', 'all_levels'],
      default: 'all_levels',
    },
    language: { type: String, default: 'vi', maxlength: 10 },
    price: { type: Number, default: 0, min: 0 },
    isFree: { type: Boolean, default: true },

    status: {
      type: String,
      enum: ['draft', 'pending_review', 'published', 'rejected', 'archived'],
      default: 'draft',
    },
    rejectionReason: { type: String, default: null },

    requirements: [{ type: String, maxlength: 200 }],
    learningObjectives: [{ type: String, maxlength: 200 }],
    tags: [{ type: String, lowercase: true, trim: true }],

    // Denormalized counters
    totalDuration: { type: Number, default: 0 },
    totalLessons: { type: Number, default: 0 },
    enrollmentCount: { type: Number, default: 0 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0 },

    publishedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

CourseSchema.index({ instructorId: 1 });               // Instructor's courses
CourseSchema.index({ categoryId: 1 });                 // By category
CourseSchema.index({ status: 1 });                     // Published courses
CourseSchema.index({ tags: 1 });                       // Tag-based search
CourseSchema.index({ rating: -1 });                    // Sort by rating
CourseSchema.index({ enrollmentCount: -1 });           // Sort by popularity
CourseSchema.index({ createdAt: -1 });                 // Sort by newest
CourseSchema.index({ deletedAt: 1 });                  // Soft delete
// Compound: published courses by category sorted by rating
CourseSchema.index({ status: 1, categoryId: 1, rating: -1 });
// Text search index (language_override avoids clash with our 'language' field 'vi')
CourseSchema.index(
  { title: 'text', description: 'text', tags: 'text' },
  { language_override: 'dummy_lang' }
);

// ─── Middleware ───────────────────────────────────────────────────────────────

// Auto-set isFree when price is 0
CourseSchema.pre('save', function (next) {
  if (this.isModified('price')) {
    this.isFree = this.price === 0;
  }
  next();
});

// ─── Model ────────────────────────────────────────────────────────────────────

export const Course = model<ICourse>('Course', CourseSchema);
