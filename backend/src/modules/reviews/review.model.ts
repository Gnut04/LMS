import { Schema, model, Document, Types } from 'mongoose';

export interface IInstructorReviewReply {
  content: string;
  repliedAt: Date;
  repliedBy?: Types.ObjectId;
}

export interface IReview extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  rating: number; // 1 to 5
  comment: string;
  instructorReply?: IInstructorReviewReply | null;
  createdAt: Date;
  updatedAt: Date;
}

const InstructorReviewReplySchema = new Schema<IInstructorReviewReply>(
  {
    content: { type: String, required: true, trim: true, maxlength: 1000 },
    repliedAt: { type: Date, default: Date.now },
    repliedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { _id: false }
);

const ReviewSchema = new Schema<IReview>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    instructorReply: {
      type: InstructorReviewReplySchema,
      default: null,
    },
  },
  { timestamps: true }
);

// Mỗi user chỉ được đánh giá 1 lần cho 1 khóa học
ReviewSchema.index({ userId: 1, courseId: 1 }, { unique: true });
ReviewSchema.index({ courseId: 1, createdAt: -1 });

export const Review = model<IReview>('Review', ReviewSchema);
