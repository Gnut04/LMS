import { Schema, model, Document, Types } from 'mongoose';

export type OrderStatus = 'pending' | 'completed' | 'cancelled' | 'failed' | 'refunded';

export interface IOrderItem {
  courseId: Types.ObjectId;
  instructorId: Types.ObjectId;
  originalPrice: number;
  discountAmount: number;
  finalAmount: number;
  couponId?: Types.ObjectId | null;
  couponCode?: string | null;
  platformFee: number;
  instructorEarned: number;
}

export interface IOrder extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId; // Giữ tương thích ngược (luôn trỏ tới items[0].courseId)
  items: IOrderItem[];
  subtotal: number;
  discountAmount: number;
  amount: number; // Tổng finalAmount thực thu khớp cổng thanh toán & IPN
  status: OrderStatus;
  paymentMethod: string;
  orderCode?: string;
  transactionId?: string;
  couponsReserved: boolean;
  reservedCouponIds: Types.ObjectId[];
  refundReason?: string;
  refundedAt?: Date;
  refundedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const OrderItemSchema = new Schema<IOrderItem>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    instructorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    originalPrice: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    finalAmount: { type: Number, required: true, min: 0 },
    couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', default: null },
    couponCode: { type: String, uppercase: true, trim: true, default: null },
    platformFee: { type: Number, default: 0, min: 0 },
    instructorEarned: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const OrderSchema = new Schema<IOrder>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    items: { type: [OrderItemSchema], default: [] },
    subtotal: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentMethod: { type: String, default: 'mock_gateway' },
    orderCode: { type: String, uppercase: true, trim: true },
    transactionId: { type: String },
    couponsReserved: { type: Boolean, default: false },
    reservedCouponIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Coupon' }], default: [] },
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
  if ((this.subtotal === undefined || this.subtotal === 0) && this.amount > 0 && (!this.items || this.items.length === 0)) {
    this.subtotal = this.amount;
  }
  next();
});

OrderSchema.index({ userId: 1 });
OrderSchema.index({ courseId: 1 });
OrderSchema.index({ 'items.courseId': 1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ orderCode: 1, status: 1 });
OrderSchema.index({ transactionId: 1 }, { unique: true, sparse: true });

export const Order = model<IOrder>('Order', OrderSchema);
