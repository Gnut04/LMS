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
  tokenHash: string;           // SHA256 hash of the current refresh token
  previousTokenHash?: string;  // SHA256 hash of the previous rotated token (for reuse detection)
  lastRotatedAt?: Date;        // Timestamp of last token rotation
  expiresAt: Date;             // When this session expires
  userAgent?: string;          // Browser/device info for session display
  ip?: string;                 // IP address for security tracking
  isRevoked: boolean;          // Explicitly revoked (logout, FIFO eviction, reuse detection)
  revokedAt?: Date;
  revokedReason?: string;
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
      select: false, // Never return hash in queries by default
    },
    previousTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    lastRotatedAt: {
      type: Date,
      default: null,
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
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // Only createdAt, no updatedAt
  },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

RefreshTokenSchema.index({ userId: 1, isRevoked: 1, expiresAt: 1, createdAt: 1 }); // Active sessions FIFO lookup
RefreshTokenSchema.index({ tokenHash: 1 });                                        // Lookup by current hash
RefreshTokenSchema.index({ previousTokenHash: 1 });                                // Lookup for reuse detection
RefreshTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 },   // ← TTL Index: MongoDB auto-deletes expired docs
);

// ─── Model ────────────────────────────────────────────────────────────────────

export const RefreshToken = model<IRefreshToken>('RefreshToken', RefreshTokenSchema);
