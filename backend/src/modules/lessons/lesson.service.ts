import { Types } from 'mongoose';
import { Lesson } from './lesson.model';
import { Section } from '../sections/section.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { User } from '../users/user.model';
import { Quiz } from '../quizzes/quiz.model';
import { QuizAttempt } from '../quizzes/quizAttempt.model';
import { Discussion } from '../discussions/discussion.model';
import { Progress } from '../progress/progress.model';
import { deleteFileFromR2, extractFileKeyFromUrl, normalizeInternalMediaUrl } from '../../utils/s3';
import { signMediaToken, sanitizeStorageFileKey } from '../../utils/mediaToken';
import { sanitizeLessonHtml } from '../../utils/sanitizeHtml';
import { Errors } from '../../common/errors/AppError';

function sanitizeLessonContentPayload(rawContent: any) {
  if (!rawContent || typeof rawContent !== 'object') return rawContent;
  const cleaned = { ...rawContent };
  if (cleaned.videoUrl !== undefined && cleaned.videoUrl !== null) {
    cleaned.videoUrl = normalizeInternalMediaUrl(cleaned.videoUrl) ?? cleaned.videoUrl;
  }
  if (cleaned.fileUrl !== undefined && cleaned.fileUrl !== null) {
    cleaned.fileUrl = normalizeInternalMediaUrl(cleaned.fileUrl) ?? cleaned.fileUrl;
  }
  if (typeof cleaned.text === 'string') {
    cleaned.text = sanitizeLessonHtml(cleaned.text);
  }
  if (cleaned.videoDuration === undefined && typeof cleaned.duration === 'number') {
    cleaned.videoDuration = cleaned.duration;
  }
  return cleaned;
}

export class LessonService {
  /**
   * Tổng hợp lại tổng thời lượng video (giây) của toàn bộ bài học trong khóa học
   */
  static async recalculateCourseTotalDuration(courseId: string | Types.ObjectId): Promise<number> {
    const cid = typeof courseId === 'string' ? new Types.ObjectId(courseId) : courseId;
    const agg = await Lesson.aggregate([
      { $match: { courseId: cid } },
      {
        $group: {
          _id: null,
          totalDuration: {
            $sum: {
              $cond: [
                { $and: [{ $isNumber: '$content.videoDuration' }, { $gt: ['$content.videoDuration', 0] }] },
                '$content.videoDuration',
                0,
              ],
            },
          },
        },
      },
    ]);
    const totalDuration = Math.round(agg[0]?.totalDuration || 0);
    await Course.findByIdAndUpdate(cid, { totalDuration });
    return totalDuration;
  }

