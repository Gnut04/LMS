import { Types } from 'mongoose';
import { Section } from './section.model';
import { Lesson } from '../lessons/lesson.model';
import { LessonService } from '../lessons/lesson.service';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Quiz } from '../quizzes/quiz.model';
import { QuizAttempt } from '../quizzes/quizAttempt.model';
import { Discussion } from '../discussions/discussion.model';
import { Progress } from '../progress/progress.model';
import { deleteFileFromR2, deletePrefixFromR2, extractFileKeyFromUrl } from '../../utils/s3';
import { signMediaToken, sanitizeStorageFileKey } from '../../utils/mediaToken';
import { Errors } from '../../common/errors/AppError';
import {
  assertCourseEditableByRole,
  resetCourseToDraftIfNeeded,
} from '../courses/courseAccess.helper';

export class SectionService {
  static async getSectionsByCourseId(
    courseId: string,
    user?: { userId: string; role: string; sessionId?: string; hasRefreshCookie?: boolean }
  ): Promise<any[]> {
    let resolvedCourseId = courseId;
    let course: any = null;
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(courseId);
    if (isObjectId) {
      course = await Course.findById(courseId);
    } else {
      course = await Course.findOne({ slug: courseId });
    }
    const now = new Date();
    const activeEnrollmentExpiryFilter = {
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    };

    if (course) {
      resolvedCourseId = course._id.toString();

      // Nếu khóa học chưa xuất bản, chỉ tác giả, admin hoặc học viên đã ghi danh còn hạn mới được lấy danh sách bài học
      if (course.status !== 'published') {
        const isOwner = user && course.instructorId.toString() === user.userId;
        const isAdmin = user && (user.role === 'admin' || user.role === 'super_admin');
        let isEnrolled = false;
        if (user) {
          isEnrolled = Boolean(
            await Enrollment.exists({
              userId: user.userId,
              courseId: resolvedCourseId,
              status: { $in: ['active', 'completed'] },
              ...activeEnrollmentExpiryFilter,
            })
          );
        }
        if (!isOwner && !isAdmin && !isEnrolled) {
          throw Errors.forbidden('Khóa học này đang ở trạng thái nháp hoặc chưa được xuất bản');
        }
      }
    }

    const filter: any = { courseId: resolvedCourseId };
    const sections = await Section.find(filter).sort({ order: 1 }).lean();

    const lessonFilter: any = { courseId: resolvedCourseId };
    const lessons = await Lesson.find(lessonFilter).sort({ order: 1 }).lean();

    // Kiểm tra xem user có quyền xem toàn bộ nội dung không
    let hasFullAccess = false;
    if (user) {
      const isAdmin = user.role === 'admin' || user.role === 'super_admin';
      if (isAdmin) {
        hasFullAccess = true;
      } else if (course && course.instructorId.toString() === user.userId) {
        hasFullAccess = true;
      } else {
        const enrollment = await Enrollment.findOne({
          userId: user.userId,
          courseId: resolvedCourseId,
          status: { $in: ['active', 'completed'] },
          ...activeEnrollmentExpiryFilter,
        });
        if (enrollment) {
          hasFullAccess = true;
        }
      }
    }

    // Gắn danh sách bài học (lessons) vào từng section, bảo vệ content nếu chưa ghi danh
    const effectiveUid = user?.userId || 'guest_preview';
    const tokenSessionId = user?.userId ? user.sessionId : undefined;
    const tokenCookieBound = Boolean(user?.userId && user?.hasRefreshCookie);

    const sectionsWithLessons = sections.map((sec) => {
      const sectionLessons = lessons
        .filter((les) => les.sectionId.toString() === sec._id.toString())
        .map((les) => {
          // Nếu bài học có preview (trên khóa published) hoặc user đã có toàn quyền -> trả về content với Signed URL có ràng buộc phiên
          const canReadPreview = Boolean(les.isPreview && (!course || course.status === 'published'));
          if (canReadPreview || hasFullAccess) {
            const safeContent = { ...(les.content || {}) };
            if (safeContent.videoUrl) {
              const extractedKey = extractFileKeyFromUrl(safeContent.videoUrl);
              const cleanKey = extractedKey ? sanitizeStorageFileKey(extractedKey) : null;
              if (cleanKey) {
                const { token } = signMediaToken({
                  userId: effectiveUid,
                  lessonId: les._id.toString(),
                  courseId: resolvedCourseId,
                  fileKey: cleanKey,
                  sessionId: tokenSessionId,
                  cookieBound: tokenCookieBound,
                });
                safeContent.videoUrl = `/api/v1/media/${cleanKey}?token=${encodeURIComponent(token)}`;
              }
            }
            // Ký URL cho tài liệu nội bộ (documents/) để học viên hợp lệ tải được trong khi khách chưa mua bị chặn 403
            if (safeContent.fileUrl) {
              const extractedDocKey = extractFileKeyFromUrl(safeContent.fileUrl);
              const cleanDocKey = extractedDocKey ? sanitizeStorageFileKey(extractedDocKey) : null;
              if (cleanDocKey) {
                const { token } = signMediaToken({
                  userId: effectiveUid,
                  lessonId: les._id.toString(),
                  courseId: resolvedCourseId,
                  fileKey: cleanDocKey,
                  sessionId: tokenSessionId,
                  cookieBound: tokenCookieBound,
                });
                safeContent.fileUrl = `/api/v1/media/${cleanDocKey}?token=${encodeURIComponent(token)}`;
              }
            }
            return {
              ...les,
              content: safeContent,
              isLocked: false,
            };
          }
          // Nếu chưa ghi danh và không phải preview -> ẩn videoUrl, text, fileUrl
          return {
            ...les,
            content: {}, // Ẩn nội dung chi tiết
            isLocked: true,
          };
        });

      return {
        ...sec,
        lessons: sectionLessons,
      };
    });

    return sectionsWithLessons;
  }

