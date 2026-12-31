/**
 * backend/src/modules/notifications/notification.model.ts
 *
 * Quản lý thông báo trong hệ thống (In-app Notifications) cho Student, Instructor, Admin.
 */

import { Schema, model, Document, Types } from 'mongoose';

export type NotificationType =
  | 'course_approved'
  | 'course_rejected'
  | 'course_submitted'
  | 'new_enrollment'
  | 'payout_requested'
  | 'payout_completed'
  | 'payout_rejected'
  | 'student_passed_quiz'
  | 'qa_question'
  | 'qa_reply'
  | 'course_review'
  | 'system';

export interface INotification extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: [
        'course_approved',
        'course_rejected',
        'course_submitted',
        'new_enrollment',
        'payout_requested',
        'payout_completed',
        'payout_rejected',
        'student_passed_quiz',
        'qa_question',
        'qa_reply',
        'course_review',
        'system',
      ],
      default: 'system',
      index: true,
    },
    link: { type: String, trim: true },
    isRead: { type: Boolean, default: false, index: true },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, isRead: 1 });
// Tự động dọn thông báo quá 90 ngày để tối ưu dung lượng MongoDB
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export const Notification = model<INotification>('Notification', NotificationSchema);