  /**
   * Kiểm tra quyền thực tế trong Database và cấp Signed Stream URL có thời hạn 15 phút
   */
  static async getAuthorizedStreamInfo(lessonId: string, requestUserId?: string) {
    if (!lessonId || !/^[0-9a-fA-F]{24}$/.test(lessonId)) {
      throw Errors.badRequest('Mã bài học không hợp lệ');
    }

    const lesson = await Lesson.findById(lessonId).lean();
    if (!lesson) {
      throw Errors.notFound('Bài học không tồn tại');
    }

    const course = await Course.findById(lesson.courseId).select('instructorId status').lean();
    if (!course) {
      throw Errors.notFound('Khóa học không tồn tại');
    }

    let effectiveUserId = 'guest_preview';
    let hasAccess = false;

    if (requestUserId && /^[0-9a-fA-F]{24}$/.test(requestUserId)) {
      const dbUser = await User.findById(requestUserId).select('role status').lean();
      if (!dbUser || dbUser.status === 'banned') {
        throw Errors.forbidden('Tài khoản của bạn không hợp lệ hoặc đã bị khóa.');
      }

      effectiveUserId = dbUser._id.toString();

      // 1. Admin / Super Admin
      if (dbUser.role === 'admin' || (dbUser.role as string) === 'super_admin') {
        hasAccess = true;
      }
      // 2. Instructor sở hữu khóa học
      else if (course.instructorId.toString() === effectiveUserId) {
        hasAccess = true;
      }
      // 3. Học viên đã đăng ký khóa học hợp lệ (Enrollment active/completed và chưa hết hạn)
      else {
        const enrollment = await Enrollment.findOne({
          userId: effectiveUserId,
          courseId: lesson.courseId,
          status: { $in: ['active', 'completed'] },
        }).lean();

        if (enrollment) {
          const isExpired = enrollment.expiresAt && new Date(enrollment.expiresAt) < new Date();
          if (!isExpired) {
            hasAccess = true;
          }
        }
      }
    }

    // 4. Bài học được đánh dấu xem thử công khai (Preview)
    if (!hasAccess && lesson.isPreview && course.status === 'published') {
      hasAccess = true;
    }

    if (!hasAccess) {
      if (!requestUserId) {
        throw Errors.unauthorized('Vui lòng đăng nhập để xem bài học này.');
      }
      throw Errors.forbidden('Bạn cần đăng ký khóa học để có quyền xem video bài giảng này.');
    }

    const rawVideoUrl = lesson.content?.videoUrl || '';
    const extractedKey = extractFileKeyFromUrl(rawVideoUrl);
    const cleanFileKey = extractedKey ? sanitizeStorageFileKey(extractedKey) : null;

    if (cleanFileKey) {
      const { token, expiresAt } = signMediaToken({
        userId: effectiveUserId,
        lessonId: lesson._id.toString(),
        courseId: lesson.courseId.toString(),
        fileKey: cleanFileKey,
      });

      const signedStreamUrl = `/api/v1/media/${cleanFileKey}?token=${encodeURIComponent(token)}`;
      const isHls = cleanFileKey.toLowerCase().endsWith('.m3u8');

      return {
        lessonId: lesson._id.toString(),
        courseId: lesson.courseId.toString(),
        streamUrl: signedStreamUrl,
        streamType: isHls ? 'hls' : 'video',
        expiresAt,
        isPreview: Boolean(lesson.isPreview),
      };
    }

    // Trường hợp link YouTube hoặc video sample bên ngoài
    const fallbackUrl =
      rawVideoUrl.trim() ||
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
    const isExternalHls = fallbackUrl.toLowerCase().includes('.m3u8');

    return {
      lessonId: lesson._id.toString(),
      courseId: lesson.courseId.toString(),
      streamUrl: fallbackUrl,
      streamType: isExternalHls ? 'hls' : 'external',
      expiresAt: Date.now() + 15 * 60 * 1000,
      isPreview: Boolean(lesson.isPreview),
    };
  }
  static async getLessonsBySectionId(
    sectionId: string,
    user?: { userId: string; role: string }
  ): Promise<any[]> {
    if (!sectionId || !/^[0-9a-fA-F]{24}$/.test(sectionId)) {
      throw Errors.badRequest('Mã chương học không hợp lệ');
    }

    const section = await Section.findById(sectionId).lean();
    if (!section) {
      throw Errors.notFound('Chương học');
    }

    const course = await Course.findById(section.courseId).lean();
    if (!course) {
      throw Errors.notFound('Khóa học');
    }

    const isAdmin = Boolean(user && (user.role === 'admin' || user.role === 'super_admin'));
    const isOwner = Boolean(user && course.instructorId.toString() === user.userId);
    const isEnrolled = Boolean(
      user &&
      (await Enrollment.exists({
        userId: user.userId,
        courseId: course._id,
        status: { $in: ['active', 'completed'] },
      }))
    );

    const hasFullAccess = isAdmin || isOwner || isEnrolled;

    if (course.status !== 'published' && !hasFullAccess) {
      throw Errors.forbidden('Khóa học này đang ở trạng thái nháp hoặc chưa được xuất bản');
    }

    const lessons = await Lesson.find({ sectionId }).sort({ order: 1 }).lean();
    const effectiveUid = user?.userId || 'guest_preview';
    const courseIdStr = course._id.toString();

    return lessons.map((les) => {
      if (les.isPreview || hasFullAccess) {
        const safeContent = { ...(les.content || {}) };
        if (safeContent.videoUrl) {
          const extractedKey = extractFileKeyFromUrl(safeContent.videoUrl);
          const cleanKey = extractedKey ? sanitizeStorageFileKey(extractedKey) : null;
          if (cleanKey) {
            const { token } = signMediaToken({
              userId: effectiveUid,
              lessonId: les._id.toString(),
              courseId: courseIdStr,
              fileKey: cleanKey,
            });
            safeContent.videoUrl = `/api/v1/media/${cleanKey}?token=${encodeURIComponent(token)}`;
          }
        }
        return {
          ...les,
          content: safeContent,
          isLocked: false,
        };
      }

      // Ẩn toàn bộ nội dung bài giảng trả phí đối với người chưa mua khóa học
      return {
        ...les,
        content: {},
        isLocked: true,
      };
    });
  }

  static async getLessonById(lessonId: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Bài học');
    return lesson;
  }

