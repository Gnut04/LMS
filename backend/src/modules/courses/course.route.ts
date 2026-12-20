import { Router } from 'express';
import { CourseController } from './course.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { isCourseInstructor } from '../../middleware/ownership.middleware';
import { ROLES } from '@/common/constants/roles';

// Import sub-routers once they are built
import sectionRoutes from '../sections/section.route';
import reviewRoutes from '../reviews/review.route';
import { ReviewController } from '../reviews/review.controller';

const router: Router = Router();

// Public / Static routes (đặt TRƯỚC dynamic route /:slug)
router.get('/', CourseController.search);
router.get('/categories/list', CourseController.getCategories);

// Instructor static routes (đặt TRƯỚC /:slug để không bị khớp nhầm)
router.get('/instructor/my-courses', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), CourseController.getMyInstructorCourses);
router.get('/instructor/reviews', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), ReviewController.getInstructorReviews);
router.get('/instructor/analytics', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), CourseController.getInstructorAnalytics);

// Public / Protected Optional dynamic slug route
router.get('/:slug', protectOptional, CourseController.getBySlug);

// Instructor create route
router.post('/', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), CourseController.create);

// Instructor routes (requires ownership)
router.patch('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, CourseController.update);
router.patch('/:id/submit-for-review', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, CourseController.submitForReview);
router.patch('/:id/publish', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, CourseController.publish);
router.delete('/:id', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, CourseController.delete);
router.get('/:id/upload-url', protect, authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN), isCourseInstructor, CourseController.getUploadUrl);

// Nested routes for sections and reviews
router.use('/:courseId/sections', sectionRoutes);
router.use('/:courseId/reviews', reviewRoutes);

export default router;
