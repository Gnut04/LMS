import { Router } from 'express';
import { EnrollmentController } from './enrollment.controller';
import { protect } from '../../middleware/auth.middleware';

const router: Router = Router();

// Student only routes
router.get('/my-courses', protect, EnrollmentController.getMyCourses);
router.get('/check/:courseId', protect, EnrollmentController.checkEnrollment);
router.get('/progress/:courseId', protect, EnrollmentController.getCourseProgress);
router.patch('/progress', protect, EnrollmentController.markLessonAsDone);
router.patch('/video-progress', protect, EnrollmentController.updateVideoProgress);

export default router;
