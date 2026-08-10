/**
 * backend/src/scripts/seed_final_quiz.ts
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Course } from '../modules/courses/course.model';
import { Section } from '../modules/sections/section.model';
import { Lesson } from '../modules/lessons/lesson.model';
import { Quiz } from '../modules/quizzes/quiz.model';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms';

async function seedQuiz() {
  try {
    console.log('--- Đang kết nối MongoDB ---');
    await mongoose.connect(MONGODB_URI);

    const course = await Course.findOne({
      $or: [
        { title: { $regex: /React.*19.*Node/i } },
        { title: { $regex: /Fullstack.*React/i } },
        { title: { $regex: /React/i } },
      ]
    });

    if (!course) {
      console.error('Không tìm thấy khóa học!');
      process.exit(1);
    }

    console.log(`Đã chọn khóa học: "${course.title}" (ID: ${course._id})`);

    // Ensure Section exists and is published
    let section = await Section.findOne({
      courseId: course._id,
      title: { $regex: /Đánh giá|Tốt nghiệp|Tổng kết|Kiểm tra/i }
    });

    if (!section) {
      const highestSection = await Section.findOne({ courseId: course._id }).sort({ order: -1 });
      const nextOrder = (highestSection?.order || 0) + 1;

      section = await Section.create({
        courseId: course._id,
        title: 'Chương Tổng kết: Đánh giá Năng lực Cuối khóa',
        order: nextOrder,
        isPublished: true,
      });
    } else {
      section.isPublished = true;
      await section.save();
    }

    // Ensure Lesson Quiz exists and is published
    let lesson = await Lesson.findOne({
      sectionId: section._id,
      type: 'quiz'
    });

    if (!lesson) {
      const highestLesson = await Lesson.findOne({ sectionId: section._id }).sort({ order: -1 });
      const lessonOrder = (highestLesson?.order || 0) + 1;

      lesson = await Lesson.create({
        courseId: course._id,
        sectionId: section._id,
        title: 'Bài kiểm tra trắc nghiệm cuối khóa (Đạt ≥ 90% để hoàn thành)',
        type: 'quiz',
        order: lessonOrder,
        isPreview: false,
        isPublished: true,
        content: {
          text: 'Bài kiểm tra gồm 5 câu hỏi trắc nghiệm chuyên sâu về React 19, Node.js, Express và MongoDB. Học viên cần đạt từ 90% điểm số (trả lời đúng 5/5 câu) để hoàn tất 100% khóa học.'
        }
      });
    } else {
      lesson.isPublished = true;
      await lesson.save();
    }

    const questions = [
      {
        question: 'Trong React 19, Hook nào được giới thiệu để quản lý trạng thái của Form Action bất đồng bộ một cách tối ưu?',
        options: [
          'useActionState (trước đây là useFormState)',
          'useEffect thông thường',
          'useReducer cũ',
          'useImperativeHandle'
        ],
        correctOption: 0,
        explanation: 'Hook useActionState trong React 19 cho phép tự động bắt pending state, kết quả trả về từ Form Action và quản lý optimistic updates dễ dàng.'
      },
      {
        question: 'Trong kiến trúc ứng dụng Node.js / Express, Middleware nào thường được sử dụng để thiết lập các HTTP response headers an toàn giúp chống lại các cuộc tấn công XSS, Clickjacking?',
        options: [
          'Helmet',
          'Body-Parser',
          'Morgan',
          'Mongoose'
        ],
        correctOption: 0,
        explanation: 'Helmet là thư viện middleware tiêu chuẩn giúp tăng cường bảo mật cho ứng dụng Express bằng cách cấu hình các header an toàn như Content-Security-Policy, X-Frame-Options,...'
      },
      {
        question: 'Đặc trưng cốt lõi "Statelessness" (Phi trạng thái) trong thiết kế kiến trúc RESTful API có nghĩa là gì?',
        options: [
          'Mỗi request từ client gửi lên server phải chứa đầy đủ mọi thông tin cần thiết để xử lý mà server không cần lưu session của client',
          'Server không được phép kết nối đến bất kỳ cơ sở dữ liệu nào',
          'Client không được phép gửi token xác thực qua header',
          'Ứng dụng chỉ được hỗ trợ phương thức GET'
        ],
        correctOption: 0,
        explanation: 'Statelessness nghĩa là server không lưu trữ ngữ cảnh phiên của client giữa các request. Mọi thông tin cần thiết (như JWT Token) phải được đính kèm trong mỗi request.'
      },
      {
        question: 'Cấu trúc tiêu chuẩn của một chuỗi JSON Web Token (JWT) gồm bao nhiêu phần chính được phân tách nhau bởi dấu chấm (.)?',
        options: [
          '3 phần: Header, Payload, Signature',
          '2 phần: Header và Data',
          '4 phần: Version, Header, Body, Checksum',
          '1 phần duy nhất được mã hóa'
        ],
        correctOption: 0,
        explanation: 'JWT bao gồm 3 phần phân tách bằng dấu chấm: Header (thuật toán ký), Payload (claims / thông tin người dùng), và Signature (chữ ký số bí mật).'
      },
      {
        question: 'Trong MongoDB & Mongoose ODM, phương thức nào được sử dụng để tự động thay thế trường ObjectId tham chiếu bằng toàn bộ document tương ứng từ collection khác?',
        options: [
          '.populate()',
          '.aggregateJoin()',
          '.include()',
          '.fetchRelated()'
        ],
        correctOption: 0,
        explanation: 'Mongoose cung cấp phương thức .populate() để nạp dữ liệu liên kết từ các collection khác dựa trên ObjectId tham chiếu đã định nghĩa trong Schema.'
      }
    ];

    const quiz = await Quiz.findOneAndUpdate(
      { lessonId: lesson._id },
      {
        courseId: course._id,
        lessonId: lesson._id,
        title: 'Bài thi trắc nghiệm đánh giá năng lực Fullstack React 19 & Node.js',
        description: 'Đạt từ 90% điểm số trở lên để hoàn tất 100% khóa học.',
        passingScore: 90,
        questions: questions
      },
      { upsert: true, new: true }
    );

    console.log('✅ Đã cập nhật xong bài thi Quiz với isPublished = true:');
    console.log(`- Khóa học: ${course.title} (Slug: /courses/${course.slug}/learn?lessonId=${lesson._id})`);
    console.log(`- Bài thi ID: ${lesson._id}`);
    console.log(`- Số lượng câu hỏi: ${quiz.questions.length} câu`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Lỗi khi seed bài test:', error);
    process.exit(1);
  }
}

seedQuiz();
