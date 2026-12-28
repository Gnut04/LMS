/**
 * frontend/src/pages/CoursePlayer.tsx
 *
 * Trình phát bài giảng trực tuyến, làm bài thi Quiz trắc nghiệm và Hoàn thành khóa học khi >= 90%
 */

import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import DOMPurify from 'dompurify';
import { formatLessonDuration } from '@/utils/duration';
import { courseService } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { enrollmentService } from '@/services/enrollment.service';
import { discussionService, type DiscussionItem } from '@/services/discussion.service';
import { quizService, type QuizSubmitResult } from '@/services/quiz.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { ProtectedVideoPlayer } from '@/components/player/ProtectedVideoPlayer';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { 
  ChevronLeft, 
  PlayCircle, 
  FileText, 
  CheckCircle2, 
  Lock, 
  Menu, 
  X, 
  ChevronRight, 
  BookOpen, 
  Download, 
  MessageSquare, 
  Send, 
  ShieldCheck, 
  GraduationCap, 
  Trash2, 
  Reply, 
  HelpCircle, 
  RotateCcw, 
  ExternalLink,
  Crown,
  Eye
} from 'lucide-react';

export function CoursePlayer() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryLessonId = searchParams.get('lessonId');
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, isAuthInitializing, user } = useAuthStore();

  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'qa'>('overview');
  const [newQuestionContent, setNewQuestionContent] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');

  // State cho bài kiểm tra Quiz
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<QuizSubmitResult | null>(null);
  const [quizViewOverride, setQuizViewOverride] = useState<{
    lessonId: string;
    mode: 'summary' | 'taking' | 'review';
  } | null>(null);
  const [loadingAttemptId, setLoadingAttemptId] = useState<string | null>(null);

  // Modal xác nhận xóa thảo luận (thay window.confirm)
  const [deletingDiscussion, setDeletingDiscussion] = useState<{
    id: string;
    kind: 'question' | 'reply';
  } | null>(null);

  const resolveSafeFileUrl = (rawUrl?: string | null): string | null => {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (/^(javascript|vbscript|data):/i.test(trimmed)) return null;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
      return trimmed;
    }
    return `/api/v1/media/${trimmed.replace(/^\/+/, '')}`;
  };

  // 2. Lấy thông tin khóa học
  const { data: courseData, isLoading: isLoadingCourse } = useQuery({
    queryKey: ['player-course', slug],
    queryFn: () => courseService.getCourseDetails(slug!),
    enabled: !!slug,
  });

  const course = (courseData as any)?.data;

  // 3. Kiểm tra đã ghi danh hay chưa
  const { data: enrollmentData } = useQuery({
    queryKey: ['player-enrollment', course?._id],
    queryFn: () => enrollmentService.checkEnrollment(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken,
  });

  const isEnrolled = Boolean(
    (enrollmentData as any)?.data?.isEnrolled ?? (enrollmentData as any)?.isEnrolled
  );

  // 4. Lấy tiến độ học tập (Enrollment / Progress)
  const { data: progressData, isLoading: isLoadingProgress } = useQuery({
    queryKey: ['player-progress', course?._id],
    queryFn: () => enrollmentService.getCourseProgress(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken && isEnrolled,
  });

  const progress = (progressData as any)?.data;
  const completedLessonIds: string[] = useMemo(
    () => progress?.completedLessonIds || [],
    [progress?.completedLessonIds]
  );
  const progressPercentage: number = progress?.percentage || 0;

  // 5. Lấy danh sách Section & Lessons (Syllabus)
  const { data: syllabusData, isLoading: isLoadingSyllabus } = useQuery({
    queryKey: ['player-syllabus', course?._id || slug],
    queryFn: () => sectionService.getSectionsByCourse(course?._id || slug!),
    enabled: !!(course?._id || slug),
  });

  const sections: any[] = useMemo(() => {
    const rawSyllabus = (syllabusData as any)?.data;
    return Array.isArray(rawSyllabus) ? rawSyllabus : (rawSyllabus?.sections || []);
  }, [syllabusData]);

  // Flatten toàn bộ lesson theo thứ tự
  const allLessons = useMemo(() => {
    const list: any[] = [];
    sections.forEach((sec: any) => {
      if (sec.lessons) {
        sec.lessons.forEach((l: any) => {
          list.push({ ...l, sectionTitle: sec.title });
        });
      }
    });
    return list;
  }, [sections]);

  // Kiểm tra nếu người đang đăng nhập là Giảng viên của khóa học này hoặc Quản trị viên
  const isInstructorOfThisCourse = Boolean(
    user?.id && (course?.instructorId?._id === user.id || (course?.instructorId as any) === user.id)
  );
  const isAdminUser = Boolean(user?.role === 'admin' || (user?.role as string) === 'super_admin');
  const isInspectorMode = isInstructorOfThisCourse || isAdminUser;

  // Tính điều kiện mở khóa Bài kiểm tra Quiz (phải tích hoàn thành toàn bộ bài học nội dung type !== 'quiz')
  const nonQuizLessons = useMemo(
    () => allLessons.filter((l) => l.type !== 'quiz'),
    [allLessons]
  );
  const completedNonQuizLessons = useMemo(
    () => nonQuizLessons.filter((l) => completedLessonIds.includes(l._id)),
    [nonQuizLessons, completedLessonIds]
  );
  const remainingNonQuizLessons = useMemo(
    () => nonQuizLessons.filter((l) => !completedLessonIds.includes(l._id)),
    [nonQuizLessons, completedLessonIds]
  );
  const hasQuizLesson = useMemo(
    () => allLessons.some((l) => l.type === 'quiz'),
    [allLessons]
  );
  const isQuizUnlocked = Boolean(
    isInspectorMode ||
      nonQuizLessons.length === 0 ||
      (!isLoadingProgress && (progress?.canTakeQuiz ?? remainingNonQuizLessons.length === 0))
  );

  // Tự động chọn bài học đầu tiên nếu chưa chọn bài nào (ưu tiên bài nội dung chưa hoàn thành trước khi sang Quiz)
  useEffect(() => {
    if (allLessons.length > 0) {
      if (queryLessonId && allLessons.some((l) => l._id === queryLessonId)) {
        setActiveLessonId(queryLessonId);
      } else if (!activeLessonId) {
        const firstUncompletedContent = nonQuizLessons.find(
          (l) => !completedLessonIds.includes(l._id)
        );
        const firstUncompleted =
          firstUncompletedContent || allLessons.find((l) => !completedLessonIds.includes(l._id));
        const defaultLesson = firstUncompleted || allLessons[0];
        setActiveLessonId(defaultLesson._id);
        setSearchParams({ lessonId: defaultLesson._id }, { replace: true });
      }
    }
  }, [allLessons, nonQuizLessons, queryLessonId, activeLessonId, completedLessonIds, setSearchParams]);

  const currentLesson = allLessons.find((l) => l._id === activeLessonId) || allLessons[0];

  // Nếu chưa đăng nhập và bài học đang chọn không phải là bài học xem thử công khai (isPreview), chuyển về trang login kèm redirect
  useEffect(() => {
    if (!isAuthInitializing && !isLoadingSyllabus && allLessons.length > 0 && !isAuthenticated) {
      if (!currentLesson || !currentLesson.isPreview) {
        navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
      }
    }
  }, [isAuthInitializing, isAuthenticated, isLoadingSyllabus, allLessons, currentLesson, location.pathname, location.search, navigate]);

  // 7. Lấy nội dung chi tiết Quiz nếu bài học là loại quiz VÀ đã mở khóa (tránh bắn 403 thừa)
  const { data: quizData, isLoading: isLoadingQuiz } = useQuery({
    queryKey: ['lesson-quiz', currentLesson?._id],
    queryFn: () => quizService.getQuiz(currentLesson!._id),
    enabled:
      currentLesson?.type === 'quiz' &&
      !!currentLesson?._id &&
      !isAuthInitializing &&
      (!isAuthenticated || !!accessToken) &&
      isQuizUnlocked &&
      (isInspectorMode || (isEnrolled && !isLoadingProgress)),
  });

  // 7b. Lấy lịch sử làm bài Quiz của chính học viên (chỉ gọi khi đã ghi danh & Quiz đã mở khóa)
  const { data: quizAttemptsData, isLoading: isLoadingAttempts } = useQuery({
    queryKey: ['lesson-quiz-attempts', currentLesson?._id],
    queryFn: () => quizService.getMyAttempts(currentLesson!._id),
    enabled:
      currentLesson?.type === 'quiz' &&
      !!currentLesson?._id &&
      isAuthenticated &&
      !!accessToken &&
      !isAuthInitializing &&
      isEnrolled &&
      !isInspectorMode &&
      isQuizUnlocked,
  });

  // Reset câu trả lời khi đổi bài học
  useEffect(() => {
    setQuizAnswers({});
    setQuizResult(null);
  }, [activeLessonId]);

  // Suy diễn chế độ hiển thị Quiz cho học viên (summary / review / taking) không cần setState trong useEffect
  const hasQuizHistory = (quizAttemptsData?.summary?.totalAttempts || 0) > 0;
  const activeQuizOverrideMode =
    quizViewOverride && quizViewOverride.lessonId === currentLesson?._id
      ? quizViewOverride.mode
      : null;
  const effectiveQuizMode: 'summary' | 'taking' | 'review' = isInspectorMode
    ? 'taking'
    : activeQuizOverrideMode || (hasQuizHistory ? 'summary' : 'taking');
  const isReviewingQuiz = !isInspectorMode && effectiveQuizMode === 'review' && Boolean(quizResult);
  const isSummaryQuiz = !isInspectorMode && effectiveQuizMode === 'summary' && hasQuizHistory;

  const handleOpenAttemptReview = async (attemptId?: string | null) => {
    if (!currentLesson?._id || !attemptId || loadingAttemptId) return;
    setLoadingAttemptId(attemptId);
    try {
      const detail = await quizService.getMyAttemptDetail(currentLesson._id, attemptId);
      setQuizResult(detail);
      setQuizViewOverride({ lessonId: currentLesson._id, mode: 'review' });
    } catch (err: unknown) {
      toast.error(parseErrorMessage(err) || 'Không thể tải chi tiết bài làm.');
    } finally {
      setLoadingAttemptId(null);
    }
  };

  const handleStartRetakeQuiz = () => {
    setQuizResult(null);
    setQuizAnswers({});
    if (currentLesson?._id) {
      setQuizViewOverride({ lessonId: currentLesson._id, mode: 'taking' });
    }
  };

  const handleBackToQuizSummary = () => {
    setQuizResult(null);
    if (currentLesson?._id) {
      setQuizViewOverride({ lessonId: currentLesson._id, mode: 'summary' });
    }
  };

  // Mutation nộp bài kiểm tra Quiz
  const submitQuizMutation = useMutation({
    mutationFn: () => quizService.submitQuiz(currentLesson!._id, quizAnswers),
    onSuccess: async (res) => {
      setQuizResult(res);
      if (currentLesson?._id) {
        setQuizViewOverride({ lessonId: currentLesson._id, mode: 'review' });
      }
      queryClient.invalidateQueries({ queryKey: ['player-progress'] });
      queryClient.invalidateQueries({ queryKey: ['course-progress'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-quiz-attempts', currentLesson?._id] });
    },
    onError: (err: any) => {
      toast.error(`Lỗi nộp bài: ${parseErrorMessage(err) || 'Không thể nộp bài kiểm tra'}`);
    },
  });

  // 8. Lấy danh sách câu hỏi thảo luận Q&A
  const { data: discussionsData, refetch: refetchDiscussions } = useQuery({
    queryKey: ['lesson-discussions', currentLesson?._id],
    queryFn: () => discussionService.getLessonDiscussions(currentLesson!._id),
    enabled: !!currentLesson?._id && activeTab === 'qa',
  });

  const rawDiscussions = (discussionsData as any)?.data;
  const discussions: DiscussionItem[] = Array.isArray(rawDiscussions)
    ? rawDiscussions
    : (rawDiscussions?.discussions || rawDiscussions?.questions || []);
  const totalQuestions = (discussionsData as any)?.data?.totalQuestions ?? discussions.length;

  // Mutation tạo câu hỏi mới
  const createQuestionMutation = useMutation({
    mutationFn: () =>
      discussionService.createDiscussion(currentLesson!._id, {
        courseId: course!._id,
        content: newQuestionContent.trim(),
      }),
    onSuccess: () => {
      setNewQuestionContent('');
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions', currentLesson?._id] });
      refetchDiscussions();
      toast.success('Đã gửi câu hỏi thảo luận thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi khi gửi câu hỏi: ${parseErrorMessage(err) || 'Thao tác thất bại'}`);
    },
  });

  // Mutation trả lời câu hỏi
  const createReplyMutation = useMutation({
    mutationFn: (questionId: string) =>
      discussionService.createDiscussion(currentLesson!._id, {
        courseId: course!._id,
        content: replyContent.trim(),
        parentId: questionId,
      }),
    onSuccess: () => {
      setReplyContent('');
      setReplyingToId(null);
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions', currentLesson?._id] });
      refetchDiscussions();
      toast.success('Đã gửi câu trả lời thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi khi gửi câu trả lời: ${parseErrorMessage(err) || 'Thao tác thất bại'}`);
    },
  });

  // Mutation xóa câu hỏi / phản hồi
  const deleteDiscussionMutation = useMutation({
    mutationFn: (discussionId: string) => discussionService.deleteDiscussion(discussionId),
    onSuccess: () => {
      setDeletingDiscussion(null);
      toast.success('Đã xóa thảo luận thành công.');
      refetchDiscussions();
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa thảo luận.');
    },
  });

  // Mutation tự tích / bỏ tích hoàn thành bài học nội dung (hỗ trợ cả thanh điều khiển & Sidebar)
  const toggleDoneMutation = useMutation({
    mutationFn: (lessonId: string) => enrollmentService.markLessonAsDone(course!._id, lessonId),
    onSuccess: (_res, lessonId) => {
      const wasCompleted = completedLessonIds.includes(lessonId);
      const targetLesson = allLessons.find((l) => l._id === lessonId);
      const justUnlockedQuiz =
        !wasCompleted &&
        targetLesson?.type !== 'quiz' &&
        hasQuizLesson &&
        remainingNonQuizLessons.length === 1 &&
        remainingNonQuizLessons[0]?._id === lessonId;

      queryClient.invalidateQueries({ queryKey: ['player-progress', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['course-progress'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-quiz'] });

      if (justUnlockedQuiz) {
        toast.success('Bạn đã hoàn thành toàn bộ bài học! Bài kiểm tra đã được mở khóa.');
      }
    },
    onError: (err: unknown) => {
      toast.error(parseErrorMessage(err) || 'Không thể cập nhật tiến độ bài học.');
    },
  });

  const togglingLessonId = toggleDoneMutation.isPending ? toggleDoneMutation.variables : null;

  const effectivePassingScore = quizData?.passingScore ?? 90;
  const canParticipateInQA = Boolean(isAuthenticated && (isEnrolled || isInspectorMode));

  // Tìm bài trước / bài tiếp theo
  const currentIndex = allLessons.findIndex((l) => l._id === activeLessonId);
  const prevLesson = currentIndex > 0 ? allLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex < allLessons.length - 1 ? allLessons[currentIndex + 1] : null;
  const isCurrentCompleted = currentLesson ? completedLessonIds.includes(currentLesson._id) : false;

  const handleToggleLessonComplete = (lessonId?: string) => {
    const targetId = lessonId || currentLesson?._id;
    if (!targetId || !course?._id || !isEnrolled || isInspectorMode) return;
    const targetLesson = allLessons.find((l) => l._id === targetId);
    if (!targetLesson || targetLesson.type === 'quiz') return;
    if (toggleDoneMutation.isPending) return;
    toggleDoneMutation.mutate(targetId);
  };

  const selectLesson = (lessonId: string) => {
    setActiveLessonId(lessonId);
    setSearchParams({ lessonId }, { replace: true });
  };

  const handleNextLesson = () => {
    if (nextLesson) {
      selectLesson(nextLesson._id);
    }
  };

  const handlePrevLesson = () => {
    if (prevLesson) {
      selectLesson(prevLesson._id);
    }
  };

  if (isLoadingCourse || isLoadingSyllabus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-slate-500 text-sm font-medium">Đang tải phòng học trực tuyến...</p>
        </div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="text-center space-y-4 max-w-md p-6 bg-white border border-slate-200 rounded-2xl shadow-sm">
          <p className="text-lg font-bold text-slate-800">Không tìm thấy khóa học</p>
          <Button onClick={() => navigate('/')} className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl">
            Quay lại trang chủ
          </Button>
        </div>
      </div>
    );
  }

  // Khóa học chưa có bài giảng nào được xuất bản
  if (!isLoadingSyllabus && allLessons.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-6 shadow-xs">
          <div className="flex items-center gap-3">
            <Link
              to={`/courses/${slug}`}
              className="flex items-center gap-1.5 text-slate-600 hover:text-blue-600 transition-colors text-sm font-medium py-1.5 px-3 rounded-xl hover:bg-slate-100 border border-slate-200/80"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Khóa học</span>
            </Link>
            <span className="text-slate-300">|</span>
            <h1 className="text-sm md:text-base font-bold text-slate-900 line-clamp-1">
              {course.title}
            </h1>
          </div>
        </header>

        <div className="flex-1 flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 max-w-lg text-center shadow-lg space-y-4">
            <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-3xl flex items-center justify-center mx-auto border border-amber-200">
              <BookOpen className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Khóa học chưa có bài giảng</h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-2 leading-relaxed">
                Khóa học <strong>"{course.title}"</strong> hiện đang trong quá trình cập nhật nội dung giáo trình. Giảng viên chưa phát hành bài giảng nào trong phòng học.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-3">
              <Button
                onClick={() => navigate('/my-courses')}
                className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6 h-10"
              >
                Về Khóa học của tôi
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate(`/courses/${slug}`)}
                className="w-full sm:w-auto border-slate-200 rounded-xl text-xs font-semibold px-6 h-10 text-slate-700"
              >
                Xem chi tiết khóa học
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* ── Top Header Navigation ────────────────────────────────────── */}
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-6 sticky top-0 z-30 shadow-xs">
        <div className="flex items-center gap-3">
          <Link
            to={`/courses/${slug}`}
            className="flex items-center gap-1.5 text-slate-600 hover:text-blue-600 transition-colors text-sm font-medium py-1.5 px-3 rounded-xl hover:bg-slate-100 border border-slate-200/80"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Khóa học</span>
          </Link>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <h1 className="text-sm md:text-base font-bold text-slate-900 line-clamp-1 max-w-[200px] sm:max-w-md md:max-w-xl">
            {course.title}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {/* Progress Indicator */}
          {isEnrolled ? (
            <div className="hidden md:flex items-center gap-3 text-xs text-slate-600">
              <div className="flex flex-col items-end">
                <span className="font-semibold text-slate-800">
                  Tiến độ: <strong className="text-blue-600">{progressPercentage}%</strong>
                </span>
                <span className="text-[11px] text-slate-500">
                  {completedLessonIds.length}/{allLessons.length} bài học
                </span>
              </div>
              <div className="w-28 h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-blue-600 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>
            </div>
          ) : isAdminUser ? (
            <div className="hidden md:flex items-center gap-1.5 text-xs bg-amber-50 text-amber-900 border border-amber-300 px-3 py-1 rounded-full font-semibold">
              <Crown className="w-3.5 h-3.5 text-amber-600" />
              <span>Chế độ Kiểm duyệt Admin</span>
            </div>
          ) : isInstructorOfThisCourse ? (
            <div className="hidden md:flex items-center gap-1.5 text-xs bg-blue-50 text-blue-800 border border-blue-200 px-3 py-1 rounded-full font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>Chế độ Xem trước Giảng viên</span>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-1.5 text-xs bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full font-medium">
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span>Chưa đăng ký khóa học</span>
            </div>
          )}

          {/* Toggle Sidebar Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="border-slate-200 bg-white text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold h-8"
          >
            {isSidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            <span className="hidden md:inline ml-1.5">
              {isSidebarOpen ? 'Đóng mục lục' : 'Mục lục'}
            </span>
          </Button>
        </div>
      </header>

      {/* ── Main Layout: Content + Syllabus Sidebar ──────────────────── */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left: Main Content */}
        <main className={`flex-1 flex flex-col overflow-y-auto transition-all duration-300 ${isSidebarOpen ? 'lg:mr-96' : ''}`}>
          
          {/* Course 100% Completed Banner */}
          {isEnrolled && progressPercentage === 100 && (
            <div className="bg-linear-to-r from-emerald-600 to-teal-600 text-white px-6 py-3.5 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-200" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">Chúc mừng! Bạn đã hoàn thành 100% khóa học!</h4>
                  <p className="text-xs text-emerald-100">
                    Bạn đã hoàn tất toàn bộ nội dung giáo trình và các bài kiểm tra của khóa học này.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Video / Text / Quiz Container */}
          <div className="w-full bg-slate-950 flex items-center justify-center relative min-h-[420px] max-h-[70vh] shadow-lg overflow-hidden">
            {!currentLesson ? (
              <div className="flex items-center gap-2 text-slate-400 p-8">
                <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                <span>Đang tải bài học...</span>
              </div>
            ) : !isEnrolled && currentLesson.isLocked ? (
              <div className="p-8 max-w-md text-center space-y-4 bg-slate-900/90 border border-slate-800 rounded-3xl m-6">
                <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-center mx-auto text-amber-400">
                  <Lock className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold text-white">Nội dung bài học bị khóa</h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Bài học <strong>"{currentLesson.title}"</strong> yêu cầu bạn phải đăng ký khóa học để có thể xem video và làm bài kiểm tra.
                  </p>
                </div>
                <Button 
                  onClick={() => navigate(`/courses/${slug}`)}
                  className="bg-blue-600 hover:bg-blue-700 text-white w-full py-5 text-sm font-semibold rounded-xl shadow-lg"
                >
                  Đăng ký khóa học ngay
                </Button>
              </div>
            ) : currentLesson.type === 'video' ? (
              (() => {
                const videoUrl = currentLesson.content?.videoUrl || '';
                const youtubeMatch = videoUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
                
                if (youtubeMatch && youtubeMatch[1]) {
                  return (
                    <iframe
                      key={currentLesson._id || 'yt-video'}
                      className="w-full h-full aspect-video"
                      src={`https://www.youtube.com/embed/${youtubeMatch[1]}?autoplay=1&enablejsapi=1`}
                      title={currentLesson.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  );
                }

                const lessonProgressRecord = (progress?.progressRecords || []).find(
                  (r: any) => r.lessonId?.toString() === currentLesson._id?.toString()
                );
                const savedPosition = Number(lessonProgressRecord?.lastPosition || 0);

                return (
                  <ProtectedVideoPlayer
                    key={currentLesson._id || 'main-video'}
                    lessonId={currentLesson._id}
                    lessonTitle={currentLesson.title}
                    fallbackVideoUrl={videoUrl}
                    poster={course?.thumbnail || course?.thumbnailUrl || undefined}
                    userEmail={user?.email}
                    userId={user?.id}
                    initialPosition={savedPosition}
                    onProgressUpdate={(currentTime, duration) => {
                      if (course?._id && currentLesson?._id && isEnrolled) {
                        enrollmentService
                          .updateVideoProgress(course._id, currentLesson._id, currentTime, duration)
                          .catch(() => {});
                      }
                    }}
                  />
                );
              })()
            ) : currentLesson.type === 'quiz' ? (
              /* ── Giao diện Bài kiểm tra trắc nghiệm (Quiz Assessment) ─────── */
              <div className="p-6 sm:p-8 max-w-4xl w-full text-slate-100 overflow-y-auto max-h-[70vh] space-y-6">
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div>
                      <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-wider mb-1">
                        <HelpCircle className="w-4 h-4" /> Bài kiểm tra đánh giá cuối khóa
                      </div>
                      <h2 className="text-xl sm:text-2xl font-bold text-white">{currentLesson.title}</h2>
                    </div>

                    <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0">
                      Yêu cầu đạt: <strong>≥ {effectivePassingScore}% điểm</strong> để hoàn thành khóa học
                    </div>
                  </div>

                  {isEnrolled && !isInspectorMode && isLoadingProgress ? (
                    <div className="text-center py-12 space-y-2">
                      <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
                      <p className="text-xs text-slate-400">Đang kiểm tra tiến độ hoàn thành các bài học...</p>
                    </div>
                  ) : isEnrolled && !isInspectorMode && !isQuizUnlocked ? (
                    <div className="p-6 sm:p-8 rounded-2xl bg-slate-950/90 border border-amber-500/30 space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                          <Lock className="w-7 h-7" />
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-base sm:text-lg font-bold text-white">
                            Bài kiểm tra đang bị khóa
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                            Bạn cần tự tích đánh dấu hoàn thành <strong>tất cả các bài học nội dung</strong> trong khóa học trước khi mở và làm bài kiểm tra này.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400 font-medium">Tiến độ bài học nội dung</span>
                          <span className="font-bold text-amber-300">
                            {completedNonQuizLessons.length}/{nonQuizLessons.length} bài đã học xong
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-400 rounded-full transition-all duration-300"
                            style={{
                              width: `${
                                nonQuizLessons.length > 0
                                  ? Math.min(
                                      100,
                                      Math.round(
                                        (completedNonQuizLessons.length / nonQuizLessons.length) * 100
                                      )
                                    )
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>

                      {remainingNonQuizLessons.length > 0 && (
                        <div className="space-y-2.5">
                          <p className="text-xs font-semibold text-slate-300">
                            Các bài học chưa đánh dấu hoàn thành ({remainingNonQuizLessons.length} bài):
                          </p>
                          <ul className="space-y-1.5">
                            {remainingNonQuizLessons.slice(0, 5).map((item: any) => (
                              <li key={item._id}>
                                <button
                                  type="button"
                                  onClick={() => selectLesson(item._id)}
                                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 flex items-center justify-between gap-2 transition-colors"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    {item.type === 'video' ? (
                                      <PlayCircle className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    )}
                                    <span className="truncate">{item.title}</span>
                                  </span>
                                  <span className="text-[11px] font-semibold text-blue-400 shrink-0">
                                    Học ngay →
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                          {remainingNonQuizLessons.length > 5 && (
                            <p className="text-[11px] text-slate-400 pl-1">
                              +{remainingNonQuizLessons.length - 5} bài học khác trong danh sách bài giảng
                            </p>
                          )}
                        </div>
                      )}

                      {remainingNonQuizLessons[0] && (
                        <div className="pt-1">
                          <Button
                            onClick={() => selectLesson(remainingNonQuizLessons[0]._id)}
                            className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs px-5 h-10"
                          >
                            Học bài chưa hoàn thành tiếp theo
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : isLoadingQuiz ? (
                    <div className="text-center py-12 space-y-2">
                      <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
                      <p className="text-xs text-slate-400">Đang tải đề kiểm tra...</p>
                    </div>
                  ) : !quizData || quizData.questions.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 text-xs">
                      Bài kiểm tra này chưa có câu hỏi nào.
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {/* Banner Chế độ Quản trị viên kiểm duyệt */}
                      {isAdminUser ? (
                        <div className="p-4 rounded-2xl bg-linear-to-r from-amber-950/90 to-amber-900/80 border border-amber-500/50 text-amber-200 flex items-center gap-3 text-xs shadow-md">
                          <Crown className="w-5 h-5 text-amber-400 shrink-0" />
                          <div>
                            <p className="font-bold text-white flex items-center gap-2">
                              Chế độ Giám sát & Kiểm duyệt Đề thi (Quản trị viên)
                            </p>
                            <p className="opacity-90 mt-0.5">
                              Bạn đang kiểm duyệt nội dung đề thi của khóa học này. Toàn bộ đáp án chính xác và lời giải thích đã được hiển thị để phục vụ thẩm định chất lượng.
                            </p>
                          </div>
                        </div>
                      ) : isInstructorOfThisCourse ? (
                        <div className="p-4 rounded-2xl bg-blue-950/90 border border-blue-500/40 text-blue-200 flex items-center gap-3 text-xs shadow-md">
                          <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0" />
                          <div>
                            <p className="font-bold text-white">Chế độ Xem trước Đề thi (Dành cho Giảng viên)</p>
                            <p className="opacity-90 mt-0.5">
                              Bạn là Giảng viên phụ trách khóa học này. Hệ thống chỉ cho phép xem trước cấu trúc đề và không áp dụng làm bài thi tính điểm cho tài khoản Giảng viên.
                            </p>
                          </div>
                        </div>
                      ) : null}

                      {/* Lịch sử làm bài của chính học viên (ẩn ở chế độ Inspector) */}
                      {!isInspectorMode && quizAttemptsData && quizAttemptsData.summary.totalAttempts > 0 && (
                        <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-white">Lịch sử làm bài của bạn</span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  quizAttemptsData.summary.hasPassed
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                }`}
                              >
                                {quizAttemptsData.summary.hasPassed ? 'Đã đạt' : 'Chưa đạt'}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-400">
                              <span>
                                Số lần làm:{' '}
                                <strong className="text-slate-200">
                                  {quizAttemptsData.summary.totalAttempts}
                                </strong>
                              </span>
                              <span>
                                Điểm cao nhất:{' '}
                                <strong className="text-emerald-400">
                                  {quizAttemptsData.summary.bestScore}%
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="divide-y divide-slate-800/80 max-h-44 overflow-y-auto pr-1">
                            {quizAttemptsData.attempts.map((att) => (
                              <div
                                key={att._id}
                                className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-slate-300">
                                    Lần #{att.attemptNumber}
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      att.passed ? 'text-emerald-400' : 'text-amber-400'
                                    }`}
                                  >
                                    {att.score}%
                                  </span>
                                  {att.totalQuestions > 0 && (
                                    <span className="text-slate-400">
                                      ({att.correctCount}/{att.totalQuestions} câu đúng)
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2.5">
                                  <span className="text-slate-500">
                                    {new Date(att.completedAt || att.createdAt).toLocaleString('vi-VN')}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={loadingAttemptId !== null}
                                    onClick={() => handleOpenAttemptReview(att._id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-semibold text-blue-300 transition-colors disabled:opacity-50"
                                  >
                                    <Eye className="w-3 h-3" />
                                    {loadingAttemptId === att._id
                                      ? 'Đang tải...'
                                      : quizAttemptsData.summary.hasPassed
                                      ? 'Xem đáp án'
                                      : 'Xem lại'}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Trạng thái đang tải lịch sử làm bài (tránh nháy form trống sau F5) */}
                      {!isInspectorMode && isLoadingAttempts && !activeQuizOverrideMode ? (
                        <div className="text-center py-10 space-y-2">
                          <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
                          <p className="text-xs text-slate-400">Đang tải lịch sử làm bài kiểm tra...</p>
                        </div>
                      ) : isSummaryQuiz && quizAttemptsData ? (
                        /* ── Chế độ 1: Tổng quan sau khi đã từng làm Quiz ── */
                        <div
                          className={`p-6 rounded-2xl border space-y-4 shadow-lg ${
                            quizAttemptsData.summary.hasPassed
                              ? 'bg-emerald-950/75 border-emerald-500/40 text-emerald-100'
                              : 'bg-amber-950/70 border-amber-500/40 text-amber-100'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5">
                              <div
                                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                                  quizAttemptsData.summary.hasPassed
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-amber-500 text-slate-950'
                                }`}
                              >
                                {quizAttemptsData.summary.hasPassed ? (
                                  <CheckCircle2 className="w-7 h-7" />
                                ) : (
                                  <RotateCcw className="w-6 h-6" />
                                )}
                              </div>
                              <div className="space-y-1">
                                <h3 className="font-bold text-base text-white">
                                  {quizAttemptsData.summary.hasPassed
                                    ? 'Bạn đã hoàn thành bài kiểm tra'
                                    : 'Bạn chưa đạt điểm yêu cầu ở bài kiểm tra này'}
                                </h3>
                                <p className="text-xs opacity-90">
                                  Điểm cao nhất: <strong>{quizAttemptsData.summary.bestScore}%</strong> · Tổng số lần làm:{' '}
                                  <strong>{quizAttemptsData.summary.totalAttempts}</strong>
                                  {!quizAttemptsData.summary.hasPassed
                                    ? ` · Cần đạt ≥ ${effectivePassingScore}% để mở khóa đáp án đúng và hoàn thành khóa học.`
                                    : ' · Bạn có thể xem lại đáp án chi tiết hoặc làm lại để ôn tập kiến thức.'}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <Button
                              disabled={
                                loadingAttemptId !== null ||
                                !(quizAttemptsData.latestPassedAttemptId || quizAttemptsData.latestAttemptId)
                              }
                              onClick={() =>
                                handleOpenAttemptReview(
                                  quizAttemptsData.summary.hasPassed
                                    ? quizAttemptsData.latestPassedAttemptId || quizAttemptsData.latestAttemptId
                                    : quizAttemptsData.latestAttemptId
                                )
                              }
                              className={
                                quizAttemptsData.summary.hasPassed
                                  ? 'bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold rounded-xl text-xs px-4'
                                  : 'bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-200 font-semibold rounded-xl text-xs px-4'
                              }
                            >
                              <Eye className="w-3.5 h-3.5 mr-1.5" />
                              {loadingAttemptId !== null
                                ? 'Đang tải...'
                                : quizAttemptsData.summary.hasPassed
                                ? 'Xem đáp án'
                                : 'Xem lại bài làm gần nhất'}
                            </Button>

                            <Button
                              variant={quizAttemptsData.summary.hasPassed ? 'outline' : 'default'}
                              onClick={handleStartRetakeQuiz}
                              className={
                                quizAttemptsData.summary.hasPassed
                                  ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs px-4 font-semibold'
                                  : 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs px-4'
                              }
                            >
                              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                              Làm lại bài
                            </Button>
                          </div>
                        </div>
                      ) : (
                        /* ── Chế độ 2 (review) & Chế độ 3 (taking / inspector) ── */
                        <>
                          {/* Banner Kết quả trong chế độ review */}
                          {isReviewingQuiz && quizResult && (
                            <div
                              className={`p-5 rounded-2xl border ${
                                quizResult.passed
                                  ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-100'
                                  : 'bg-amber-950/80 border-amber-500/50 text-amber-100'
                              } space-y-3 shadow-lg`}
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <div
                                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                                      quizResult.passed ? 'bg-emerald-500 text-slate-950' : 'bg-amber-500 text-slate-950'
                                    }`}
                                  >
                                    {quizResult.passed ? <CheckCircle2 className="w-7 h-7" /> : <RotateCcw className="w-6 h-6" />}
                                  </div>
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className="font-bold text-base text-white">
                                        {quizResult.passed
                                          ? 'CHÚC MỪNG: BẠN ĐÃ VƯỢT QUA BÀI THI CUỐI KHÓA!'
                                          : quizResult.canRevealAnswers
                                          ? 'KẾT QUẢ LƯỢT ÔN TẬP: CHƯA ĐẠT YÊU CẦU'
                                          : 'KẾT QUẢ BÀI THI: CHƯA ĐẠT YÊU CẦU'}
                                      </h3>
                                      {quizResult.attemptNumber && (
                                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-900/80 border border-slate-700 text-slate-200">
                                          Lần #{quizResult.attemptNumber}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs opacity-90 mt-0.5">
                                      Bạn trả lời đúng <strong>{quizResult.correctCount}/{quizResult.totalQuestions}</strong> câu ({quizResult.scorePercentage}% điểm).
                                      {quizResult.passed
                                        ? ' Khóa học của bạn đã được ghi nhận hoàn thành 100%!'
                                        : quizResult.canRevealAnswers
                                        ? ' Trạng thái hoàn thành khóa học từ lượt đạt trước vẫn được giữ nguyên; bạn vẫn có thể đối chiếu đáp án đúng và lời giải bên dưới.'
                                        : ` Bạn cần tối thiểu ${effectivePassingScore}% điểm số để hoàn thành bài thi cuối khóa.`}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <Button
                                    onClick={handleStartRetakeQuiz}
                                    className={
                                      quizResult.passed
                                        ? 'bg-slate-900 border border-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs px-3.5'
                                        : 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs px-4'
                                    }
                                  >
                                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                                    {quizResult.passed ? 'Làm lại để ôn tập' : 'Làm lại bài thi'}
                                  </Button>
                                  {hasQuizHistory && (
                                    <Button
                                      variant="outline"
                                      onClick={handleBackToQuizSummary}
                                      className="bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-200 rounded-xl text-xs px-3.5"
                                    >
                                      Quay lại tổng quan
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {!quizResult.passed && !quizResult.canRevealAnswers && (
                                <div className="p-3 rounded-xl bg-slate-950/75 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                                  <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                  <span>
                                    Để đảm bảo tính khách quan của bài đánh giá, đáp án đúng và lời giải chi tiết sẽ được mở khóa sau khi bạn đạt ≥ <strong>{effectivePassingScore}%</strong> điểm.
                                  </span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Danh sách các câu hỏi */}
                          <div className="space-y-6">
                            {(isReviewingQuiz && quizResult?.detailedResults
                              ? quizResult.detailedResults
                              : quizData.questions
                            ).map((q: any, qIdx: number) => {
                              const qId = q.questionId || q._id || String(qIdx);
                              const userSelected = isReviewingQuiz ? q.userOption : quizAnswers[qId];
                              const canReveal = Boolean(isReviewingQuiz && quizResult?.canRevealAnswers);

                              return (
                                <div
                                  key={qId}
                                  className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <h4 className="font-bold text-sm text-slate-100">
                                      <span className="text-amber-400 mr-2">Câu {qIdx + 1}:</span>
                                      {q.question}
                                    </h4>

                                    {isReviewingQuiz && (
                                      <span
                                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                                          q.isCorrect
                                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                                            : 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                                        }`}
                                      >
                                        {q.isCorrect ? 'Đúng' : 'Sai'}
                                      </span>
                                    )}
                                  </div>

                                  {/* Options List */}
                                  <div className="space-y-2 pt-1">
                                    {q.options.map((opt: string, optIdx: number) => {
                                      const isSelected = userSelected === optIdx;
                                      const isUserCorrectChoice = Boolean(isReviewingQuiz && isSelected && q.isCorrect);
                                      const isRevealedCorrectAnswer = Boolean(
                                        isReviewingQuiz &&
                                          canReveal &&
                                          typeof q.correctOption === 'number' &&
                                          q.correctOption === optIdx
                                      );
                                      const isWrongSelected = Boolean(isReviewingQuiz && isSelected && !q.isCorrect);
                                      const isInspectorCorrect = Boolean(
                                        isInspectorMode && !isReviewingQuiz && q.correctOption === optIdx
                                      );

                                      let optClass = 'bg-slate-900 border-slate-800 hover:bg-slate-850 text-slate-300';
                                      if (isReviewingQuiz) {
                                        if (isUserCorrectChoice || isRevealedCorrectAnswer) {
                                          optClass = 'bg-emerald-950/70 border-emerald-500 text-emerald-200 font-semibold';
                                        } else if (isWrongSelected) {
                                          optClass = 'bg-rose-950/70 border-rose-500 text-rose-200';
                                        }
                                      } else if (isInspectorCorrect) {
                                        optClass = 'bg-emerald-950/60 border-emerald-500/80 text-emerald-200 font-semibold ring-1 ring-emerald-500/40';
                                      } else if (isSelected) {
                                        optClass = 'bg-blue-950/80 border-blue-500 text-blue-200 font-semibold ring-1 ring-blue-500';
                                      }

                                      return (
                                        <label
                                          key={optIdx}
                                          className={`flex items-center gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${optClass}`}
                                        >
                                          <input
                                            type="radio"
                                            name={`quiz-${qId}`}
                                            disabled={isReviewingQuiz || isInspectorMode}
                                            checked={isSelected || isInspectorCorrect}
                                            onChange={() => {
                                              if (!isReviewingQuiz && !isInspectorMode) {
                                                setQuizAnswers((prev) => ({ ...prev, [qId]: optIdx }));
                                              }
                                            }}
                                            className="w-4 h-4 text-blue-600 bg-slate-900 border-slate-700 focus:ring-0 shrink-0"
                                          />
                                          <span className="font-bold text-slate-400 shrink-0">
                                            {String.fromCharCode(65 + optIdx)}.
                                          </span>
                                          <span className="flex-1">{opt}</span>
                                          {(isRevealedCorrectAnswer || isInspectorCorrect) && (
                                            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2 py-0.5 rounded-md border border-emerald-500/40 shrink-0">
                                              ✓ Đáp án đúng
                                            </span>
                                          )}
                                          {!isRevealedCorrectAnswer && isUserCorrectChoice && (
                                            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2 py-0.5 rounded-md border border-emerald-500/40 shrink-0">
                                              ✓ Bạn chọn đúng
                                            </span>
                                          )}
                                          {isWrongSelected && (
                                            <span className="text-[10px] bg-rose-500/20 text-rose-300 font-bold px-2 py-0.5 rounded-md border border-rose-500/40 shrink-0">
                                              ✕ Bạn đã chọn
                                            </span>
                                          )}
                                        </label>
                                      );
                                    })}
                                  </div>

                                  {/* Chỉ hiển thị lời giải thích khi đã mở khóa đáp án (canReveal) hoặc ở chế độ Inspector */}
                                  {((isReviewingQuiz && canReveal) || isInspectorMode) && q.explanation && (
                                    <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 text-[11px] text-slate-300">
                                      <strong className="text-amber-400">
                                        {isAdminUser ? 'Lời giải thích kiểm duyệt:' : 'Giải thích đáp án:'}
                                      </strong>{' '}
                                      {q.explanation}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Nút nộp bài (chỉ hiện trong chế độ taking hoặc Inspector) */}
                          {!isReviewingQuiz && (
                            <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                              {!isInspectorMode && hasQuizHistory && (
                                <Button
                                  variant="outline"
                                  onClick={handleBackToQuizSummary}
                                  className="bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-200 rounded-xl text-xs px-4 py-5"
                                >
                                  Quay lại tổng quan
                                </Button>
                              )}
                              {isAdminUser ? (
                                <Button
                                  disabled
                                  className="bg-amber-950/80 text-amber-300 cursor-not-allowed rounded-xl text-xs font-semibold px-6 py-5 border border-amber-500/40 shadow-sm"
                                >
                                  <Crown className="w-4 h-4 mr-2 text-amber-400" />
                                  Quản trị viên đang ở chế độ kiểm duyệt đề thi
                                </Button>
                              ) : isInstructorOfThisCourse ? (
                                <Button
                                  disabled
                                  className="bg-slate-800 text-slate-400 cursor-not-allowed rounded-xl text-xs font-semibold px-6 py-5 border border-slate-700"
                                >
                                  <ShieldCheck className="w-4 h-4 mr-2 text-blue-400" />
                                  Giảng viên chỉ có quyền xem trước đề thi
                                </Button>
                              ) : (
                                <Button
                                  onClick={() => submitQuizMutation.mutate()}
                                  disabled={
                                    submitQuizMutation.isPending ||
                                    Object.keys(quizAnswers).length < quizData.questions.length
                                  }
                                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs px-6 py-5 shadow-lg"
                                >
                                  <Send className="w-4 h-4 mr-1.5" />
                                  {submitQuizMutation.isPending ? 'Đang chấm điểm...' : 'Nộp bài kiểm tra'}
                                </Button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-6 max-w-5xl w-full text-slate-100 overflow-y-auto max-h-[75vh] space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <div className="flex items-center gap-2 text-blue-400 font-semibold text-xs uppercase tracking-wider mb-1">
                      <FileText className="w-4 h-4" />
                      <span>Bài đọc & Tài liệu học tập</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-white">{currentLesson.title}</h2>
                  </div>

                  {currentLesson.content?.fileUrl && (() => {
                    const resolvedUrl = resolveSafeFileUrl(currentLesson.content.fileUrl);
                    if (!resolvedUrl) return null;
                    return (
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={resolvedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-medium transition-colors"
                          title="Mở tài liệu trong tab mới"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Mở tab mới
                        </a>
                        <a
                          href={resolvedUrl}
                          download={currentLesson.content.fileName || 'tai-lieu'}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Tải về
                        </a>
                      </div>
                    );
                  })()}
                </div>

                {/* Inline Document Reader Viewer */}
                {currentLesson.content?.fileUrl && (() => {
                  const rawUrl = currentLesson.content.fileUrl;
                  const resolvedUrl = resolveSafeFileUrl(rawUrl);
                  if (!resolvedUrl) return null;
                  const fileName = currentLesson.content.fileName || rawUrl;
                  const lowerName = fileName.toLowerCase();
                  const isPdf = lowerName.endsWith('.pdf') || resolvedUrl.toLowerCase().includes('.pdf');
                  const isDocx = lowerName.endsWith('.docx') || lowerName.endsWith('.doc');

                  // Nếu là Word DOC/DOCX và URL là public http -> dùng Microsoft Office Web Viewer
                  const isHttpPublic = resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://');
                  const officeViewerUrl = isHttpPublic 
                    ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(resolvedUrl)}`
                    : null;

                  return (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
                      <div className="bg-slate-850 px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                        <div className="flex items-center gap-2 truncate">
                          <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                          <span className="font-semibold text-white truncate">{fileName}</span>
                          {currentLesson.content.fileSize && (
                            <span className="text-[11px] text-slate-400 shrink-0">
                              ({(currentLesson.content.fileSize / 1024 / 1024).toFixed(2)} MB)
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium shrink-0">
                          {isPdf ? 'Trình đọc PDF trực tiếp' : isDocx ? 'Tài liệu Word' : 'Văn bản đính kèm'}
                        </span>
                      </div>

                      {/* Frame hiển thị trực tiếp nội dung */}
                      <div className="w-full h-[620px] bg-slate-950 flex items-center justify-center">
                        {isPdf ? (
                          <iframe
                            src={`${resolvedUrl}#toolbar=1&navpanes=1&scrollbar=1`}
                            className="w-full h-full border-0 rounded-b-2xl bg-white"
                            title={fileName}
                          />
                        ) : isDocx && officeViewerUrl ? (
                          <iframe
                            src={officeViewerUrl}
                            className="w-full h-full border-0 rounded-b-2xl bg-white"
                            title={fileName}
                          />
                        ) : (
                          /* Trình xem linh hoạt hoặc hỗ trợ tải nhanh */
                          <div className="p-8 text-center space-y-4 max-w-md">
                            <div className="w-14 h-14 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center mx-auto">
                              <FileText className="w-7 h-7" />
                            </div>
                            <div>
                              <h4 className="font-bold text-white text-base mb-1">{fileName}</h4>
                              <p className="text-xs text-slate-400 leading-relaxed">
                                {isDocx 
                                  ? 'Tệp Word (.doc/.docx) có thể mở trực tiếp trong phần mềm văn phòng của bạn hoặc xem qua tab mới.'
                                  : 'Tài liệu đã sẵn sàng để học viên nghiên cứu.'}
                              </p>
                            </div>
                            <div className="flex items-center justify-center gap-3 pt-2">
                              <a
                                href={resolvedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
                              >
                                <ExternalLink className="w-4 h-4" /> Mở toàn màn hình
                              </a>
                              <a
                                href={resolvedUrl}
                                download={fileName}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow transition-colors"
                              >
                                <Download className="w-4 h-4" /> Tải về máy
                              </a>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Text Content / Ghi chú đính kèm */}
                {currentLesson.content?.text ? (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                      {currentLesson.content?.fileUrl ? 'Hướng dẫn & Ghi chú bài giảng:' : 'Nội dung bài học:'}
                    </h3>
                    <div
                      className="prose prose-invert max-w-none text-slate-300 leading-relaxed text-sm bg-slate-900/70 p-6 rounded-2xl border border-slate-800"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(currentLesson.content.text, {
                          ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/)/i,
                        }),
                      }}
                    />
                  </div>
                ) : !currentLesson.content?.fileUrl ? (
                  <p className="text-slate-400 italic text-sm">Chưa có nội dung văn bản cho bài học này.</p>
                ) : null}
              </div>
            )}
          </div>

          {/* ── Control Action Bar ────────────────────────────────────── */}
          <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {currentLesson?.title || 'Đang tải...'}
              </h2>
              {currentLesson?.type === 'quiz' ? (
                <span className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md font-bold">
                  Bài kiểm tra cuối khóa
                </span>
              ) : currentLesson?.isPreview && !isEnrolled ? (
                <span className="text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold">
                  Học thử miễn phí
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrevLesson}
                disabled={!prevLesson}
                className="border-slate-200 bg-white text-slate-700 hover:bg-slate-50 rounded-xl text-xs"
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Bài trước
              </Button>

              {isEnrolled && !isInspectorMode && currentLesson?.type !== 'quiz' && (
                <Button
                  size="sm"
                  onClick={() => handleToggleLessonComplete(currentLesson._id)}
                  disabled={togglingLessonId === currentLesson._id}
                  className={`rounded-xl text-xs font-semibold shadow-xs ${
                    isCurrentCompleted
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 mr-1.5" />
                  {togglingLessonId === currentLesson._id
                    ? 'Đang lưu...'
                    : isCurrentCompleted
                    ? 'Đã học xong'
                    : 'Đánh dấu đã học xong'}
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={handleNextLesson}
                disabled={!nextLesson}
                className="border-slate-200 bg-white text-slate-700 hover:bg-slate-50 rounded-xl text-xs"
              >
                Bài tiếp theo <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>

          {/* ── Tabs Navigation (Overview & Q&A) ────────────────────── */}
          <div className="p-6 sm:p-8 space-y-6 max-w-5xl">
            <div className="flex border-b border-slate-200 gap-8 text-sm font-semibold">
              <button
                onClick={() => setActiveTab('overview')}
                className={`pb-3.5 transition-colors relative flex items-center gap-2 ${
                  activeTab === 'overview'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                Tổng quan khóa học
              </button>
              <button
                onClick={() => setActiveTab('qa')}
                className={`pb-3.5 transition-colors relative flex items-center gap-2 ${
                  activeTab === 'qa'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                Hỏi đáp & Thảo luận
                {totalQuestions > 0 && (
                  <span className="bg-blue-100 text-blue-700 text-[11px] font-bold px-2 py-0.5 rounded-full">
                    {totalQuestions}
                  </span>
                )}
              </button>
            </div>

            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
                <h3 className="text-base font-bold text-slate-900">Về khóa học này</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{course.description}</p>
                
                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-6 text-xs text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>Hoàn thành khóa học khi đạt ≥ {effectivePassingScore}% bài thi cuối khóa</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-blue-600" />
                    <span>{allLessons.length} bài học</span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Q&A DISCUSSIONS */}
            {activeTab === 'qa' && (
              <div className="space-y-6">
                {/* Form đặt câu hỏi mới (chỉ mở cho học viên đã ghi danh hoặc Giảng viên/Admin) */}
                {canParticipateInQA ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-blue-600" />
                      Đặt câu hỏi cho bài học này
                    </h4>
                    <textarea
                      rows={3}
                      placeholder="Nhập thắc mắc của bạn về nội dung bài giảng, cú pháp code hoặc bài tập..."
                      value={newQuestionContent}
                      onChange={(e) => setNewQuestionContent(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => createQuestionMutation.mutate()}
                        disabled={!newQuestionContent.trim() || createQuestionMutation.isPending}
                        className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-4"
                      >
                        <Send className="w-3.5 h-3.5 mr-1.5" />
                        {createQuestionMutation.isPending ? 'Đang gửi...' : 'Gửi câu hỏi'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h4 className="text-xs sm:text-sm font-bold text-amber-900">
                        Tham gia Hỏi đáp &amp; Thảo luận cùng Giảng viên
                      </h4>
                      <p className="text-xs text-amber-800/90">
                        {!isAuthenticated
                          ? 'Vui lòng đăng nhập và ghi danh khóa học để đặt câu hỏi hoặc phản hồi thảo luận.'
                          : 'Bạn cần ghi danh vào khóa học này để đặt câu hỏi và trao đổi trong bài học.'}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() =>
                        !isAuthenticated
                          ? navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`)
                          : navigate(`/courses/${slug}`)
                      }
                      className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shrink-0"
                    >
                      {!isAuthenticated ? 'Đăng nhập ngay' : 'Xem & Ghi danh khóa học'}
                    </Button>
                  </div>
                )}

                {/* Danh sách câu hỏi */}
                {discussions.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 space-y-2 border border-dashed border-slate-200 bg-white rounded-2xl p-6">
                    <MessageSquare className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-xs sm:text-sm font-semibold text-slate-700">Chưa có câu hỏi nào cho bài học này.</p>
                    <p className="text-xs text-slate-500">Hãy là người đầu tiên đặt câu hỏi thảo luận cùng giảng viên và bạn học!</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {discussions.map((question) => {
                      const authorName = question.userId?.profile?.firstName
                        ? `${question.userId.profile.firstName} ${question.userId.profile.lastName || ''}`.trim()
                        : question.userId?.email?.split('@')[0] || 'Học viên';

                      const dateFormatted = new Date(question.createdAt).toLocaleDateString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        day: 'numeric',
                        month: 'short',
                      });

                      const role = question.userId?.role;
                      const isQuestionAuthor = question.userId?._id === user?.id;
                      const isInstructorOfCourse = Boolean(
                        user?.id &&
                        ((course.instructorId as any)?._id === user.id || (course.instructorId as any) === user.id)
                      );
                      const isAdmin = user?.role === 'admin' || (user?.role as string) === 'super_admin';
                      const canDeleteQuestion = isQuestionAuthor || isInstructorOfCourse || isAdmin;
                      const questionAvatar = (question.userId?.profile as any)?.avatar || question.userId?.avatar;

                      return (
                        <div
                          key={question._id}
                          className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <Link 
                                to={question.userId?._id ? `/user/${question.userId._id}` : '#'} 
                                className="w-9 h-9 rounded-full bg-blue-100 border border-blue-200 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden hover:opacity-85 transition-opacity"
                                title="Xem hồ sơ người dùng"
                              >
                                {questionAvatar ? (
                                  <img src={questionAvatar} alt={authorName} className="w-full h-full object-cover" />
                                ) : (
                                  authorName.charAt(0).toUpperCase()
                                )}
                              </Link>
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Link 
                                    to={question.userId?._id ? `/user/${question.userId._id}` : '#'} 
                                    className="font-bold text-xs sm:text-sm text-slate-900 hover:text-blue-600 transition-colors"
                                    title="Xem hồ sơ người dùng"
                                  >
                                    {authorName}
                                  </Link>
                                  {role === 'super_admin' || role === 'admin' ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white border border-slate-700">
                                      <ShieldCheck className="w-3 h-3" /> Quản trị viên
                                    </span>
                                  ) : role === 'instructor' ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200">
                                      <GraduationCap className="w-3 h-3 text-blue-600" /> Giảng viên
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                                      Học viên
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-slate-400">{dateFormatted}</span>
                              </div>
                            </div>

                            {canDeleteQuestion && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setDeletingDiscussion({ id: question._id, kind: 'question' })
                                }
                                className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                                title="Xóa câu hỏi"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>

                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed pl-12 whitespace-pre-wrap">
                            {question.content}
                          </p>

                          <div className="pl-12 pt-1 flex items-center gap-4">
                            {canParticipateInQA && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (replyingToId === question._id) {
                                    setReplyingToId(null);
                                  } else {
                                    setReplyingToId(question._id);
                                    setReplyContent('');
                                  }
                                }}
                                className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 transition-colors"
                              >
                                <Reply className="w-3.5 h-3.5" />
                                {replyingToId === question._id ? 'Đóng' : 'Trả lời'}
                              </button>
                            )}
                            {question.replyCount ? (
                              <span className="text-[11px] text-slate-500 font-medium">
                                {question.replyCount} phản hồi
                              </span>
                            ) : null}
                          </div>

                          {replyingToId === question._id && (
                            <div className="pl-12 pt-2 space-y-2">
                              <div className="flex gap-2">
                                <textarea
                                  rows={2}
                                  placeholder={`Trả lời cho ${authorName}...`}
                                  value={replyContent}
                                  onChange={(e) => setReplyContent(e.target.value)}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 placeholder-slate-400 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                                  autoFocus
                                />
                              </div>
                              <div className="flex justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setReplyingToId(null)}
                                  className="text-xs text-slate-500 hover:text-slate-700 rounded-lg h-7"
                                >
                                  Hủy
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => createReplyMutation.mutate(question._id)}
                                  disabled={!replyContent.trim() || createReplyMutation.isPending}
                                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold px-3 h-7"
                                >
                                  <Send className="w-3 h-3 mr-1" />
                                  {createReplyMutation.isPending ? 'Đang gửi...' : 'Gửi phản hồi'}
                                </Button>
                              </div>
                            </div>
                          )}

                          {question.replies && question.replies.length > 0 && (
                            <div className="pl-6 sm:pl-10 space-y-3 pt-3 border-t border-slate-100 mt-3">
                              {question.replies.map((reply) => {
                                const replyAuthorName = reply.userId?.profile?.firstName
                                  ? `${reply.userId.profile.firstName} ${reply.userId.profile.lastName || ''}`.trim()
                                  : reply.userId?.email?.split('@')[0] || 'Học viên';

                                const replyRole = reply.userId?.role;
                                const isReplyAuthor = reply.userId?._id === user?.id;
                                const canDeleteReply = isReplyAuthor || isInstructorOfCourse || isAdmin;
                                const replyAvatar = (reply.userId?.profile as any)?.avatar || reply.userId?.avatar;

                                return (
                                  <div
                                    key={reply._id}
                                    className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2 relative"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-center gap-2.5">
                                        <Link
                                          to={reply.userId?._id ? `/user/${reply.userId._id}` : '#'}
                                          className="w-7 h-7 rounded-full bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center font-bold text-[11px] shrink-0 overflow-hidden hover:opacity-85 transition-opacity"
                                          title="Xem hồ sơ người dùng"
                                        >
                                          {replyAvatar ? (
                                            <img src={replyAvatar} alt={replyAuthorName} className="w-full h-full object-cover" />
                                          ) : (
                                            replyAuthorName.charAt(0).toUpperCase()
                                          )}
                                        </Link>
                                        <div>
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <Link
                                              to={reply.userId?._id ? `/user/${reply.userId._id}` : '#'}
                                              className="font-bold text-xs text-slate-800 hover:text-blue-600 transition-colors"
                                              title="Xem hồ sơ người dùng"
                                            >
                                              {replyAuthorName}
                                            </Link>
                                            {replyRole === 'super_admin' || replyRole === 'admin' ? (
                                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-slate-900 text-white border border-slate-700">
                                                <ShieldCheck className="w-2.5 h-2.5" /> Admin
                                              </span>
                                            ) : replyRole === 'instructor' ? (
                                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-700 border border-blue-200">
                                                <GraduationCap className="w-2.5 h-2.5 text-blue-600" /> Giảng viên
                                              </span>
                                            ) : null}
                                          </div>
                                          <span className="text-[10px] text-slate-400">
                                            {new Date(reply.createdAt).toLocaleDateString('vi-VN', {
                                              hour: '2-digit',
                                              minute: '2-digit',
                                              day: 'numeric',
                                              month: 'short',
                                            })}
                                          </span>
                                        </div>
                                      </div>

                                      {canDeleteReply && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          onClick={() =>
                                            setDeletingDiscussion({ id: reply._id, kind: 'reply' })
                                          }
                                          className="h-6 w-6 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                                          title="Xóa phản hồi"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </Button>
                                      )}
                                    </div>

                                    <p className="text-xs text-slate-700 leading-relaxed pl-9 whitespace-pre-wrap">
                                      {reply.content}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Right: Syllabus Accordion Sidebar */}
        <aside
          className={`fixed top-16 right-0 bottom-0 w-full sm:w-96 bg-white border-l border-slate-200 flex flex-col z-20 transition-transform duration-300 shadow-sm ${
            isSidebarOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
            <h3 className="font-bold text-slate-900 text-sm">Nội dung khóa học</h3>
            <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
              {completedLessonIds.length}/{allLessons.length} bài
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            <Accordion type="multiple" defaultValue={sections.map((_: any, i: number) => `sec-${i}`)}>
              {sections.map((section: any, secIdx: number) => (
                <AccordionItem key={section._id} value={`sec-${secIdx}`} className="border-b border-slate-100">
                  <AccordionTrigger className="hover:no-underline hover:bg-slate-50 py-3 px-3 rounded-xl text-left text-xs font-bold text-slate-800">
                    <div className="flex justify-between items-center w-full pr-2">
                      <span className="line-clamp-1">{secIdx + 1}. {section.title}</span>
                      <span className="text-[11px] font-normal text-slate-400 ml-2 shrink-0">
                        {section.lessons?.length || 0} bài
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pt-1 pb-2">
                    <ul className="space-y-1">
                      {section.lessons?.map((lesson: any) => {
                        const isSelected = activeLessonId === lesson._id;
                        const isCompleted = completedLessonIds.includes(lesson._id);
                        const isLocked = !isEnrolled && lesson.isLocked;
                        const isQuizPrerequisiteLocked =
                          lesson.type === 'quiz' &&
                          isEnrolled &&
                          !isInspectorMode &&
                          !isLoadingProgress &&
                          !isQuizUnlocked;
                        const canManualToggle =
                          isEnrolled && !isInspectorMode && lesson.type !== 'quiz';
                        const isTogglingThis = togglingLessonId === lesson._id;

                        return (
                          <li key={lesson._id}>
                            <div
                              className={`w-full rounded-xl text-xs flex items-center gap-1.5 transition-all ${
                                isSelected
                                  ? 'bg-blue-50 text-blue-700 font-bold border-l-4 border-blue-600 shadow-2xs'
                                  : isLocked || isQuizPrerequisiteLocked
                                  ? 'text-slate-400 hover:bg-slate-50 opacity-85'
                                  : 'text-slate-700 hover:bg-slate-100/80 font-medium'
                              }`}
                            >
                              {canManualToggle && (
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={isCompleted}
                                  aria-label={
                                    isCompleted
                                      ? `Bỏ đánh dấu hoàn thành bài ${lesson.title}`
                                      : `Đánh dấu đã học xong bài ${lesson.title}`
                                  }
                                  title={
                                    isCompleted
                                      ? 'Đã học xong (bấm để bỏ đánh dấu)'
                                      : 'Tích đánh dấu đã học xong'
                                  }
                                  disabled={isTogglingThis}
                                  onClick={() => handleToggleLessonComplete(lesson._id)}
                                  className="pl-2.5 py-2.5 shrink-0 flex items-center justify-center focus:outline-none disabled:opacity-50"
                                >
                                  {isTogglingThis ? (
                                    <span className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin block" />
                                  ) : isCompleted ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                  ) : (
                                    <span className="w-4 h-4 rounded-full border-2 border-slate-300 hover:border-blue-500 transition-colors block bg-white" />
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => selectLesson(lesson._id)}
                                className={`flex-1 min-w-0 text-left py-2.5 pr-2.5 flex items-center justify-between gap-2 ${
                                  canManualToggle ? 'pl-0.5' : 'pl-2.5'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {!canManualToggle && isCompleted ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  ) : isLocked ? (
                                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  ) : isQuizPrerequisiteLocked ? (
                                    <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  ) : lesson.type === 'video' ? (
                                    <PlayCircle
                                      className={`w-4 h-4 shrink-0 ${
                                        isSelected ? 'text-blue-600' : 'text-slate-400'
                                      }`}
                                    />
                                  ) : lesson.type === 'quiz' ? (
                                    <HelpCircle
                                      className={`w-4 h-4 shrink-0 ${
                                        isSelected ? 'text-amber-500' : 'text-amber-600'
                                      }`}
                                    />
                                  ) : (
                                    <FileText
                                      className={`w-4 h-4 shrink-0 ${
                                        isSelected ? 'text-blue-600' : 'text-slate-400'
                                      }`}
                                    />
                                  )}

                                  <span className="truncate">{lesson.title}</span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {isQuizPrerequisiteLocked ? (
                                    <span className="text-[9px] bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded font-semibold">
                                      {completedNonQuizLessons.length}/{nonQuizLessons.length} bài
                                    </span>
                                  ) : lesson.type === 'quiz' ? (
                                    <span className="text-[9px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded font-bold">
                                      Kiểm tra
                                    </span>
                                  ) : null}
                                  {lesson.isPreview && !isEnrolled && (
                                    <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded font-semibold">
                                      Học thử
                                    </span>
                                  )}
                                  {lesson.type === 'video' &&
                                    formatLessonDuration(
                                      lesson.content?.videoDuration ?? lesson.content?.duration
                                    ) && (
                                      <span className="text-[10px] text-slate-400">
                                        {formatLessonDuration(
                                          lesson.content?.videoDuration ?? lesson.content?.duration
                                        )}
                                      </span>
                                    )}
                                </div>
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </aside>
      </div>

      {/* Modal xác nhận xóa câu hỏi / phản hồi Q&A (Dark-mode đồng bộ CoursePlayer) */}
      {deletingDiscussion && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 text-slate-100">
            <h3 className="text-sm font-bold text-white">
              {deletingDiscussion.kind === 'question'
                ? 'Xác nhận xóa câu hỏi'
                : 'Xác nhận xóa phản hồi'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {deletingDiscussion.kind === 'question'
                ? 'Bạn có chắc chắn muốn xóa câu hỏi này? Toàn bộ phản hồi bên dưới câu hỏi cũng sẽ bị xóa và không thể hoàn tác.'
                : 'Bạn có chắc chắn muốn xóa phản hồi này? Hành động này không thể hoàn tác.'}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeletingDiscussion(null)}
                className="text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl"
              >
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={deleteDiscussionMutation.isPending}
                onClick={() => deleteDiscussionMutation.mutate(deletingDiscussion.id)}
                className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
              >
                {deleteDiscussionMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
