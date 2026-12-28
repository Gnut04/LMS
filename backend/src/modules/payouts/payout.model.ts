/**
 * backend/src/modules/payouts/payout.model.ts
 *
 * Quản lý các yêu cầu rút tiền của Giảng viên (Payout Requests).
 * Tỷ lệ phân chia mặc định: Giảng viên nhận 95%, Phí hạ tầng nền tảng 5%.
 */

import { Schema, model, Document, Types } from 'mongoose';
import { PLATFORM_FEE_RATE, INSTRUCTOR_SHARE_RATE } from '../../common/constants/revenue';

export type PayoutStatus = 'pending' | 'approved' | 'rejected' | 'completed' | 'cancelled';

export interface IBankInfo {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  branch?: string;
}

export interface IPayout extends Document {
  _id: Types.ObjectId;
  instructorId: Types.ObjectId;
  amount: number;               // Tổng số tiền trừ từ số dư
  platformFeeRate: number;      // Tỷ lệ phí hạ tầng sàn (mặc định 0.05 = 5%)
  instructorShareRate: number;  // Tỷ lệ giảng viên nhận (mặc định 0.95 = 95%)
  netAmount: number;            // Số tiền thực chuyển khoản cho giảng viên
  bankInfo: IBankInfo;
  status: PayoutStatus;
  adminNote?: string;           // Mã giao dịch ngân hàng hoặc lý do từ chối
  idempotencyKey?: string;      // Khóa chống tạo trùng yêu cầu rút tiền khi retry
  processedBy?: Types.ObjectId;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const BankInfoSchema = new Schema<IBankInfo>(
  {
    bankName: { type: String, required: true, trim: true },
    accountNumber: { type: String, required: true, trim: true },
    accountHolderName: { type: String, required: true, trim: true },
    branch: { type: String, trim: true },
  },
  { _id: false }
);

const PayoutSchema = new Schema<IPayout>(
  {
    instructorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true, min: 200000 },
    platformFeeRate: { type: Number, default: PLATFORM_FEE_RATE },
    instructorShareRate: { type: Number, default: INSTRUCTOR_SHARE_RATE },
    netAmount: { type: Number, required: true, min: 0 },
    bankInfo: { type: BankInfoSchema, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'completed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    adminNote: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    processedAt: { type: Date },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

PayoutSchema.index({ instructorId: 1, createdAt: -1 });
PayoutSchema.index({ instructorId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const Payout = model<IPayout>('Payout', PayoutSchema);