  static async createSection(courseId: string, data: any, userRole?: string) {
    const course = await Course.findById(courseId).select('_id status').lean();
    if (!course) throw Errors.notFound('Khóa học');
    assertCourseEditableByRole(course, userRole);

    const { title, description } = data;

    // Find highest order
    const lastSection = await Section.findOne({ courseId }).sort({ order: -1 });
    const order = lastSection ? lastSection.order + 1 : 1;

    const section = await Section.create({
      courseId,
      title,
      description,
      order,
      isPublished: true,
    });

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await resetCourseToDraftIfNeeded(course);

    return section;
  }

  static async updateSection(sectionId: string, data: any, expectedCourseId?: string, userRole?: string) {
    const allowedFields = ['title', 'description', 'order', 'isPublished'];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    const query: any = { _id: sectionId };
    if (expectedCourseId) {
      query.courseId = expectedCourseId;
    }

    const existingSection = await Section.findOne(query).lean();
    if (!existingSection) throw Errors.notFound('Chương học');

    const course = await Course.findById(existingSection.courseId).select('_id status').lean();
    assertCourseEditableByRole(course, userRole);

    const section = await Section.findOneAndUpdate(query, updateData, { new: true, runValidators: true });
    if (!section) throw Errors.notFound('Chương học');

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await resetCourseToDraftIfNeeded(course);

    return section;
  }

