/**
 * backend/src/scripts/test_profile_settings_flow.ts
 *
 * Kiểm thử tự động Quản lý Hồ sơ & Bảo mật tài khoản (Step 21):
 * 1. Lấy thông tin hồ sơ và số liệu thống kê.
 * 2. Cập nhật Họ, Tên, Bio, SĐT, Giới tính, Avatar.
 * 3. Chặn đổi mật khẩu khi sai mật khẩu cũ.
 * 4. Đổi mật khẩu thành công và xác thực đăng nhập bằng mật khẩu mới.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { User } from '../modules/users/user.model';
import { UserService } from '../modules/users/user.service';
import { AuthService } from '../modules/auth/auth.service';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function runProfileSettingsTest() {
  console.log('🧪 === BẮT ĐẦU KIỂM THỬ QUẢN LÝ HỒ SƠ & BẢO MẬT (STEP 21) ===\n');
  await mongoose.connect(MONGODB_URI);

  const timestamp = Date.now();
  const rawPassword = 'OldPassword@123';

  try {
    // 1. Tạo user mẫu
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(rawPassword, salt);

    const user = await User.create({
      email: `user_profile_${timestamp}@test.com`,
      passwordHash,
      role: 'student',
      status: 'active',
      emailVerified: true,
      profile: {
        firstName: 'Nguyen',
        lastName: 'Van A',
        bio: 'Học viên đam mê công nghệ',
        phone: '0987654321',
      },
    });

    console.log(`📌 Tạo user test ID: ${user._id} (${user.email})`);

    // 2. Test 1: Lấy hồ sơ chi tiết (getMyProfile)
    console.log('\n📌 Test 1: Lấy thông tin hồ sơ và số liệu hoạt động');
    const profileRes = await UserService.getMyProfile(user._id.toString());
    console.log(`   -> Full Name: ${profileRes.user.fullName}`);
    console.log(`   -> Bio: ${profileRes.user.profile.bio}`);
    console.log(`   -> Số khóa học đã ghi danh: ${profileRes.stats.enrolledCount}`);

    if (profileRes.user.profile.firstName === 'Nguyen' && profileRes.user.email === user.email) {
      console.log('   ✅ PASS Test 1: Lấy hồ sơ cá nhân chính xác 100%.');
    } else {
      throw new Error('Test 1 FAILED: Dữ liệu hồ sơ trả về không khớp!');
    }

    // 3. Test 2: Cập nhật thông tin cá nhân (updateProfile)
    console.log('\n📌 Test 2: Cập nhật thông tin cá nhân (Họ tên, SĐT, Giới tính, Bio, Avatar)');
    const updatedRes = await UserService.updateProfile(user._id.toString(), {
      firstName: 'Thanh',
      lastName: 'Tran',
      bio: 'Senior Fullstack Developer & AI Engineer',
      phone: '0912345678',
      gender: 'male',
      avatar: 'https://r2.lms.com/avatars/user-avatar.jpg',
    });

    console.log(`   -> Tên sau cập nhật: ${updatedRes.fullName}`);
    console.log(`   -> Bio mới: ${updatedRes.profile.bio}`);
    console.log(`   -> Avatar mới: ${updatedRes.profile.avatar}`);

    if (
      updatedRes.profile.firstName === 'Thanh' &&
      updatedRes.profile.lastName === 'Tran' &&
      updatedRes.profile.phone === '0912345678' &&
      updatedRes.profile.avatar === 'https://r2.lms.com/avatars/user-avatar.jpg'
    ) {
      console.log('   ✅ PASS Test 2: Cập nhật thông tin hồ sơ thành công.');
    } else {
      throw new Error('Test 2 FAILED: Dữ liệu cập nhật không đúng!');
    }

    // 4. Test 3: Chặn đổi mật khẩu khi sai mật khẩu cũ
    console.log('\n📌 Test 3: Kiểm tra bảo mật khi nhập sai mật khẩu hiện tại');
    try {
      await UserService.changePassword(user._id.toString(), {
        currentPassword: 'WrongPassword@999',
        newPassword: 'NewPassword@456',
      });
      throw new Error('Lỗi: Lẽ ra phải chặn khi nhập sai mật khẩu cũ!');
    } catch (err: any) {
      if (err.message === 'Mật khẩu hiện tại không chính xác') {
        console.log('   ✅ PASS Test 3: Đã chặn thành công khi nhập sai mật khẩu cũ.');
      } else {
        throw err;
      }
    }

    // 5. Test 4: Đổi mật khẩu hợp lệ và đăng nhập lại bằng mật khẩu mới
    console.log('\n📌 Test 4: Đổi mật khẩu hợp lệ & Xác thực đăng nhập');
    const newRawPassword = 'NewSecretPassword@789';
    const changeRes = await UserService.changePassword(user._id.toString(), {
      currentPassword: rawPassword,
      newPassword: newRawPassword,
    });
    console.log(`   -> Kết quả đổi mật khẩu: ${changeRes.message}`);

    // Thử đăng nhập lại bằng mật khẩu mới qua AuthService.login
    const loginResult = await AuthService.login(user.email, newRawPassword, '127.0.0.1', 'Jest-Test');
    console.log(`   -> Đăng nhập thành công với Token: ${loginResult.accessToken.slice(0, 20)}...`);

    if (loginResult.user.id.toString() === user._id.toString() && loginResult.accessToken) {
      console.log('   ✅ PASS Test 4: Đổi mật khẩu và đăng nhập bằng mật khẩu mới hoàn toàn chính xác.');
    } else {
      throw new Error('Test 4 FAILED: Không thể đăng nhập bằng mật khẩu mới!');
    }

    // 6. Cleanup
    console.log('\n🧹 Dọn dẹp dữ liệu kiểm thử...');
    await User.findByIdAndDelete(user._id);
    console.log('✅ Đã dọn dẹp sạch dữ liệu tạm.');

    console.log('\n🎉 TOÀN BỘ 4/4 BÀI KIỂM THỬ HỒ SƠ & BẢO MẬT ĐỀU PASS 100%!');
  } catch (error) {
    console.error('❌ Lỗi kiểm thử:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runProfileSettingsTest();
