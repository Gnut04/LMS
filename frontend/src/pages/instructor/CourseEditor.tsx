/**
 * frontend/src/pages/instructor/CourseEditor.tsx
 *
 * Trình tạo & chỉnh sửa khóa học chuẩn Studio cho Giảng viên.
 * Hỗ trợ chế độ Draft Staging: Mọi thay đổi về thông tin, chương mục, bài học, quiz
 * chỉ được lưu vào DB khi nhấn "Lưu thay đổi". Nhấn "Hủy" sẽ hủy bỏ toàn bộ thay đổi.
 */

import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { parseErrorMessage } from '@/services/api';
import { instructorService } from '@/services/instructor.service';
import { courseService, type Category } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { quizService } from '@/services/quiz.service';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { AlertCircle, Info, Layers } from 'lucide-react';
import type {
  DraftLesson,
  DraftSection,
  EditorConfirmState,
} from '@/components/instructor/editor/editor.types';
import { EditorHeaderBar } from '@/components/instructor/editor/EditorHeaderBar';
import { EditorConfirmModal } from '@/components/instructor/editor/EditorConfirmModal';
import { CourseBasicInfoForm } from '@/components/instructor/editor/CourseBasicInfoForm';
import { CurriculumBuilder } from '@/components/instructor/editor/CurriculumBuilder';

interface CourseEditorWorkspaceProps {
  isNew: boolean;
  realCourseId?: string;
  initialCourse: any;
  initialSections: DraftSection[];
  initialTab: 'info' | 'curriculum';
  categories: Category[];
  onRefetchCourse: () => Promise<unknown>;
}

