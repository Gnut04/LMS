/**
 * backend/src/modules/quizzes/quiz.service.ts
 */

import { Types } from 'mongoose';
import { Quiz, IQuiz, IQuizQuestion } from './quiz.model';
import { QuizAttempt } from './quizAttempt.model';
import { Lesson } from '../lessons/lesson.model';
import { Course } from '../courses/course.model';
import { User } from '../users/user.model';
import { EnrollmentService } from '../enrollments/enrollment.service';
import { Enrollment } from '../enrollments/enrollment.model';
import { NotificationService } from '../notifications/notification.service';
import { Errors } from '../../common/errors/AppError';

export class QuizService {
  /**
   * Lấy đề thi trắc nghiệm theo lessonId.
   * Nếu chưa có đề, tự động tạo một bộ câu hỏi mẫu mặc định.
   * @param hideAnswers Ẩn đáp án đúng nếu là học viên đang làm bài
   */
  static async getQuizByLessonId(
    lessonId: string,
    hideAnswers: boolean = true,
    requester?: { userId: string; role: string }
  ): Promise<any> {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Không tìm thấy bài học');

    const course = await Course.findById(lesson.courseId);
    if (!course) throw Errors.notFound('Không tìm thấy khóa học');

    let effectiveHideAnswers = hideAnswers;

    if (requester) {
      const isAdmin = requester.role === 'admin' || requester.role === 'super_admin';
      const isCourseOwner = course.instructorId.toString() === requester.userId;

      if (!isAdmin && !isCourseOwner) {
        const enrollment = await Enrollment.findOne({
          userId: requester.userId,
          courseId: course._id,
          status: { $in: ['active', 'completed'] },
        }).lean();

        if (!enrollment && !lesson.isPreview) {
          throw Errors.forbidden('Bạn cần đăng ký khóa học để truy cập bài kiểm tra này');
        }
        // Học viên hoặc giảng viên khác tuyệt đối không được xem đáp án
        effectiveHideAnswers = true;
      } else {
        effectiveHideAnswers = false;
      }
    }

    let quiz = await Quiz.findOne({ lessonId: new Types.ObjectId(lessonId) });

    if (!quiz) {

      // Tạo bộ câu hỏi mẫu kiểm tra kiến thức cuối khóa
      const defaultQuestions: IQuizQuestion[] = [
        {
          question: 'Mục tiêu chính của các kiến trúc ứng dụng hiện đại là gì?',
          options: [
            'Tăng tính sẵn sàng, khả năng mở rộng và dễ bảo trì',
            'Viết mã nguồn càng phức tạp càng tốt',
            'Chỉ sử dụng duy nhất một công nghệ đơn lẻ',
            'Không cần kiểm thử tự động',
          ],
          correctOption: 0,
          explanation: 'Kiến trúc hiện đại tập trung vào khả năng mở rộng, tính sẵn sàng và tính dễ bảo trì.',
        },
        {
          question: 'Trong quy trình phát triển phần mềm, vai trò của việc kiểm thử (Testing) là gì?',
          options: [
            'Làm chậm tiến độ phát triển',
            'Đảm bảo chất lượng phần mềm và phát hiện lỗi sớm',
            'Thay thế hoàn toàn tài liệu hướng dẫn',
            'Chỉ thực hiện khi dự án đã hoàn thành toàn bộ',
          ],
          correctOption: 1,
          explanation: 'Testing giúp phát hiện lỗi sớm và đảm bảo độ ổn định của hệ thống.',
        },
        {
          question: 'Lợi ích lớn nhất của việc thiết kế hệ thống theo dạng module/component là gì?',
          options: [
            'Tái sử dụng mã nguồn và giảm sự phụ thuộc lẫn nhau',
            'Tăng kích thước tệp tin thực thi',
            'Bắt buộc người dùng phải học nhiều ngôn ngữ',
            'Làm hệ thống chạy chậm hơn',
          ],
          correctOption: 0,
          explanation: 'Module hoá giúp mã nguồn có thể tái sử dụng và dễ dàng nâng cấp độc lập.',
        },
        {
          question: 'Khái niệm "Clean Code" hướng đến mục tiêu nào sau đây?',
          options: [
            'Mã nguồn ngắn nhất dù khó đọc',
            'Mã nguồn rõ ràng, dễ hiểu, dễ mở rộng và có quy chuẩn',
            'Không cần đặt tên biến có ý nghĩa',
            'Chỉ chạy được trên một hệ điều hành',
          ],
          correctOption: 1,
          explanation: 'Clean code ưu tiên tính sáng sủa, dễ đọc và dễ bảo trì cho các lập trình viên.',
        },
      ];

      quiz = await Quiz.create({
        courseId: lesson.courseId,
        lessonId: lesson._id,
        title: lesson.title || 'Bài kiểm tra đánh giá cuối khóa',
        description: 'Đạt từ 90% điểm trở lên để hoàn thành khóa học.',
        passingScore: 90,
        questions: defaultQuestions,
      });
    }

    const quizObj: any = quiz.toObject();

    if (effectiveHideAnswers) {
      // Ẩn correctOption và explanation để học viên không xem trước đáp án
      quizObj.questions = quizObj.questions.map((q: any) => ({
        _id: q._id,
        question: q.question,
        options: q.options,
      }));
    }

    return quizObj;
  }

