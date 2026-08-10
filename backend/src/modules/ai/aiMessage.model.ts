/**
 * backend/src/modules/ai/aiMessage.model.ts
 *
 * Individual messages trong AI conversation.
 *
 * role:
 * - 'user': student's message
 * - 'assistant': AI's response
 * - 'system': system prompt (internal, không show to user)
 *
 * tokens: track token usage cho rate limiting và cost monitoring
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export type AIRole = 'user' | 'assistant' | 'system';

export interface IAIMessage extends Document {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  role: AIRole;
  content: string;
  tokens?: number;           // Token count (for monitoring)
  createdAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const AIMessageSchema = new Schema<IAIMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'AIConversation',
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: true,
    },
    content: { type: String, required: true, maxlength: 10000 },
    tokens: { type: Number, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

AIMessageSchema.index({ conversationId: 1, createdAt: 1 }); // Messages in order

// ─── Model ────────────────────────────────────────────────────────────────────

export const AIMessage = model<IAIMessage>('AIMessage', AIMessageSchema);
