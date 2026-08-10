/**
 * backend/src/modules/assignments/submission.model.ts
 *
 * Student's submission for an assignment.
 *
 * Status flow:
 *   submitted → graded (instructor scores it)
 *   graded → returned (instructor sends feedback, student can resubmit if allowed)
 *
 * WHY store file metadata separately?
 * - fileUrl: CDN/storage URL
 * - fileName: original filename shown to user
 * - fileSize: validate before upload, display to instructor
 *
 * gradedBy: instructor ID (audit trail)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export type SubmissionStatus = 'submitted' | 'graded' | 'returned';

export interface ISubmission extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  assignmentId: Types.ObjectId;
  courseId: Types.ObjectId;     // Denormalized
  content?: string;             // Text submission
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;            // Bytes
  status: SubmissionStatus;
  score?: number;               // null until graded
  feedback?: string;            // Instructor's feedback
  gradedAt?: Date;
  gradedBy?: Types.ObjectId;    // Instructor who graded
  submittedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const SubmissionSchema = new Schema<ISubmission>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    content: { type: String, maxlength: 50000, default: null },
    fileUrl: { type: String, default: null },
    fileName: { type: String, default: null },
    fileSize: { type: Number, default: null },
    status: {
      type: String,
      enum: ['submitted', 'graded', 'returned'],
      default: 'submitted',
    },
    score: { type: Number, default: null, min: 0 },
    feedback: { type: String, maxlength: 5000, default: null },
    gradedAt: { type: Date, default: null },
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

SubmissionSchema.index({ userId: 1, assignmentId: 1 });         // User's submission
SubmissionSchema.index({ assignmentId: 1 });                    // All submissions for assignment
SubmissionSchema.index({ assignmentId: 1, status: 1 });         // Pending grading
SubmissionSchema.index({ courseId: 1, status: 1 });             // Course submissions to grade
SubmissionSchema.index({ submittedAt: -1 });

// ─── Model ────────────────────────────────────────────────────────────────────

export const Submission = model<ISubmission>('Submission', SubmissionSchema);
