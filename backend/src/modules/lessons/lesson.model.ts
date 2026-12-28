/**
 * backend/src/modules/lessons/lesson.model.ts
 *
 * Lesson là đơn vị học nhỏ nhất trong hệ thống.
 *
 * WHY discriminated union for content?
 * - Mỗi lesson type có content structure khác nhau
 * - Video lesson: url, duration, provider
 * - Document: fileUrl, fileType
 * - Text: html content
 * - Quiz/Assignment: reference ID
 *
 * WHY store courseId (denormalized)?
 * - section → course là 1 hop
 * - lesson → section → course là 2 hops
 * - Lưu courseId trực tiếp trong lesson → query "all lessons of course" nhanh hơn
 * - Trade-off: phải cập nhật courseId khi lesson chuyển section (hiếm)
 *
 * WHY isPreview?
 * - Cho phép xem thử miễn phí một số bài
 * - Marketing: "xem trước 3 bài đầu"
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interfaces ────────────────────────────────────────────────────

export type LessonType = 'video' | 'document' | 'text' | 'article' | 'quiz' | 'assignment';

export type LessonHlsStatus = 'none' | 'processing' | 'ready' | 'failed';

export interface ILessonContent {
  // Video
  videoUrl?: string;
  videoProvider?: 'upload' | 'youtube' | 'vimeo';
  videoDuration?: number;       // in seconds
  // Encrypted HLS (AES-128)
  hlsUrl?: string | null;
  hlsKeyEnc?: string | null;
  hlsIvHex?: string | null;
  hlsStatus?: LessonHlsStatus;
  // Document
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;            // in bytes
  fileType?: string;            // mime type
  // Text (rich HTML)
  text?: string;
  // Quiz reference
  quizId?: Types.ObjectId;
  // Assignment reference
  assignmentId?: Types.ObjectId;
}

export interface ILesson extends Document {
  _id: Types.ObjectId;
  sectionId: Types.ObjectId;
  courseId: Types.ObjectId;      // Denormalized
  title: string;
  type: LessonType;
  order: number;
  content: ILessonContent;
  isPreview: boolean;            // Viewable without enrollment
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const LessonContentSchema = new Schema<ILessonContent>(
  {
    // Video
    videoUrl: { type: String, default: null },
    videoProvider: { type: String, enum: ['upload', 'youtube', 'vimeo'], default: null },
    videoDuration: { type: Number, default: null },
    // Encrypted HLS (AES-128)
    hlsUrl: { type: String, default: null },
    hlsKeyEnc: { type: String, default: null, select: false },
    hlsIvHex: { type: String, default: null },
    hlsStatus: {
      type: String,
      enum: ['none', 'processing', 'ready', 'failed'],
      default: 'none',
    },
    // Document
    fileUrl: { type: String, default: null },
    fileName: { type: String, default: null },
    fileSize: { type: Number, default: null },
    fileType: { type: String, default: null },
    // Text
    text: { type: String, default: null },
    // References
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', default: null },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', default: null },
  },
  { _id: false },
);

const LessonSchema = new Schema<ILesson>(
  {
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    type: {
      type: String,
      enum: ['video', 'document', 'text', 'article', 'quiz', 'assignment'],
      required: true,
    },
    order: { type: Number, required: true, min: 1 },
    content: { type: LessonContentSchema, default: () => ({}) },
    isPreview: { type: Boolean, default: false },
    isPublished: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

LessonSchema.index({ sectionId: 1, order: 1 }); // Lessons in section, sorted
LessonSchema.index({ courseId: 1 });             // All lessons of a course
LessonSchema.index({ courseId: 1, order: 1 });   // Lessons of course sorted

// ─── Model ────────────────────────────────────────────────────────────────────

export const Lesson = model<ILesson>('Lesson', LessonSchema);
