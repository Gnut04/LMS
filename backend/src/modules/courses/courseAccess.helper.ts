/**
 * backend/src/modules/courses/courseAccess.helper.ts
 *
 * Shared security & moderation guards for Course / Section / Lesson / Quiz mutations:
 * - [AUD-P1-10]: Block non-admin writes on `pending_review` / `archived` courses & reset `published`/`rejected` -> `draft`.
 * - [AUD-P1-11]: Block cross-course R2 media key IDOR & prevent deleting R2 files still referenced by other documents.
 */
import { Course } from './course.model';
import { Lesson } from '../lessons/lesson.model';
import { deleteFileFromR2, extractFileKeyFromUrl } from '../../utils/s3';
import { Errors } from '../../common/errors/AppError';

export function assertCourseEditableByRole(
  course: { status?: string } | null | undefined,
  userRole?: string
): void {
  if (!course) return;
  const isAdmin = userRole === 'admin' || userRole === 'super_admin';
  if (isAdmin) return;

  if (course.status === 'pending_review') {
    throw Errors.conflict(
      'Khóa học đang chờ Ban Quản trị phê duyệt, tạm thời không thể chỉnh sửa nội dung.'
    );
  }
  if (course.status === 'archived') {
    throw Errors.conflict(
      'Khóa học đã được lưu trữ (archived), không thể chỉnh sửa nội dung.'
    );
  }
}

export async function resetCourseToDraftIfNeeded(
  course: { _id: any; status?: string } | null | undefined
): Promise<void> {
  if (!course) return;
  if (course.status === 'published' || course.status === 'rejected') {
    await Course.findByIdAndUpdate(course._id, {
      status: 'draft',
      rejectionReason: null,
    });
  }
}

export function assertMediaKeyBelongsToCourse(
  rawUrlOrKey: string | null | undefined,
  targetCourseId: string,
  userRole?: string
): void {
  const isAdmin = userRole === 'admin' || userRole === 'super_admin';
  if (isAdmin || !rawUrlOrKey) return;

  const key = extractFileKeyFromUrl(rawUrlOrKey);
  if (!key) return;

  const courseScopedMatch = key.match(/^(?:videos|courses)\/([0-9a-fA-F]{24})\//i);
  if (courseScopedMatch && courseScopedMatch[1] !== targetCourseId) {
    throw Errors.forbidden('Không được phép gắn tệp media thuộc về khóa học khác.');
  }
}

export async function safeDeleteR2KeyIfUnreferenced(
  oldKey: string | null | undefined,
  exclude?: { lessonId?: string; courseId?: string }
): Promise<void> {
  if (!oldKey) return;

  const candidates = [oldKey, `/api/v1/media/${oldKey}`];

  const lessonFilter: any = {
    $or: [
      { 'content.videoUrl': { $in: candidates } },
      { 'content.fileUrl': { $in: candidates } },
    ],
  };
  if (exclude?.lessonId) {
    lessonFilter._id = { $ne: exclude.lessonId };
  }

  const courseFilter: any = {
    $or: [
      { thumbnail: { $in: candidates } },
      { previewVideo: { $in: candidates } },
    ],
  };
  if (exclude?.courseId) {
    courseFilter._id = { $ne: exclude.courseId };
  }

  const [stillInLesson, stillInCourse] = await Promise.all([
    Lesson.exists(lessonFilter),
    Course.exists(courseFilter),
  ]);

  if (!stillInLesson && !stillInCourse) {
    deleteFileFromR2(oldKey).catch(console.error);
  }
}
