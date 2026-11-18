import { Section } from './section.model';
import { Lesson } from '../lessons/lesson.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { deleteFileFromR2, extractFileKeyFromUrl } from '../../utils/s3';
import { signMediaToken, sanitizeStorageFileKey } from '../../utils/mediaToken';

export class SectionService {
  static async getSectionsByCourseId(
    courseId: string,
    user?: { userId: string; role: string }
  ): Promise<any[]> {
    let resolvedCourseId = courseId;
    let course: any = null;
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(courseId);
    if (isObjectId) {
      course = await Course.findById(courseId);
    } else {
      course = await Course.findOne({ slug: courseId });
    }
    if (course) {
      resolvedCourseId = course._id.toString();

      // Nếu khóa học chưa xuất bản, chỉ tác giả, admin hoặc học viên đã ghi danh mới được lấy danh sách bài học
      if (course.status !== 'published') {
        const isOwner = user && course.instructorId.toString() === user.userId;
        const isAdmin = user && (user.role === 'admin' || user.role === 'super_admin');
        let isEnrolled = false;
        if (user) {
          isEnrolled = Boolean(await Enrollment.exists({
            userId: user.userId,
            courseId: resolvedCourseId,
            status: 'active',
          }));
        }
        if (!isOwner && !isAdmin && !isEnrolled) {
          throw new Error('Khóa học này đang ở trạng thái nháp hoặc chưa được xuất bản');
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
          status: 'active',
        });
        if (enrollment) {
          hasFullAccess = true;
        }
      }
    }

    // Gắn danh sách bài học (lessons) vào từng section, bảo vệ content nếu chưa ghi danh
    const effectiveUid = user?.userId || 'guest_preview';
    const sectionsWithLessons = sections.map((sec) => {
      const sectionLessons = lessons
        .filter((les) => les.sectionId.toString() === sec._id.toString())
        .map((les) => {
          // Nếu bài học có preview hoặc user đã ghi danh -> trả về content nhưng thay URL R2 gốc bằng Signed URL 15 phút
          if (les.isPreview || hasFullAccess) {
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

  static async createSection(courseId: string, data: any) {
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
    await Course.findOneAndUpdate(
      { _id: courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return section;
  }

  static async updateSection(sectionId: string, data: any) {
    const allowedFields = ['title', 'description', 'order', 'isPublished'];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    const section = await Section.findByIdAndUpdate(sectionId, updateData, { new: true, runValidators: true });
    if (!section) throw new Error('Section not found');

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return section;
  }

  static async deleteSection(sectionId: string) {
    const section = await Section.findById(sectionId);
    if (!section) throw new Error('Section not found');

    // Lấy toàn bộ bài học thuộc chương để dọn dẹp file R2/Disk
    const lessons = await Lesson.find({ sectionId });
    for (const les of lessons) {
      if (les.content?.videoUrl) {
        deleteFileFromR2(les.content.videoUrl).catch(console.error);
      }
      if (les.content?.fileUrl) {
        deleteFileFromR2(les.content.fileUrl).catch(console.error);
      }
    }

    if (lessons.length > 0) {
      await Course.findByIdAndUpdate(section.courseId, { $inc: { totalLessons: -lessons.length } });
      await Lesson.deleteMany({ sectionId });
    }

    await Section.findByIdAndDelete(sectionId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return { success: true, message: 'Section deleted successfully' };
  }
}
