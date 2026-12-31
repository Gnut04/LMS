/**
 * frontend/src/pages/instructor/InstructorQA.tsx
 *
 * Trung tâm Hỏi đáp (Q&A Inbox) cho Giảng viên:
 * - Lọc theo khóa học & trạng thái (Chưa trả lời / Đã trả lời / Tất cả)
 * - Ghim / bỏ ghim câu hỏi gốc
 * - Trả lời trực tiếp ngay trong inbox (hiển thị huy hiệu Giảng viên)
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Header } from '@/components/Header';
import { InstructorSubNav } from '@/components/InstructorSubNav';
import { discussionService, type InstructorInboxItem } from '@/services/discussion.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import {
  MessageSquare,
  Pin,
  Send,
  CheckCircle2,
  Clock,
  BookOpen,
  ExternalLink,
} from 'lucide-react';

export function InstructorQA() {
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unanswered' | 'answered'>('unanswered');
  const [page, setPage] = useState(1);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const { data: inboxRes, isLoading } = useQuery({
    queryKey: ['instructor-qa-inbox', selectedCourseId, statusFilter, page],
    queryFn: () =>
      discussionService.getInstructorInbox({
        courseId: selectedCourseId,
        status: statusFilter,
        page,
        limit: 15,
      }),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const inbox = inboxRes?.data;
  const items: InstructorInboxItem[] = inbox?.items || [];
  const courses = inbox?.courses || [];
  const summary = inbox?.summary || { totalAll: 0, unansweredCount: 0, answeredCount: 0 };
  const pagination = inbox?.pagination || { total: 0, page: 1, limit: 15, totalPages: 0 };

  const pinMutation = useMutation({
    mutationFn: (discussionId: string) => discussionService.togglePinDiscussion(discussionId),
    onSuccess: (res) => {
      toast.success(res.data.isPinned ? 'Đã ghim câu hỏi lên đầu bài học' : 'Đã bỏ ghim câu hỏi');
      queryClient.invalidateQueries({ queryKey: ['instructor-qa-inbox'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể thay đổi trạng thái ghim');
    },
  });

  const replyMutation = useMutation({
    mutationFn: ({
      lessonId,
      courseId,
      parentId,
      content,
    }: {
      lessonId: string;
      courseId: string;
      parentId: string;
      content: string;
    }) => discussionService.createDiscussion(lessonId, { courseId, parentId, content }),
    onSuccess: (_res, variables) => {
      toast.success('Đã gửi câu trả lời cho học viên');
      setReplyDrafts((prev) => ({ ...prev, [variables.parentId]: '' }));
      if (statusFilter === 'unanswered' && items.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
      queryClient.invalidateQueries({ queryKey: ['instructor-qa-inbox'] });
      queryClient.invalidateQueries({ queryKey: ['lesson-discussions'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể gửi câu trả lời');
    },
  });

  const getDisplayName = (u: any) => {
    const full = `${u?.profile?.firstName || ''} ${u?.profile?.lastName || ''}`.trim();
    return full || u?.email || 'Người dùng';
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />
      <InstructorSubNav />

      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-6 h-6 text-blue-600" />
              Trung tâm Hỏi đáp (Q&amp;A Inbox)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Theo dõi và giải đáp thắc mắc của học viên trên tất cả khóa học của bạn.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setPage(1);
              }}
              className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 shadow-2xs"
            >
              <option value="all">Tất cả khóa học ({courses.length})</option>
              {courses.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'unanswered', label: `Chưa trả lời (${summary.unansweredCount})` },
            { id: 'answered', label: `Đã trả lời (${summary.answeredCount})` },
            { id: 'all', label: `Tất cả (${summary.totalAll})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id as any);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${statusFilter === tab.id
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 mt-3">Đang tải danh sách câu hỏi...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
            <MessageSquare className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="font-bold text-slate-800 text-sm">Không có câu hỏi nào</h3>
            <p className="text-xs text-slate-500">
              {statusFilter === 'unanswered'
                ? 'Tuyệt vời! Bạn đã giải đáp tất cả câu hỏi từ học viên.'
                : 'Chưa có câu hỏi thảo luận nào phù hợp bộ lọc hiện tại.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const courseObj = typeof item.courseId === 'object' ? item.courseId : null;
              const lessonObj = typeof item.lessonId === 'object' ? item.lessonId : null;
              const courseIdStr = courseObj?._id || String(item.courseId);
              const lessonIdStr = lessonObj?._id || String(item.lessonId);
              const draftText = replyDrafts[item._id] || '';

              return (
                <div
                  key={item._id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4"
                >
                  {/* Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900">{getDisplayName(item.userId)}</span>
                        <span className="text-slate-400">•</span>
                        <span className="text-slate-500">
                          {new Date(item.createdAt).toLocaleString('vi-VN')}
                        </span>
                        {item.isPinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Pin className="w-3 h-3" /> Đã ghim
                          </span>
                        )}
                        {item.isAnswered ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Đã trả lời
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <Clock className="w-3 h-3" /> Chờ trả lời
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                        <span className="font-semibold text-slate-700">{courseObj?.title || 'Khóa học'}</span>
                        {lessonObj?.title && (
                          <>
                            <span>/</span>
                            <span>{lessonObj.title}</span>
                          </>
                        )}
                        {courseObj?.slug && (
                          <Link
                            to={`/courses/${courseObj.slug}/learn`}
                            className="inline-flex items-center gap-0.5 text-blue-600 hover:underline font-medium"
                          >
                            Mở bài học <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => pinMutation.mutate(item._id)}
                      disabled={pinMutation.isPending}
                      className={`rounded-xl text-xs h-8 shrink-0 ${item.isPinned
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                      <Pin className="w-3.5 h-3.5 mr-1" />
                      {item.isPinned ? 'Bỏ ghim' : 'Ghim'}
                    </Button>
                  </div>

                  {/* Question Body */}
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 text-sm text-slate-800 whitespace-pre-wrap">
                    {item.content}
                  </div>

                  {/* Existing Replies */}
                  {item.replies && item.replies.length > 0 && (
                    <div className="pl-4 border-l-2 border-slate-200 space-y-2.5">
                      {item.replies.map((reply) => {
                        const isStaff =
                          reply.userId?.role === 'instructor' ||
                          reply.userId?.role === 'admin' ||
                          reply.userId?.role === 'super_admin';
                        return (
                          <div
                            key={reply._id}
                            className={`rounded-xl p-3 text-xs space-y-1 ${isStaff
                              ? 'bg-blue-50/70 border border-blue-200/70'
                              : 'bg-slate-50 border border-slate-200/70'
                              }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">{getDisplayName(reply.userId)}</span>
                              {isStaff && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                                  Giảng viên
                                </span>
                              )}
                              <span className="text-slate-400">
                                {new Date(reply.createdAt).toLocaleString('vi-VN')}
                              </span>
                            </div>
                            <p className="text-slate-700 whitespace-pre-wrap">{reply.content}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Inline Reply Form */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Nhập câu trả lời của Giảng viên..."
                      value={draftText}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && draftText.trim()) {
                          replyMutation.mutate({
                            lessonId: lessonIdStr,
                            courseId: courseIdStr,
                            parentId: item._id,
                            content: draftText.trim(),
                          });
                        }
                      }}
                      className="flex-1 bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs sm:text-sm focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={!draftText.trim() || replyMutation.isPending}
                      onClick={() =>
                        replyMutation.mutate({
                          lessonId: lessonIdStr,
                          courseId: courseIdStr,
                          parentId: item._id,
                          content: draftText.trim(),
                        })
                      }
                      className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs h-9 px-4 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5 mr-1.5" /> Trả lời
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl text-xs"
            >
              Trang trước
            </Button>
            <span className="text-xs text-slate-600 font-medium px-2">
              Trang {pagination.page} / {pagination.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="rounded-xl text-xs"
            >
              Trang sau
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
