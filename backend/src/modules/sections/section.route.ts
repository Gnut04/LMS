import { Router } from 'express';
import { SectionController } from './section.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { isCourseInstructor, isSectionInstructor } from '../../middleware/ownership.middleware';
import { ROLES } from '@/common/constants/roles';
import lessonRoutes from '../lessons/lesson.route';

// mergeParams: true is crucial here because courseId is in the parent router's URL
const router: Router = Router({ mergeParams: true });

// Public routes (Optional Auth to show draft sections to instructor and full content to enrolled students)
router.get('/', protectOptional, SectionController.getByCourse);

// Instructor routes (requires ownership of the course & section belongs to course)
router.post('/', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, SectionController.create);
router.patch('/reorder', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, SectionController.reorder);
router.patch('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, isSectionInstructor, SectionController.update);
router.delete('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, isSectionInstructor, SectionController.delete);

// Nested routes for lessons
router.use('/:sectionId/lessons', lessonRoutes);

export default router;
