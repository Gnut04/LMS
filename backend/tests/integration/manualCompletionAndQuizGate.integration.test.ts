/**
 * backend/tests/integration/manualCompletionAndQuizGate.integration.test.ts
 *
 * Integration tests for:
 * 1. Video progress reaching 100% never auto-completes a lesson.
 * 2. Manual toggle via PATCH /api/v1/enrollments/progress preserves videoProgress & lastPosition.
 * 3. Students cannot manually mark type='quiz' lessons complete via PATCH /api/v1/enrollments/progress.
 * 4. Quiz Prerequisite Gate: GET & POST submit on Quiz require ALL non-quiz lessons completed (403 QUIZ_PREREQUISITES_NOT_MET),
 *    while Instructor Owner & Admin remain unrestricted.
 * 5. Retaking and passing a Quiz a 2nd time keeps Quiz completed (idempotent forceCompleted=true).
 * 6. Unchecking a content lesson reverts Enrollment status to 'active', sets canTakeQuiz=false, and re-locks Quiz.
 */
import request from 'supertest';
import app from '../../src/app';
import { User } from '../../src/modules/users/user.model';
import { Category } from '../../src/modules/courses/category.model';
import { Course } from '../../src/modules/courses/course.model';
import { Section } from '../../src/modules/sections/section.model';
import { Lesson } from '../../src/modules/lessons/lesson.model';
import { Enrollment } from '../../src/modules/enrollments/enrollment.model';
import { Progress } from '../../src/modules/progress/progress.model';
import { hashPassword } from '../../src/utils/hash';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../helpers/testDb';

