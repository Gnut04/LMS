import { Schema, model, Document, Types } from 'mongoose';

export type OrderStatus = 'pending' | 'completed' | 'cancelled' | 'failed' | 'refunded';

export interface IOrder extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  amount: number;
  status: OrderStatus;
  paymentMethod: string;
  orderCode?: string;
  transactionId?: string; // e.g. from VNPay/Stripe
  refundReason?: string;
  refundedAt?: Date;
  refundedBy?: Types.ObjectId;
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
      enum: ['pending', 'completed', 'cancelled', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentMethod: { type: String, default: 'mock_gateway' },
    orderCode: { type: String, uppercase: true, trim: true },
    transactionId: { type: String },
    refundReason: { type: String, maxlength: 500, default: null },
    refundedAt: { type: Date, default: null },
    refundedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

OrderSchema.pre('validate', function (next) {
  if (!this.orderCode && this._id) {
    this.orderCode = this._id.toString().slice(-8).toUpperCase();
  }
  next();
});

OrderSchema.index({ userId: 1 });
OrderSchema.index({ courseId: 1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ orderCode: 1, status: 1 });
OrderSchema.index({ transactionId: 1 }, { unique: true, sparse: true });

export const Order = model<IOrder>('Order', OrderSchema);
