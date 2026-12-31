/**
 * backend/tests/unit/middlewaresAndErrors.test.ts
 * Unit tests for AppError, errorHandler, notFoundHandler, and ownership middlewares
 */
import { Request, Response, NextFunction } from 'express';
import { ZodError, z } from 'zod';
import { AppError, Errors } from '../../src/common/errors/AppError';
import { errorHandler, notFoundHandler } from '../../src/middlewares/error.middleware';
import {
  isCourseInstructor,
  isSectionInstructor,
  isLessonInstructor,
  isEnrolled,
} from '../../src/middleware/ownership.middleware';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';

function createMockRes() {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Unit: Error Handling & Ownership Middlewares', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('errorHandler should format AppError, ZodError, CastError, DuplicateKey 11000, and generic Error', () => {
    const req = { originalUrl: '/api/v1/test', method: 'GET', ip: '127.0.0.1' } as Request;
    const next = jest.fn() as NextFunction;

    // 1. AppError
    const res1 = createMockRes();
    errorHandler(Errors.forbidden('Forbidden action'), req, res1, next);
    expect(res1.status).toHaveBeenCalledWith(403);
    expect(Errors.unauthorized().statusCode).toBe(401);
    expect(Errors.conflict('Duplicate').statusCode).toBe(409);
    expect(Errors.tooManyRequests().statusCode).toBe(429);

    const resNotFound = createMockRes();
    errorHandler(new AppError('Custom', 418, 'TEAPOT', { hint: ['coffee'] }), req, resNotFound, next);
    expect(resNotFound.status).toHaveBeenCalledWith(418);

    // 2. ZodError
    const res2 = createMockRes();
    let zodErr: ZodError | null = null;
    try {
      z.object({ email: z.string().email() }).parse({ email: 'bad' });
    } catch (e) {
      zodErr = e as ZodError;
    }
    errorHandler(zodErr!, req, res2, next);
    expect(res2.status).toHaveBeenCalledWith(422);

    // 3. CastError
    const res3 = createMockRes();
    const castErr = new Error('Cast failed');
    castErr.name = 'CastError';
    errorHandler(castErr, req, res3, next);
    expect(res3.status).toHaveBeenCalledWith(400);

    // 4. Duplicate key 11000
    const res4 = createMockRes();
    const dupErr: any = new Error('Dup');
    dupErr.name = 'MongoServerError';
    dupErr.code = 11000;
    errorHandler(dupErr, req, res4, next);
    expect(res4.status).toHaveBeenCalledWith(409);

    // 5. Mongoose ValidationError -> 422 VALIDATION_ERROR
    const resVal = createMockRes();
    const valErr: any = new Error('Validation failed');
    valErr.name = 'ValidationError';
    valErr.errors = {
      title: { message: 'Title is required' },
      price: { message: 'Price must be non-negative' },
    };
    errorHandler(valErr, req, resVal, next);
    expect(resVal.status).toHaveBeenCalledWith(422);
    expect(resVal.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: 'VALIDATION_ERROR',
          details: {
            title: ['Title is required'],
            price: ['Price must be non-negative'],
          },
        }),
      })
    );

    // 6. MulterError LIMIT_FILE_SIZE -> 413 PAYLOAD_TOO_LARGE & generic MulterError -> 400 UPLOAD_ERROR
    const resMulter413 = createMockRes();
    const multerSizeErr: any = new Error('File too large');
    multerSizeErr.name = 'MulterError';
    multerSizeErr.code = 'LIMIT_FILE_SIZE';
    errorHandler(multerSizeErr, req, resMulter413, next);
    expect(resMulter413.status).toHaveBeenCalledWith(413);

    const resMulter400 = createMockRes();
    const multerOtherErr: any = new Error('Unexpected field');
    multerOtherErr.name = 'MulterError';
    multerOtherErr.code = 'LIMIT_UNEXPECTED_FILE';
    errorHandler(multerOtherErr, req, resMulter400, next);
    expect(resMulter400.status).toHaveBeenCalledWith(400);

    // 7. Unexpected generic Error -> 500
    const res5 = createMockRes();
    errorHandler(new Error('Boom'), req, res5, next);
    expect(res5.status).toHaveBeenCalledWith(500);

    // 8. notFoundHandler -> responds 404 JSON
    const res404Handler = createMockRes();
    notFoundHandler(req, res404Handler);
    expect(res404Handler.status).toHaveBeenCalledWith(404);
  });

  it('isCourseInstructor should validate user, courseId, ownership, and allow admin bypass', async () => {
    const next = jest.fn() as NextFunction;

    // Missing req.user -> 401
    const res401 = createMockRes();
    await isCourseInstructor({ params: {} } as Request, res401, next);
    expect(res401.status).toHaveBeenCalledWith(401);

    // Missing courseId -> 400
    const res400 = createMockRes();
    await isCourseInstructor({ user: { userId: 'u1', role: 'instructor' }, params: {} } as any, res400, next);
    expect(res400.status).toHaveBeenCalledWith(400);

    // Course not found -> 404
    jest.spyOn(Course, 'findOne').mockResolvedValueOnce(null as any);
    const res404 = createMockRes();
    await isCourseInstructor(
      { user: { userId: 'u1', role: 'instructor' }, params: { id: 'missing-slug' } } as any,
      res404,
      next
    );
    expect(res404.status).toHaveBeenCalledWith(404);

    // Wrong instructor -> 403
    jest.spyOn(Course, 'findOne').mockResolvedValueOnce({
      _id: 'c1',
      instructorId: 'other-instructor',
    } as any);
    const res403 = createMockRes();
    await isCourseInstructor(
      { user: { userId: 'u1', role: 'instructor' }, params: { id: 'slug-1' } } as any,
      res403,
      next
    );
    expect(res403.status).toHaveBeenCalledWith(403);

    // Admin bypass -> next()
    jest.spyOn(Course, 'findOne').mockResolvedValueOnce({
      _id: 'c1',
      instructorId: 'other-instructor',
    } as any);
    const nextOk = jest.fn();
    await isCourseInstructor(
      { user: { userId: 'admin1', role: 'admin' }, params: { id: 'slug-1' } } as any,
      createMockRes(),
      nextOk
    );
    expect(nextOk).toHaveBeenCalledTimes(1);
  });

  it('isSectionInstructor and isLessonInstructor should enforce 400, 404, 403 and allow owner', async () => {
    // Section missing id -> 400
    const resSec400 = createMockRes();
    await isSectionInstructor({ params: {}, user: { userId: 'u1', role: 'instructor' } } as any, resSec400, jest.fn());
    expect(resSec400.status).toHaveBeenCalledWith(400);

    // Section not found -> 404, wrong owner -> 403, owner -> next()
    jest.spyOn(Section, 'findById').mockReturnValueOnce({ populate: jest.fn().mockResolvedValue(null) } as any);
    const resSec404 = createMockRes();
    await isSectionInstructor({ params: { sectionId: 's1' }, user: { userId: 'u1', role: 'instructor' } } as any, resSec404, jest.fn());
    expect(resSec404.status).toHaveBeenCalledWith(404);

    jest.spyOn(Section, 'findById').mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue({ courseId: { instructorId: 'other-inst' } }),
    } as any);
    const resSec403 = createMockRes();
    await isSectionInstructor({ params: { id: 's1' }, user: { userId: 'u1', role: 'instructor' } } as any, resSec403, jest.fn());
    expect(resSec403.status).toHaveBeenCalledWith(403);

    jest.spyOn(Section, 'findById').mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue({ courseId: { instructorId: 'u1' } }),
    } as any);
    const nextSecOk = jest.fn();
    await isSectionInstructor({ params: { id: 's1' }, user: { userId: 'u1', role: 'instructor' } } as any, createMockRes(), nextSecOk);
    expect(nextSecOk).toHaveBeenCalledTimes(1);

    // Lesson missing id -> 400 & not found -> 404 & wrong owner -> 403 & owner -> next()
    const resLes400 = createMockRes();
    await isLessonInstructor({ params: {}, user: { userId: 'u1', role: 'instructor' } } as any, resLes400, jest.fn());
    expect(resLes400.status).toHaveBeenCalledWith(400);

    jest.spyOn(Lesson, 'findById').mockReturnValueOnce({ populate: jest.fn().mockResolvedValue(null) } as any);
    const resLes404 = createMockRes();
    await isLessonInstructor({ params: { id: 'l1' }, user: { userId: 'u1', role: 'instructor' } } as any, resLes404, jest.fn());
    expect(resLes404.status).toHaveBeenCalledWith(404);

    jest.spyOn(Lesson, 'findById').mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue({ courseId: { instructorId: 'other-inst' } }),
    } as any);
    const resLes403 = createMockRes();
    await isLessonInstructor({ params: { id: 'l1' }, user: { userId: 'u1', role: 'instructor' } } as any, resLes403, jest.fn());
    expect(resLes403.status).toHaveBeenCalledWith(403);

    jest.spyOn(Lesson, 'findById').mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue({ courseId: { instructorId: 'u1' } }),
    } as any);
    const nextLesOk = jest.fn();
    await isLessonInstructor({ params: { id: 'l1' }, user: { userId: 'u1', role: 'instructor' } } as any, createMockRes(), nextLesOk);
    expect(nextLesOk).toHaveBeenCalledTimes(1);
  });

  it('isEnrolled should handle missing id, not found, preview bypass, unauth, admin bypass, instructor bypass, enrolled, and non-enrolled', async () => {
    const res400 = createMockRes();
    await isEnrolled({ params: {} } as any, res400, jest.fn());
    expect(res400.status).toHaveBeenCalledWith(400);

    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce(null as any);
    const res404 = createMockRes();
    await isEnrolled({ params: { id: 'l1' } } as any, res404, jest.fn());
    expect(res404.status).toHaveBeenCalledWith(404);

    // Preview lesson on published course -> bypass without user
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: true } as any);
    jest.spyOn(Course, 'findById').mockResolvedValueOnce({ _id: 'c1', status: 'published' } as any);
    const nextPreview = jest.fn();
    await isEnrolled({ params: { id: 'l1' } } as any, createMockRes(), nextPreview);
    expect(nextPreview).toHaveBeenCalledTimes(1);

    // Non-preview without user -> 401
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: false } as any);
    const res401 = createMockRes();
    await isEnrolled({ params: { id: 'l1' } } as any, res401, jest.fn());
    expect(res401.status).toHaveBeenCalledWith(401);

    // Admin bypass -> next()
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: false } as any);
    const nextAdmin = jest.fn();
    await isEnrolled({ params: { id: 'l1' }, user: { userId: 'a1', role: 'admin' } } as any, createMockRes(), nextAdmin);
    expect(nextAdmin).toHaveBeenCalledTimes(1);

    // Course instructor bypass -> next()
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: false } as any);
    jest.spyOn(Course, 'findById').mockResolvedValueOnce({ _id: 'c1', instructorId: 'inst1' } as any);
    const nextInst = jest.fn();
    await isEnrolled({ params: { id: 'l1' }, user: { userId: 'inst1', role: 'instructor' } } as any, createMockRes(), nextInst);
    expect(nextInst).toHaveBeenCalledTimes(1);

    // Not enrolled -> 403
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: false } as any);
    jest.spyOn(Course, 'findById').mockResolvedValueOnce({ _id: 'c1', instructorId: 'inst1' } as any);
    jest.spyOn(Enrollment, 'findOne').mockResolvedValueOnce(null as any);
    const res403 = createMockRes();
    await isEnrolled({ params: { id: 'l1' }, user: { userId: 'stu1', role: 'student' } } as any, res403, jest.fn());
    expect(res403.status).toHaveBeenCalledWith(403);

    // Enrolled -> next()
    jest.spyOn(Lesson, 'findById').mockResolvedValueOnce({ _id: 'l1', courseId: 'c1', isPreview: false } as any);
    jest.spyOn(Course, 'findById').mockResolvedValueOnce({ _id: 'c1', instructorId: 'inst1' } as any);
    jest.spyOn(Enrollment, 'findOne').mockResolvedValueOnce({ _id: 'e1', status: 'active' } as any);
    const nextStu = jest.fn();
    await isEnrolled({ params: { id: 'l1' }, user: { userId: 'stu1', role: 'student' } } as any, createMockRes(), nextStu);
    expect(nextStu).toHaveBeenCalledTimes(1);
  });
});
