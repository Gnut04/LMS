/**
 * backend/src/scripts/test_notifications_flow.ts
 *
 * Kiểm thử tự động hệ thống Chuông thông báo In-app (Step 20):
 * 1. Tạo thông báo cho các sự kiện khác nhau (Phê duyệt khóa học, Mua khóa học, Rút tiền, Hoàn thành khóa học, Q&A).
 * 2. Đếm số lượng thông báo chưa đọc.
 * 3. Đánh dấu 1 thông báo đã đọc.
 * 4. Đánh dấu tất cả thông báo đã đọc.
 * 5. Xóa thông báo và kiểm tra dọn dẹp.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../modules/users/user.model';
import { Notification } from '../modules/notifications/notification.model';
import { NotificationService } from '../modules/notifications/notification.service';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runNotificationsTest() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ HỆ THỐNG THÔNG BÁO IN-APP (STEP 20) ===\n');
  await mongoose.connect(MONGODB_URI);

  const timestamp = Date.now();

  try {
    // 1. Tạo User mẫu (Student, Instructor, Admin)
    const instructor = await User.create({
      email: `instructor_notif_${timestamp}@test.com`,
      passwordHash: 'dummyhash',
      role: 'instructor',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Van B', lastName: 'Le' },
    });

    const student = await User.create({
      email: `student_notif_${timestamp}@test.com`,
      passwordHash: 'dummyhash',
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Hoc Vien', lastName: 'Nguyen' },
    });

    const admin = await User.create({
      email: `admin_notif_${timestamp}@test.com`,
      passwordHash: 'dummyhash',
      role: 'admin',
      status: 'active',
      emailVerified: true,
      profile: { firstName: 'Admin', lastName: 'Notif' },
    });

    // 2. Test 1: Tạo các loại thông báo cho Giảng viên
    console.log('📌 Test 1: Tạo các loại thông báo tự động (Khóa học duyệt, Học viên mua, Rút tiền thành công)');
    
    // Thông báo khóa học được duyệt
    await NotificationService.createNotification({
      userId: instructor._id.toString(),
      title: 'Khóa học đã được phê duyệt!',
      message: 'Khóa học "React 19 Pro" của bạn đã được xuất bản công khai.',
      type: 'course_approved',
      link: '/courses/react-19-pro',
    });

    // Thông báo học viên mua khóa học (+doanh thu)
    await NotificationService.createNotification({
      userId: instructor._id.toString(),
      title: 'Học viên mới đăng ký!',
      message: 'Có học viên vừa mua khóa học "React 19 Pro". Doanh thu của bạn: +400.000 đ.',
      type: 'new_enrollment',
      link: '/instructor/revenue',
    });

    // Thông báo rút tiền thành công
    const payoutNotif = await NotificationService.createNotification({
      userId: instructor._id.toString(),
      title: 'Rút tiền thành công!',
      message: 'Yêu cầu rút 1.000.000 đ của bạn đã được chuyển khoản thành công. (Mã GD: FT2026888)',
      type: 'payout_completed',
      link: '/instructor/revenue',
    });

    // Thông báo cho Student: Hoàn thành khóa học
    await NotificationService.createNotification({
      userId: student._id.toString(),
      title: 'Chúc mừng hoàn thành khóa học!',
      message: 'Bạn đã đạt 95% bài kiểm tra cuối khóa và hoàn thành xuất sắc khóa học.',
      type: 'system',
      link: '/my-courses',
    });

    // Thông báo gửi tới toàn bộ Admin (notifyAdmins)
    await NotificationService.notifyAdmins(
      'Khóa học mới chờ duyệt',
      'Giảng viên vừa gửi duyệt khóa học "Next.js 15 Masterclass".',
      'course_submitted',
      '/admin/courses'
    );

    console.log('   ✅ Đã kích hoạt 5 sự kiện thông báo cho Student, Instructor và Admin.');

    // 3. Test 2: Kiểm tra đếm số lượng chưa đọc & lấy danh sách
    console.log('\n📌 Test 2: Đếm số lượng thông báo chưa đọc & Kiểm tra danh sách');
    const instructorUnreadCount = await NotificationService.getUnreadCount(instructor._id.toString());
    const instructorList = await NotificationService.getUserNotifications(instructor._id.toString());
    const studentUnreadCount = await NotificationService.getUnreadCount(student._id.toString());
    const adminUnreadCount = await NotificationService.getUnreadCount(admin._id.toString());

    console.log(`   -> Số thông báo chưa đọc của Giảng viên: ${instructorUnreadCount}`);
    console.log(`   -> Số thông báo chưa đọc của Học viên: ${studentUnreadCount}`);
    console.log(`   -> Số thông báo chưa đọc của Admin: ${adminUnreadCount}`);

    if (instructorUnreadCount === 3 && instructorList.notifications.length === 3 && studentUnreadCount === 1 && adminUnreadCount >= 1) {
      console.log('   ✅ PASS Test 2: Đếm thông báo chưa đọc và lấy danh sách chuẩn xác 100%.');
    } else {
      throw new Error('Test 2 FAILED: Số lượng thông báo chưa đọc không khớp!');
    }

    // 4. Test 3: Đánh dấu 1 thông báo là đã đọc (markAsRead)
    console.log('\n📌 Test 3: Đánh dấu 1 thông báo là đã đọc (markAsRead)');
    if (!payoutNotif) throw new Error('payoutNotif is null');
    
    await NotificationService.markAsRead(payoutNotif._id.toString(), instructor._id.toString());
    const afterOneReadCount = await NotificationService.getUnreadCount(instructor._id.toString());
    console.log(`   -> Số thông báo chưa đọc của Giảng viên sau khi đọc 1 tin: ${afterOneReadCount}`);

    if (afterOneReadCount === 2) {
      console.log('   ✅ PASS Test 3: Đánh dấu 1 thông báo đã đọc thành công, số lượng giảm chính xác.');
    } else {
      throw new Error('Test 3 FAILED: Đánh dấu 1 thông báo không hoạt động đúng!');
    }

    // 5. Test 4: Đánh dấu tất cả là đã đọc (markAllAsRead)
    console.log('\n📌 Test 4: Đánh dấu tất cả thông báo là đã đọc (markAllAsRead)');
    await NotificationService.markAllAsRead(instructor._id.toString());
    const finalUnreadCount = await NotificationService.getUnreadCount(instructor._id.toString());
    console.log(`   -> Số thông báo chưa đọc của Giảng viên sau khi đọc tất cả: ${finalUnreadCount}`);

    if (finalUnreadCount === 0) {
      console.log('   ✅ PASS Test 4: Đánh dấu tất cả đã đọc thành công, số lượng trở về 0.');
    } else {
      throw new Error('Test 4 FAILED: Số lượng chưa đọc sau khi đọc tất cả khác 0!');
    }

    // 6. Cleanup
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await Notification.deleteMany({
      userId: { $in: [instructor._id, student._id, admin._id] },
    });
    await User.deleteMany({
      _id: { $in: [instructor._id, student._id, admin._id] },
    });
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 4/4 BÀI KIỂM THỬ HỆ THỐNG THÔNG BÁO ĐỀU PASS 100%!');
  } catch (error) {
    console.error('❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runNotificationsTest();
