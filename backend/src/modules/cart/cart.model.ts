/**
 * backend/src/modules/cart/cart.model.ts
 *
 * Giỏ hàng đa khóa học của học viên.
 * Không lưu cứng giá tiền trong Cart — luôn đọc giá real-time từ Course.price.
 */

import { Schema, model, Document, Types } from 'mongoose';

export interface ICartItem {
  courseId: Types.ObjectId;
  addedAt: Date;
}

export interface ICart extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  items: ICartItem[];
  createdAt: Date;
  updatedAt: Date;
}

const CartItemSchema = new Schema<ICartItem>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CartSchema = new Schema<ICart>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: { type: [CartItemSchema], default: [] },
  },
  { timestamps: true }
);

export const Cart = model<ICart>('Cart', CartSchema);
