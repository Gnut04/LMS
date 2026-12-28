import { Request, Response, NextFunction } from 'express';
import { Course } from '../modules/courses/course.model';

/**
 * Middleware to check if the current user is the instructor of the course.
 * Expects `req.user` to be populated by the `protect` middleware.
 * Looks for course ID in `req.params.id` or `req.params.courseId`.
 */
export const isCourseInstructor = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Not authorized' });
      return;
    }

    // Determine the course ID from params (prioritize courseId over id for nested routes)
    const rawCourseId = (req.params.courseId || req.params.id) as string;

    if (!rawCourseId) {
      res.status(400).json({ error: 'Course ID is required in URL parameters' });
      return;
    }

    let course = null;
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawCourseId);
    if (isObjectId) {
      course = await Course.findById(rawCourseId);
    }
    if (!course) {
      course = await Course.findOne({ slug: rawCourseId });
    }

    if (!course) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }

    // Check ownership or admin
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
    if (!isAdmin && course.instructorId.toString() !== req.user.userId) {
      res.status(403).json({ error: 'You do not have permission to modify this course' });
      return;
    }

    // Attach course and standardized courseId to req
    req.params.courseId = course._id.toString();
    (req as any).course = course;
    
    next();
  } catch (error) {
    next(error);
  }
};

import { Section } from '../modules/sections/section.model';
import { Lesson } from '../modules/lessons/lesson.model';

export const isSectionInstructor = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const sectionId = req.params.sectionId || req.params.id;
    if (!sectionId) {
      res.status(400).json({ error: 'Section ID is required' }); return;
    }
    const section = await Section.findById(sectionId).populate('courseId');
    if (!section) {
      res.status(404).json({ error: 'Section not found' }); return;
    }
    const course = section.courseId as any;
    const sectionCourseId = course?._id ? course._id.toString() : course?.toString?.();
    if (req.params.courseId && sectionCourseId && req.params.courseId !== sectionCourseId) {
      res.status(404).json({ error: 'Section does not belong to this course' });
      return;
    }
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'super_admin';
    if (!isAdmin && course?.instructorId?.toString() !== req.user?.userId) {
      res.status(403).json({ error: 'Not authorized for this section' }); return;
    }
    next();
  } catch (error) { next(error); }
};

export const isLessonInstructor = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const lessonId = req.params.id;
    if (!lessonId) {
      res.status(400).json({ error: 'Lesson ID is required' }); return;
    }
    const lesson = await Lesson.findById(lessonId).populate('courseId');
    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found' }); return;
    }
    const course = lesson.courseId as any;
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'super_admin';
    if (!isAdmin && course.instructorId.toString() !== req.user?.userId) {
      res.status(403).json({ error: 'Not authorized for this lesson' }); return;
    }
    next();
  } catch (error) { next(error); }
};

import { Enrollment } from '../modules/enrollments/enrollment.model';

export const isEnrolled = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const lessonId = req.params.id;
    if (!lessonId) {
      res.status(400).json({ error: 'Lesson ID is required' }); return;
    }
    const lesson = await Lesson.findById(lessonId);
    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found' }); return;
    }

    // Admins bypass all checks immediately
    if (req.user && (req.user.role === 'admin' || req.user.role === 'super_admin')) {
      return next();
    }

    // Preview lesson: only open publicly if parent course is published (or requester is course owner)
    if (lesson.isPreview) {
      const previewCourse = await Course.findById(lesson.courseId);
      const isOwner = Boolean(
        req.user && previewCourse && previewCourse.instructorId?.toString() === req.user.userId
      );
      if (isOwner || previewCourse?.status === 'published') {
        return next();
      }
      if (!req.user) {
        res.status(401).json({ error: 'Please login to view this lesson' }); return;
      }
      res.status(403).json({ error: 'Course is not published' }); return;
    }

    if (!req.user) {
      res.status(401).json({ error: 'Please login to view this lesson' }); return;
    }

    const course = await Course.findById(lesson.courseId);
    if (course && course.instructorId.toString() === req.user.userId) {
      return next();
    }

    const now = new Date();
    const enrollment = await Enrollment.findOne({
      userId: req.user.userId,
      courseId: lesson.courseId,
      status: { $in: ['active', 'completed'] },
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    });

    if (!enrollment) {
      res.status(403).json({ error: 'You must enroll in this course to view this lesson' }); return;
    }

    next();
  } catch (error) { next(error); }
};
