/**
 * backend/src/modules/discussions/comment.model.ts
 *
 * Comments on Discussion threads. Supports 1-level nesting (replies).
 *
 * WHY only 1-level nesting (not infinite)?
 * - Infinite nesting → complex UI, complex queries
 * - 1-level: discussion → comment → reply (đủ dùng)
 * - parentId = null → top-level comment
 * - parentId = <id> → reply to a comment
 * - Replies không có replies (enforce in service layer)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IComment extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  discussionId: Types.ObjectId;
  parentId?: Types.ObjectId;   // null = top-level, otherwise = reply
  content: string;
  isReported: boolean;
  reportReason?: string;
  upvotes: number;
  isAccepted: boolean;         // Instructor marks as correct answer
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const CommentSchema = new Schema<IComment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    discussionId: { type: Schema.Types.ObjectId, ref: 'Discussion', required: true },
    parentId: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    content: { type: String, required: true, maxlength: 3000 },
    isReported: { type: Boolean, default: false },
    reportReason: { type: String, maxlength: 500, default: null },
    upvotes: { type: Number, default: 0, min: 0 },
    isAccepted: { type: Boolean, default: false }, // "Best answer"
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

CommentSchema.index({ discussionId: 1, createdAt: 1 });   // Comments in discussion
CommentSchema.index({ parentId: 1 }, { sparse: true });    // Replies to comment
CommentSchema.index({ userId: 1 });
CommentSchema.index({ isReported: 1 }, { sparse: true });  // Moderation queue

// ─── Model ────────────────────────────────────────────────────────────────────

export const Comment = model<IComment>('Comment', CommentSchema);
