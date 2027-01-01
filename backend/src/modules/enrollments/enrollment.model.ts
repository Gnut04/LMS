/**
 * backend/src/modules/enrollments/enrollment.model.ts
 *
 * Enrollment là bằng chứng user đã đăng ký khóa học.
 *
 * WHY unique compound index { userId, courseId }?
 * - Một user chỉ được enroll một khóa học 1 lần
 * - MongoDB enforces this at DB level (không cần check trong code)
 *
 * WHY store price at enrollment time?
 * - Giá khóa học có thể thay đổi
 * - Cần biết user đã trả bao nhiêu (refund, analytics)
 * - Historical record không bị ảnh hưởng khi course đổi giá
 *
 * Status flow:
 *   active → completed (đã hoàn thành 100%)
 *   active → cancelled (hoàn tiền)
 *   active → expired (hết hạn nếu có time-limited enrollment)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export type EnrollmentStatus = 'active' | 'completed' | 'cancelled' | 'expired';

export interface IEnrollment extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  status: EnrollmentStatus;
  enrolledAt: Date;
  completedAt?: Date;
  expiresAt?: Date;            // null = lifetime access
  lastAccessedAt?: Date;
  paymentId?: string;          // Reference to payment system
  price: number;               // Price paid at enrollment (historical finalAmount)
  orderId?: Types.ObjectId | null;
  originalPrice?: number | null;
  discountAmount?: number | null;
  couponCode?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const EnrollmentSchema = new Schema<IEnrollment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    status: {
      type: String,
      enum: ['active', 'completed', 'cancelled', 'expired'],
      default: 'active',
    },
    enrolledAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    lastAccessedAt: { type: Date, default: null },
    paymentId: { type: String, default: null },
    price: { type: Number, required: true, min: 0 },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    originalPrice: { type: Number, default: null, min: 0 },
    discountAmount: { type: Number, default: null, min: 0 },
    couponCode: { type: String, uppercase: true, trim: true, default: null },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

// CRITICAL: unique constraint — one enrollment per user per course
EnrollmentSchema.index({ userId: 1, courseId: 1 }, { unique: true });

EnrollmentSchema.index({ userId: 1 });               // User's enrollments
EnrollmentSchema.index({ courseId: 1 });             // Course's students
EnrollmentSchema.index({ status: 1 });               // Filter by status
EnrollmentSchema.index({ enrolledAt: -1 });          // Sort by newest
// Compound: active enrollments of a user sorted by last access
EnrollmentSchema.index({ userId: 1, status: 1, lastAccessedAt: -1 });

// ─── Model ────────────────────────────────────────────────────────────────────

export const Enrollment = model<IEnrollment>('Enrollment', EnrollmentSchema);
