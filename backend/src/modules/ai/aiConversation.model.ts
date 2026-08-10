/**
 * backend/src/modules/ai/aiConversation.model.ts
 *
 * AI conversation session (container for AI messages).
 *
 * WHY separate Conversation và Message?
 * - Conversation: metadata (title, user, course context)
 * - Message: actual chat content
 * - Mỗi conversation có N messages
 * - Có thể search conversation by title, list conversations
 *
 * courseId optional:
 * - null = general AI assistant
 * - <id> = AI trợ lý cho khóa học cụ thể
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface IAIConversation extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId?: Types.ObjectId;   // null = general assistant
  title: string;               // Auto-generated from first message
  messageCount: number;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const AIConversationSchema = new Schema<IAIConversation>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    title: { type: String, required: true, maxlength: 200 },
    messageCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

AIConversationSchema.index({ userId: 1, updatedAt: -1 });   // User's recent conversations
AIConversationSchema.index({ userId: 1, courseId: 1 });     // Course-specific conversations

// ─── Model ────────────────────────────────────────────────────────────────────

export const AIConversation = model<IAIConversation>('AIConversation', AIConversationSchema);
