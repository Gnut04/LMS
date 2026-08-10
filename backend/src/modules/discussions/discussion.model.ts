import { Schema, model, Document, Types } from 'mongoose';

export interface IDiscussion extends Document {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  userId: Types.ObjectId;
  content: string;
  parentId?: Types.ObjectId | null;
  isPinned: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DiscussionSchema = new Schema<IDiscussion>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: 'Discussion',
      default: null,
      index: true,
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

DiscussionSchema.index({ lessonId: 1, parentId: 1, createdAt: -1 });

export const Discussion = model<IDiscussion>('Discussion', DiscussionSchema);