function CourseEditorWorkspace({
  isNew,
  realCourseId,
  initialCourse,
  initialSections,
  initialTab,
  categories,
  onRefetchCourse,
}: CourseEditorWorkspaceProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'info' | 'curriculum'>(isNew ? 'info' : initialTab);

  // Form State: Thông tin cơ bản (khởi tạo trực tiếp từ initialCourse, không dùng setState trong useEffect)
  const [title, setTitle] = useState(initialCourse?.title || '');
  const [slug, setSlug] = useState(initialCourse?.slug || '');
  const [shortDescription, setShortDescription] = useState(initialCourse?.shortDescription || '');
  const [description, setDescription] = useState(initialCourse?.description || '');
  const [categoryId, setCategoryId] = useState(
    initialCourse?.categoryId?._id || initialCourse?.categoryId || ''
  );
  const [level, setLevel] = useState(initialCourse?.level || 'all_levels');
  const [price, setPrice] = useState<number | string>(initialCourse?.price || 0);
  const [isFree, setIsFree] = useState(
    isNew ? true : initialCourse?.price === 0 || initialCourse?.isFree === true
  );
  const [thumbnail, setThumbnail] = useState(
    initialCourse?.thumbnail || initialCourse?.thumbnailUrl || ''
  );

  // Upload lock flags
  const [isThumbnailUploading, setIsThumbnailUploading] = useState(false);
  const [isLessonUploading, setIsLessonUploading] = useState(false);
  const isAnyFileUploading = isThumbnailUploading || isLessonUploading;

  // Staged Curriculum State
  const [curriculumDraft, setCurriculumDraft] = useState<DraftSection[]>(() =>
    JSON.parse(JSON.stringify(initialSections))
  );
  const [deletedSectionIds, setDeletedSectionIds] = useState<string[]>([]);
  const [deletedLessonIds, setDeletedLessonIds] = useState<string[]>([]);
  const [hasCurriculumChanges, setHasCurriculumChanges] = useState(false);
  const [hasOrderChanges, setHasOrderChanges] = useState(false);
  const [editorConfirm, setEditorConfirm] = useState<EditorConfirmState | null>(null);

  const isPublished = initialCourse?.status === 'published';

  const handleLessonUploadingChange = useCallback((uploading: boolean) => {
    setIsLessonUploading(uploading);
  }, []);

  // ── Thao tác Draft trên Section & Lesson ─────────────────────────────────
  const handleAddSection = (secTitle: string) => {
    const newSec: DraftSection = {
      _id: `temp-sec-${Date.now()}`,
      title: secTitle,
      lessons: [],
      isNew: true,
    };
    setCurriculumDraft((prev) => [...prev, newSec]);
    setHasCurriculumChanges(true);
  };

  const handleUpdateSectionTitle = (sectionId: string, secTitle: string) => {
    setCurriculumDraft((prev) =>
      prev.map((s) =>
        s._id === sectionId ? { ...s, title: secTitle, isModified: !s.isNew } : s
      )
    );
    setHasCurriculumChanges(true);
  };

  const handleDeleteSection = (sectionId: string) => {
    const targetSection = curriculumDraft.find((s) => s._id === sectionId);
    if (!targetSection) return;

    setEditorConfirm({
      title: 'Xóa chương học',
      description: `Bạn có chắc chắn muốn xóa chương "${targetSection.title}" cùng toàn bộ bài học bên trong? Thay đổi sẽ được áp dụng khi nhấn "Lưu thay đổi".`,
      confirmLabel: 'Xóa chương',
      variant: 'danger',
      onConfirm: () => {
        if (!targetSection.isNew) {
          setDeletedSectionIds((prev) => [...prev, sectionId]);
        }
        setCurriculumDraft((prev) => prev.filter((s) => s._id !== sectionId));
        setHasCurriculumChanges(true);
        setEditorConfirm(null);
      },
    });
  };

  const handleMoveSection = (secIdx: number, direction: -1 | 1) => {
    const targetIdx = secIdx + direction;
    if (targetIdx < 0 || targetIdx >= curriculumDraft.length) return;
    setCurriculumDraft((prev) => {
      const next = [...prev];
      const [moved] = next.splice(secIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setHasCurriculumChanges(true);
    setHasOrderChanges(true);
  };

  const handleMoveLesson = (sectionId: string, lesIdx: number, direction: -1 | 1) => {
    setCurriculumDraft((prev) =>
      prev.map((sec) => {
        if (sec._id !== sectionId) return sec;
        const lessons = [...(sec.lessons || [])];
        const targetIdx = lesIdx + direction;
        if (targetIdx < 0 || targetIdx >= lessons.length) return sec;
        const [moved] = lessons.splice(lesIdx, 1);
        lessons.splice(targetIdx, 0, moved);
        return { ...sec, lessons };
      })
    );
    setHasCurriculumChanges(true);
    setHasOrderChanges(true);
  };

  const handleSaveLesson = (
    sectionId: string,
    lessonData: DraftLesson,
    editingLessonId: string | null
  ) => {
    setCurriculumDraft((prev) =>
      prev.map((sec) => {
        if (sec._id !== sectionId) return sec;
        if (editingLessonId) {
          return {
            ...sec,
            lessons: sec.lessons.map((l) =>
              l._id === editingLessonId ? { ...lessonData, isNew: l.isNew } : l
            ),
          };
        }
        return {
          ...sec,
          lessons: [...(sec.lessons || []), lessonData],
        };
      })
    );
    setHasCurriculumChanges(true);
  };

  const handleDeleteLesson = (sectionId: string, lessonId: string, targetTitle: string) => {
    setEditorConfirm({
      title: 'Xóa bài học',
      description: `Bạn có chắc chắn muốn xóa bài học "${targetTitle}"? Thay đổi sẽ được áp dụng khi nhấn "Lưu thay đổi".`,
      confirmLabel: 'Xóa bài học',
      variant: 'danger',
      onConfirm: () => {
        const targetSection = curriculumDraft.find((s) => s._id === sectionId);
        const targetLesson = targetSection?.lessons?.find((l) => l._id === lessonId);

        if (targetLesson && !targetLesson.isNew) {
          setDeletedLessonIds((prev) => [...prev, lessonId]);
        }

        setCurriculumDraft((prev) =>
          prev.map((sec) =>
            sec._id === sectionId
              ? { ...sec, lessons: sec.lessons.filter((l) => l._id !== lessonId) }
              : sec
          )
        );
        setHasCurriculumChanges(true);
        setEditorConfirm(null);
      },
    });
  };

  // ── Kiểm tra thay đổi chưa lưu ──────────────────────────────────────────
  const hasUnsavedFormChanges = Boolean(
    initialCourse &&
      (title.trim() !== (initialCourse.title || '').trim() ||
        slug.trim() !== (initialCourse.slug || '').trim() ||
        description.trim() !== (initialCourse.description || '').trim() ||
        (shortDescription || '').trim() !== (initialCourse.shortDescription || '').trim() ||
        categoryId !== (initialCourse.categoryId?._id || initialCourse.categoryId || '') ||
        level !== (initialCourse.level || 'all_levels') ||
        Number(price) !== Number(initialCourse.price || 0) ||
        Boolean(isFree) !== Boolean(initialCourse.isFree ?? initialCourse.price === 0) ||
        (thumbnail || '').trim() !==
          (initialCourse.thumbnail || initialCourse.thumbnailUrl || '').trim())
  );

  const hasAnyPendingChanges = hasUnsavedFormChanges || hasCurriculumChanges || isNew;

  const handleCancel = () => {
    if (hasAnyPendingChanges) {
      setEditorConfirm({
        title: 'Hủy các thay đổi chưa lưu',
        description:
          'Bạn đang có các thay đổi chưa lưu. Nếu thoát ngay bây giờ, toàn bộ nội dung chưa bấm "Lưu thay đổi" sẽ bị hủy bỏ.',
        confirmLabel: 'Hủy và thoát',
        variant: 'warning',
        onConfirm: () => {
          setEditorConfirm(null);
          navigate('/instructor/courses');
        },
      });
      return;
    }
    navigate('/instructor/courses');
  };

  // ── Mutations ───────────────────────────────────────────────────────────
  const saveAllMutation = useMutation({
    mutationFn: async () => {
      const coursePayload = {
        title,
        slug: slug.trim() || undefined,
        categoryId: categoryId || (categories[0]?._id ?? ''),
        level,
        price: isFree ? 0 : Number(price),
        isFree,
        thumbnail: thumbnail.trim() || undefined,
        shortDescription: shortDescription.trim() || undefined,
        description: description.trim() || undefined,
      };

      let targetCourseId = realCourseId;
      if (isNew) {
        const createRes: any = await instructorService.createCourse(coursePayload);
        targetCourseId = createRes?.data?._id || createRes?._id;
      } else {
        await instructorService.updateCourse(targetCourseId!, coursePayload);
      }

      if (!targetCourseId) throw new Error('Không xác định được ID khóa học');

      for (const lesId of deletedLessonIds) {
        await instructorService.deleteLesson(lesId);
      }

      for (const secId of deletedSectionIds) {
        await instructorService.deleteSection(targetCourseId, secId);
      }

      const finalSectionOrder: Array<{ id: string; order: number }> = [];
      const finalLessonOrder: Array<{ id: string; sectionId: string; order: number }> = [];

      for (let secIdx = 0; secIdx < curriculumDraft.length; secIdx++) {
        const sec = curriculumDraft[secIdx];
        let currentSectionId = sec._id;

        if (sec.isNew) {
          const createSecRes: any = await instructorService.createSection(targetCourseId, {
            title: sec.title,
            order: secIdx + 1,
          });
          currentSectionId = createSecRes?.data?._id || createSecRes?._id;
        } else if (sec.isModified) {
          await instructorService.updateSection(targetCourseId, sec._id, {
            title: sec.title,
            order: secIdx + 1,
          });
        }

        if (currentSectionId && !String(currentSectionId).startsWith('temp-')) {
          finalSectionOrder.push({ id: String(currentSectionId), order: secIdx + 1 });
        }

        if (sec.lessons && sec.lessons.length > 0 && currentSectionId) {
          for (let lesIdx = 0; lesIdx < sec.lessons.length; lesIdx++) {
            const les = sec.lessons[lesIdx];
            const lessonPayload: any = {
              title: les.title,
              type: les.type,
              isPreview: les.type === 'quiz' ? false : les.isPreview || false,
              order: lesIdx + 1,
              content: les.content,
            };

            let savedLessonId = les._id;
            if (les.isNew) {
              const createLesRes: any = await instructorService.createLesson(
                targetCourseId,
                currentSectionId,
                lessonPayload
              );
              savedLessonId = createLesRes?.data?._id || createLesRes?._id;
            } else if (les.isModified) {
              await instructorService.updateLesson(les._id, lessonPayload);
            }

            if (savedLessonId && !String(savedLessonId).startsWith('temp-')) {
              finalLessonOrder.push({
                id: String(savedLessonId),
                sectionId: String(currentSectionId),
                order: lesIdx + 1,
              });
            }

            if (
              les.type === 'quiz' &&
              savedLessonId &&
              les.quizQuestions &&
              les.quizQuestions.length > 0
            ) {
              await quizService.saveQuiz(savedLessonId, {
                title: les.title,
                passingScore: les.quizPassingScore ?? 90,
                questions: les.quizQuestions,
              });
            }
          }
        }
      }

      if (hasOrderChanges && (finalSectionOrder.length > 0 || finalLessonOrder.length > 0)) {
        await instructorService.reorderCurriculum(targetCourseId, {
          sections: finalSectionOrder,
          lessons: finalLessonOrder,
        });
      }

      return targetCourseId;
    },
    onSuccess: async (savedCourseId) => {
      setHasCurriculumChanges(false);
      setHasOrderChanges(false);
      setDeletedSectionIds([]);
      setDeletedLessonIds([]);

      if (!isNew && savedCourseId) {
        try {
          const freshSyllabusRes: any = await sectionService.getSectionsByCourse(savedCourseId);
          const rawFresh = freshSyllabusRes?.data ?? freshSyllabusRes;
          const freshSections = Array.isArray(rawFresh) ? rawFresh : rawFresh?.sections || [];
          setCurriculumDraft(JSON.parse(JSON.stringify(freshSections)));
        } catch {
          // Fallback: invalidateQueries bên dưới sẽ đồng bộ lại cache
        }
      }

      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['course-syllabus-edit'] });
      queryClient.invalidateQueries({ queryKey: ['course'] });
      queryClient.invalidateQueries({ queryKey: ['course-syllabus'] });
      queryClient.invalidateQueries({ queryKey: ['player-course'] });
      queryClient.invalidateQueries({ queryKey: ['player-syllabus'] });
      queryClient.invalidateQueries({ queryKey: ['explore-courses'] });
      queryClient.invalidateQueries({ queryKey: ['publishedCourses'] });

      toast.success('Đã lưu toàn bộ thay đổi khóa học thành công!');

      if (isNew && savedCourseId) {
        navigate(`/instructor/courses/${savedCourseId}/edit`);
      } else {
        await onRefetchCourse();
      }
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể lưu thay đổi khóa học');
    },
  });

  const submitForReviewMutation = useMutation({
    mutationFn: () => instructorService.submitForReview(realCourseId!),
    onSuccess: async (res) => {
      toast.success(res.message || 'Đã gửi yêu cầu phê duyệt khóa học thành công!');
      await onRefetchCourse();
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể gửi yêu cầu phê duyệt');
    },
  });

  const publishMutation = useMutation({
    mutationFn: () => instructorService.publishCourse(realCourseId!),
    onSuccess: async (res: any) => {
      toast.success(res?.message || 'Đã hạ khóa học về trạng thái Bản nháp');
      await onRefetchCourse();
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể hạ nháp khóa học');
    },
  });

  const handleSubmitForReviewClick = () => {
    if (isNew) {
      toast.warning('Vui lòng nhấn "Lưu thay đổi" trước khi gửi phê duyệt!');
      return;
    }
    if (hasAnyPendingChanges) {
      toast.warning(
        'Bạn có các thay đổi chưa được lưu! Vui lòng nhấn "Lưu thay đổi" trước khi gửi yêu cầu phê duyệt.'
      );
      return;
    }
    const totalLessons = curriculumDraft.reduce((acc, s) => acc + (s.lessons?.length || 0), 0);
    if (curriculumDraft.length === 0 || totalLessons === 0) {
      toast.warning('Khóa học phải có ít nhất 1 chương và 1 bài học trước khi gửi phê duyệt!');
      return;
    }
    setEditorConfirm({
      title: 'Gửi khóa học chờ phê duyệt',
      description:
        'Bạn có chắc chắn muốn gửi khóa học này để Ban Quản trị kiểm duyệt và xuất bản công khai không?',
      confirmLabel: 'Gửi phê duyệt',
      variant: 'primary',
      onConfirm: () => {
        setEditorConfirm(null);
        submitForReviewMutation.mutate();
      },
    });
  };

  const handleSaveAllClick = () => {
    if (isAnyFileUploading) {
      toast.warning('Vui lòng chờ quá trình tải tệp lên hoàn tất trước khi lưu thay đổi.');
      return;
    }
    if (!isNew && initialCourse?.status === 'published') {
      setEditorConfirm({
        title: 'Xác nhận lưu cập nhật khóa học đang xuất bản',
        description:
          'Khóa học đang ở trạng thái Đã xuất bản. Sau khi lưu cập nhật nội dung, khóa học sẽ chuyển về Bản nháp để bạn gửi Ban Quản trị phê duyệt lại (học viên đã ghi danh vẫn học bình thường).',
        confirmLabel: 'Lưu & Chuyển về Bản nháp',
        variant: 'warning',
        onConfirm: () => {
          setEditorConfirm(null);
          saveAllMutation.mutate();
        },
      });
      return;
    }
    saveAllMutation.mutate();
  };

  const handleUnpublishClick = () => {
    setEditorConfirm({
      title: 'Hạ khóa học xuống Bản nháp',
      description:
        'Khóa học sẽ tạm thời ẩn khỏi trang Khám phá cho tới khi bạn gửi phê duyệt lại. Học viên đã ghi danh vẫn tiếp tục học bình thường.',
      confirmLabel: 'Xác nhận hạ nháp',
      variant: 'warning',
      onConfirm: () => {
        setEditorConfirm(null);
        publishMutation.mutate();
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <Header />

      <EditorHeaderBar
        isNew={isNew}
        title={title}
        courseData={initialCourse}
        isPublished={isPublished}
        isSaving={saveAllMutation.isPending}
        isSubmittingReview={submitForReviewMutation.isPending}
        isUnpublishing={publishMutation.isPending}
        isAnyFileUploading={isAnyFileUploading}
        onSubmitForReview={handleSubmitForReviewClick}
        onUnpublish={handleUnpublishClick}
        onCancel={handleCancel}
        onSaveAll={handleSaveAllClick}
      />

      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1">
        {initialCourse?.status === 'rejected' && initialCourse?.rejectionReason && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3 text-red-800 text-xs sm:text-sm">
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold">Lý do Ban Quản trị từ chối phê duyệt:</h4>
              <p className="mt-1 text-slate-700">{initialCourse.rejectionReason}</p>
            </div>
          </div>
        )}

        {!isNew && (
          <div className="flex border-b border-slate-200 mb-8 gap-8 text-sm font-semibold">
            <button
              onClick={() => setActiveTab('info')}
              className={`pb-3.5 transition-colors relative flex items-center gap-2 ${
                activeTab === 'info'
                  ? 'text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Info className="w-4 h-4" />
              Thông tin cơ bản
            </button>

            <button
              onClick={() => setActiveTab('curriculum')}
              className={`pb-3.5 transition-colors relative flex items-center gap-2 ${
                activeTab === 'curriculum'
                  ? 'text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Layers className="w-4 h-4" />
              Chương trình học ({curriculumDraft.length} chương)
              {hasCurriculumChanges && (
                <span className="w-2 h-2 rounded-full bg-amber-500" title="Có thay đổi chưa lưu" />
              )}
            </button>
          </div>
        )}

        {(isNew || activeTab === 'info') && (
          <CourseBasicInfoForm
            isNew={isNew}
            categories={categories}
            title={title}
            onTitleChange={setTitle}
            slug={slug}
            onSlugChange={setSlug}
            categoryId={categoryId}
            onCategoryIdChange={setCategoryId}
            level={level}
            onLevelChange={setLevel}
            price={price}
            onPriceChange={setPrice}
            isFree={isFree}
            onIsFreeChange={setIsFree}
            thumbnail={thumbnail}
            onThumbnailChange={setThumbnail}
            shortDescription={shortDescription}
            onShortDescriptionChange={setShortDescription}
            description={description}
            onDescriptionChange={setDescription}
            isSaving={saveAllMutation.isPending}
            isAnyFileUploading={isAnyFileUploading}
            onThumbnailUploadingChange={setIsThumbnailUploading}
            onCancel={handleCancel}
            onSaveAll={handleSaveAllClick}
          />
        )}

        {!isNew && activeTab === 'curriculum' && (
          <CurriculumBuilder
            realCourseId={realCourseId}
            curriculumDraft={curriculumDraft}
            isParentUploading={isAnyFileUploading}
            onLessonUploadingChange={handleLessonUploadingChange}
            onAddSection={handleAddSection}
            onUpdateSectionTitle={handleUpdateSectionTitle}
            onDeleteSection={handleDeleteSection}
            onMoveSection={handleMoveSection}
            onMoveLesson={handleMoveLesson}
            onSaveLesson={handleSaveLesson}
            onDeleteLesson={handleDeleteLesson}
          />
        )}
      </main>

      <EditorConfirmModal
        confirmState={editorConfirm}
        onClose={() => setEditorConfirm(null)}
      />
    </div>
  );
}

export function CourseEditor() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new' || !id;
  const routeKey = id || '__new__';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, accessToken, isAuthInitializing, user } = useAuthStore();

  const isAuthReady = !isAuthInitializing && isAuthenticated && Boolean(accessToken);

  // Auth Guard (chờ khôi phục phiên F5 hoàn tất trước khi kiểm tra)
  useEffect(() => {
    if (isAuthInitializing) return;
    if (!isAuthenticated) {
      navigate('/login');
    } else if (
      user?.role !== 'instructor' &&
      user?.role !== 'admin' &&
      (user?.role as string) !== 'super_admin'
    ) {
      navigate('/');
    }
  }, [isAuthInitializing, isAuthenticated, user, navigate]);

  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => courseService.getCategories(),
  });
  const categories: Category[] = categoriesData?.data || [];

  const {
    data: courseDataRes,
    isLoading: isLoadingCourse,
    refetch: refetchCourse,
  } = useQuery({
    queryKey: ['course-edit', id],
    queryFn: () => courseService.getCourseDetails(id!),
    enabled: !isNew && !!id && isAuthReady,
  });

  const courseData = (courseDataRes as any)?.data;
  const realCourseId = courseData?._id || id;

  const { data: syllabusData, isLoading: isLoadingSyllabus } = useQuery({
    queryKey: ['course-syllabus-edit', realCourseId],
    queryFn: () => sectionService.getSectionsByCourse(realCourseId!),
    enabled: !isNew && !!realCourseId && isAuthReady,
  });

  const rawSyllabus = (syllabusData as any)?.data;
  const serverSections: DraftSection[] = Array.isArray(rawSyllabus)
    ? rawSyllabus
    : rawSyllabus?.sections || [];

  if (!isNew && (!isAuthReady || isLoadingCourse || (Boolean(courseData) && isLoadingSyllabus))) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-slate-500 text-sm font-medium">Đang tải thông tin khóa học...</p>
        </div>
      </div>
    );
  }

  const initialTab: 'info' | 'curriculum' =
    searchParams.get('tab') === 'curriculum' ? 'curriculum' : 'info';

  return (
    <CourseEditorWorkspace
      key={`${routeKey}:${courseData?._id || 'new'}`}
      isNew={isNew}
      realCourseId={realCourseId}
      initialCourse={courseData}
      initialSections={serverSections}
      initialTab={initialTab}
      categories={categories}
      onRefetchCourse={refetchCourse}
    />
  );
}
