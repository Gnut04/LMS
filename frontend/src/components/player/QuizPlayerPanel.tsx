import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { quizService, type QuizSubmitResult } from '@/services/quiz.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import {
  CheckCircle2,
  Crown,
  Eye,
  FileText,
  HelpCircle,
  Lock,
  PlayCircle,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';

interface QuizPlayerPanelProps {
  lesson: any;
  progressPercentage: number;
  isAuthenticated: boolean;
  accessToken: string | null;
  isAuthInitializing: boolean;
  isEnrolled: boolean;
  isLoadingProgress: boolean;
  isInspectorMode: boolean;
  isAdminUser: boolean;
  isInstructorOfThisCourse: boolean;
  isQuizUnlocked: boolean;
  sectionContentLessons: any[];
  completedSectionContentLessons: any[];
  remainingSectionContentLessons: any[];
  onSelectLesson: (lessonId: string) => void;
}

export function QuizPlayerPanel({
  lesson,
  progressPercentage,
  isAuthenticated,
  accessToken,
  isAuthInitializing,
  isEnrolled,
  isLoadingProgress,
  isInspectorMode,
  isAdminUser,
  isInstructorOfThisCourse,
  isQuizUnlocked,
  sectionContentLessons,
  completedSectionContentLessons,
  remainingSectionContentLessons,
  onSelectLesson,
}: QuizPlayerPanelProps) {
  const queryClient = useQueryClient();

  // State cục bộ của bài Quiz — được reset tự động khi CoursePlayer gắn key={currentLesson._id}
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<QuizSubmitResult | null>(null);
  const [quizViewMode, setQuizViewMode] = useState<'summary' | 'taking' | 'review' | null>(null);
  const [loadingAttemptId, setLoadingAttemptId] = useState<string | null>(null);

  const { data: quizData, isLoading: isLoadingQuiz } = useQuery({
    queryKey: ['lesson-quiz', lesson._id],
    queryFn: () => quizService.getQuiz(lesson._id),
    enabled:
      !!lesson._id &&
      !isAuthInitializing &&
      (!isAuthenticated || !!accessToken) &&
      isQuizUnlocked &&
      (isInspectorMode || (isEnrolled && !isLoadingProgress)),
  });

  const { data: quizAttemptsData, isLoading: isLoadingAttempts } = useQuery({
    queryKey: ['lesson-quiz-attempts', lesson._id],
    queryFn: () => quizService.getMyAttempts(lesson._id),
    enabled:
      !!lesson._id &&
      isAuthenticated &&
      !!accessToken &&
      !isAuthInitializing &&
      isEnrolled &&
      !isInspectorMode &&
      isQuizUnlocked,
  });

  const effectivePassingScore = quizData?.passingScore ?? 90;
  const hasQuizHistory = (quizAttemptsData?.summary?.totalAttempts || 0) > 0;
  const effectiveQuizMode: 'summary' | 'taking' | 'review' = isInspectorMode
    ? 'taking'
    : quizViewMode || (hasQuizHistory ? 'summary' : 'taking');
  const isReviewingQuiz = !isInspectorMode && effectiveQuizMode === 'review' && Boolean(quizResult);
  const isSummaryQuiz = !isInspectorMode && effectiveQuizMode === 'summary' && hasQuizHistory;

  const handleOpenAttemptReview = async (attemptId?: string | null) => {
    if (!lesson._id || !attemptId || loadingAttemptId) return;
    setLoadingAttemptId(attemptId);
    try {
      const detail = await quizService.getMyAttemptDetail(lesson._id, attemptId);
      setQuizResult(detail);
      setQuizViewMode('review');
    } catch (err: unknown) {
      toast.error(parseErrorMessage(err) || 'Không thể tải chi tiết bài làm.');
    } finally {
      setLoadingAttemptId(null);
    }
  };

  const handleStartRetakeQuiz = () => {
    setQuizResult(null);
    setQuizAnswers({});
    setQuizViewMode('taking');
  };

  const handleBackToQuizSummary = () => {
    setQuizResult(null);
    setQuizViewMode('summary');
  };

  const submitQuizMutation = useMutation({
    mutationFn: () => quizService.submitQuiz(lesson._id, quizAnswers),
    onSuccess: (res) => {
      setQuizResult(res);
      setQuizViewMode('review');
      queryClient.invalidateQueries({ queryKey: ['player-progress'] });
      queryClient.invalidateQueries({ queryKey: ['course-progress'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-quiz-attempts', lesson._id] });
    },
    onError: (err: any) => {
      toast.error(`Lỗi nộp bài: ${parseErrorMessage(err) || 'Không thể nộp bài kiểm tra'}`);
    },
  });

  return (
    <div className="p-6 sm:p-8 max-w-4xl w-full text-slate-100 overflow-y-auto max-h-[70vh] space-y-6">
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-wider mb-1">
              <HelpCircle className="w-4 h-4" />{' '}
              {lesson.sectionTitle ? `Bài kiểm tra — ${lesson.sectionTitle}` : 'Bài kiểm tra chương'}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">{lesson.title}</h2>
          </div>

          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0">
            Yêu cầu đạt: <strong>≥ {effectivePassingScore}% điểm</strong> để hoàn thành bài kiểm tra
          </div>
        </div>

        {isEnrolled && !isInspectorMode && isLoadingProgress ? (
          <div className="text-center py-12 space-y-2">
            <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-400">
              Đang kiểm tra tiến độ hoàn thành các bài học...
            </p>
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
                  Bạn cần tự tích đánh dấu hoàn thành{' '}
                  <strong>tất cả các bài học nội dung trong chương này</strong> trước khi mở và làm
                  bài kiểm tra của chương.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-medium">Tiến độ bài học trong chương này</span>
                <span className="font-bold text-amber-300">
                  {completedSectionContentLessons.length}/{sectionContentLessons.length} bài đã học
                  xong
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 rounded-full transition-all duration-300"
                  style={{
                    width: `${
                      sectionContentLessons.length > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (completedSectionContentLessons.length /
                                sectionContentLessons.length) *
                                100
                            )
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            {remainingSectionContentLessons.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-300">
                  Các bài học chưa đánh dấu hoàn thành trong chương (
                  {remainingSectionContentLessons.length} bài):
                </p>
                <ul className="space-y-1.5">
                  {remainingSectionContentLessons.slice(0, 5).map((item: any) => (
                    <li key={item._id}>
                      <button
                        type="button"
                        onClick={() => onSelectLesson(item._id)}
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
                {remainingSectionContentLessons.length > 5 && (
                  <p className="text-[11px] text-slate-400 pl-1">
                    +{remainingSectionContentLessons.length - 5} bài học khác trong chương này
                  </p>
                )}
              </div>
            )}

            {remainingSectionContentLessons[0] && (
              <div className="pt-1">
                <Button
                  onClick={() => onSelectLesson(remainingSectionContentLessons[0]._id)}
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
            {/* Banner Chế độ Quản trị viên kiểm duyệt / Giảng viên xem trước */}
            {isAdminUser ? (
              <div className="p-4 rounded-2xl bg-linear-to-r from-amber-950/90 to-amber-900/80 border border-amber-500/50 text-amber-200 flex items-center gap-3 text-xs shadow-md">
                <Crown className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="font-bold text-white flex items-center gap-2">
                    Chế độ Giám sát &amp; Kiểm duyệt Đề thi (Quản trị viên)
                  </p>
                  <p className="opacity-90 mt-0.5">
                    Bạn đang kiểm duyệt nội dung đề thi của khóa học này. Toàn bộ đáp án chính xác
                    và lời giải thích đã được hiển thị để phục vụ thẩm định chất lượng.
                  </p>
                </div>
              </div>
            ) : isInstructorOfThisCourse ? (
              <div className="p-4 rounded-2xl bg-blue-950/90 border border-blue-500/40 text-blue-200 flex items-center gap-3 text-xs shadow-md">
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0" />
                <div>
                  <p className="font-bold text-white">
                    Chế độ Xem trước Đề thi (Dành cho Giảng viên)
                  </p>
                  <p className="opacity-90 mt-0.5">
                    Bạn là Giảng viên phụ trách khóa học này. Hệ thống chỉ cho phép xem trước cấu
                    trúc đề và không áp dụng làm bài thi tính điểm cho tài khoản Giảng viên.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Lịch sử làm bài của chính học viên */}
            {!isInspectorMode &&
              quizAttemptsData &&
              quizAttemptsData.summary.totalAttempts > 0 && (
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

            {/* Trạng thái đang tải lịch sử làm bài */}
            {!isInspectorMode && isLoadingAttempts && !quizViewMode ? (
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
                        Điểm cao nhất: <strong>{quizAttemptsData.summary.bestScore}%</strong> ·
                        Tổng số lần làm: <strong>{quizAttemptsData.summary.totalAttempts}</strong>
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
                      !(
                        quizAttemptsData.latestPassedAttemptId ||
                        quizAttemptsData.latestAttemptId
                      )
                    }
                    onClick={() =>
                      handleOpenAttemptReview(
                        quizAttemptsData.summary.hasPassed
                          ? quizAttemptsData.latestPassedAttemptId ||
                              quizAttemptsData.latestAttemptId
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
                            quizResult.passed
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-amber-500 text-slate-950'
                          }`}
                        >
                          {quizResult.passed ? (
                            <CheckCircle2 className="w-7 h-7" />
                          ) : (
                            <RotateCcw className="w-6 h-6" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-base text-white">
                              {quizResult.passed
                                ? quizResult.courseCompleted || progressPercentage === 100
                                  ? 'CHÚC MỪNG: BẠN ĐÃ HOÀN THÀNH TOÀN BỘ KHÓA HỌC!'
                                  : 'CHÚC MỪNG: BẠN ĐÃ VƯỢT QUA BÀI KIỂM TRA CHƯƠNG!'
                                : quizResult.canRevealAnswers
                                ? 'KẾT QUẢ LƯỢT ÔN TẬP: CHƯA ĐẠT YÊU CẦU'
                                : 'KẾT QUẢ BÀI KIỂM TRA: CHƯA ĐẠT YÊU CẦU'}
                            </h3>
                            {quizResult.attemptNumber && (
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-900/80 border border-slate-700 text-slate-200">
                                Lần #{quizResult.attemptNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-xs opacity-90 mt-0.5">
                            Bạn trả lời đúng{' '}
                            <strong>
                              {quizResult.correctCount}/{quizResult.totalQuestions}
                            </strong>{' '}
                            câu ({quizResult.scorePercentage}% điểm).
                            {quizResult.passed
                              ? quizResult.courseCompleted || progressPercentage === 100
                                ? ' Khóa học của bạn đã được ghi nhận hoàn thành 100%!'
                                : ` Bạn đã hoàn thành bài kiểm tra${lesson.sectionTitle ? ` của "${lesson.sectionTitle}"` : ''} và có thể tiếp tục sang chương tiếp theo!`
                              : quizResult.canRevealAnswers
                              ? ' Trạng thái hoàn thành bài kiểm tra từ lượt đạt trước vẫn được giữ nguyên; bạn vẫn có thể đối chiếu đáp án đúng và lời giải bên dưới.'
                              : ` Bạn cần tối thiểu ${effectivePassingScore}% điểm số để vượt qua bài kiểm tra này.`}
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
                          Để đảm bảo tính khách quan của bài đánh giá, đáp án đúng và lời giải chi
                          tiết sẽ được mở khóa sau khi bạn đạt ≥{' '}
                          <strong>{effectivePassingScore}%</strong> điểm.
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
                            const isUserCorrectChoice = Boolean(
                              isReviewingQuiz && isSelected && q.isCorrect
                            );
                            const isRevealedCorrectAnswer = Boolean(
                              isReviewingQuiz &&
                                canReveal &&
                                typeof q.correctOption === 'number' &&
                                q.correctOption === optIdx
                            );
                            const isWrongSelected = Boolean(
                              isReviewingQuiz && isSelected && !q.isCorrect
                            );
                            const isInspectorCorrect = Boolean(
                              isInspectorMode && !isReviewingQuiz && q.correctOption === optIdx
                            );

                            let optClass =
                              'bg-slate-900 border-slate-800 hover:bg-slate-850 text-slate-300';
                            if (isReviewingQuiz) {
                              if (isUserCorrectChoice || isRevealedCorrectAnswer) {
                                optClass =
                                  'bg-emerald-950/70 border-emerald-500 text-emerald-200 font-semibold';
                              } else if (isWrongSelected) {
                                optClass = 'bg-rose-950/70 border-rose-500 text-rose-200';
                              }
                            } else if (isInspectorCorrect) {
                              optClass =
                                'bg-emerald-950/60 border-emerald-500/80 text-emerald-200 font-semibold ring-1 ring-emerald-500/40';
                            } else if (isSelected) {
                              optClass =
                                'bg-blue-950/80 border-blue-500 text-blue-200 font-semibold ring-1 ring-blue-500';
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

                {/* Nút nộp bài */}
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
  );
}
