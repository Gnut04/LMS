/**
 * backend/src/scripts/test_payouts_flow.ts
 *
 * Kiểm tra luồng doanh thu & rút tiền:
 * 1. Giảng viên có doanh số bán khóa học (Enrollments có price).
 * 2. Tính toán chính xác tỷ lệ 95% giảng viên - 5% phí hạ tầng nền tảng.
 * 3. Giảng viên tạo yêu cầu rút tiền với thông tin ngân hàng.
 * 4. Admin xem danh sách và duyệt chuyển khoản.
 * 5. Số dư khả dụng cập nhật chính xác.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../modules/users/user.model';
import { Course } from '../modules/courses/course.model';
import { Category } from '../modules/courses/category.model';
import { Enrollment } from '../modules/enrollments/enrollment.model';
import { Payout } from '../modules/payouts/payout.model';
import { PayoutService } from '../modules/payouts/payout.service';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runPayoutsTest() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ LUỒNG DOANH THU & RÚT TIỀN GIẢNG VIÊN ===\n');
  await mongoose.connect(MONGODB_URI);

  const timestamp = Date.now();

  try {
    // 1. Tạo Giảng viên và Admin mẫu
    const instructor = await User.create({
      email: `instructor_payout_${timestamp}@test.com`,
      passwordHash: 'dummyhash',
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Van A', lastName: 'Nguyen' },
    });

    const admin = await User.create({
      email: `admin_payout_${timestamp}@test.com`,
      passwordHash: 'dummyhash',
      role: 'admin',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Admin', lastName: 'System' },
    });

    const category = await Category.create({
      name: 'Category Payout ' + timestamp,
      slug: 'cat-payout-' + timestamp,
    });

    // 2. Tạo 1 khóa học giá 500,000 đ
    const course = await Course.create({
      title: 'Khóa học Test Doanh Thu Payout',
      slug: 'khoa-hoc-payout-' + timestamp,
      description: 'Test description cho khóa học payout',
      instructorId: instructor._id,
      categoryId: category._id,
      price: 500000,
      isFree: false,
      status: 'published',
    });

    // 3. Giả lập 2 học viên mua khóa học (Tổng doanh số = 1,000,000 đ)
    await Enrollment.create([
      {
        userId: new mongoose.Types.ObjectId(),
        courseId: course._id,
        status: 'active',
        price: 500000,
        enrolledAt: new Date(),
      },
      {
        userId: new mongoose.Types.ObjectId(),
        courseId: course._id,
        status: 'active',
        price: 500000,
        enrolledAt: new Date(),
      },
    ]);

    // 4. Test phân tích doanh thu
    console.log('📌 Test 1: Tính toán Tỷ lệ Doanh thu 95/5 & Số dư khả dụng');
    const analytics1 = await PayoutService.getInstructorRevenueAnalytics(instructor._id.toString());
    console.log(`   -> Tổng doanh số bán ra (Gross Sales): ${analytics1.totalGrossSales.toLocaleString('vi-VN')} đ`);
    console.log(`   -> Doanh thu Giảng viên (95%): ${analytics1.totalInstructorEarned.toLocaleString('vi-VN')} đ`);
    console.log(`   -> Phí hạ tầng sàn (5%): ${analytics1.totalPlatformFee.toLocaleString('vi-VN')} đ`);
    console.log(`   -> Số dư khả dụng rút: ${analytics1.availableBalance.toLocaleString('vi-VN')} đ`);

    if (
      analytics1.totalGrossSales === 1000000 &&
      analytics1.totalInstructorEarned === 950000 &&
      analytics1.totalPlatformFee === 50000 &&
      analytics1.availableBalance === 950000
    ) {
      console.log('   ✅ PASS Test 1: Tính toán tỷ lệ chia sẻ 95/5 và số dư khả dụng hoàn toàn chính xác.\n');
    } else {
      throw new Error('Test 1 FAILED: Số liệu phân chia doanh thu không khớp!');
    }

    // 5. Test tạo yêu cầu rút 500,000 đ
    console.log('📌 Test 2: Giảng viên tạo Yêu cầu Rút tiền (500,000 đ)');
    const payoutReq = await PayoutService.requestPayout(instructor._id.toString(), {
      amount: 500000,
      bankInfo: {
        bankName: 'Vietcombank',
        accountNumber: '0123456789',
        accountHolderName: 'NGUYEN VAN A',
        branch: 'Hà Nội',
      },
    });
    console.log(`   -> Yêu cầu rút ID: ${payoutReq._id}, Trạng thái: ${payoutReq.status}`);

    const analytics2 = await PayoutService.getInstructorRevenueAnalytics(instructor._id.toString());
    console.log(`   -> Số dư khả dụng sau khi tạo yêu cầu (đã tạm giữ 500,000 đ): ${analytics2.availableBalance.toLocaleString('vi-VN')} đ`);

    if (payoutReq.status === 'pending' && analytics2.availableBalance === 300000 && analytics2.totalPendingPayout === 500000) {
      console.log('   ✅ PASS Test 2: Tạo yêu cầu rút tiền thành công, số dư khả dụng tạm trừ chính xác.\n');
    } else {
      throw new Error('Test 2 FAILED: Số dư khả dụng sau khi tạo yêu cầu không chính xác!');
    }

    // 6. Test Admin duyệt chuyển khoản
    console.log('📌 Test 3: Admin phê duyệt và hoàn tất chuyển khoản');
    const processed = await PayoutService.adminProcessPayout(
      payoutReq._id.toString(),
      admin._id.toString(),
      {
        status: 'completed',
        adminNote: 'FT202608168888 - Đã chuyển khoản qua VCB',
      }
    );
    console.log(`   -> Trạng thái sau duyệt: ${processed.status}, Ghi chú: "${processed.adminNote}"`);

    const analytics3 = await PayoutService.getInstructorRevenueAnalytics(instructor._id.toString());
    console.log(`   -> Tổng số tiền đã rút thành công: ${analytics3.totalPaidOut.toLocaleString('vi-VN')} đ`);
    console.log(`   -> Số dư khả dụng còn lại: ${analytics3.availableBalance.toLocaleString('vi-VN')} đ`);

    if (processed.status === 'completed' && analytics3.totalPaidOut === 500000 && analytics3.availableBalance === 300000) {
      console.log('   ✅ PASS Test 3: Admin duyệt chi trả thành công và ghi nhận lịch sử đầy đủ.\n');
    } else {
      throw new Error('Test 3 FAILED: Xử lý chi trả không chính xác!');
    }

    // 7. Cleanup
    console.log('🧹 Dọn dẹp dữ liệu kiểm thử...');
    await Payout.deleteMany({ instructorId: instructor._id });
    await Enrollment.deleteMany({ courseId: course._id });
    await Course.findByIdAndDelete(course._id);
    await Category.findByIdAndDelete(category._id);
    await User.deleteMany({ _id: { $in: [instructor._id, admin._id] } });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 3/3 BÀI KIỂM THỬ DOANH THU & RÚT TIỀN ĐỀU PASS 100%!');
  } catch (error) {
    console.error('❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runPayoutsTest();
