/**
 * frontend/src/pages/CoursePlayer.tsx
 *
 * Trình phát bài giảng trực tuyến, làm bài thi Quiz trắc nghiệm và Hoàn thành khóa học.
 */

import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { courseService } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { enrollmentService, type SectionQuizUnlockInfo } from '@/services/enrollment.service';
import { discussionService } from '@/services/discussion.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { ProtectedVideoPlayer } from '@/components/player/ProtectedVideoPlayer';
import { DocumentLessonViewer } from '@/components/player/DocumentLessonViewer';
import { QuizPlayerPanel } from '@/components/player/QuizPlayerPanel';
import { LessonSidebar } from '@/components/player/LessonSidebar';
import { LessonDiscussionPanel } from '@/components/player/LessonDiscussionPanel';
import {
  ChevronLeft,
  CheckCircle2,
  Lock,
  Menu,
  X,
  ChevronRight,
  BookOpen,
  MessageSquare,
  ShieldCheck,
  Crown,
} from 'lucide-react';

export function CoursePlayer() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryLessonId = searchParams.get('lessonId');
  const queryTab = searchParams.get('tab');
  const queryDiscussionId = searchParams.get('discussionId');
  const queryReplyId = searchParams.get('replyId');
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, isAuthInitializing, user } = useAuthStore();

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [tabOverride, setTabOverride] = useState<{
    key: string;
    tab: 'overview' | 'qa';
  } | null>(null);
  const urlWantsQa = queryTab === 'qa' || Boolean(queryDiscussionId || queryReplyId);
  const activeTab: 'overview' | 'qa' =
    tabOverride && tabOverride.key === location.key
      ? tabOverride.tab
      : urlWantsQa
      ? 'qa'
      : 'overview';
  const setActiveTab = (tab: 'overview' | 'qa') => setTabOverride({ key: location.key, tab });

  // 1. Lấy thông tin khóa học
  const { data: courseData, isLoading: isLoadingCourse } = useQuery({
    queryKey: ['player-course', slug],
    queryFn: () => courseService.getCourseDetails(slug!),
    enabled: !!slug,
  });

  const course = (courseData as any)?.data;

  // 2. Kiểm tra đã ghi danh hay chưa
  const { data: enrollmentData } = useQuery({
    queryKey: ['player-enrollment', course?._id],
    queryFn: () => enrollmentService.checkEnrollment(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken,
  });

  const isEnrolled = Boolean(
    (enrollmentData as any)?.data?.isEnrolled ?? (enrollmentData as any)?.isEnrolled
  );

  // 3. Lấy tiến độ học tập (Enrollment / Progress)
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

  // 4. Lấy danh sách Section & Lessons (Syllabus)
  const { data: syllabusData, isLoading: isLoadingSyllabus } = useQuery({
    queryKey: ['player-syllabus', course?._id || slug],
    queryFn: () => sectionService.getSectionsByCourse(course?._id || slug!),
    enabled: !!(course?._id || slug),
  });

  const sections: any[] = useMemo(() => {
    const rawSyllabus = (syllabusData as any)?.data;
    return Array.isArray(rawSyllabus) ? rawSyllabus : rawSyllabus?.sections || [];
  }, [syllabusData]);

  // Flatten toàn bộ lesson theo thứ tự (đảm bảo luôn có sectionId)
  const allLessons = useMemo(() => {
    const list: any[] = [];
    sections.forEach((sec: any) => {
      if (sec.lessons) {
        sec.lessons.forEach((l: any) => {
          list.push({
            ...l,
            sectionId: String(l.sectionId || sec._id || ''),
            sectionTitle: sec.title,
          });
        });
      }
    });
    return list;
  }, [sections]);

  // Kiểm tra quyền Giảng viên sở hữu / Quản trị viên (Inspector mode)
  const courseInstructorId =
    (course?.instructorId as any)?._id || (course?.instructorId as any) || undefined;
  const isInstructorOfThisCourse = Boolean(user?.id && courseInstructorId === user.id);
  const isAdminUser = Boolean(user?.role === 'admin' || (user?.role as string) === 'super_admin');
  const isInspectorMode = isInstructorOfThisCourse || isAdminUser;

  // Map trạng thái mở khóa bài kiểm tra Quiz độc lập theo từng chương (sectionId)
  const nonQuizLessons = useMemo(
    () => allLessons.filter((l) => l.type !== 'quiz'),
    [allLessons]
  );

  const sectionQuizStatusMap = useMemo(() => {
    const map: Record<string, SectionQuizUnlockInfo> = {};
    const serverMap: Record<string, SectionQuizUnlockInfo> | undefined =
      progress?.sectionQuizUnlockStatus;

    for (const sec of sections) {
      const secId = String(sec._id || '');
      if (!secId) continue;
      if (serverMap && serverMap[secId]) {
        map[secId] = serverMap[secId];
      } else {
        const secContentLessons = (sec.lessons || []).filter((l: any) => l.type !== 'quiz');
        const completedCount = secContentLessons.filter((l: any) =>
          completedLessonIds.includes(l._id)
        ).length;
        map[secId] = {
          totalContentLessons: secContentLessons.length,
          completedContentLessons: completedCount,
          canTakeQuiz:
            secContentLessons.length === 0 || completedCount >= secContentLessons.length,
        };
      }
    }
    return map;
  }, [sections, progress?.sectionQuizUnlockStatus, completedLessonIds]);

  // Dẫn xuất bài học hiện tại trực tiếp từ URL ?lessonId= (ưu tiên bài nội dung chưa hoàn thành trước khi sang Quiz)
  const defaultLesson = useMemo(() => {
    if (allLessons.length === 0) return undefined;
    const firstUncompletedContent = nonQuizLessons.find(
      (l) => !completedLessonIds.includes(l._id)
    );
    const firstUncompleted =
      firstUncompletedContent || allLessons.find((l) => !completedLessonIds.includes(l._id));
    return firstUncompleted || allLessons[0];
  }, [allLessons, nonQuizLessons, completedLessonIds]);

  const currentLesson =
    (queryLessonId
      ? allLessons.find((l) => String(l._id) === String(queryLessonId))
      : undefined) || defaultLesson;
  const activeLessonId = currentLesson?._id;
  const currentSectionId = String(currentLesson?.sectionId || '');

  // Dẫn xuất danh sách bài nội dung & trạng thái mở khóa Quiz cho CHƯƠNG HIỆN TẠI
  const currentSectionContentLessons = useMemo(
    () =>
      allLessons.filter((l) => l.type !== 'quiz' && String(l.sectionId || '') === currentSectionId),
    [allLessons, currentSectionId]
  );
  const completedCurrentSectionLessons = useMemo(
    () => currentSectionContentLessons.filter((l) => completedLessonIds.includes(l._id)),
    [currentSectionContentLessons, completedLessonIds]
  );
  const remainingCurrentSectionLessons = useMemo(
    () => currentSectionContentLessons.filter((l) => !completedLessonIds.includes(l._id)),
    [currentSectionContentLessons, completedLessonIds]
  );
  const currentSectionQuizInfo = sectionQuizStatusMap[currentSectionId];
  const isCurrentQuizUnlocked = Boolean(
    isInspectorMode ||
      currentSectionContentLessons.length === 0 ||
      (!isLoadingProgress &&
        (currentSectionQuizInfo?.canTakeQuiz ?? remainingCurrentSectionLessons.length === 0))
  );

  // Đồng bộ URL ?lessonId= nếu chưa có hoặc không hợp lệ (chỉ chạy sau khi syllabus tải xong)
  useEffect(() => {
    if (
      !isLoadingSyllabus &&
      defaultLesson &&
      (!queryLessonId || !allLessons.some((l) => String(l._id) === String(queryLessonId)))
    ) {
      setSearchParams({ lessonId: defaultLesson._id }, { replace: true });
    }
  }, [isLoadingSyllabus, allLessons, defaultLesson, queryLessonId, setSearchParams]);

  // Nếu chưa đăng nhập và bài học đang chọn không phải bài xem thử công khai (isPreview), chuyển về login
  useEffect(() => {
    if (!isAuthInitializing && !isLoadingSyllabus && allLessons.length > 0 && !isAuthenticated) {
      if (!currentLesson || !currentLesson.isPreview) {
        navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
      }
    }
  }, [
    isAuthInitializing,
    isAuthenticated,
    isLoadingSyllabus,
    allLessons,
    currentLesson,
    location.pathname,
    location.search,
    navigate,
  ]);

  // Chia sẻ cache đếm số câu hỏi cho badge tab Q&A (chỉ fetch khi đang mở tab Q&A)
  const { data: discussionsBadgeData } = useQuery({
    queryKey: ['lesson-discussions', currentLesson?._id],
    queryFn: () => discussionService.getLessonDiscussions(currentLesson!._id),
    enabled: !!currentLesson?._id && activeTab === 'qa',
  });
  const rawDisc = (discussionsBadgeData as any)?.data;
  const totalQuestions =
    rawDisc?.totalQuestions ??
    (Array.isArray(rawDisc) ? rawDisc.length : (rawDisc?.discussions || rawDisc?.questions || []).length);

  // Mutation tự tích / bỏ tích hoàn thành bài học nội dung
  const toggleDoneMutation = useMutation({
    mutationFn: (lessonId: string) => enrollmentService.markLessonAsDone(course!._id, lessonId),
    onSuccess: (_res, lessonId) => {
      const wasCompleted = completedLessonIds.includes(lessonId);
      const targetLesson = allLessons.find((l) => l._id === lessonId);
      const targetSecId = String(targetLesson?.sectionId || '');
      const targetSectionHasQuiz = allLessons.some(
        (l) => l.type === 'quiz' && String(l.sectionId || '') === targetSecId
      );
      const remainingInTargetSection = allLessons.filter(
        (l) =>
          l.type !== 'quiz' &&
          String(l.sectionId || '') === targetSecId &&
          !completedLessonIds.includes(l._id)
      );
      const justUnlockedSectionQuiz =
        !wasCompleted &&
        targetLesson?.type !== 'quiz' &&
        targetSectionHasQuiz &&
        remainingInTargetSection.length === 1 &&
        remainingInTargetSection[0]?._id === lessonId;

      queryClient.invalidateQueries({ queryKey: ['player-progress', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['course-progress'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-quiz'] });

      if (justUnlockedSectionQuiz) {
        toast.success(
          'Bạn đã hoàn thành toàn bộ bài học của chương này! Bài kiểm tra của chương đã được mở khóa.'
        );
      }
    },
    onError: (err: unknown) => {
      toast.error(parseErrorMessage(err) || 'Không thể cập nhật tiến độ bài học.');
    },
  });

  const togglingLessonId = toggleDoneMutation.isPending ? toggleDoneMutation.variables : null;
  const canParticipateInQA = Boolean(isAuthenticated && (isEnrolled || isInspectorMode));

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
    setSearchParams({ lessonId }, { replace: true });
  };

  if (isLoadingCourse || isLoadingSyllabus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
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
          <Button
            onClick={() => navigate('/')}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
          >
            Quay lại trang chủ
          </Button>
        </div>
      </div>
    );
  }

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
                Khóa học <strong>"{course.title}"</strong> hiện đang trong quá trình cập nhật nội
                dung giáo trình. Giảng viên chưa phát hành bài giảng nào trong phòng học.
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
        <main
          className={`flex-1 flex flex-col overflow-y-auto transition-all duration-300 ${
            isSidebarOpen ? 'lg:mr-96' : ''
          }`}
        >
          {/* Course 100% Completed Banner */}
          {isEnrolled && progressPercentage === 100 && (
            <div className="bg-linear-to-r from-emerald-600 to-teal-600 text-white px-6 py-3.5 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-200" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">
                    Chúc mừng! Bạn đã hoàn thành 100% khóa học!
                  </h4>
                  <p className="text-xs text-emerald-100">
                    Bạn đã hoàn tất toàn bộ nội dung giáo trình và các bài kiểm tra của khóa học
                    này.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Video / Document / Quiz Container */}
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
                    Bài học <strong>"{currentLesson.title}"</strong> yêu cầu bạn phải đăng ký khóa
                    học để có thể xem video và làm bài kiểm tra.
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
                const youtubeMatch = videoUrl.match(
                  /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/
                );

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
                      if (course?._id && currentLesson?._id && isEnrolled && !isInspectorMode) {
                        enrollmentService
                          .updateVideoProgress(course._id, currentLesson._id, currentTime, duration)
                          .catch(() => {});
                      }
                    }}
                  />
                );
              })()
            ) : currentLesson.type === 'quiz' ? (
              <QuizPlayerPanel
                key={currentLesson._id}
                lesson={currentLesson}
                progressPercentage={progressPercentage}
                isAuthenticated={isAuthenticated}
                accessToken={accessToken}
                isAuthInitializing={isAuthInitializing}
                isEnrolled={isEnrolled}
                isLoadingProgress={isLoadingProgress}
                isInspectorMode={isInspectorMode}
                isAdminUser={isAdminUser}
                isInstructorOfThisCourse={isInstructorOfThisCourse}
                isQuizUnlocked={isCurrentQuizUnlocked}
                sectionContentLessons={currentSectionContentLessons}
                completedSectionContentLessons={completedCurrentSectionLessons}
                remainingSectionContentLessons={remainingCurrentSectionLessons}
                onSelectLesson={selectLesson}
              />
            ) : (
              <DocumentLessonViewer lesson={currentLesson} />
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
                  Bài kiểm tra chương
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
                onClick={() => prevLesson && selectLesson(prevLesson._id)}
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
                onClick={() => nextLesson && selectLesson(nextLesson._id)}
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
                Hỏi đáp &amp; Thảo luận
                {totalQuestions > 0 && (
                  <span className="bg-blue-100 text-blue-700 text-[11px] font-bold px-2 py-0.5 rounded-full">
                    {totalQuestions}
                  </span>
                )}
              </button>
            </div>

            {activeTab === 'overview' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
                <h3 className="text-base font-bold text-slate-900">Về khóa học này</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{course.description}</p>

                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-6 text-xs text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>Hoàn thành khóa học khi hoàn tất tất cả bài học và bài kiểm tra các chương</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-blue-600" />
                    <span>{allLessons.length} bài học</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'qa' && currentLesson?._id && (
              <LessonDiscussionPanel
                key={currentLesson._id}
                lessonId={currentLesson._id}
                courseId={course._id}
                courseInstructorId={courseInstructorId}
                slug={slug}
                isAuthenticated={isAuthenticated}
                canParticipateInQA={canParticipateInQA}
                currentUserId={user?.id}
                currentUserRole={user?.role}
                targetDiscussionId={queryDiscussionId}
                targetReplyId={queryReplyId}
              />
            )}
          </div>
        </main>

        <LessonSidebar
          isSidebarOpen={isSidebarOpen}
          sections={sections}
          allLessonsCount={allLessons.length}
          activeLessonId={activeLessonId}
          completedLessonIds={completedLessonIds}
          sectionQuizStatusMap={sectionQuizStatusMap}
          isEnrolled={isEnrolled}
          isInspectorMode={isInspectorMode}
          isLoadingProgress={isLoadingProgress}
          togglingLessonId={togglingLessonId}
          onSelectLesson={selectLesson}
          onToggleLessonComplete={handleToggleLessonComplete}
        />
      </div>
    </div>
  );
}
