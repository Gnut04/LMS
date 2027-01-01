/**
 * backend/src/modules/quizzes/quiz.service.ts
 */

import { Types } from 'mongoose';
import { Quiz, IQuiz, IQuizQuestion } from './quiz.model';
import { QuizAttempt } from './quizAttempt.model';
import { Lesson } from '../lessons/lesson.model';
import { Section } from '../sections/section.model';
import { Course } from '../courses/course.model';
import { User } from '../users/user.model';
import { EnrollmentService } from '../enrollments/enrollment.service';
import { Enrollment } from '../enrollments/enrollment.model';
import { Progress } from '../progress/progress.model';
import { NotificationService } from '../notifications/notification.service';
import { AppError, Errors } from '../../common/errors/AppError';
import {
  assertCourseEditableByRole,
  resetCourseToDraftIfNeeded,
} from '../courses/courseAccess.helper';

export class QuizService {
  /**
   * Kiểm tra học viên đã đánh dấu hoàn thành TẤT CẢ bài học nội dung (type !== 'quiz')
   * trong chương chứa bài Quiz trước khi mở đề, nộp bài hoặc xem chi tiết lượt làm.
   */
  static async verifyQuizPrerequisites(
    userId: string,
    courseId: string,
    sectionId: string
  ): Promise<void> {
    const requiredLessons = await Lesson.find({
      courseId,
      sectionId,
      type: { $ne: 'quiz' },
    })
      .select('_id')
      .lean();

    if (requiredLessons.length === 0) {
      return;
    }

    const requiredLessonIds = requiredLessons.map((l) => l._id);
    const completedCount = await Progress.countDocuments({
      userId,
      courseId,
      lessonId: { $in: requiredLessonIds },
      completed: true,
    });

    if (completedCount < requiredLessonIds.length) {
      const remaining = requiredLessonIds.length - completedCount;
      throw new AppError(
        `Bạn cần đánh dấu hoàn thành tất cả bài học trong chương này (còn ${remaining} bài) trước khi làm bài kiểm tra của chương.`,
        403,
        'QUIZ_PREREQUISITES_NOT_MET'
      );
    }
  }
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
        // Bắt buộc hoàn thành tất cả bài học nội dung trong chương này trước khi mở đề Quiz (áp dụng cả khi isPreview=true)
        await QuizService.verifyQuizPrerequisites(
          requester.userId,
          course._id.toString(),
          lesson.sectionId.toString()
        );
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

    assertCourseEditableByRole(course, userRole);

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

