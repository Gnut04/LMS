/**
 * backend/src/modules/coupons/coupon.model.ts
 *
 * Mã giảm giá do Giảng viên tạo cho các khóa học trả phí của chính mình.
 */

import { Schema, model, Document, Types } from 'mongoose';

export type CouponDiscountType = 'percentage' | 'fixed';

export interface ICoupon extends Document {
  _id: Types.ObjectId;
  code: string;
  instructorId: Types.ObjectId;
  courseIds: Types.ObjectId[];
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  maxUses: number;
  usedCount: number;
  usedBy: Types.ObjectId[];
  startsAt: Date;
  expiresAt: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const CouponSchema = new Schema<ICoupon>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9_-]{3,30}$/,
    },
    instructorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    courseIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Course', required: true }],
      required: true,
      validate: {
        validator: (arr: Types.ObjectId[]) => Array.isArray(arr) && arr.length > 0,
        message: 'Mã giảm giá phải áp dụng cho ít nhất 1 khóa học.',
      },
    },
    discountType: {
      type: String,
      enum: ['percentage', 'fixed'],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 1,
    },
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: 1000,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxUses: {
      type: Number,
      required: true,
      min: 1,
    },
    usedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    usedBy: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    startsAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

CouponSchema.index({ instructorId: 1, createdAt: -1 });
CouponSchema.index({ courseIds: 1, isActive: 1 });

export const Coupon = model<ICoupon>('Coupon', CouponSchema);
