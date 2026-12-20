/**
 * backend/src/modules/users/user.model.ts
 *
 * WHY this design?
 * - Profile embedded: luôn query cùng user, không cần join
 * - passwordHash: NEVER store plain password
 * - loginAttempts + lockUntil: brute force protection (sẽ dùng ở Auth phase)
 * - emailVerified: bắt buộc verify trước khi học
 * - soft delete (deletedAt): không xóa vĩnh viễn, cần cho audit
 *
 * SECURITY NOTES:
 * - passwordHash field: select: false → không bao giờ trả về trong query thông thường
 * - emailVerificationToken: select: false → ẩn khỏi response
 * - passwordResetToken: select: false → ẩn khỏi response
 */

import { Schema, model, Document, Types } from 'mongoose';
import { Role, ROLES } from '@/common/constants/roles';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IUserProfile {
  firstName: string;
  lastName: string;
  avatar?: string;
  bio?: string;
  phone?: string;
  dateOfBirth?: Date;
  gender?: 'male' | 'female' | 'other';
}

export interface IUser extends Document {
  _id: Types.ObjectId;
  email: string;
  passwordHash: string;
  role: Role;
  status: 'active' | 'inactive' | 'banned' | 'pending_verification';
  profile: IUserProfile;
  // Email verification
  emailVerified: boolean;
  emailVerificationToken?: string | null;
  emailVerificationExpires?: Date | null;
  emailVerificationAttempts: number;
  // Password reset
  passwordResetToken?: string | null;
  passwordResetExpires?: Date | null;
  passwordResetAttempts: number;
  // Security
  otpAttempts: number;
  loginAttempts: number;
  lockUntil?: Date | null;
  lastLoginAt?: Date;
  lastLoginIp?: string;
  // Trạng thái xét duyệt Giảng viên (chỉ dùng khi đăng ký với role instructor)
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  instructorRejectionReason?: string | null;
  // Soft delete
  deletedAt?: Date;
  // Timestamps (added by mongoose)
  createdAt: Date;
  updatedAt: Date;

  // Virtual
  fullName: string;
  isLocked: boolean;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const UserProfileSchema = new Schema<IUserProfile>(
  {
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    avatar: { type: String, default: null },
    bio: { type: String, maxlength: 500, default: null },
    phone: { type: String, default: null },
    dateOfBirth: { type: Date, default: null },
    gender: { type: String, enum: ['male', 'female', 'other'], default: null },
  },
  { _id: false }, // Embedded doc — no separate _id needed
);

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 255,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // ← CRITICAL: never returned in queries by default
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.STUDENT,
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'banned', 'pending_verification'],
      default: 'pending_verification',
    },
    profile: {
      type: UserProfileSchema,
      required: true,
    },

    // Email verification
    emailVerified: { type: Boolean, default: false },
    emailVerificationToken: { type: String, select: false, default: null },
    emailVerificationExpires: { type: Date, select: false, default: null },
    emailVerificationAttempts: { type: Number, select: false, default: 0 },

    // Password reset
    passwordResetToken: { type: String, select: false, default: null },
    passwordResetExpires: { type: Date, select: false, default: null },
    passwordResetAttempts: { type: Number, select: false, default: 0 },

    // Brute force protection
    otpAttempts: { type: Number, select: false, default: 0 },
    loginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },

    // Tracking
    lastLoginAt: { type: Date, default: null },
    lastLoginIp: { type: String, default: null },

    // Trạng thái xét duyệt Giảng viên
    instructorStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    instructorRejectionReason: {
      type: String,
      maxlength: 500,
      default: null,
    },

    // Soft delete
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true, // Auto adds createdAt, updatedAt
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ─── Virtuals ─────────────────────────────────────────────────────────────────

UserSchema.virtual('fullName').get(function () {
  return `${this.profile.firstName} ${this.profile.lastName}`;
});

UserSchema.virtual('isLocked').get(function () {
  return !!(this.lockUntil && this.lockUntil > new Date());
});

// ─── Indexes ──────────────────────────────────────────────────────────────────
// email: unique index already created by `unique: true` in schema
// Additional indexes for common queries:

UserSchema.index({ role: 1 });                    // Filter by role
UserSchema.index({ status: 1 });                  // Filter active users
UserSchema.index({ createdAt: -1 });              // Sort by newest
UserSchema.index({ deletedAt: 1 });               // Soft delete queries
UserSchema.index({ emailVerificationToken: 1 }, { sparse: true }); // Email verify lookup
UserSchema.index({ passwordResetToken: 1 }, { sparse: true });     // Reset lookup

// ─── Model ────────────────────────────────────────────────────────────────────

export const User = model<IUser>('User', UserSchema);