    // Hạ khóa học published/rejected về draft khi giảng viên cập nhật đề thi (tránh bỏ qua duyệt Admin)
    await resetCourseToDraftIfNeeded(course);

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
    attemptId: string;
    attemptNumber: number;
    scorePercentage: number;
    passed: boolean;
    courseCompleted: boolean;
    correctCount: number;
    totalQuestions: number;
    passingScore: number;
    completedAt: Date;
    canRevealAnswers: boolean;
    detailedResults: Array<{
      questionId: string;
      question: string;
      options: string[];
      userOption: number;
      correctOption?: number;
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

    // Bảo vệ lớp 2: Bắt buộc hoàn thành tất cả bài học nội dung (type !== 'quiz') trong chương chứa Quiz trước khi chấm điểm
    const quizLesson = await Lesson.findById(quiz.lessonId).select('sectionId title').lean();
    if (!quizLesson) {
      throw Errors.notFound('Bài học');
    }
    await QuizService.verifyQuizPrerequisites(
      userId,
      course._id.toString(),
      quizLesson.sectionId.toString()
    );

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

    // Lưu lịch sử lượt làm Quiz vào QuizAttempt (kèm snapshot câu hỏi/đáp án bất biến) để phục vụ Learning Analytics & lịch sử học viên
    const attemptNumber = (await QuizAttempt.countDocuments({ userId, lessonId: quiz.lessonId })) + 1;
    const attemptAnswers = detailedResults.map((r) => ({
      questionId: Types.ObjectId.isValid(r.questionId)
        ? new Types.ObjectId(r.questionId)
        : r.questionId,
      answer: r.userOption,
      isCorrect: r.isCorrect,
      pointsEarned: r.isCorrect ? 1 : 0,
      questionText: r.question,
      options: Array.isArray(r.options) ? [...r.options] : [],
      correctOption: r.correctOption,
      explanation: r.explanation,
    }));

    const createdAttempt = await QuizAttempt.create({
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

    // Quy tắc chặt (Strict Answer Reveal): chỉ mở đáp án đúng & giải thích khi học viên đã từng đạt bài Quiz này
    const canRevealAnswers =
      passed ||
      Boolean(
        await QuizAttempt.exists({
          userId: new Types.ObjectId(userId),
          lessonId: quiz.lessonId,
          passed: true,
        })
      );

    let courseCompleted = false;

    if (passed) {
      // Đánh dấu bài Quiz đã hoàn thành (idempotent kể cả khi làm lại đạt điểm lần 2) và tính lại tiến độ khóa học
      await EnrollmentService.markLessonAsDone(userId, quiz.courseId.toString(), lessonId, user.role, {
        allowQuizSystemMark: true,
        forceCompleted: true,
      });

      const [updatedEnrollment, refreshedCourse, quizSection] = await Promise.all([
        Enrollment.findOne({ userId, courseId: quiz.courseId }).select('status').lean(),
        Course.findById(quiz.courseId).select('title slug instructorId').lean(),
        Section.findById(quizLesson.sectionId).select('title').lean(),
      ]);

      courseCompleted = updatedEnrollment?.status === 'completed';
      const courseLearnLink = refreshedCourse?.slug
        ? `/courses/${refreshedCourse.slug}/learn`
        : '/my-courses';
      const quizLessonLink = refreshedCourse?.slug
        ? `/courses/${refreshedCourse.slug}/learn?lessonId=${lessonId}`
        : '/my-courses';
      const instructorAnalyticsLink = `/instructor/revenue?tab=analytics&courseId=${quiz.courseId.toString()}`;
      const sectionTitle = quizSection?.title || 'chương học';

      if (courseCompleted) {
        // 1. Thông báo cho Học viên hoàn thành toàn bộ khóa học
        await NotificationService.createNotification({
          userId,
          title: 'Chúc mừng hoàn thành khóa học!',
          message: `Bạn đã đạt ${scorePercentage}% bài kiểm tra và hoàn thành xuất sắc toàn bộ khóa học "${refreshedCourse?.title || 'LMS Course'}".`,
          type: 'system',
          link: courseLearnLink,
        });

        // 2. Thông báo cho Giảng viên có học viên hoàn thành khóa học
        if (refreshedCourse?.instructorId) {
          await NotificationService.createNotification({
            userId: refreshedCourse.instructorId.toString(),
            title: 'Học viên đã hoàn thành khóa học!',
            message: `Một học viên vừa hoàn thành xuất sắc bài kiểm tra (${scorePercentage}%) và hoàn tất khóa học "${refreshedCourse.title}".`,
            type: 'student_passed_quiz',
            link: instructorAnalyticsLink,
          });
        }
      } else {
        // 1. Thông báo cho Học viên vượt qua bài kiểm tra chương
        await NotificationService.createNotification({
          userId,
          title: `Chúc mừng vượt qua bài kiểm tra chương ${sectionTitle}!`,
          message: `Bạn đã đạt ${scorePercentage}% bài kiểm tra "${quizLesson.title || quiz.title}" thuộc chương "${sectionTitle}" trong khóa học "${refreshedCourse?.title || 'LMS Course'}".`,
          type: 'student_passed_quiz',
          link: quizLessonLink,
        });

        // 2. Thông báo cho Giảng viên có học viên vượt qua bài kiểm tra chương
        if (refreshedCourse?.instructorId) {
          await NotificationService.createNotification({
            userId: refreshedCourse.instructorId.toString(),
            title: `Học viên vượt qua bài kiểm tra chương ${sectionTitle}`,
            message: `Một học viên vừa đạt ${scorePercentage}% bài kiểm tra chương "${sectionTitle}" trong khóa học "${refreshedCourse.title}".`,
            type: 'student_passed_quiz',
            link: instructorAnalyticsLink,
          });
        }
      }
    }

    const clientDetailedResults = detailedResults.map((r) =>
      canRevealAnswers
        ? r
        : {
          questionId: r.questionId,
          question: r.question,
          options: r.options,
          userOption: r.userOption,
          isCorrect: r.isCorrect,
        }
    );

    return {
      attemptId: createdAttempt._id.toString(),
      attemptNumber,
      scorePercentage,
      passed,
      courseCompleted,
      correctCount,
      totalQuestions,
      passingScore: quiz.passingScore || 90,
      completedAt: createdAttempt.completedAt || createdAttempt.createdAt,
      canRevealAnswers,
      detailedResults: clientDetailedResults,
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

    const [attempts, summaryAgg, latestAttemptDoc, latestPassedAttemptDoc] = await Promise.all([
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
      QuizAttempt.findOne({ userId: userObjectId, lessonId: lessonObjectId })
        .sort({ attemptNumber: -1, createdAt: -1 })
        .select('_id')
        .lean(),
      QuizAttempt.findOne({ userId: userObjectId, lessonId: lessonObjectId, passed: true })
        .sort({ attemptNumber: -1, createdAt: -1 })
        .select('_id')
        .lean(),
    ]);

    const summary = {
      totalAttempts: summaryAgg[0]?.totalAttempts || 0,
      bestScore: summaryAgg[0]?.bestScore || 0,
      hasPassed: Boolean(summaryAgg[0]?.hasPassed),
    };

    return {
      attempts,
      summary,
      latestAttemptId: latestAttemptDoc?._id?.toString() || null,
      latestPassedAttemptId: latestPassedAttemptDoc?._id?.toString() || null,
    };
  }

  /**
   * Xem chi tiết 1 lượt làm bài kiểm tra của chính học viên (chống IDOR + Strict Answer Reveal)
   */
  static async getMyQuizAttemptDetail(userId: string, lessonId: string, attemptId: string) {
    if (!lessonId || !Types.ObjectId.isValid(lessonId) || !attemptId || !Types.ObjectId.isValid(attemptId)) {
      throw Errors.badRequest('ID bài học hoặc lượt làm bài không hợp lệ');
    }

    const userObjectId = new Types.ObjectId(userId);
    const lessonObjectId = new Types.ObjectId(lessonId);
    const attemptObjectId = new Types.ObjectId(attemptId);

    const attempt = await QuizAttempt.findOne({
      _id: attemptObjectId,
      userId: userObjectId,
      lessonId: lessonObjectId,
    }).lean();

    if (!attempt) {
      throw Errors.notFound('Lượt làm bài kiểm tra');
    }

    const quiz = await Quiz.findOne({ lessonId: lessonObjectId }).lean();
    if (!quiz) {
      throw Errors.notFound('Bài kiểm tra');
    }

    const now = new Date();
    const validEnrollment = await Enrollment.findOne({
      userId: userObjectId,
      courseId: quiz.courseId,
      status: { $in: ['active', 'completed'] },
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    }).lean();

    if (!validEnrollment) {
      throw Errors.forbidden('Bạn cần đăng ký khóa học để xem chi tiết lượt làm bài kiểm tra.');
    }

    // Chặn trường hợp bỏ tích bài học nội dung trong chương này sau đó vẫn mở lại đáp án Quiz của chương đó
    const targetLesson = await Lesson.findById(lessonObjectId).select('sectionId').lean();
    if (!targetLesson) {
      throw Errors.notFound('Bài học');
    }
    await QuizService.verifyQuizPrerequisites(
      userId,
      quiz.courseId.toString(),
      targetLesson.sectionId.toString()
    );

    const canRevealAnswers = Boolean(
      attempt.passed ||
      (await QuizAttempt.exists({
        userId: userObjectId,
        lessonId: lessonObjectId,
        passed: true,
      }))
    );

    const answerList = Array.isArray(attempt.answers) ? attempt.answers : [];
    const hasEmbeddedSnapshot =
      answerList.length > 0 &&
      answerList.every(
        (ans) =>
          typeof ans.questionText === 'string' &&
          ans.questionText.length > 0 &&
          Array.isArray(ans.options) &&
          ans.options.length > 0
      );

    let detailedResults: Array<{
      questionId: string;
      question: string;
      options: string[];
      userOption: number;
      isCorrect: boolean;
      correctOption?: number;
      explanation?: string;
    }>;

    if (hasEmbeddedSnapshot) {
      detailedResults = answerList.map((ans, idx) => {
        const userOption = typeof ans.answer === 'number' ? ans.answer : -1;
        const isCorrect =
          typeof ans.isCorrect === 'boolean'
            ? ans.isCorrect
            : typeof ans.correctOption === 'number' && userOption === ans.correctOption;

        const baseItem = {
          questionId: String(ans.questionId ?? idx),
          question: ans.questionText || '',
          options: Array.isArray(ans.options) ? ans.options : [],
          userOption,
          isCorrect,
        };

        if (canRevealAnswers) {
          return {
            ...baseItem,
            correctOption: ans.correctOption,
            explanation: ans.explanation,
          };
        }

        return baseItem;
      });
    } else {
      const answerMap = new Map<string, (typeof answerList)[number]>();
      let hasObjectIdAnswerKey = false;
      for (const ans of answerList) {
        const key = String(ans.questionId);
        if (Types.ObjectId.isValid(key)) {
          hasObjectIdAnswerKey = true;
        }
        answerMap.set(key, ans);
      }

      detailedResults = quiz.questions.map((q, idx) => {
        const qIdStr = (q._id as any)?.toString();
        let matchedAnswer = qIdStr ? answerMap.get(qIdStr) : undefined;
        if (!matchedAnswer && !hasObjectIdAnswerKey) {
          matchedAnswer = answerMap.get(String(idx));
        }

        const userOption =
          typeof matchedAnswer?.answer === 'number' ? matchedAnswer.answer : -1;
        const isCorrect =
          typeof matchedAnswer?.isCorrect === 'boolean'
            ? matchedAnswer.isCorrect
            : userOption === q.correctOption;

        const baseItem = {
          questionId: qIdStr || String(idx),
          question: q.question,
          options: q.options,
          userOption,
          isCorrect,
        };

        if (canRevealAnswers) {
          return {
            ...baseItem,
            correctOption: q.correctOption,
            explanation: q.explanation,
          };
        }

        return baseItem;
      });
    }

    return {
      attemptId: attempt._id.toString(),
      attemptNumber: attempt.attemptNumber,
      scorePercentage: attempt.score,
      passed: attempt.passed,
      correctCount: attempt.correctCount,
      totalQuestions: attempt.totalQuestions || quiz.questions.length,
      passingScore: quiz.passingScore || 90,
      completedAt: attempt.completedAt || attempt.createdAt,
      canRevealAnswers,
      detailedResults,
    };
  }
}
