/**
 * backend/src/modules/system/auditLog.service.ts
 *
 * Dịch vụ ghi nhận và truy vấn Nhật ký Kiểm toán (AuditLog).
 * - Bọc try/catch khi ghi để không bao giờ làm lỗi luồng nghiệp vụ chính.
 * - Tự động lọc sạch các trường nhạy cảm (password, passwordHash, token, otp, secret).
 */

import { Types } from 'mongoose';
import { AuditLog } from './auditLog.model';
import { logger } from '../../utils/logger';
import { Errors } from '../../common/errors/AppError';

export const AUDIT_ACTIONS = {
  COURSE_APPROVE: 'COURSE_APPROVE',
  COURSE_REJECT: 'COURSE_REJECT',
  COURSE_UNPUBLISH: 'COURSE_UNPUBLISH',
  INSTRUCTOR_APPROVE: 'INSTRUCTOR_APPROVE',
  INSTRUCTOR_REJECT: 'INSTRUCTOR_REJECT',
  USER_ROLE_CHANGE: 'USER_ROLE_CHANGE',
  USER_BAN_TOGGLE: 'USER_BAN_TOGGLE',
  PAYOUT_PROCESS: 'PAYOUT_PROCESS',
  CATEGORY_CREATE: 'CATEGORY_CREATE',
  CATEGORY_UPDATE: 'CATEGORY_UPDATE',
  CATEGORY_DELETE: 'CATEGORY_DELETE',
  CATEGORY_REASSIGN_DELETE: 'CATEGORY_REASSIGN_DELETE',
  ORDER_REFUND: 'ORDER_REFUND',
  REVIEW_DELETE: 'REVIEW_DELETE',
  DISCUSSION_DELETE: 'DISCUSSION_DELETE',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS] | string;

export interface AuditRecordInput {
  userId?: string | Types.ObjectId | null;
  action: AuditAction;
  resource: string;
  resourceId?: string | null;
  changes?: Record<string, any> | null;
  ip?: string | null;
  userAgent?: string | null;
  status?: 'success' | 'failure';
  errorMessage?: string | null;
  duration?: number | null;
}

const SENSITIVE_KEY_PATTERN = /(password|passwordhash|token|otp|secret)/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export function sanitizeAuditPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[Truncated]';

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Types.ObjectId) return value.toString();

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditPayload(item, depth + 1));
  }

  if (typeof value === 'object') {
    const cleanObj: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      cleanObj[key] = sanitizeAuditPayload(val, depth + 1);
    }
    return cleanObj;
  }

  return value;
}

export class AuditLogService {
  /**
   * Ghi bản ghi AuditLog an toàn (non-throwing)
   */
  static async record(input: AuditRecordInput): Promise<void> {
    try {
      const sanitizedChanges =
        input.changes !== undefined && input.changes !== null
          ? (sanitizeAuditPayload(input.changes) as Record<string, any>)
          : null;

      await AuditLog.create({
        userId: input.userId ? new Types.ObjectId(input.userId.toString()) : null,
        action: String(input.action).slice(0, 100),
        resource: String(input.resource).slice(0, 50),
        resourceId: input.resourceId ? String(input.resourceId) : null,
        changes: sanitizedChanges,
        ip: input.ip ? String(input.ip).slice(0, 100) : null,
        userAgent: input.userAgent ? String(input.userAgent).slice(0, 500) : null,
        status: input.status || 'success',
        errorMessage: input.errorMessage ? String(input.errorMessage).slice(0, 1000) : null,
        duration: typeof input.duration === 'number' ? input.duration : null,
      });
    } catch (err: any) {
      logger.warn(`[AuditLogService] Không thể ghi audit log (${input.action}): ${err?.message || err}`);
    }
  }

  /**
   * Truy vấn danh sách AuditLog cho Super Admin (phân trang + bộ lọc theo múi giờ Việt Nam)
   */
  static async getAuditLogs(query: any) {
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 20));
    const filter: Record<string, any> = {};

    if (typeof query?.action === 'string' && query.action.trim() && query.action !== 'all') {
      filter.action = query.action.trim();
    }

    if (typeof query?.resource === 'string' && query.resource.trim() && query.resource !== 'all') {
      filter.resource = query.resource.trim();
    }

    if (typeof query?.status === 'string' && ['success', 'failure'].includes(query.status)) {
      filter.status = query.status;
    }

    if (typeof query?.userId === 'string' && query.userId.trim()) {
      const uid = query.userId.trim();
      if (!OBJECT_ID_RE.test(uid)) {
        throw Errors.badRequest('Mã người thực hiện (userId) không hợp lệ');
      }
      filter.userId = new Types.ObjectId(uid);
    }

    const fromStr = typeof query?.from === 'string' ? query.from.trim() : '';
    const toStr = typeof query?.to === 'string' ? query.to.trim() : '';

    if (fromStr || toStr) {
      filter.createdAt = {};
      if (fromStr) {
        if (!ISO_DATE_RE.test(fromStr)) {
          throw Errors.badRequest('Định dạng ngày bắt đầu (from) không hợp lệ (yêu cầu YYYY-MM-DD)');
        }
        filter.createdAt.$gte = new Date(`${fromStr}T00:00:00.000+07:00`);
      }
      if (toStr) {
        if (!ISO_DATE_RE.test(toStr)) {
          throw Errors.badRequest('Định dạng ngày kết thúc (to) không hợp lệ (yêu cầu YYYY-MM-DD)');
        }
        filter.createdAt.$lte = new Date(`${toStr}T23:59:59.999+07:00`);
      }
    }

    const skip = (page - 1) * limit;
    const [total, logs] = await Promise.all([
      AuditLog.countDocuments(filter),
      AuditLog.find(filter)
        .populate('userId', 'email role profile.firstName profile.lastName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    return {
      logs,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
