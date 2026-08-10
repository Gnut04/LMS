/**
 * backend/src/modules/auth/refreshToken.model.ts
 *
 * WHY store refresh tokens in DB?
 * - Để có thể revoke (logout, stolen token detection)
 * - Nếu lưu trong cookie đơn thuần → không thể logout từ tất cả devices
 * - Nếu lưu token thẳng → nếu DB bị breach, token bị lộ → dùng HASH
 *
 * WHY store hash instead of token?
 * - Refresh token giống password: lưu hash, so sánh hash
 * - tokenHash = SHA256(refreshToken) → nếu DB bị breach, attacker có hash
 *   nhưng không thể dùng hash để auth (cần token gốc)
 *
 * Token Rotation:
 * - Mỗi lần refresh → tạo RT mới + revoke RT cũ
 * - Nếu RT cũ được dùng lại → possible token theft → revoke ALL tokens của user
 *
 * TTL Index:
 * - MongoDB tự động xóa documents có expiresAt < current time
 * - Không cần cronjob để cleanup expired tokens
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IRefreshToken extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;       // SHA256 hash of the actual refresh token
  expiresAt: Date;         // When this token expires
  userAgent?: string;      // Browser/device info for session display
  ip?: string;             // IP address for security tracking
  isRevoked: boolean;      // Explicitly revoked (logout, rotation)
  createdAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const RefreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false, // Never return hash in queries
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    userAgent: {
      type: String,
      default: null,
    },
    ip: {
      type: String,
      default: null,
    },
    isRevoked: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // Only createdAt, no updatedAt
  },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

RefreshTokenSchema.index({ userId: 1 });                        // Find all tokens of a user
RefreshTokenSchema.index({ tokenHash: 1 });                     // Lookup by hash
RefreshTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 },   // ← TTL Index: MongoDB auto-deletes expired docs
);

// ─── Model ────────────────────────────────────────────────────────────────────

export const RefreshToken = model<IRefreshToken>('RefreshToken', RefreshTokenSchema);
