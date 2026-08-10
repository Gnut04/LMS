/**
 * backend/src/modules/courses/category.model.ts
 *
 * Categories for organizing courses.
 *
 * WHY support parentId (subcategories)?
 * - "Programming > JavaScript > React"
 * - Allows hierarchical organization
 * - parentId = null → top-level category
 *
 * WHY slug?
 * - SEO-friendly URLs: /courses/category/lap-trinh
 * - Stable identifier (name có thể đổi, slug không nên đổi)
 */

import { Schema, model, Document, Types } from 'mongoose';

// ─── TypeScript Interface ─────────────────────────────────────────────────────

export interface ICategory extends Document {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  icon?: string;            // Icon class or URL
  parentId?: Types.ObjectId; // null = top-level
  order: number;            // Display order
  isActive: boolean;
  courseCount: number;      // Denormalized for performance (updated on enrollment)
  createdAt: Date;
  updatedAt: Date;
}

// ─── Mongoose Schema ──────────────────────────────────────────────────────────

const CategorySchema = new Schema<ICategory>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: { type: String, maxlength: 500, default: null },
    icon: { type: String, default: null },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    courseCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

CategorySchema.index({ parentId: 1 });        // Get subcategories
CategorySchema.index({ isActive: 1, order: 1 }); // Active categories sorted


// ─── Model ────────────────────────────────────────────────────────────────────

export const Category = model<ICategory>('Category', CategorySchema);
