/**
 * backend/src/modules/system/auditLog.model.ts
 *
 * Audit log: ghi lại mọi hành động quan trọng trong hệ thống.
 *
 * WHY audit logging?
 * - Security: biết ai làm gì, khi nào, từ đâu
 * - Compliance: GDPR yêu cầu audit trail
 * - Debugging: trace lại lỗi production
 * - Forensics: phát hiện unauthorized access
 *
 * IMPORTANT: Audit logs KHÔNG bao giờ bị xóa thủ công
 *   - TTL: tự xóa sau 1 năm (compliance)
 *   - Không có updatedAt (immutable records)
 *
 * changes field:
 * - Chỉ lưu cho UPDATE operations
 * - Format: { field: { before: oldValue, after: newValue } }
 * - NEVER log sensitive fields (password, token)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IAuditLog extends Document {
  _id: Types.ObjectId;
  userId?: Types.ObjectId;      // null for anonymous/system actions
  action: string;               // e.g., 'USER_LOGIN', 'COURSE_PUBLISH'
  resource: string;             // e.g., 'user', 'course', 'enrollment'
  resourceId?: string;
  changes?: Record<string, { before: unknown; after: unknown }>;
  ip?: string;
  userAgent?: string;
  status: 'success' | 'failure';
  errorMessage?: string;
  duration?: number;            // Request duration in ms
  createdAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const AuditLogSchema = new Schema<IAuditLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, required: true, maxlength: 100 },
    resource: { type: String, required: true, maxlength: 50 },
    resourceId: { type: String, default: null },
    changes: { type: Schema.Types.Mixed, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, maxlength: 500, default: null },
    status: { type: String, enum: ['success', 'failure'], required: true },
    errorMessage: { type: String, maxlength: 1000, default: null },
    duration: { type: Number, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // Immutable — no updatedAt
  },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

AuditLogSchema.index({ createdAt: -1 });                      // Time-based queries
AuditLogSchema.index({ userId: 1, createdAt: -1 });           // User activity log
AuditLogSchema.index({ action: 1, createdAt: -1 });           // Filter by action
AuditLogSchema.index({ resource: 1, resourceId: 1 });         // Resource history
AuditLogSchema.index({ status: 1, createdAt: -1 });           // Failed actions
// Auto-delete after 1 year
AuditLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 365 * 24 * 60 * 60 }, // 1 year
);

// ─── Model ────────────────────────────────────────────────────────────────────

export const AuditLog = model<IAuditLog>('AuditLog', AuditLogSchema);