  static async createLesson(sectionId: string, data: any) {
    const section = await Section.findById(sectionId);
    if (!section) throw Errors.notFound('Chương học');

    const { title, type, isPreview } = data;
    const content = sanitizeLessonContentPayload(data.content);

    // Mỗi khóa học chỉ được phép có tối đa 01 bài Quiz cuối khóa
    if (type === 'quiz') {
      const existingQuiz = await Lesson.findOne({
        courseId: section.courseId,
        type: 'quiz',
      });
      if (existingQuiz) {
        throw Errors.conflict('Mỗi khóa học chỉ được phép có duy nhất 01 bài kiểm tra (Quiz) đánh giá cuối khóa.');
      }
    }

    // Find highest order
    const lastLesson = await Lesson.findOne({ sectionId }).sort({ order: -1 });
    const order = lastLesson ? lastLesson.order + 1 : 1;

    const finalIsPreview = type === 'quiz' ? false : (isPreview || false);

    const lesson = await Lesson.create({
      sectionId,
      courseId: section.courseId,
      title,
      type,
      content,
      isPreview: finalIsPreview,
      isPublished: true,
      order,
    });

    // Cập nhật tổng số bài học & tổng thời lượng của khóa học
    await Course.findByIdAndUpdate(section.courseId, { $inc: { totalLessons: 1 } });
    await LessonService.recalculateCourseTotalDuration(section.courseId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return lesson;
  }

  static async updateLesson(lessonId: string, data: any) {
    const currentLesson = await Lesson.findById(lessonId);
    if (!currentLesson) throw Errors.notFound('Bài học');

    const allowedFields = ['title', 'type', 'content', 'order', 'isPreview', 'isPublished'];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    if (updateData.content !== undefined) {
      const sanitized = sanitizeLessonContentPayload(updateData.content);
      // Giữ lại videoDuration hoặc quizId hiện có nếu client cập nhật tiêu đề/metadata mà không gửi lại các trường này
      if (
        (updateData.type || currentLesson.type) === 'video' &&
        sanitized.videoDuration === undefined &&
        currentLesson.content?.videoDuration &&
        sanitized.videoUrl &&
        (sanitized.videoUrl === currentLesson.content?.videoUrl ||
          (extractFileKeyFromUrl(sanitized.videoUrl) !== null &&
            extractFileKeyFromUrl(sanitized.videoUrl) === extractFileKeyFromUrl(currentLesson.content?.videoUrl)))
      ) {
        sanitized.videoDuration = currentLesson.content.videoDuration;
      }
      if (
        (updateData.type || currentLesson.type) === 'quiz' &&
        sanitized.quizId === undefined &&
        currentLesson.content?.quizId
      ) {
        sanitized.quizId = currentLesson.content.quizId;
      }
      updateData.content = sanitized;
    }

    const effectiveNextType = updateData.type || currentLesson.type;

    if (effectiveNextType === 'quiz') {
      updateData.isPreview = false;

      // Kiểm tra nếu đổi sang quiz mà khóa học đã có bài quiz khác
      const existingQuiz = await Lesson.findOne({
        courseId: currentLesson.courseId,
        type: 'quiz',
        _id: { $ne: currentLesson._id },
      });
      if (existingQuiz) {
        throw Errors.conflict('Mỗi khóa học chỉ được phép có duy nhất 01 bài kiểm tra (Quiz) đánh giá cuối khóa.');
      }
    }

    const hasEnrolledStudents = Boolean(
      await Enrollment.exists({
        courseId: currentLesson.courseId,
        status: { $in: ['active', 'completed'] },
      })
    );

    // Tự động dọn dẹp file cũ trên Cloudflare R2 / Server CHỈ KHI fileKey thực sự thay đổi (không bị lừa bởi ?token=...)
    const oldVideoKey = extractFileKeyFromUrl(currentLesson.content?.videoUrl);
    const oldFileKey = extractFileKeyFromUrl(currentLesson.content?.fileUrl);

    if (oldVideoKey) {
      const incomingVideoUrl = updateData.content?.videoUrl;
      const newVideoKey = extractFileKeyFromUrl(incomingVideoUrl);

      if (effectiveNextType !== 'video') {
        if (!hasEnrolledStudents) {
          deleteFileFromR2(oldVideoKey).catch((err) =>
            console.error('[LessonService] Failed to clean old video after type change:', err)
          );
        }
      } else if (updateData.content !== undefined) {
        if (incomingVideoUrl && oldVideoKey !== newVideoKey) {
          // Đổi sang video mới khác fileKey (hoặc chuyển từ file R2 sang link YouTube ngoài)
          deleteFileFromR2(oldVideoKey).catch((err) =>
            console.error('[LessonService] Failed to clean replaced video from R2:', err)
          );
        } else if (!incomingVideoUrl && !hasEnrolledStudents) {
          deleteFileFromR2(oldVideoKey).catch((err) =>
            console.error('[LessonService] Failed to clean removed video from R2:', err)
          );
        }
      }
    }

    if (oldFileKey) {
      const incomingFileUrl = updateData.content?.fileUrl;
      const newFileKey = extractFileKeyFromUrl(incomingFileUrl);
      const isDocCapableType = ['article', 'document', 'text'].includes(effectiveNextType);

      if (!isDocCapableType) {
        if (!hasEnrolledStudents) {
          deleteFileFromR2(oldFileKey).catch((err) =>
            console.error('[LessonService] Failed to clean old document after type change:', err)
          );
        }
      } else if (updateData.content !== undefined) {
        if (incomingFileUrl && oldFileKey !== newFileKey) {
          deleteFileFromR2(oldFileKey).catch((err) =>
            console.error('[LessonService] Failed to clean replaced document from R2:', err)
          );
        } else if (!incomingFileUrl && !hasEnrolledStudents) {
          deleteFileFromR2(oldFileKey).catch((err) =>
            console.error('[LessonService] Failed to clean removed document from R2:', err)
          );
        }
      }
    }

    const lesson = await Lesson.findByIdAndUpdate(lessonId, updateData, { new: true, runValidators: true });
    if (!lesson) throw Errors.notFound('Bài học');

    await LessonService.recalculateCourseTotalDuration(lesson.courseId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: lesson.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return lesson;
  }

  static async updateLessonMedia(lessonId: string, fileKey: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Bài học');

    const cleanFileKey = normalizeInternalMediaUrl(fileKey) || fileKey;
    const incomingKey = extractFileKeyFromUrl(cleanFileKey) || cleanFileKey;

    if (lesson.type === 'video') {
      const oldVideoKey = extractFileKeyFromUrl(lesson.content?.videoUrl);
      if (oldVideoKey && oldVideoKey !== incomingKey) {
        deleteFileFromR2(oldVideoKey).catch(console.error);
      }
      lesson.content.videoUrl = cleanFileKey;
      lesson.content.videoProvider = 'upload';
    } else if (lesson.type === 'document' || lesson.type === 'article' || lesson.type === 'text') {
      const oldDocKey = extractFileKeyFromUrl(lesson.content?.fileUrl);
      if (oldDocKey && oldDocKey !== incomingKey) {
        deleteFileFromR2(oldDocKey).catch(console.error);
      }
      lesson.content.fileUrl = cleanFileKey;
    }

    await lesson.save();
    await LessonService.recalculateCourseTotalDuration(lesson.courseId);
    return lesson;
  }

  static async deleteLesson(lessonId: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Bài học');

    // Bảo vệ học viên đã ghi danh: không cho xóa cứng bài giảng của khóa học đã có người mua
    const enrolledCount = await Enrollment.countDocuments({
      courseId: lesson.courseId,
      status: { $in: ['active', 'completed'] },
    });
    if (enrolledCount > 0) {
      throw Errors.conflict(
        `Không thể xóa cứng bài giảng vì khóa học đang có ${enrolledCount} học viên ghi danh. Vui lòng giữ nguyên giáo trình để bảo vệ quyền học của học viên.`
      );
    }

    if (lesson.content?.videoUrl) {
      deleteFileFromR2(lesson.content.videoUrl).catch((err) =>
        console.error('[LessonService] Failed to delete lesson video from R2:', err)
      );
    }
    if (lesson.content?.fileUrl) {
      deleteFileFromR2(lesson.content.fileUrl).catch((err) =>
        console.error('[LessonService] Failed to delete lesson document from R2:', err)
      );
    }

    const quizzes = await Quiz.find({ lessonId: lesson._id }).select('_id').lean();
    const quizIds = quizzes.map((q) => q._id);

    await Promise.all([
      quizIds.length > 0 ? QuizAttempt.deleteMany({ quizId: { $in: quizIds } }) : Promise.resolve(),
      Quiz.deleteMany({ lessonId: lesson._id }),
      Discussion.deleteMany({ lessonId: lesson._id }),
      Progress.deleteMany({ lessonId: lesson._id }),
      Course.findByIdAndUpdate(lesson.courseId, { $inc: { totalLessons: -1 } }),
      Lesson.findByIdAndDelete(lessonId),
    ]);

    await LessonService.recalculateCourseTotalDuration(lesson.courseId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: lesson.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return { success: true, message: 'Lesson deleted successfully' };
  }
}

