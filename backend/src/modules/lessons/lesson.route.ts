import { Router } from 'express';
import { LessonController } from './lesson.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { isSectionInstructor, isLessonInstructor, isEnrolled } from '../../middleware/ownership.middleware';
import { ROLES } from '@/common/constants/roles';
import discussionRoutes from '../discussions/discussion.route';

// mergeParams: true allows access to req.params.sectionId from parent route
const router: Router = Router({ mergeParams: true });

// Public routes (Optional Auth to enforce enrollment/ownership & hide paid content)
router.get('/', protectOptional, LessonController.getBySection);

// Get signed video stream URL (15-minute token, checks Enrollment / Instructor / Admin / Preview in DB)
router.get('/:id/stream', protectOptional, LessonController.getStreamInfo);

// Get specific lesson details (includes video URL if enrolled or preview)
// Mounted directly on /lessons/:id
router.get('/:id', protectOptional, isEnrolled, LessonController.getById);

// Instructor routes (requires ownership of the section's course)
// POST is mounted on /sections/:sectionId/lessons
router.post('/', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isSectionInstructor, LessonController.create);

// Instructor routes (requires ownership of the lesson's course)
// PATCH/DELETE is mounted directly on /lessons/:id
router.patch('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isLessonInstructor, LessonController.update);
router.patch('/:id/media', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isLessonInstructor, LessonController.updateMedia);
router.delete('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isLessonInstructor, LessonController.delete);

// Nested routes for lesson discussions
router.use('/:lessonId/discussions', discussionRoutes);

export default router;