  static async deleteSection(sectionId: string, expectedCourseId?: string, userRole?: string) {
    const query: any = { _id: sectionId };
    if (expectedCourseId) {
      query.courseId = expectedCourseId;
    }

    const section = await Section.findOne(query);
    if (!section) throw Errors.notFound('Chương học');

    const course = await Course.findById(section.courseId).select('_id status').lean();
    assertCourseEditableByRole(course, userRole);

    // Bảo vệ quyền lợi học viên đã ghi danh: chặn xóa cứng chương học khi khóa học đã có người mua
    const enrolledCount = await Enrollment.countDocuments({
      courseId: section.courseId,
      status: { $in: ['active', 'completed'] },
    });
    if (enrolledCount > 0) {
      throw Errors.conflict(
        `Không thể xóa cứng chương học vì khóa học đang có ${enrolledCount} học viên ghi danh. Vui lòng giữ nguyên giáo trình để bảo vệ quyền học của học viên.`
      );
    }

    // Lấy toàn bộ bài học thuộc chương để dọn dẹp file R2/Disk & bản ghi liên quan
    const lessons = await Lesson.find({ sectionId: section._id });
    for (const les of lessons) {
      if (les.content?.videoUrl) {
        deleteFileFromR2(les.content.videoUrl).catch(console.error);
      }
      if (les.content?.fileUrl) {
        deleteFileFromR2(les.content.fileUrl).catch(console.error);
      }
      deletePrefixFromR2(`hls/${les._id}`).catch(console.error);
    }

    if (lessons.length > 0) {
      const lessonIds = lessons.map((l) => l._id);
      const quizzes = await Quiz.find({ lessonId: { $in: lessonIds } }).select('_id').lean();
      const quizIds = quizzes.map((q) => q._id);

      await Promise.all([
        quizIds.length > 0 ? QuizAttempt.deleteMany({ quizId: { $in: quizIds } }) : Promise.resolve(),
        Quiz.deleteMany({ lessonId: { $in: lessonIds } }),
        Discussion.deleteMany({ lessonId: { $in: lessonIds } }),
        Progress.deleteMany({ lessonId: { $in: lessonIds } }),
        Course.findByIdAndUpdate(section.courseId, { $inc: { totalLessons: -lessons.length } }),
        Lesson.deleteMany({ sectionId: section._id }),
      ]);
    }

    await Section.findByIdAndDelete(section._id);
    await LessonService.recalculateCourseTotalDuration(section.courseId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return { success: true, message: 'Section deleted successfully' };
  }

  /**
   * Sắp xếp lại thứ tự Chương và Bài học trong cùng một khóa học (Chống IDOR bằng filter courseId)
   */
  static async reorderCurriculum(
    courseId: string,
    payload: {
      sections?: Array<{ id: string; order: number }>;
      lessons?: Array<{ id: string; sectionId: string; order: number }>;
    },
    userRole?: string
  ) {
    if (!courseId || !/^[0-9a-fA-F]{24}$/.test(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ');
    }

    const course = await Course.findById(courseId).select('_id status').lean();
    if (!course) throw Errors.notFound('Khóa học');
    assertCourseEditableByRole(course, userRole);

    const sectionsInput = Array.isArray(payload?.sections) ? payload.sections : [];
    const lessonsInput = Array.isArray(payload?.lessons) ? payload.lessons : [];

    if (sectionsInput.length === 0 && lessonsInput.length === 0) {
      throw Errors.badRequest('Danh sách sắp xếp không được để trống');
    }

    const courseSections = await Section.find({ courseId }).select('_id').lean();
    const validSectionIds = new Set(courseSections.map((s) => s._id.toString()));

    for (const sec of sectionsInput) {
      if (!sec?.id || !validSectionIds.has(String(sec.id))) {
        throw Errors.forbidden('Phát hiện chương học không thuộc khóa học này');
      }
      if (!Number.isFinite(Number(sec.order)) || Number(sec.order) < 1) {
        throw Errors.badRequest('Thứ tự chương học (order) không hợp lệ');
      }
    }

    if (lessonsInput.length > 0) {
      const incomingLessonIds: string[] = [];
      for (const les of lessonsInput) {
        if (!les?.id || !/^[0-9a-fA-F]{24}$/.test(String(les.id))) {
          throw Errors.badRequest('Mã bài học không hợp lệ');
        }
        if (!les?.sectionId || !validSectionIds.has(String(les.sectionId))) {
          throw Errors.forbidden('Chương đích của bài học không thuộc khóa học này');
        }
        if (!Number.isFinite(Number(les.order)) || Number(les.order) < 1) {
          throw Errors.badRequest('Thứ tự bài học (order) không hợp lệ');
        }
        incomingLessonIds.push(String(les.id));
      }

      const uniqueLessonIds = Array.from(new Set(incomingLessonIds));
      const matchedLessonsCount = await Lesson.countDocuments({
        _id: { $in: uniqueLessonIds },
        courseId,
      });
      if (matchedLessonsCount !== uniqueLessonIds.length) {
        throw Errors.forbidden('Phát hiện bài học không thuộc khóa học này');
      }

      // Kiểm tra ràng buộc tối đa 1 bài Quiz / chương sau khi reorder
      const allQuizLessons = await Lesson.find({ courseId, type: 'quiz' })
        .select('_id sectionId')
        .lean();
      if (allQuizLessons.length > 0) {
        const targetSectionByLessonId = new Map<string, string>();
        for (const les of lessonsInput) {
          targetSectionByLessonId.set(String(les.id), String(les.sectionId));
        }

        const quizCountByTargetSection = new Map<string, number>();
        for (const qLes of allQuizLessons) {
          const lessonIdStr = qLes._id.toString();
          const finalSectionId =
            targetSectionByLessonId.get(lessonIdStr) || qLes.sectionId.toString();
          const nextCount = (quizCountByTargetSection.get(finalSectionId) || 0) + 1;
          if (nextCount > 1) {
            throw Errors.conflict('Mỗi chương học chỉ được phép có tối đa 01 bài kiểm tra (Quiz).');
          }
          quizCountByTargetSection.set(finalSectionId, nextCount);
        }
      }
    }

    if (sectionsInput.length > 0) {
      await Section.bulkWrite(
        sectionsInput.map((sec) => ({
          updateOne: {
            filter: { _id: sec.id, courseId },
            update: { $set: { order: Math.round(Number(sec.order)) } },
          },
        }))
      );
    }

    if (lessonsInput.length > 0) {
      await Lesson.bulkWrite(
        lessonsInput.map((les) => ({
          updateOne: {
            filter: { _id: new Types.ObjectId(les.id), courseId: new Types.ObjectId(courseId) },
            update: {
              $set: {
                sectionId: new Types.ObjectId(les.sectionId),
                order: Math.round(Number(les.order)),
              },
            },
          },
        }))
      );
    }

    await resetCourseToDraftIfNeeded(course);

    return {
      updatedSections: sectionsInput.length,
      updatedLessons: lessonsInput.length,
    };
  }
}
