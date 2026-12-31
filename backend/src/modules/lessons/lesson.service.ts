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
import {
  deleteFileFromR2,
  deletePrefixFromR2,
  extractFileKeyFromUrl,
  normalizeInternalMediaUrl,
} from '../../utils/s3';
import { signMediaToken, sanitizeStorageFileKey } from '../../utils/mediaToken';
import { sanitizeLessonHtml } from '../../utils/sanitizeHtml';
import { HlsPackagerService } from '../../services/hlsPackager.service';
import { AppError, Errors } from '../../common/errors/AppError';
import {
  assertCourseEditableByRole,
  assertMediaKeyBelongsToCourse,
  resetCourseToDraftIfNeeded,
  safeDeleteR2KeyIfUnreferenced,
} from '../courses/courseAccess.helper';

function sanitizeLessonContentPayload(rawContent: any) {
  if (!rawContent || typeof rawContent !== 'object') return rawContent;
  const cleaned = { ...rawContent };
  // Không cho phép client tự ghi đè các trường nội bộ của HLS AES-128
  delete cleaned.hlsUrl;
  delete cleaned.hlsKeyEnc;
  delete cleaned.hlsIvHex;
  delete cleaned.hlsStatus;
  if (cleaned.videoUrl !== undefined && cleaned.videoUrl !== null) {
    cleaned.videoUrl = normalizeInternalMediaUrl(cleaned.videoUrl) ?? cleaned.videoUrl;
    // [AUD-P1-08] Tự suy diễn videoProvider = 'upload' cho mọi video lưu nội bộ để kích hoạt đóng gói HLS AES-128 Lớp 2
    if (extractFileKeyFromUrl(cleaned.videoUrl)) {
      cleaned.videoProvider = 'upload';
    }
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

function stripSensitiveLessonFields<T extends any>(lessonDoc: T): T {
  if (!lessonDoc) return lessonDoc;
  const obj = typeof (lessonDoc as any).toObject === 'function' ? (lessonDoc as any).toObject() : lessonDoc;
  if (obj?.content && 'hlsKeyEnc' in obj.content) {
    delete obj.content.hlsKeyEnc;
  }
  return obj;
}

export interface MediaSessionContext {
  sessionId?: string;
  hasRefreshCookie?: boolean;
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
  static async getAuthorizedStreamInfo(
    lessonId: string,
    requestUserId?: string,
    sessionContext?: MediaSessionContext
  ) {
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
      const dbUser = await User.findById(requestUserId).select('role status deletedAt').lean();
      if (!dbUser) {
        throw Errors.unauthorized('Tài khoản không tồn tại hoặc không hợp lệ.');
      }
      if (dbUser.status === 'banned') {
        throw Errors.accountBanned('Tài khoản của bạn không hợp lệ hoặc đã bị khóa.');
      }
      if (dbUser.deletedAt != null || dbUser.status !== 'active') {
        throw new AppError(
          'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
          403,
          'ACCOUNT_INACTIVE'
        );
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

    const preferredMediaUrl =
      lesson.content?.hlsStatus === 'ready' && lesson.content?.hlsUrl
        ? lesson.content.hlsUrl
        : lesson.content?.videoUrl || '';
    const extractedKey = extractFileKeyFromUrl(preferredMediaUrl);
    const cleanFileKey = extractedKey ? sanitizeStorageFileKey(extractedKey) : null;

    if (cleanFileKey) {
      const isAuthenticatedViewer = effectiveUserId !== 'guest_preview';
      const { token, expiresAt } = signMediaToken({
        userId: effectiveUserId,
        lessonId: lesson._id.toString(),
        courseId: lesson.courseId.toString(),
        fileKey: cleanFileKey,
        sessionId: isAuthenticatedViewer ? sessionContext?.sessionId : undefined,
        cookieBound: isAuthenticatedViewer ? Boolean(sessionContext?.hasRefreshCookie) : false,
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
      (lesson.content?.videoUrl || '').trim() ||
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
    user?: { userId: string; role: string; sessionId?: string; hasRefreshCookie?: boolean }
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
        const safeContent: Record<string, any> = { ...(les.content || {}) };
        delete safeContent.hlsKeyEnc;
        if (safeContent.videoUrl) {
          const extractedKey = extractFileKeyFromUrl(safeContent.videoUrl);
          const cleanKey = extractedKey ? sanitizeStorageFileKey(extractedKey) : null;
          if (cleanKey) {
            const isAuthViewer = effectiveUid !== 'guest_preview';
            const { token } = signMediaToken({
              userId: effectiveUid,
              lessonId: les._id.toString(),
              courseId: courseIdStr,
              fileKey: cleanKey,
              sessionId: isAuthViewer ? user?.sessionId : undefined,
              cookieBound: isAuthViewer ? Boolean(user?.hasRefreshCookie) : false,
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
    return stripSensitiveLessonFields(lesson);
  }

  static async createLesson(sectionId: string, data: any, userRole?: string) {
    const section = await Section.findById(sectionId);
    if (!section) throw Errors.notFound('Chương học');

    const course = await Course.findById(section.courseId).select('_id status').lean();
    assertCourseEditableByRole(course, userRole);

    const { title, type, isPreview } = data;
    const content = sanitizeLessonContentPayload(data.content);
    const targetCourseId = section.courseId.toString();
    assertMediaKeyBelongsToCourse(content?.videoUrl, targetCourseId, userRole);
    assertMediaKeyBelongsToCourse(content?.fileUrl, targetCourseId, userRole);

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
    // Khi khóa học có thêm bài mới, học viên trước đó hoàn thành 100% cần chuyển về trạng thái active
    await Enrollment.updateMany(
      { courseId: section.courseId, status: 'completed' },
      { $set: { status: 'active', completedAt: null } }
    );
    await LessonService.recalculateCourseTotalDuration(section.courseId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    const createdVideoKey = extractFileKeyFromUrl(lesson.content?.videoUrl);
    if (
      type === 'video' &&
      createdVideoKey &&
      createdVideoKey.toLowerCase().endsWith('.mp4')
    ) {
      HlsPackagerService.schedulePackaging(lesson._id.toString());
    }

    return stripSensitiveLessonFields(lesson);
  }

  static async updateLesson(lessonId: string, data: any, userRole?: string) {
    const currentLesson = await Lesson.findById(lessonId).select('+content.hlsKeyEnc');
    if (!currentLesson) throw Errors.notFound('Bài học');

    const parentCourse = await Course.findById(currentLesson.courseId).select('_id status').lean();
    assertCourseEditableByRole(parentCourse, userRole);

    const allowedFields = ['title', 'type', 'content', 'order', 'isPreview', 'isPublished'];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    const effectiveNextType = updateData.type || currentLesson.type;
    const oldVideoKey = extractFileKeyFromUrl(currentLesson.content?.videoUrl);
    let shouldResetHls = effectiveNextType !== 'video';
    let shouldScheduleNewHls = false;

    if (updateData.content !== undefined) {
      const sanitized = sanitizeLessonContentPayload(updateData.content);
      const targetCourseId = currentLesson.courseId.toString();
      assertMediaKeyBelongsToCourse(sanitized?.videoUrl, targetCourseId, userRole);
      assertMediaKeyBelongsToCourse(sanitized?.fileUrl, targetCourseId, userRole);
      const incomingVideoKey = extractFileKeyFromUrl(sanitized.videoUrl);
      const isSameVideo =
        effectiveNextType === 'video' &&
        ((sanitized.videoUrl === undefined && Boolean(currentLesson.content?.videoUrl)) ||
          (sanitized.videoUrl === currentLesson.content?.videoUrl) ||
          (oldVideoKey !== null && incomingVideoKey === oldVideoKey));

      if (sanitized.videoUrl === undefined && isSameVideo && currentLesson.content?.videoUrl) {
        sanitized.videoUrl = currentLesson.content.videoUrl;
        if (sanitized.videoProvider === undefined && currentLesson.content?.videoProvider) {
          sanitized.videoProvider = currentLesson.content.videoProvider;
        }
      }

      // Giữ lại videoDuration hoặc quizId hiện có nếu client cập nhật tiêu đề/metadata mà không gửi lại các trường này
      if (
        effectiveNextType === 'video' &&
        sanitized.videoDuration === undefined &&
        currentLesson.content?.videoDuration &&
        isSameVideo
      ) {
        sanitized.videoDuration = currentLesson.content.videoDuration;
      }

      // Bảo toàn hoặc reset metadata HLS AES-128 tùy theo video nguồn có thay đổi hay không
      if (isSameVideo) {
        sanitized.hlsUrl = currentLesson.content?.hlsUrl ?? null;
        sanitized.hlsKeyEnc = currentLesson.content?.hlsKeyEnc ?? null;
        sanitized.hlsIvHex = currentLesson.content?.hlsIvHex ?? null;
        sanitized.hlsStatus = currentLesson.content?.hlsStatus ?? 'none';
      } else {
        shouldResetHls = true;
        sanitized.hlsUrl = null;
        sanitized.hlsKeyEnc = null;
        sanitized.hlsIvHex = null;
        sanitized.hlsStatus = 'none';
        if (
          effectiveNextType === 'video' &&
          incomingVideoKey &&
          incomingVideoKey.toLowerCase().endsWith('.mp4')
        ) {
          shouldScheduleNewHls = true;
        }
      }

      if (
        effectiveNextType === 'quiz' &&
        sanitized.quizId === undefined &&
        currentLesson.content?.quizId
      ) {
        sanitized.quizId = currentLesson.content.quizId;
      }
      updateData.content = sanitized;
    } else if (effectiveNextType !== 'video' && currentLesson.content?.hlsUrl) {
      updateData['content.hlsUrl'] = null;
      updateData['content.hlsKeyEnc'] = null;
      updateData['content.hlsIvHex'] = null;
      updateData['content.hlsStatus'] = 'none';
    }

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
    const oldFileKey = extractFileKeyFromUrl(currentLesson.content?.fileUrl);

    if (shouldResetHls && currentLesson.content?.hlsUrl) {
      deletePrefixFromR2(`hls/${lessonId}`).catch((err) =>
        console.error('[LessonService] Failed to clean old HLS prefix:', err)
      );
    }

    if (oldVideoKey) {
      const incomingVideoUrl = updateData.content?.videoUrl;
      const newVideoKey = extractFileKeyFromUrl(incomingVideoUrl);

      if (effectiveNextType !== 'video') {
        if (!hasEnrolledStudents) {
          await safeDeleteR2KeyIfUnreferenced(oldVideoKey, { lessonId });
        }
      } else if (updateData.content !== undefined) {
        if (incomingVideoUrl && oldVideoKey !== newVideoKey) {
          await safeDeleteR2KeyIfUnreferenced(oldVideoKey, { lessonId });
        } else if (!incomingVideoUrl && !hasEnrolledStudents) {
          await safeDeleteR2KeyIfUnreferenced(oldVideoKey, { lessonId });
        }
      }
    }

    if (oldFileKey) {
      const incomingFileUrl = updateData.content?.fileUrl;
      const newFileKey = extractFileKeyFromUrl(incomingFileUrl);
      const isDocCapableType = ['article', 'document', 'text'].includes(effectiveNextType);

      if (!isDocCapableType) {
        if (!hasEnrolledStudents) {
          await safeDeleteR2KeyIfUnreferenced(oldFileKey, { lessonId });
        }
      } else if (updateData.content !== undefined) {
        if (incomingFileUrl && oldFileKey !== newFileKey) {
          await safeDeleteR2KeyIfUnreferenced(oldFileKey, { lessonId });
        } else if (!incomingFileUrl && !hasEnrolledStudents) {
          await safeDeleteR2KeyIfUnreferenced(oldFileKey, { lessonId });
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

    if (shouldScheduleNewHls) {
      HlsPackagerService.schedulePackaging(lesson._id.toString());
    }

    return stripSensitiveLessonFields(lesson);
  }

  static async updateLessonMedia(lessonId: string, fileKey: string, userRole?: string) {
    const lesson = await Lesson.findById(lessonId).select('+content.hlsKeyEnc');
    if (!lesson) throw Errors.notFound('Bài học');

    const parentCourse = await Course.findById(lesson.courseId).select('_id status').lean();
    assertCourseEditableByRole(parentCourse, userRole);

    const cleanFileKey = normalizeInternalMediaUrl(fileKey) || fileKey;
    assertMediaKeyBelongsToCourse(cleanFileKey, lesson.courseId.toString(), userRole);
    const incomingKey = extractFileKeyFromUrl(cleanFileKey) || cleanFileKey;
    let scheduleHls = false;

    if (lesson.type === 'video') {
      const oldVideoKey = extractFileKeyFromUrl(lesson.content?.videoUrl);
      if (oldVideoKey && oldVideoKey !== incomingKey) {
        await safeDeleteR2KeyIfUnreferenced(oldVideoKey, { lessonId });
      }
      if (!oldVideoKey || oldVideoKey !== incomingKey) {
        if (lesson.content?.hlsUrl) {
          deletePrefixFromR2(`hls/${lessonId}`).catch(console.error);
        }
        lesson.content.hlsUrl = null;
        lesson.content.hlsKeyEnc = null;
        lesson.content.hlsIvHex = null;
        lesson.content.hlsStatus = 'none';
        if (incomingKey.toLowerCase().endsWith('.mp4')) {
          scheduleHls = true;
        }
      }
      lesson.content.videoUrl = cleanFileKey;
      lesson.content.videoProvider = 'upload';
    } else if (lesson.type === 'document' || lesson.type === 'article' || lesson.type === 'text') {
      const oldDocKey = extractFileKeyFromUrl(lesson.content?.fileUrl);
      if (oldDocKey && oldDocKey !== incomingKey) {
        await safeDeleteR2KeyIfUnreferenced(oldDocKey, { lessonId });
      }
      lesson.content.fileUrl = cleanFileKey;
    }

    await lesson.save();
    await LessonService.recalculateCourseTotalDuration(lesson.courseId);
    await resetCourseToDraftIfNeeded(parentCourse);

    if (scheduleHls) {
      HlsPackagerService.schedulePackaging(lesson._id.toString());
    }

    return stripSensitiveLessonFields(lesson);
  }

  static async deleteLesson(lessonId: string, userRole?: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw Errors.notFound('Bài học');

    const parentCourse = await Course.findById(lesson.courseId).select('_id status').lean();
    assertCourseEditableByRole(parentCourse, userRole);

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

    const oldVideoKey = extractFileKeyFromUrl(lesson.content?.videoUrl);
    if (oldVideoKey) {
      await safeDeleteR2KeyIfUnreferenced(oldVideoKey, { lessonId });
    }
    if (lesson.content?.hlsUrl) {
      deletePrefixFromR2(`hls/${lessonId}`).catch((err) =>
        console.error('[LessonService] Failed to delete lesson HLS prefix from R2:', err)
      );
    }
    const oldFileKey = extractFileKeyFromUrl(lesson.content?.fileUrl);
    if (oldFileKey) {
      await safeDeleteR2KeyIfUnreferenced(oldFileKey, { lessonId });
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

