/**
 * backend/src/modules/payouts/instructorWallet.model.ts
 *
 * Lưu trữ số dư đang được giữ chỗ (reservedBalance) theo từng Giảng viên
 * để thực hiện khóa nguyên tử (atomic reservation) chống Race Condition / Double-Spend khi rút tiền.
 */
import { Schema, model, Document, Types } from 'mongoose';

export interface IInstructorWallet extends Document {
  _id: Types.ObjectId;
  instructorId: Types.ObjectId;
  reservedBalance: number;
  paidOutBalance: number;
  createdAt: Date;
  updatedAt: Date;
}

const InstructorWalletSchema = new Schema<IInstructorWallet>(
  {
    instructorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    reservedBalance: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    paidOutBalance: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true }
);

export const InstructorWallet = model<IInstructorWallet>('InstructorWallet', InstructorWalletSchema);
