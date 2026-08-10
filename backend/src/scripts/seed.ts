import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { User } from '../modules/users/user.model';
import { Category } from '../modules/courses/category.model';
import { Course } from '../modules/courses/course.model';
import { Section } from '../modules/sections/section.model';
import { Lesson } from '../modules/lessons/lesson.model';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

const seedData = async () => {
  try {
    console.log('Đang kết nối MongoDB...');
    await mongoose.connect(MONGODB_URI);
    console.log('Kết nối thành công!');

    // 1. Clear existing data (optional, but good for fresh seed)
    console.log('Xóa dữ liệu cũ...');
    await Course.deleteMany({});
    await Category.deleteMany({});
    await Section.deleteMany({});
    await Lesson.deleteMany({});
    // Don't delete all users, just find or create an instructor

    // 2. Create Instructor
    const passwordHash = await bcrypt.hash('123456', 10);
    let instructor = await User.findOne({ email: 'instructor@lms.com' });
    if (!instructor) {
      instructor = await User.create({
        email: 'instructor@lms.com',
        passwordHash: passwordHash,
        role: 'instructor',
        profile: {
          firstName: 'John',
          lastName: 'Doe'
        }
      });
      console.log('Tạo Instructor thành công!');
    } else {
      console.log('Instructor đã tồn tại.');
    }

    // 3. Create Categories
    const catIT = await Category.create({ name: 'Công nghệ thông tin', slug: 'cntt', description: 'Các khóa học IT' });
    const catBiz = await Category.create({ name: 'Kinh doanh', slug: 'business', description: 'Khởi nghiệp & Quản lý' });
    const catDesign = await Category.create({ name: 'Thiết kế', slug: 'design', description: 'Đồ họa & UI/UX' });

    // 4. Create Courses
    const courses = [
      {
        title: 'Mastering React 18: Từ Cơ bản đến Nâng cao',
        slug: 'mastering-react-18',
        description: 'Học ReactJS mới nhất với Hooks, Context API, Redux và Next.js.',
        thumbnailUrl: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&q=80',
        price: 499000,
        status: 'published',
        instructorId: instructor._id,
        categoryId: catIT._id
      },
      {
        title: 'Node.js & Express - Xây dựng RESTful API',
        slug: 'nodejs-express-api',
        description: 'Làm chủ Backend với Node.js, Express, MongoDB và JWT Authentication.',
        thumbnailUrl: 'https://images.unsplash.com/photo-1627398246734-d8ddf33e08f1?w=800&q=80',
        price: 599000,
        status: 'published',
        instructorId: instructor._id,
        categoryId: catIT._id
      },
      {
        title: 'UI/UX Design Thực chiến với Figma',
        slug: 'ui-ux-figma',
        description: 'Trở thành Designer chuyên nghiệp, học cách thiết kế Web và App.',
        thumbnailUrl: 'https://images.unsplash.com/photo-1561070791-2526d30994b5?w=800&q=80',
        price: 399000,
        status: 'published',
        instructorId: instructor._id,
        categoryId: catDesign._id
      },
      {
        title: 'Kỹ năng Thuyết trình & Đàm phán',
        slug: 'presentation-skills',
        description: 'Rèn luyện sự tự tin khi nói trước đám đông và kỹ thuật thuyết phục.',
        thumbnailUrl: 'https://images.unsplash.com/photo-1552664730-d307ca884978?w=800&q=80',
        price: 0, // Miễn phí
        status: 'published',
        instructorId: instructor._id,
        categoryId: catBiz._id
      }
    ];

    const insertedCourses = await Course.insertMany(courses);
    console.log(`Đã tạo ${insertedCourses.length} khóa học!`);

    // 5. Create Sections and Lessons for the first course (React)
    const reactCourseId = insertedCourses[0]._id;
    
    const section1 = await Section.create({
      courseId: reactCourseId,
      title: 'Phần 1: Giới thiệu',
      order: 1,
      isPublished: true
    });

    await Lesson.create([
      {
        sectionId: section1._id,
        courseId: reactCourseId,
        title: '1. React là gì?',
        type: 'text',
        content: { text: 'Tổng quan về React và thư viện UI.' },
        order: 1,
        isPreview: true,
        isPublished: true
      },
      {
        sectionId: section1._id,
        courseId: reactCourseId,
        title: '2. Cài đặt môi trường',
        type: 'text',
        content: { text: 'Sử dụng Vite để khởi tạo dự án.' },
        order: 2,
        isPreview: true,
        isPublished: true
      }
    ]);
    console.log('Đã tạo Sections & Lessons thành công!');

    console.log('==== HOÀN TẤT SEED DATA ====');
    process.exit(0);

  } catch (error) {
    console.error('Lỗi khi seed data:', error);
    process.exit(1);
  }
};

seedData();
