import { Lesson } from './lesson.model';
import { Section } from '../sections/section.model';
import { Course } from '../courses/course.model';
import { deleteFileFromR2 } from '../../utils/s3';

export class LessonService {
  static async getLessonsBySectionId(sectionId: string, publicOnly = false) {
    const filter: any = { sectionId };
    if (publicOnly) {
      filter.isPublished = true;
    }
    return Lesson.find(filter).sort({ order: 1 });
  }

  static async getLessonById(lessonId: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw new Error('Lesson not found');
    return lesson;
  }

  static async createLesson(sectionId: string, data: any) {
    const section = await Section.findById(sectionId);
    if (!section) throw new Error('Section not found');

    const { title, type, content, isPreview } = data;

    // Mỗi khóa học chỉ được phép có tối đa 01 bài Quiz cuối khóa
    if (type === 'quiz') {
      const existingQuiz = await Lesson.findOne({
        courseId: section.courseId,
        type: 'quiz',
      });
      if (existingQuiz) {
        throw new Error('Mỗi khóa học chỉ được phép có duy nhất 01 bài kiểm tra (Quiz) đánh giá cuối khóa.');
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

    // Cập nhật tổng số bài học của khóa học
    await Course.findByIdAndUpdate(section.courseId, { $inc: { totalLessons: 1 } });

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: section.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return lesson;
  }

  static async updateLesson(lessonId: string, data: any) {
    const currentLesson = await Lesson.findById(lessonId);
    if (!currentLesson) throw new Error('Lesson not found');

    const allowedFields = ['title', 'type', 'content', 'order', 'isPreview', 'isPublished'];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    if (updateData.type === 'quiz' || data.type === 'quiz') {
      updateData.isPreview = false;

      // Kiểm tra nếu đổi sang quiz mà khóa học đã có bài quiz khác
      const existingQuiz = await Lesson.findOne({
        courseId: currentLesson.courseId,
        type: 'quiz',
        _id: { $ne: currentLesson._id },
      });
      if (existingQuiz) {
        throw new Error('Mỗi khóa học chỉ được phép có duy nhất 01 bài kiểm tra (Quiz) đánh giá cuối khóa.');
      }
    }

    // Tự động dọn dẹp file cũ trên Cloudflare R2 / Server nếu giảng viên thay đổi video hoặc tài liệu
    if (updateData.content) {
      // 1. Kiểm tra videoUrl cũ
      const oldVideoUrl = currentLesson.content?.videoUrl;
      const newVideoUrl = updateData.content.videoUrl;
      if (oldVideoUrl && newVideoUrl && oldVideoUrl !== newVideoUrl) {
        // Xóa bất đồng bộ ngầm
        deleteFileFromR2(oldVideoUrl).catch((err) =>
          console.error('[LessonService] Failed to clean old video from R2:', err)
        );
      } else if (oldVideoUrl && updateData.type && updateData.type !== 'video') {
        // Đổi loại bài học từ video sang loại khác -> xóa video cũ
        deleteFileFromR2(oldVideoUrl).catch((err) =>
          console.error('[LessonService] Failed to clean old video from R2:', err)
        );
      }

      // 2. Kiểm tra file tài liệu cũ (nếu có)
      const oldFileUrl = currentLesson.content?.fileUrl;
      const newFileUrl = updateData.content.fileUrl;
      if (oldFileUrl && newFileUrl && oldFileUrl !== newFileUrl) {
        deleteFileFromR2(oldFileUrl).catch((err) =>
          console.error('[LessonService] Failed to clean old document from R2:', err)
        );
      }
    }

    const lesson = await Lesson.findByIdAndUpdate(lessonId, updateData, { new: true, runValidators: true });
    if (!lesson) throw new Error('Lesson not found');

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: lesson.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return lesson;
  }

  static async updateLessonMedia(lessonId: string, fileKey: string) {
    // Expected fileKey from S3
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw new Error('Lesson not found');

    if (lesson.type === 'video') {
      if (lesson.content?.videoUrl && lesson.content.videoUrl !== fileKey) {
        deleteFileFromR2(lesson.content.videoUrl).catch(console.error);
      }
      lesson.content.videoUrl = fileKey;
      lesson.content.videoProvider = 'upload';
    } else if (lesson.type === 'document') {
      if (lesson.content?.fileUrl && lesson.content.fileUrl !== fileKey) {
        deleteFileFromR2(lesson.content.fileUrl).catch(console.error);
      }
      lesson.content.fileUrl = fileKey;
    }

    await lesson.save();
    return lesson;
  }

  static async deleteLesson(lessonId: string) {
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) throw new Error('Lesson not found');

    // Tự động xóa file video hoặc tài liệu đính kèm trên R2 khi xóa bài học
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

    await Course.findByIdAndUpdate(lesson.courseId, { $inc: { totalLessons: -1 } });
    await Lesson.findByIdAndDelete(lessonId);

    // Chuyển khóa học về trạng thái draft nếu đang là published hoặc rejected
    await Course.findOneAndUpdate(
      { _id: lesson.courseId, status: { $in: ['published', 'rejected'] } },
      { status: 'draft', rejectionReason: null }
    );

    return { success: true, message: 'Lesson deleted successfully' };
  }
}

