import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { discussionService, type DiscussionItem } from '@/services/discussion.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { GraduationCap, MessageSquare, Reply, Send, ShieldCheck, Trash2 } from 'lucide-react';

interface LessonDiscussionPanelProps {
  lessonId: string;
  courseId: string;
  courseInstructorId?: string;
  slug?: string;
  isAuthenticated: boolean;
  canParticipateInQA: boolean;
  currentUserId?: string;
  currentUserRole?: string;
  targetDiscussionId?: string | null;
  targetReplyId?: string | null;
}

export function LessonDiscussionPanel({
  lessonId,
  courseId,
  courseInstructorId,
  slug,
  isAuthenticated,
  canParticipateInQA,
  currentUserId,
  currentUserRole,
  targetDiscussionId,
  targetReplyId,
}: LessonDiscussionPanelProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [newQuestionContent, setNewQuestionContent] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');
  const [deletingDiscussion, setDeletingDiscussion] = useState<{
    id: string;
    kind: 'question' | 'reply';
  } | null>(null);

  const {
    data: discussionsData,
    isLoading: isLoadingDiscussions,
    refetch: refetchDiscussions,
  } = useQuery({
    queryKey: ['lesson-discussions', lessonId],
    queryFn: () => discussionService.getLessonDiscussions(lessonId),
    enabled: !!lessonId,
  });

  const highlightTargetId = targetReplyId || targetDiscussionId || null;
  const { highlightedId } = useHighlightTarget(
    highlightTargetId,
    !isLoadingDiscussions && Boolean(discussionsData),
    {
      notFoundMessage: 'Nội dung thảo luận này có thể đã bị xóa hoặc không còn tồn tại.',
    }
  );

  const rawDiscussions = (discussionsData as any)?.data;
  const discussions: DiscussionItem[] = Array.isArray(rawDiscussions)
    ? rawDiscussions
    : rawDiscussions?.discussions || rawDiscussions?.questions || [];

  const createQuestionMutation = useMutation({
    mutationFn: () =>
      discussionService.createDiscussion(lessonId, {
        courseId,
        content: newQuestionContent.trim(),
      }),
    onSuccess: () => {
      setNewQuestionContent('');
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions', lessonId] });
      refetchDiscussions();
      toast.success('Đã gửi câu hỏi thảo luận thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi khi gửi câu hỏi: ${parseErrorMessage(err) || 'Thao tác thất bại'}`);
    },
  });

  const createReplyMutation = useMutation({
    mutationFn: (questionId: string) =>
      discussionService.createDiscussion(lessonId, {
        courseId,
        content: replyContent.trim(),
        parentId: questionId,
      }),
    onSuccess: () => {
      setReplyContent('');
      setReplyingToId(null);
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions', lessonId] });
      refetchDiscussions();
      toast.success('Đã gửi câu trả lời thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi khi gửi câu trả lời: ${parseErrorMessage(err) || 'Thao tác thất bại'}`);
    },
  });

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

  const isInstructorOfCourse = Boolean(currentUserId && courseInstructorId === currentUserId);
  const isAdmin = currentUserRole === 'admin' || currentUserRole === 'super_admin';

  return (
    <>
      <div className="space-y-6">
        {/* Form đặt câu hỏi mới */}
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
                  ? navigate(
                      `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`
                    )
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
            <p className="text-xs sm:text-sm font-semibold text-slate-700">
              Chưa có câu hỏi nào cho bài học này.
            </p>
            <p className="text-xs text-slate-500">
              Hãy là người đầu tiên đặt câu hỏi thảo luận cùng giảng viên và bạn học!
            </p>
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
              const isQuestionAuthor = question.userId?._id === currentUserId;
              const canDeleteQuestion = isQuestionAuthor || isInstructorOfCourse || isAdmin;
              const questionAvatar =
                (question.userId?.profile as any)?.avatar || question.userId?.avatar;

              return (
                <div
                  key={question._id}
                  data-highlight-id={question._id}
                  className={`bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3 transition-all ${
                    highlightedId === question._id ? 'notification-highlight-target' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Link
                        to={question.userId?._id ? `/user/${question.userId._id}` : '#'}
                        className="w-9 h-9 rounded-full bg-blue-100 border border-blue-200 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden hover:opacity-85 transition-opacity"
                        title="Xem hồ sơ người dùng"
                      >
                        {questionAvatar ? (
                          <img
                            src={questionAvatar}
                            alt={authorName}
                            className="w-full h-full object-cover"
                          />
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
                        const isReplyAuthor = reply.userId?._id === currentUserId;
                        const canDeleteReply = isReplyAuthor || isInstructorOfCourse || isAdmin;
                        const replyAvatar =
                          (reply.userId?.profile as any)?.avatar || reply.userId?.avatar;

                        return (
                          <div
                            key={reply._id}
                            data-highlight-id={reply._id}
                            className={`bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2 relative transition-all ${
                              highlightedId === reply._id ? 'notification-highlight-target' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                <Link
                                  to={reply.userId?._id ? `/user/${reply.userId._id}` : '#'}
                                  className="w-7 h-7 rounded-full bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center font-bold text-[11px] shrink-0 overflow-hidden hover:opacity-85 transition-opacity"
                                  title="Xem hồ sơ người dùng"
                                >
                                  {replyAvatar ? (
                                    <img
                                      src={replyAvatar}
                                      alt={replyAuthorName}
                                      className="w-full h-full object-cover"
                                    />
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
                                        <GraduationCap className="w-2.5 h-2.5 text-blue-600" />{' '}
                                        Giảng viên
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
    </>
  );
}