describe('Integration: Manual Lesson Completion & Quiz Prerequisite Gate', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await clearTestDb();
    await disconnectTestDb();
  });

  async function createAndLoginUser(email: string, role: 'student' | 'instructor' | 'admin') {
    const password = 'Password123';
    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email,
      passwordHash,
      role,
      status: 'active',
      emailVerified: true,
      profile: { firstName: role, lastName: 'Tester' },
    });
    const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    return { user, token: loginRes.body.accessToken as string };
  }

  it('enforces manual completion (video & document), preserves videoProgress, blocks direct quiz toggle, and enforces Quiz prerequisite gate', async () => {
    const instructor = await createAndLoginUser('inst.gate@test.com', 'instructor');
    const admin = await createAndLoginUser('admin.gate@test.com', 'admin');
    const student = await createAndLoginUser('stu.gate@test.com', 'student');

    const category = await Category.create({ name: 'Gate Cat', slug: 'gate-cat', isActive: true });
    const course = await Course.create({
      title: 'Manual Completion & Quiz Gate Course',
      slug: 'manual-completion-quiz-gate',
      description: 'Course description',
      shortDescription: 'Short description',
      thumbnail: 'https://example.com/thumb.png',
      categoryId: category._id,
      instructorId: instructor.user._id,
      price: 200000,
      isFree: false,
      status: 'published',
      totalLessons: 3,
    });

    const section = await Section.create({
      courseId: course._id,
      title: 'Section 1',
      order: 1,
    });

    const videoLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Video Lesson 1',
      type: 'video',
      order: 1,
      content: { videoUrl: '/api/v1/media/videos/demo.mp4', videoDuration: 120 },
    });

    const docLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Document Lesson 2',
      type: 'article',
      order: 2,
      content: { text: 'Study material', fileUrl: '/api/v1/media/documents/guide.pdf' },
    });

    const quizLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Final Assessment Quiz',
      type: 'quiz',
      isPreview: true, // Even if isPreview=true, students must still complete prerequisites
      order: 3,
      content: {},
    });

    const saveQuizRes = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instructor.token}`)
      .send({
        title: 'Final Quiz',
        passingScore: 80,
        questions: [
          { question: '2 + 2 = ?', options: ['3', '4', '5'], correctOption: 1, explanation: '4' },
        ],
      });
    expect(saveQuizRes.status).toBe(200);
    const questionId = saveQuizRes.body.data.questions[0]._id as string;

    await Enrollment.create({
      userId: student.user._id,
      courseId: course._id,
      price: 200000,
      status: 'active',
    });

    // 1. Watching 100% of video MUST NOT auto-complete the lesson
    const videoProgRes = await request(app)
      .patch('/api/v1/enrollments/video-progress')
      .set('Authorization', `Bearer ${student.token}`)
      .send({
        courseId: course._id.toString(),
        lessonId: videoLesson._id.toString(),
        lastPosition: 120,
        duration: 120,
      });
    expect(videoProgRes.status).toBe(200);
    expect(videoProgRes.body.data.videoProgress).toBe(100);
    expect(videoProgRes.body.data.lastPosition).toBe(120);
    expect(videoProgRes.body.data.completed).toBe(false);

    // 2. Student cannot manually mark a Quiz lesson as done via PATCH /enrollments/progress
    const manualQuizRes = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), lessonId: quizLesson._id.toString() });
    expect(manualQuizRes.status).toBe(403);

    // 3. Before completing all content lessons: getCourseProgress reports canTakeQuiz=false; Quiz GET & Submit return 403 QUIZ_PREREQUISITES_NOT_MET
    const initialProgressRes = await request(app)
      .get(`/api/v1/enrollments/progress/${course._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(initialProgressRes.status).toBe(200);
    expect(initialProgressRes.body.data.nonQuizTotalLessons).toBe(2);
    expect(initialProgressRes.body.data.nonQuizCompletedCount).toBe(0);
    expect(initialProgressRes.body.data.canTakeQuiz).toBe(false);

    const blockedGetQuiz = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(blockedGetQuiz.status).toBe(403);
    expect(blockedGetQuiz.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');

    const blockedSubmitQuiz = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(blockedSubmitQuiz.status).toBe(403);
    expect(blockedSubmitQuiz.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');

    // 4. Instructor Owner & Admin can still inspect Quiz without completing lessons
    const instGetQuiz = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instructor.token}`);
    expect(instGetQuiz.status).toBe(200);

    const adminGetQuiz = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminGetQuiz.status).toBe(200);

    // 5. Toggle Video lesson ON then OFF -> preserves videoProgress=100 & lastPosition=120
    const toggleVideoOn = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), lessonId: videoLesson._id.toString() });
    expect(toggleVideoOn.status).toBe(200);
    expect(toggleVideoOn.body.data.completed).toBe(true);
    expect(toggleVideoOn.body.data.videoProgress).toBe(100);
    expect(toggleVideoOn.body.data.lastPosition).toBe(120);

    const toggleVideoOff = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), lessonId: videoLesson._id.toString() });
    expect(toggleVideoOff.status).toBe(200);
    expect(toggleVideoOff.body.data.completed).toBe(false);
    expect(toggleVideoOff.body.data.videoProgress).toBe(100);
    expect(toggleVideoOff.body.data.lastPosition).toBe(120);

    // 6. Mark BOTH Video & Document lessons complete -> canTakeQuiz becomes true
    for (const lesson of [videoLesson, docLesson]) {
      const doneRes = await request(app)
        .patch('/api/v1/enrollments/progress')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ courseId: course._id.toString(), lessonId: lesson._id.toString() });
      expect(doneRes.status).toBe(200);
      expect(doneRes.body.data.completed).toBe(true);
    }

    const unlockedProgressRes = await request(app)
      .get(`/api/v1/enrollments/progress/${course._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(unlockedProgressRes.status).toBe(200);
    expect(unlockedProgressRes.body.data.nonQuizCompletedCount).toBe(2);
    expect(unlockedProgressRes.body.data.canTakeQuiz).toBe(true);

    // 7. Student can now GET & pass Quiz -> Enrollment becomes completed (100%)
    const allowedGetQuiz = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(allowedGetQuiz.status).toBe(200);

    const pass1 = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(pass1.status).toBe(200);
    expect(pass1.body.data.passed).toBe(true);

    let enrollmentDoc = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollmentDoc?.status).toBe('completed');

    // 8. Retaking Quiz and passing a 2nd time MUST keep Quiz completed (idempotent forceCompleted=true)
    const pass2 = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(pass2.status).toBe(200);
    expect(pass2.body.data.passed).toBe(true);

    const quizProgressAfterPass2 = await Progress.findOne({
      userId: student.user._id,
      courseId: course._id,
      lessonId: quizLesson._id,
    }).lean();
    expect(quizProgressAfterPass2?.completed).toBe(true);

    enrollmentDoc = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollmentDoc?.status).toBe('completed');

    // 9. Unchecking 1 content lesson reverts Enrollment to 'active', sets canTakeQuiz=false, and re-locks Quiz
    const uncheckDoc = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ courseId: course._id.toString(), lessonId: docLesson._id.toString() });
    expect(uncheckDoc.status).toBe(200);
    expect(uncheckDoc.body.data.completed).toBe(false);

    enrollmentDoc = await Enrollment.findOne({ userId: student.user._id, courseId: course._id }).lean();
    expect(enrollmentDoc?.status).toBe('active');

    const relockedProgressRes = await request(app)
      .get(`/api/v1/enrollments/progress/${course._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(relockedProgressRes.body.data.canTakeQuiz).toBe(false);

    const relockedGetQuiz = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(relockedGetQuiz.status).toBe(403);
    expect(relockedGetQuiz.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');

    const relockedSubmitQuiz = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ answers: { [questionId]: 1 } });
    expect(relockedSubmitQuiz.status).toBe(403);
    expect(relockedSubmitQuiz.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');
  });

  it('enforces Strict Answer Reveal on submitQuiz & GET /my-attempts/:attemptId with anti-IDOR and prerequisite checks', async () => {
    const instructor = await createAndLoginUser('inst.strict@test.com', 'instructor');
    const studentA = await createAndLoginUser('stuA.strict@test.com', 'student');
    const studentB = await createAndLoginUser('stuB.strict@test.com', 'student');

    const category = await Category.create({ name: 'Strict Cat', slug: 'strict-cat', isActive: true });
    const course = await Course.create({
      title: 'Strict Quiz Review Course',
      slug: 'strict-quiz-review-course',
      description: 'Desc',
      shortDescription: 'Short',
      thumbnail: 'https://example.com/t.png',
      categoryId: category._id,
      instructorId: instructor.user._id,
      price: 0,
      isFree: true,
      status: 'published',
      totalLessons: 2,
    });

    const section = await Section.create({ courseId: course._id, title: 'Ch 1', order: 1 });
    const contentLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Intro Document',
      type: 'article',
      order: 1,
      content: { text: 'Read me' },
    });
    const quizLesson = await Lesson.create({
      courseId: course._id,
      sectionId: section._id,
      title: 'Strict Exam',
      type: 'quiz',
      order: 2,
      content: {},
    });

    const saveQuizRes = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}`)
      .set('Authorization', `Bearer ${instructor.token}`)
      .send({
        title: 'Strict Exam',
        passingScore: 90,
        questions: [
          {
            question: 'Capital of Vietnam?',
            options: ['Hanoi', 'HCMC', 'Danang'],
            correctOption: 0,
            explanation: 'Hanoi is the capital.',
          },
          {
            question: '5 * 2 = ?',
            options: ['8', '10', '12'],
            correctOption: 1,
            explanation: '5 * 2 equals 10.',
          },
        ],
      });
    expect(saveQuizRes.status).toBe(200);
    const q1Id = saveQuizRes.body.data.questions[0]._id as string;
    const q2Id = saveQuizRes.body.data.questions[1]._id as string;

    await Enrollment.create({ userId: studentA.user._id, courseId: course._id, price: 0, status: 'active' });
    await Enrollment.create({ userId: studentB.user._id, courseId: course._id, price: 0, status: 'active' });

    // Student A completes the prerequisite content lesson
    const markDone = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ courseId: course._id.toString(), lessonId: contentLesson._id.toString() });
    expect(markDone.status).toBe(200);

    // 1. Attempt 1 (FAIL: 50% < 90%): canRevealAnswers must be false; correctOption & explanation MUST be hidden
    const failSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ answers: { [q1Id]: 0, [q2Id]: 2 } });
    expect(failSubmit.status).toBe(200);
    expect(failSubmit.body.data.passed).toBe(false);
    expect(failSubmit.body.data.canRevealAnswers).toBe(false);
    expect(typeof failSubmit.body.data.attemptId).toBe('string');
    expect(failSubmit.body.data.detailedResults[0].isCorrect).toBe(true);
    expect(failSubmit.body.data.detailedResults[1].isCorrect).toBe(false);
    expect(failSubmit.body.data.detailedResults[0].correctOption).toBeUndefined();
    expect(failSubmit.body.data.detailedResults[0].explanation).toBeUndefined();
    expect(failSubmit.body.data.detailedResults[1].correctOption).toBeUndefined();
    expect(failSubmit.body.data.detailedResults[1].explanation).toBeUndefined();

    const failAttemptId = failSubmit.body.data.attemptId as string;

    // 2. GET /my-attempts/:failAttemptId while not yet passed -> 200, canRevealAnswers=false, no answers leaked
    const failDetailRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/${failAttemptId}`)
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(failDetailRes.status).toBe(200);
    expect(failDetailRes.body.data.canRevealAnswers).toBe(false);
    expect(failDetailRes.body.data.detailedResults[0].userOption).toBe(0);
    expect(failDetailRes.body.data.detailedResults[1].userOption).toBe(2);
    expect(failDetailRes.body.data.detailedResults[1].correctOption).toBeUndefined();
    expect(failDetailRes.body.data.detailedResults[1].explanation).toBeUndefined();

    // 3. Anti-IDOR: Student B requesting Student A's attemptId -> 404; invalid ID -> 400
    const idorRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/${failAttemptId}`)
      .set('Authorization', `Bearer ${studentB.token}`);
    expect(idorRes.status).toBe(404);

    const badIdRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/not-an-objectid`)
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(badIdRes.status).toBe(400);

    // 4. Attempt 2 (PASS: 100%): canRevealAnswers=true, correctOption & explanation revealed
    const passSubmit = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ answers: { [q1Id]: 0, [q2Id]: 1 } });
    expect(passSubmit.status).toBe(200);
    expect(passSubmit.body.data.passed).toBe(true);
    expect(passSubmit.body.data.canRevealAnswers).toBe(true);
    expect(passSubmit.body.data.detailedResults[0].correctOption).toBe(0);
    expect(passSubmit.body.data.detailedResults[0].explanation).toBe('Hanoi is the capital.');
    expect(passSubmit.body.data.detailedResults[1].correctOption).toBe(1);
    expect(passSubmit.body.data.detailedResults[1].explanation).toBe('5 * 2 equals 10.');

    const passAttemptId = passSubmit.body.data.attemptId as string;

    // 5. GET /my-attempts preserves 3-key summary AND returns top-level latestAttemptId & latestPassedAttemptId
    const historyRes = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts`)
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.summary).toEqual({
      totalAttempts: 2,
      bestScore: 100,
      hasPassed: true,
    });
    expect(historyRes.body.data.latestAttemptId).toBe(passAttemptId);
    expect(historyRes.body.data.latestPassedAttemptId).toBe(passAttemptId);

    // 6. Both passAttemptId AND earlier failAttemptId now reveal answers (canRevealAnswers=true)
    for (const targetAttemptId of [passAttemptId, failAttemptId]) {
      const detailRes = await request(app)
        .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/${targetAttemptId}`)
        .set('Authorization', `Bearer ${studentA.token}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.canRevealAnswers).toBe(true);
      expect(detailRes.body.data.detailedResults[0].correctOption).toBe(0);
      expect(detailRes.body.data.detailedResults[1].correctOption).toBe(1);
      expect(detailRes.body.data.detailedResults[1].explanation).toBe('5 * 2 equals 10.');
    }

    // 7. Retaking after having passed and scoring below passingScore still keeps canRevealAnswers=true
    const retakeFail = await request(app)
      .post(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/submit`)
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ answers: { [q1Id]: 2, [q2Id]: 2 } });
    expect(retakeFail.status).toBe(200);
    expect(retakeFail.body.data.passed).toBe(false);
    expect(retakeFail.body.data.canRevealAnswers).toBe(true);
    expect(retakeFail.body.data.detailedResults[0].correctOption).toBe(0);

    // 8. Unchecking the content lesson re-locks GET /my-attempts/:passAttemptId with 403 QUIZ_PREREQUISITES_NOT_MET
    const uncheckContent = await request(app)
      .patch('/api/v1/enrollments/progress')
      .set('Authorization', `Bearer ${studentA.token}`)
      .send({ courseId: course._id.toString(), lessonId: contentLesson._id.toString() });
    expect(uncheckContent.status).toBe(200);
    expect(uncheckContent.body.data.completed).toBe(false);

    const blockedDetailAfterUncheck = await request(app)
      .get(`/api/v1/quizzes/lesson/${quizLesson._id.toString()}/my-attempts/${passAttemptId}`)
      .set('Authorization', `Bearer ${studentA.token}`);
    expect(blockedDetailAfterUncheck.status).toBe(403);
    expect(blockedDetailAfterUncheck.body.error?.code).toBe('QUIZ_PREREQUISITES_NOT_MET');
  });
});
