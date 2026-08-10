import { Schema, model, Document, Types } from 'mongoose';

export type OrderStatus = 'pending' | 'completed' | 'cancelled' | 'failed';

export interface IOrder extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  amount: number;
  status: OrderStatus;
  paymentMethod: string;
  transactionId?: string; // e.g. from VNPay/Stripe
  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled', 'failed'],
      default: 'pending',
    },
    paymentMethod: { type: String, default: 'mock_gateway' },
    transactionId: { type: String },
  },
  { timestamps: true }
);

OrderSchema.index({ userId: 1 });
OrderSchema.index({ courseId: 1 });
OrderSchema.index({ status: 1 });

export const Order = model<IOrder>('Order', OrderSchema);