  /**
   * Giảng viên cập nhật bộ câu hỏi bài kiểm tra
   */
  static async saveQuiz(
    userId: string,
    lessonId: string,
    data: {
      title?: string;
      description?: string;
      passingScore?: number;
      questions: IQuizQuestion[];
    },
    userRole?: string
  ): Promise<IQuiz> {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Không tìm thấy bài học');

    const course = await Course.findById(lesson.courseId);
    if (!course) throw Errors.notFound('Không tìm thấy khóa học');

    const isAdmin = userRole === 'admin' || userRole === 'super_admin';
    if (!isAdmin && course.instructorId.toString() !== userId) {
      throw Errors.forbidden('Bạn không có quyền chỉnh sửa bài kiểm tra của khóa học này');
    }

    if (data.passingScore !== undefined) {
      const scoreNum = Number(data.passingScore);
      if (!Number.isFinite(scoreNum) || scoreNum < 50 || scoreNum > 100) {
        throw Errors.badRequest('Điểm đạt (passingScore) phải nằm trong khoảng từ 50% đến 100%.');
      }
    }

    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw Errors.badRequest('Bài kiểm tra phải có ít nhất 1 câu hỏi.');
    }

    for (let i = 0; i < data.questions.length; i++) {
      const q = data.questions[i];
      if (!q?.question || !String(q.question).trim()) {
        throw Errors.badRequest(`Câu hỏi số ${i + 1} không được để trống nội dung.`);
      }
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
        throw Errors.badRequest(`Câu hỏi số ${i + 1} phải có từ 2 đến 6 lựa chọn đáp án.`);
      }
      if (q.options.some((opt) => !String(opt ?? '').trim())) {
        throw Errors.badRequest(`Các lựa chọn đáp án của câu hỏi số ${i + 1} không được để trống.`);
      }
      if (
        typeof q.correctOption !== 'number' ||
        !Number.isInteger(q.correctOption) ||
        q.correctOption < 0 ||
        q.correctOption >= q.options.length
      ) {
        throw Errors.badRequest(`Đáp án đúng của câu hỏi số ${i + 1} không hợp lệ.`);
      }
    }

    let quiz = await Quiz.findOne({ lessonId: new Types.ObjectId(lessonId) });

    if (quiz) {
      if (data.title) quiz.title = data.title;
      if (data.description !== undefined) quiz.description = data.description;
      if (data.passingScore) quiz.passingScore = data.passingScore;
      if (data.questions) quiz.questions = data.questions;
      await quiz.save();
    } else {
      quiz = await Quiz.create({
        courseId: lesson.courseId,
        lessonId: lesson._id,
        title: data.title || lesson.title,
        description: data.description || '',
        passingScore: data.passingScore || 90,
        questions: data.questions || [],
      });
    }

    return quiz;
  }

  /**
   * Học viên nộp bài làm trắc nghiệm & Chấm điểm tự động
   * Nếu đạt điểm qua bài (passingScore), tự động hoàn thành bài học và cập nhật tiến độ khóa học
   */
  static async submitQuiz(
    userId: string,
    lessonId: string,
    userAnswers: Record<string, number> // { [questionId or index]: selectedOptionIndex }
  ): Promise<{
    attemptNumber: number;
    scorePercentage: number;
    passed: boolean;
    correctCount: number;
    totalQuestions: number;
    detailedResults: Array<{
      questionId: string;
      question: string;
      options: string[];
      userOption: number;
      correctOption: number;
      isCorrect: boolean;
      explanation?: string;
    }>;
  }> {
    if (!lessonId || !/^[0-9a-fA-F]{24}$/.test(lessonId)) {
      throw Errors.badRequest('Mã bài học không hợp lệ');
    }

    const quiz = await Quiz.findOne({ lessonId: new Types.ObjectId(lessonId) });
    if (!quiz || quiz.questions.length === 0) {
      throw Errors.notFound('Bài kiểm tra');
    }

    const course = await Course.findById(quiz.courseId);
    if (!course) throw Errors.notFound('Khóa học');
    const user = await User.findById(userId);
    if (!user) throw Errors.notFound('Người dùng');

    if (user.role === 'admin' || (user.role as string) === 'super_admin') {
      throw Errors.forbidden(
        'Tài khoản Quản trị viên chỉ có quyền kiểm duyệt đề thi và không tham gia làm bài thi tính điểm học viên.'
      );
    }

    // Chặn giảng viên tự nộp bài thi cho khóa học do chính mình giảng dạy
    if (course.instructorId && course.instructorId.toString() === userId) {
      throw Errors.forbidden('Giảng viên không thể tự nộp bài thi cho khóa học của chính mình.');
    }

    // Bắt buộc học viên phải có Enrollment hợp lệ (active hoặc completed, chưa hết hạn) trước khi chấm điểm & trả đáp án
    const now = new Date();
    const validEnrollment = await Enrollment.findOne({
      userId,
      courseId: course._id,
      status: { $in: ['active', 'completed'] },
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    }).lean();

    if (!validEnrollment) {
      throw Errors.forbidden(
        'Bạn cần đăng ký khóa học để tham gia làm và nộp bài kiểm tra đánh giá.'
      );
    }

    let correctCount = 0;
    const totalQuestions = quiz.questions.length;

    const detailedResults = quiz.questions.map((q, idx) => {
      const qId = (q._id as any)?.toString() || String(idx);
      const userOption = userAnswers[qId] !== undefined ? userAnswers[qId] : userAnswers[String(idx)];
      const isCorrect = userOption === q.correctOption;

      if (isCorrect) {
        correctCount += 1;
      }

      return {
        questionId: qId,
        question: q.question,
        options: q.options,
        userOption: userOption !== undefined ? userOption : -1,
        correctOption: q.correctOption,
        isCorrect,
        explanation: q.explanation,
      };
    });

    const scorePercentage = Math.round((correctCount / totalQuestions) * 100);
    const passed = scorePercentage >= (quiz.passingScore || 90);

    // Lưu lịch sử lượt làm Quiz vào QuizAttempt để phục vụ Learning Analytics & lịch sử học viên
    const attemptNumber = (await QuizAttempt.countDocuments({ userId, lessonId: quiz.lessonId })) + 1;
    const attemptAnswers = detailedResults.map((r) => ({
      questionId: Types.ObjectId.isValid(r.questionId)
        ? new Types.ObjectId(r.questionId)
        : r.questionId,
      answer: r.userOption,
      isCorrect: r.isCorrect,
      pointsEarned: r.isCorrect ? 1 : 0,
    }));

    await QuizAttempt.create({
      userId: new Types.ObjectId(userId),
      quizId: quiz._id,
      courseId: quiz.courseId,
      lessonId: quiz.lessonId,
      answers: attemptAnswers,
      score: scorePercentage,
      correctCount,
      totalQuestions,
      passed,
      startedAt: now,
      completedAt: new Date(),
      attemptNumber,
    });

    if (passed) {
      // Đánh dấu bài học đã hoàn thành và tự động tính lại tiến độ khóa học
      await EnrollmentService.markLessonAsDone(userId, quiz.courseId.toString(), lessonId);

      const course = await Course.findById(quiz.courseId);
      const courseLink = course?.slug ? `/courses/${course.slug}` : '/my-courses';

      // 1. Thông báo cho Học viên hoàn thành khóa học
      await NotificationService.createNotification({
        userId,
        title: 'Chúc mừng hoàn thành khóa học!',
        message: `Bạn đã đạt ${scorePercentage}% bài kiểm tra cuối khóa và hoàn thành xuất sắc khóa học "${course?.title || 'LMS Course'}".`,
        type: 'system',
        link: courseLink,
      });

      // 2. Thông báo cho Giảng viên có học viên hoàn thành
      if (course?.instructorId) {
        await NotificationService.createNotification({
          userId: course.instructorId.toString(),
          title: 'Học viên đã hoàn thành khóa học!',
          message: `Một học viên vừa hoàn thành xuất sắc bài kiểm tra cuối khóa (${scorePercentage}%) khóa học "${course.title}".`,
          type: 'student_passed_quiz',
          link: '/instructor/courses',
        });
      }
    }

    return {
      attemptNumber,
      scorePercentage,
      passed,
      correctCount,
      totalQuestions,
      detailedResults,
    };
  }

  /**
   * Lấy lịch sử làm bài kiểm tra Quiz của chính học viên đang đăng nhập (chống IDOR tuyệt đối)
   */
  static async getMyQuizAttempts(userId: string, lessonId: string) {
    if (!lessonId || !Types.ObjectId.isValid(lessonId)) {
      throw Errors.badRequest('ID bài học không hợp lệ');
    }

    const userObjectId = new Types.ObjectId(userId);
    const lessonObjectId = new Types.ObjectId(lessonId);

    const [attempts, summaryAgg] = await Promise.all([
      QuizAttempt.find({ userId: userObjectId, lessonId: lessonObjectId })
        .sort({ attemptNumber: -1, createdAt: -1 })
        .limit(20)
        .select('_id attemptNumber score passed correctCount totalQuestions completedAt createdAt')
        .lean(),
      QuizAttempt.aggregate([
        { $match: { userId: userObjectId, lessonId: lessonObjectId } },
        {
          $group: {
            _id: null,
            totalAttempts: { $sum: 1 },
            bestScore: { $max: '$score' },
            hasPassed: { $max: { $cond: ['$passed', 1, 0] } },
          },
        },
      ]),
    ]);

    const summary = {
      totalAttempts: summaryAgg[0]?.totalAttempts || 0,
      bestScore: summaryAgg[0]?.bestScore || 0,
      hasPassed: Boolean(summaryAgg[0]?.hasPassed),
    };

    return { attempts, summary };
  }
}
