/**
 * frontend/src/pages/instructor/CourseEditor.tsx
 *
 * Trình tạo & chỉnh sửa khóa học chuẩn Studio cho Giảng viên.
 * Hỗ trợ chế độ Draft Staging: Mọi thay đổi về thông tin, chương mục, bài học, quiz
 * chỉ được lưu vào DB khi nhấn "Lưu thay đổi". Nhấn "Hủy" sẽ hủy bỏ toàn bộ thay đổi.
 */

import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { instructorService } from '@/services/instructor.service';
import { courseService, type Category } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { uploadService } from '@/services/upload.service';
import { quizService, type QuizQuestionItem } from '@/services/quiz.service';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { 
  ChevronLeft, 
  Save, 
  Plus, 
  Trash2, 
  Edit, 
  PlayCircle, 
  FileText, 
  Layers, 
  Eye,
  Info,
  Lock,
  Upload,
  Video,
  Send,
  Clock,
  AlertCircle,
  FileVideo,
  Paperclip,
  HelpCircle,
  X,
  Globe
} from 'lucide-react';

interface DraftLesson {
  _id: string;
  title: string;
  type: 'video' | 'article' | 'document' | 'text' | 'quiz';
  content?: {
    videoUrl?: string;
    text?: string;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    duration?: number;
  };
  isPreview?: boolean;
  quizQuestions?: QuizQuestionItem[];
  isNew?: boolean;
  isModified?: boolean;
}

interface DraftSection {
  _id: string;
  title: string;
  lessons: DraftLesson[];
  isNew?: boolean;
  isModified?: boolean;
}

export function CourseEditor() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new' || !id;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();

  const [activeTab, setActiveTab] = useState<'info' | 'curriculum'>('info');

  // Form State: Thông tin cơ bản
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [level, setLevel] = useState('all_levels');
  const [price, setPrice] = useState<number | string>(0);
  const [isFree, setIsFree] = useState(true);
  const [thumbnail, setThumbnail] = useState('');
  const [thumbnailUploadProgress, setThumbnailUploadProgress] = useState(0);
  const [isThumbnailUploading, setIsThumbnailUploading] = useState(false);

  // Staged Curriculum State (Chương mục & Bài học trong phiên soạn thảo)
  const [curriculumDraft, setCurriculumDraft] = useState<DraftSection[]>([]);
  const [deletedSectionIds, setDeletedSectionIds] = useState<string[]>([]);
  const [deletedLessonIds, setDeletedLessonIds] = useState<string[]>([]);
  const [hasCurriculumChanges, setHasCurriculumChanges] = useState(false);

  // Section Inline Form State
  const [isAddingSection, setIsAddingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionTitle, setEditingSectionTitle] = useState('');

  // Lesson Inline Form State
  const [activeSectionIdForLesson, setActiveSectionIdForLesson] = useState<string | null>(null);
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonType, setLessonType] = useState<'video' | 'article' | 'document' | 'text' | 'quiz'>('video');
  const [videoUrl, setVideoUrl] = useState('');
  const [articleText, setArticleText] = useState('');
  const [lessonIsPreview, setLessonIsPreview] = useState(false);
  const [videoSourceType, setVideoSourceType] = useState<'upload' | 'url'>('upload');
  const [videoFileName, setVideoFileName] = useState('');
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [isVideoUploading, setIsVideoUploading] = useState(false);

  // Kiểm tra xem khóa học đã có bài kiểm tra (Quiz) cuối khóa hay chưa
  const hasExistingQuizInDraft = useMemo(() => {
    for (const sec of curriculumDraft) {
      const q = sec.lessons?.find((l) => l.type === 'quiz' && l._id !== editingLessonId);
      if (q) return true;
    }
    return false;
  }, [curriculumDraft, editingLessonId]);

  // Document upload state
  const [docSourceType, setDocSourceType] = useState<'file' | 'text'>('file');
  const [docFileUrl, setDocFileUrl] = useState('');
  const [docFileName, setDocFileName] = useState('');
  const [docFileSize, setDocFileSize] = useState<number>(0);
  const [docFileType, setDocFileType] = useState('');
  const [docUploadProgress, setDocUploadProgress] = useState(0);
  const [isDocUploading, setIsDocUploading] = useState(false);

  // Quiz Questions state
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>([
    {
      question: 'Câu hỏi kiểm tra kiến thức cuối khóa 1 là gì?',
      options: ['Lựa chọn A', 'Lựa chọn B (Đúng)', 'Lựa chọn C', 'Lựa chọn D'],
      correctOption: 1,
      explanation: 'Giải thích lý do lựa chọn B là đáp án chính xác.',
    },
  ]);

  // Auth Guard
  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login');
    } else if (user?.role !== 'instructor' && user?.role !== 'admin' && (user?.role as string) !== 'super_admin') {
      navigate('/');
    }
  }, [isAuthenticated, user, navigate]);

  // Lấy danh mục
  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => courseService.getCategories(),
  });
  const categories: Category[] = categoriesData?.data || [];

  // Lấy chi tiết khóa học nếu là chế độ chỉnh sửa
  const { data: courseDataRes, isLoading: isLoadingCourse, refetch: refetchCourse } = useQuery({
    queryKey: ['course-edit', id],
    queryFn: () => courseService.getCourseDetails(id!),
    enabled: !isNew && !!id,
  });

  const courseData = (courseDataRes as any)?.data;
  const isPublished = courseData?.status === 'published';
  const realCourseId = courseData?._id || id;

  // Lấy danh sách section + lessons từ server
  const { data: syllabusData } = useQuery({
    queryKey: ['course-syllabus-edit', realCourseId],
    queryFn: () => sectionService.getSectionsByCourse(realCourseId!),
    enabled: !isNew && !!realCourseId,
  });

  // Khi tải xong thông tin khóa học từ server $\to$ điền vào form state
  useEffect(() => {
    if (courseData) {
      setTitle(courseData.title || '');
      setSlug(courseData.slug || '');
      setShortDescription(courseData.shortDescription || '');
      setDescription(courseData.description || '');
      setCategoryId(courseData.categoryId?._id || courseData.categoryId || '');
      setLevel(courseData.level || 'all_levels');
      setPrice(courseData.price || 0);
      setIsFree(courseData.price === 0 || courseData.isFree === true);
      setThumbnail(courseData.thumbnail || courseData.thumbnailUrl || '');
    }
  }, [courseData]);

  // Khi tải xong syllabus từ server $\to$ khởi tạo curriculumDraft
  useEffect(() => {
    const rawSyllabus = (syllabusData as any)?.data;
    const serverSections: any[] = Array.isArray(rawSyllabus) ? rawSyllabus : (rawSyllabus?.sections || []);
    if (serverSections.length > 0 && curriculumDraft.length === 0 && !hasCurriculumChanges) {
      setCurriculumDraft(JSON.parse(JSON.stringify(serverSections)));
    }
  }, [syllabusData, curriculumDraft.length, hasCurriculumChanges]);

  // Nhận diện tab từ search query
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'curriculum') {
      setActiveTab('curriculum');
    }
  }, [searchParams]);

  // Xử lý upload Thumbnail
  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsThumbnailUploading(true);
    setThumbnailUploadProgress(0);
    try {
      const res = await uploadService.uploadFile(file, 'thumbnails', (pct) => {
        setThumbnailUploadProgress(pct);
      });
      setThumbnail(res.url);
    } catch (err: any) {
      alert(`Lỗi upload ảnh bìa: ${err?.message || 'Thất bại'}`);
    } finally {
      setIsThumbnailUploading(false);
    }
  };

  // Xử lý upload Video
  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024 * 1024) {
      alert('Kích thước video không được vượt quá 500MB');
      return;
    }
    setIsVideoUploading(true);
    setVideoUploadProgress(0);
    setVideoFileName(file.name);
    try {
      const res = await uploadService.uploadFile(file, 'videos', (pct) => {
        setVideoUploadProgress(pct);
      });
      setVideoUrl(res.url);
    } catch (err: any) {
      alert(`Lỗi upload video: ${err?.message || 'Thất bại'}`);
    } finally {
      setIsVideoUploading(false);
    }
  };

  // Xử lý upload Document
  const handleDocFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      alert('Kích thước tài liệu không được vượt quá 50MB');
      return;
    }
    setIsDocUploading(true);
    setDocUploadProgress(0);
    setDocFileName(file.name);
    setDocFileSize(file.size);
    setDocFileType(file.type);
    try {
      const res = await uploadService.uploadFile(file, 'documents', (pct) => {
        setDocUploadProgress(pct);
      });
      setDocFileUrl(res.url);
      setDocFileName(res.fileName || file.name);
      setDocFileSize(res.fileSize || file.size);
    } catch (err: any) {
      alert(`Lỗi upload tài liệu: ${err?.message || 'Thất bại'}`);
    } finally {
      setIsDocUploading(false);
    }
  };

  // ── Thao tác Draft trên Section ──────────────────────────────────────────
  const handleDraftAddSection = () => {
    if (!newSectionTitle.trim()) return;
    const newSec: DraftSection = {
      _id: `temp-sec-${Date.now()}`,
      title: newSectionTitle.trim(),
      lessons: [],
      isNew: true,
    };
    setCurriculumDraft((prev) => [...prev, newSec]);
    setNewSectionTitle('');
    setIsAddingSection(false);
    setHasCurriculumChanges(true);
  };

  const handleDraftUpdateSectionTitle = (sectionId: string) => {
    if (!editingSectionTitle.trim()) return;
    setCurriculumDraft((prev) =>
      prev.map((s) =>
        s._id === sectionId
          ? { ...s, title: editingSectionTitle.trim(), isModified: !s.isNew }
          : s
      )
    );
    setEditingSectionId(null);
    setEditingSectionTitle('');
    setHasCurriculumChanges(true);
  };

  const handleDraftDeleteSection = (sectionId: string) => {
    const targetSection = curriculumDraft.find((s) => s._id === sectionId);
    if (!targetSection) return;

    if (!window.confirm(`Bạn có chắc chắn muốn xóa chương "${targetSection.title}" cùng toàn bộ bài học bên trong?`)) {
      return;
    }

    if (!targetSection.isNew) {
      setDeletedSectionIds((prev) => [...prev, sectionId]);
    }

    setCurriculumDraft((prev) => prev.filter((s) => s._id !== sectionId));
    setHasCurriculumChanges(true);
  };

  // ── Thao tác Draft trên Lesson ───────────────────────────────────────────
  const handleStartAddLesson = (sectionId: string) => {
    setActiveSectionIdForLesson(sectionId);
    setEditingLessonId(null);
    setLessonTitle('');
    setLessonType('video');
    setVideoUrl('');
    setVideoFileName('');
    setArticleText('');
    setDocFileUrl('');
    setDocFileName('');
    setDocFileSize(0);
    setDocFileType('');
    setLessonIsPreview(false);
    setQuizQuestions([
      {
        question: 'Câu hỏi trắc nghiệm 1',
        options: ['Đáp án A (Đúng)', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
        correctOption: 0,
        explanation: 'Giải thích cho đáp án đúng...',
      },
    ]);
  };

  const handleStartEditLesson = async (sectionId: string, lesson: DraftLesson) => {
    setActiveSectionIdForLesson(sectionId);
    setEditingLessonId(lesson._id);
    setLessonTitle(lesson.title || '');
    setLessonType(lesson.type || 'video');
    setLessonIsPreview(lesson.type === 'quiz' ? false : (lesson.isPreview || false));

    if (lesson.type === 'video') {
      const vUrl = lesson.content?.videoUrl || '';
      setVideoUrl(vUrl);
      const isExternalUrl = vUrl.includes('youtube.com') || vUrl.includes('youtu.be') || (vUrl.startsWith('http') && !vUrl.includes('/media/') && !vUrl.includes('r2.cloudflarestorage.com'));
      setVideoSourceType(isExternalUrl ? 'url' : 'upload');
      setVideoFileName(vUrl ? 'Video bài giảng đã tải lên' : '');
    } else if (lesson.type === 'quiz') {
      if (lesson.quizQuestions && lesson.quizQuestions.length > 0) {
        setQuizQuestions(lesson.quizQuestions);
      } else if (!lesson.isNew) {
        try {
          const quizRes = await quizService.getQuiz(lesson._id);
          if (quizRes?.questions?.length > 0) {
            setQuizQuestions(quizRes.questions);
          }
        } catch (err) {
          console.error('Không thể tải quiz:', err);
        }
      }
    } else {
      setArticleText(lesson.content?.text || '');
      setDocFileUrl(lesson.content?.fileUrl || '');
      setDocFileName(lesson.content?.fileName || '');
      setDocFileSize(lesson.content?.fileSize || 0);
      setDocFileType(lesson.content?.fileType || '');
      setDocSourceType(lesson.content?.fileUrl ? 'file' : 'text');
    }
  };

  const handleDraftSaveLesson = () => {
    if (!lessonTitle.trim() || !activeSectionIdForLesson) return;

    if (lessonType === 'quiz' && hasExistingQuizInDraft) {
      toast.warning('Mỗi khóa học chỉ được phép có duy nhất 01 bài kiểm tra (Quiz) cuối khóa để đánh giá hoàn thành khóa học.');
      return;
    }

    const lessonData: DraftLesson = {
      _id: editingLessonId || `temp-les-${Date.now()}`,
      title: lessonTitle.trim(),
      type: lessonType,
      isPreview: lessonType === 'quiz' ? false : lessonIsPreview,
      content: {
        videoUrl: lessonType === 'video' ? videoUrl : undefined,
        text: (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') ? articleText : undefined,
        fileUrl: (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') ? docFileUrl : undefined,
        fileName: (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') ? docFileName : undefined,
        fileSize: (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') ? docFileSize : undefined,
        fileType: (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') ? docFileType : undefined,
      },
      quizQuestions: lessonType === 'quiz' ? quizQuestions : undefined,
      isNew: !editingLessonId,
      isModified: Boolean(editingLessonId),
    };

    setCurriculumDraft((prev) =>
      prev.map((sec) => {
        if (sec._id !== activeSectionIdForLesson) return sec;

        if (editingLessonId) {
          // Update existing lesson in draft
          return {
            ...sec,
            lessons: sec.lessons.map((l) =>
              l._id === editingLessonId ? { ...lessonData, isNew: l.isNew } : l
            ),
          };
        } else {
          // Add new lesson to section
          return {
            ...sec,
            lessons: [...(sec.lessons || []), lessonData],
          };
        }
      })
    );

    // Reset inline form
    setActiveSectionIdForLesson(null);
    setEditingLessonId(null);
    setLessonTitle('');
    setVideoUrl('');
    setArticleText('');
    setDocFileUrl('');
    setHasCurriculumChanges(true);
  };

  const handleDraftDeleteLesson = (sectionId: string, lessonId: string, lessonTitle: string) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa bài học "${lessonTitle}"?`)) {
      return;
    }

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
  };

  const handleCancelLessonForm = () => {
    setActiveSectionIdForLesson(null);
    setEditingLessonId(null);
    setLessonTitle('');
    setVideoUrl('');
    setArticleText('');
    setDocFileUrl('');
  };

  // ── Kiểm tra thay đổi chưa lưu ──────────────────────────────────────────
  const hasUnsavedFormChanges = Boolean(
    courseData && (
      title.trim() !== (courseData.title || '').trim() ||
      slug.trim() !== (courseData.slug || '').trim() ||
      description.trim() !== (courseData.description || '').trim() ||
      (shortDescription || '').trim() !== (courseData.shortDescription || '').trim() ||
      categoryId !== (courseData.categoryId?._id || courseData.categoryId || '') ||
      level !== (courseData.level || 'all_levels') ||
      Number(price) !== Number(courseData.price || 0) ||
      Boolean(isFree) !== Boolean(courseData.isFree ?? (courseData.price === 0)) ||
      (thumbnail || '').trim() !== (courseData.thumbnail || courseData.thumbnailUrl || '').trim()
    )
  );

  const hasAnyPendingChanges = hasUnsavedFormChanges || hasCurriculumChanges || isNew;

  // ── Nút "Hủy": Thoát và KHÔNG lưu bất kỳ dữ liệu nào vào DB ────────────
  const handleCancel = () => {
    if (hasAnyPendingChanges) {
      const confirmed = window.confirm(
        'Bạn có các thay đổi chưa được lưu. Bạn có chắc chắn muốn hủy và thoát không? Mọi thay đổi chưa bấm "Lưu thay đổi" sẽ bị hủy bỏ.'
      );
      if (!confirmed) return;
    }

    navigate('/instructor/courses');
  };

  // ── Nút "Lưu thay đổi": Lưu toàn bộ Thông tin + Curriculum vào DB ───────
  const saveAllMutation = useMutation({
    mutationFn: async () => {
      // 1. Lưu thông tin khóa học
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

      // 2. Xóa các bài học đã đánh dấu xóa
      for (const lesId of deletedLessonIds) {
        try {
          await instructorService.deleteLesson(lesId);
        } catch (e) {
          console.error('Lỗi xóa lesson:', e);
        }
      }

      // 3. Xóa các chương đã đánh dấu xóa
      for (const secId of deletedSectionIds) {
        try {
          await instructorService.deleteSection(targetCourseId, secId);
        } catch (e) {
          console.error('Lỗi xóa section:', e);
        }
      }

      // 4. Đồng bộ các Chương & Bài học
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

        // Đồng bộ các bài học trong chương
        if (sec.lessons && sec.lessons.length > 0 && currentSectionId) {
          for (let lesIdx = 0; lesIdx < sec.lessons.length; lesIdx++) {
            const les = sec.lessons[lesIdx];
            const lessonPayload: any = {
              title: les.title,
              type: les.type,
              isPreview: les.type === 'quiz' ? false : (les.isPreview || false),
              order: lesIdx + 1,
              content: les.content,
            };

            let savedLessonId = les._id;
            if (les.isNew) {
              const createLesRes: any = await instructorService.createLesson(targetCourseId, currentSectionId, lessonPayload);
              savedLessonId = createLesRes?.data?._id || createLesRes?._id;
            } else if (les.isModified) {
              await instructorService.updateLesson(les._id, lessonPayload);
            }

            // Nếu là bài thi Quiz, lưu bộ câu hỏi
            if (les.type === 'quiz' && savedLessonId && les.quizQuestions && les.quizQuestions.length > 0) {
              await quizService.saveQuiz(savedLessonId, {
                title: les.title,
                passingScore: 90,
                questions: les.quizQuestions,
              });
            }
          }
        }
      }

      return targetCourseId;
    },
    onSuccess: async (savedCourseId) => {
      setHasCurriculumChanges(false);
      setDeletedSectionIds([]);
      setDeletedLessonIds([]);
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['course-syllabus-edit'] });
      queryClient.invalidateQueries({ queryKey: ['explore-courses'] });
      queryClient.invalidateQueries({ queryKey: ['publishedCourses'] });

      alert('Đã lưu toàn bộ thay đổi khóa học thành công!');

      if (isNew && savedCourseId) {
        navigate(`/instructor/courses/${savedCourseId}/edit`);
      } else {
        await refetchCourse();
      }
    },
    onError: (err: any) => {
      alert(`Lỗi khi lưu: ${err?.response?.data?.error || err.message || 'Không thể lưu khóa học'}`);
    },
  });

  // Gửi yêu cầu duyệt khóa học
  const submitForReviewMutation = useMutation({
    mutationFn: () => instructorService.submitForReview(realCourseId!),
    onSuccess: async (res) => {
      alert(res.message || 'Đã gửi yêu cầu phê duyệt khóa học thành công!');
      await refetchCourse();
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: (err: any) => {
      alert(`Lỗi: ${err?.response?.data?.error || err.message || 'Không thể gửi duyệt'}`);
    },
  });

  const handleSubmitForReviewClick = () => {
    if (isNew) {
      alert('Vui lòng nhấn "Lưu thay đổi" trước khi gửi phê duyệt!');
      return;
    }

    if (hasAnyPendingChanges) {
      alert('Bạn có các thay đổi chưa được lưu! Vui lòng nhấn "Lưu thay đổi" trước khi gửi yêu cầu phê duyệt.');
      return;
    }

    const totalLessons = curriculumDraft.reduce((acc, s) => acc + (s.lessons?.length || 0), 0);
    if (curriculumDraft.length === 0 || totalLessons === 0) {
      alert('Khóa học phải có ít nhất 1 chương và 1 bài học trước khi gửi phê duyệt!');
      return;
    }

    if (window.confirm('Bạn có chắc chắn muốn gửi khóa học này để Ban Quản trị phê duyệt xuất bản không?')) {
      submitForReviewMutation.mutate();
    }
  };

  // Hạ xuống bản nháp
  const publishMutation = useMutation({
    mutationFn: () => instructorService.publishCourse(realCourseId!),
    onSuccess: async () => {
      await refetchCourse();
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
    },
  });

  if (!isNew && isLoadingCourse) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-slate-500 text-sm font-medium">Đang tải thông tin khóa học...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <Header />

      {/* ── Top Header Action Bar ────────────────────────────────────── */}
      <section className="bg-slate-900 text-white border-b border-slate-800 py-4 px-4 sticky top-16 z-20 shadow-md">
        <div className="container mx-auto max-w-6xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/instructor/courses"
              className="flex items-center gap-1 text-slate-400 hover:text-white text-xs font-semibold py-1.5 px-2.5 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Studio</span>
            </Link>
            <span className="text-slate-700">|</span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-white truncate max-w-[240px] sm:max-w-md">
                {title.trim() || (isNew ? 'Tạo khóa học mới' : 'Chỉnh sửa khóa học')}
              </h1>
              {!isNew && (
                <div className="flex items-center gap-2 mt-0.5">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.2 rounded-full uppercase tracking-wider ${
                      courseData?.status === 'published'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : courseData?.status === 'pending_review'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : courseData?.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                    }`}
                  >
                    {courseData?.status === 'published'
                      ? 'Đã xuất bản'
                      : courseData?.status === 'pending_review'
                      ? 'Chờ phê duyệt'
                      : courseData?.status === 'rejected'
                      ? 'Bị từ chối'
                      : 'Bản nháp'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isNew && isPublished && (
              <Link to={`/courses/${courseData?.slug}`} target="_blank">
                <Button variant="outline" size="sm" className="border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-xl text-xs h-8">
                  <Eye className="w-4 h-4 mr-1" /> Xem
                </Button>
              </Link>
            )}

            {!isNew && (courseData?.status === 'draft' || courseData?.status === 'rejected') && (
              <Button
                type="button"
                size="sm"
                onClick={handleSubmitForReviewClick}
                disabled={submitForReviewMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold text-xs h-8 shadow-sm"
              >
                <Send className="w-3.5 h-3.5 mr-1" />
                {courseData?.status === 'rejected' ? 'Gửi duyệt lại' : 'Gửi duyệt'}
              </Button>
            )}

            {!isNew && courseData?.status === 'pending_review' && (
              <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-2.5 py-1 rounded-xl flex items-center gap-1 font-semibold">
                <Clock className="w-3.5 h-3.5" /> Đang chờ duyệt
              </div>
            )}

            {!isNew && isPublished && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => publishMutation.mutate()}
                disabled={publishMutation.isPending}
                className="rounded-xl font-semibold text-xs border-amber-500/40 text-amber-300 bg-amber-950/40 hover:bg-amber-900/60 h-8"
              >
                <Globe className="w-3.5 h-3.5 mr-1" /> Hạ nháp
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCancel}
              className="text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl font-semibold text-xs h-8"
            >
              Hủy
            </Button>

            <Button
              size="sm"
              onClick={() => saveAllMutation.mutate()}
              disabled={saveAllMutation.isPending || !title.trim()}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold shadow-md text-xs h-8 px-3.5"
            >
              <Save className="w-3.5 h-3.5 mr-1" />
              {saveAllMutation.isPending ? 'Đang lưu...' : isNew ? 'Tạo khóa học' : 'Lưu thay đổi'}
            </Button>
          </div>
        </div>
      </section>

      {/* ── Main Container ────────────────────────────────────────────── */}
      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1">
        {/* Rejection Notice */}
        {courseData?.status === 'rejected' && courseData?.rejectionReason && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3 text-red-800 text-xs sm:text-sm">
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold">Lý do Ban Quản trị từ chối phê duyệt:</h4>
              <p className="mt-1 text-slate-700">{courseData.rejectionReason}</p>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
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

        {/* ── TAB 1: BASIC INFO ────────────────────────────────────────── */}
        {(isNew || activeTab === 'info') && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 max-w-4xl">
            <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
              <Info className="w-5 h-5 text-blue-600" />
              <h2 className="text-lg font-bold text-slate-900">Thông tin cơ bản của khóa học</h2>
            </div>

            <div className="space-y-4 text-xs sm:text-sm">
              {/* Title */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1.5">
                  Tiêu đề khóa học <span className="text-red-500">*</span>
                </label>
                <Input
                  type="text"
                  placeholder="Ví dụ: Lập trình Node.js & Express Toàn Tập"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="rounded-xl h-10 text-xs sm:text-sm"
                />
              </div>

              {/* Slug */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1.5">Đường dẫn tĩnh (Slug URL)</label>
                <Input
                  type="text"
                  placeholder="lap-trinh-nodejs-express-toan-tap (Tùy chọn, hệ thống tự sinh nếu để trống)"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="rounded-xl h-10 text-xs sm:text-sm font-mono text-slate-600"
                />
              </div>

              {/* Category & Level */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1.5">Danh mục</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">Chọn danh mục</option>
                    {categories.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1.5">Cấp độ</label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="all_levels">Tất cả cấp độ</option>
                    <option value="beginner">Cơ bản (Beginner)</option>
                    <option value="intermediate">Trung cấp (Intermediate)</option>
                    <option value="advanced">Nâng cao (Advanced)</option>
                  </select>
                </div>
              </div>

              {/* Price & IsFree */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1.5">Giá bán (VND)</label>
                  <Input
                    type="number"
                    disabled={isFree}
                    placeholder="Ví dụ: 499000"
                    value={isFree ? 0 : price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="rounded-xl h-10 text-xs sm:text-sm"
                  />
                </div>

                <div className="flex items-center pt-6">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={isFree}
                      onChange={(e) => {
                        setIsFree(e.target.checked);
                        if (e.target.checked) setPrice(0);
                      }}
                      className="w-4 h-4 rounded text-blue-600"
                    />
                    <span>Khóa học miễn phí (Miễn phí 100%)</span>
                  </label>
                </div>
              </div>

              {/* Thumbnail URL */}
              <div className="space-y-2 pt-2">
                <label className="font-semibold text-slate-700 block">Ảnh đại diện khóa học (Thumbnail)</label>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  {thumbnail ? (
                    <div className="relative w-40 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                      <img src={thumbnail} alt="Thumbnail preview" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <div className="w-40 h-24 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 text-xs shrink-0">
                      Chưa có ảnh
                    </div>
                  )}

                  <div className="space-y-2 flex-1 w-full">
                    <div className="flex items-center gap-2">
                      <label className="cursor-pointer bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-2xs">
                        <Upload className="w-4 h-4 text-slate-500" />
                        <span>{isThumbnailUploading ? `Đang tải (${thumbnailUploadProgress}%)...` : 'Tải ảnh từ máy'}</span>
                        <input type="file" accept="image/*" className="hidden" onChange={handleThumbnailUpload} />
                      </label>
                      <span className="text-xs text-slate-400">hoặc dán URL:</span>
                    </div>

                    <Input
                      type="text"
                      placeholder="https://images.unsplash.com/..."
                      value={thumbnail}
                      onChange={(e) => setThumbnail(e.target.value)}
                      className="rounded-xl h-9 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Short Description */}
              <div className="pt-2">
                <label className="font-semibold text-slate-700 block mb-1.5">Mô tả ngắn gọn</label>
                <textarea
                  rows={2}
                  placeholder="Tóm tắt ngắn 1-2 câu về giá trị khóa học mang lại..."
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              {/* Full Description */}
              <div className="pt-2">
                <label className="font-semibold text-slate-700 block mb-1.5">Mô tả chi tiết khóa học</label>
                <textarea
                  rows={6}
                  placeholder="Giới thiệu đầy đủ về kiến thức, đối tượng phù hợp, lộ trình giảng dạy..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Bottom Actions on Tab 1 */}
            <div className="pt-6 border-t border-slate-100 flex justify-end gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={handleCancel}
                className="text-slate-600 hover:text-slate-900 rounded-xl text-xs font-semibold"
              >
                Hủy
              </Button>
              <Button
                onClick={() => saveAllMutation.mutate()}
                disabled={saveAllMutation.isPending || !title.trim()}
                className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6 shadow-sm"
              >
                <Save className="w-4 h-4 mr-1.5" />
                {saveAllMutation.isPending ? 'Đang lưu...' : isNew ? 'Tiếp tục: Tạo chương trình học' : 'Lưu thay đổi'}
              </Button>
            </div>
          </div>
        )}

        {/* ── TAB 2: CURRICULUM (STAGED DRAFT) ────────────────────────── */}
        {!isNew && activeTab === 'curriculum' && (
          <div className="space-y-6 max-w-4xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div>
                <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-blue-600" />
                  Nội dung chương trình học
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Xây dựng các chương học và bài giảng. Nhấn <strong>"Lưu thay đổi"</strong> ở góc trên để lưu lại.
                </p>
              </div>

              <Button
                onClick={() => {
                  setIsAddingSection(true);
                  setNewSectionTitle('');
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shrink-0 shadow-xs"
              >
                <Plus className="w-4 h-4 mr-1" /> Thêm Chương mới
              </Button>
            </div>

            {/* Form Thêm Chương Mới */}
            {isAddingSection && (
              <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-5 shadow-sm space-y-3">
                <h4 className="font-bold text-sm text-blue-900">Tạo Chương mới (Section)</h4>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Ví dụ: Chương 1: Cài đặt và Làm quen với môi trường"
                    value={newSectionTitle}
                    onChange={(e) => setNewSectionTitle(e.target.value)}
                    className="bg-white rounded-xl h-10 text-xs sm:text-sm"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleDraftAddSection();
                      if (e.key === 'Escape') setIsAddingSection(false);
                    }}
                  />
                  <Button
                    onClick={handleDraftAddSection}
                    disabled={!newSectionTitle.trim()}
                    className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs shrink-0"
                  >
                    Xác nhận thêm
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setIsAddingSection(false)}
                    className="rounded-xl text-xs text-slate-600"
                  >
                    Hủy
                  </Button>
                </div>
              </div>
            )}

            {/* Danh sách các Section */}
            {curriculumDraft.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-sm space-y-3">
                <Layers className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="font-bold text-slate-800 text-base">Chưa có chương học nào</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Hãy bấm "Thêm Chương mới" để bắt đầu xây dựng nội dung bài giảng cho khóa học của bạn.
                </p>
              </div>
            ) : (
              <Accordion type="multiple" defaultValue={curriculumDraft.map((_, i) => `sec-${i}`)} className="space-y-4">
                {curriculumDraft.map((section, secIdx) => (
                  <AccordionItem 
                    key={section._id} 
                    value={`sec-${secIdx}`}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm"
                  >
                    <AccordionTrigger className="hover:no-underline px-5 py-4 bg-slate-50/80 border-b border-slate-100">
                      {editingSectionId === section._id ? (
                        <div className="flex items-center gap-2 w-full pr-4" onClick={(e) => e.stopPropagation()}>
                          <span className="font-bold text-sm text-slate-900 shrink-0">{secIdx + 1}.</span>
                          <Input
                            type="text"
                            value={editingSectionTitle}
                            onChange={(e) => setEditingSectionTitle(e.target.value)}
                            className="h-8 text-xs bg-white flex-1"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleDraftUpdateSectionTitle(section._id);
                              if (e.key === 'Escape') setEditingSectionId(null);
                            }}
                          />
                          <Button
                            size="sm"
                            onClick={() => handleDraftUpdateSectionTitle(section._id)}
                            disabled={!editingSectionTitle.trim()}
                            className="h-8 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs"
                          >
                            Lưu
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingSectionId(null)}
                            className="h-8 px-2 text-xs text-slate-600 rounded-lg"
                          >
                            Hủy
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between w-full pr-4 text-left">
                          <span className="font-bold text-sm text-slate-900">
                            {secIdx + 1}. {section.title}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500 font-normal mr-1">
                              {section.lessons?.length || 0} bài học
                            </span>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingSectionId(section._id);
                                setEditingSectionTitle(section.title);
                              }}
                              className="h-7 w-7 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg"
                              title="Chỉnh sửa tên chương"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDraftDeleteSection(section._id);
                              }}
                              className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                              title="Xóa chương này"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </AccordionTrigger>

                    <AccordionContent className="p-4 space-y-3">
                      {/* Danh sách Lesson trong Section */}
                      <ul className="space-y-2">
                        {section.lessons?.map((lesson, lesIdx) => (
                          <li
                            key={lesson._id}
                            className="flex items-center justify-between p-3 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 rounded-xl text-xs transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 pr-2">
                              {lesson.type === 'video' ? (
                                <PlayCircle className="w-4 h-4 text-blue-600 shrink-0" />
                              ) : lesson.type === 'quiz' ? (
                                <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                              )}
                              <span className="font-semibold text-slate-800 truncate">
                                {lesIdx + 1}. {lesson.title}
                              </span>
                              {lesson.type === 'quiz' ? (
                                <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded font-bold shrink-0">
                                  Kiểm tra (≥ 90%)
                                </span>
                              ) : lesson.isPreview ? (
                                <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded font-semibold shrink-0">
                                  Học thử
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleStartEditLesson(section._id, lesson)}
                                className="h-7 w-7 text-slate-400 hover:text-blue-600 rounded-lg"
                                title="Chỉnh sửa bài học"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDraftDeleteLesson(section._id, lesson._id, lesson.title)}
                                className="h-7 w-7 text-slate-400 hover:text-red-600 rounded-lg"
                                title="Xóa bài học"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>

                      {/* Modal / Form thêm hoặc sửa Lesson trong Section */}
                      {activeSectionIdForLesson === section._id ? (
                        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-4 space-y-3 mt-3 shadow-inner">
                          <div className="flex items-center justify-between">
                            <h5 className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                              <Edit className="w-3.5 h-3.5 text-blue-600" />
                              {editingLessonId ? 'Chỉnh sửa bài học' : `Thêm bài học mới vào Chương ${secIdx + 1}`}
                            </h5>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={handleCancelLessonForm}
                              className="h-6 w-6 text-slate-400 hover:text-slate-700 hover:bg-slate-200/80 rounded-md"
                              title="Hủy và đóng form"
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                          
                          <div className="space-y-2.5 text-xs">
                            <div>
                              <label className="font-semibold text-slate-700 block mb-1">Tiêu đề bài học</label>
                              <Input
                                type="text"
                                placeholder="Ví dụ: Giới thiệu cú pháp Async/Await"
                                value={lessonTitle}
                                onChange={(e) => setLessonTitle(e.target.value)}
                                className="bg-white rounded-lg h-9 text-xs"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="font-semibold text-slate-700 block mb-1">Định dạng bài học</label>
                                <select
                                  value={lessonType}
                                  onChange={(e) => {
                                    const nextType = e.target.value as any;
                                    setLessonType(nextType);
                                    if (nextType === 'quiz') {
                                      setLessonIsPreview(false);
                                    }
                                  }}
                                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-medium text-slate-800"
                                >
                                  <option value="video">Bài giảng Video (YouTube / MP4)</option>
                                  <option value="article">Bài đọc & Tài liệu (PDF / Text)</option>
                                  <option value="quiz" disabled={hasExistingQuizInDraft}>
                                    {hasExistingQuizInDraft
                                      ? 'Bài kiểm tra (Quiz) - Đã có 1 bài trong khóa học'
                                      : 'Bài kiểm tra trắc nghiệm (Quiz cuối khóa - Yêu cầu ≥ 90%)'}
                                  </option>
                                </select>
                              </div>

                              <div className="flex items-center pt-4">
                                {lessonType === 'quiz' ? (
                                  <div className="text-[11px] text-slate-500 italic bg-slate-200/70 border border-slate-300/80 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                                    <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    <span>Không áp dụng học thử cho bài thi Quiz</span>
                                  </div>
                                ) : (
                                  <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={lessonIsPreview}
                                      onChange={(e) => setLessonIsPreview(e.target.checked)}
                                      className="w-3.5 h-3.5 rounded text-blue-600"
                                    />
                                    <span>Cho phép học thử miễn phí</span>
                                  </label>
                                )}
                              </div>
                            </div>

                            {/* ── Nếu là bài kiểm tra Quiz ────────────────────────── */}
                            {lessonType === 'quiz' && (
                              <div className="space-y-4 bg-amber-50/50 border border-amber-200/80 rounded-2xl p-4">
                                <div className="flex items-center justify-between">
                                  <div>
                                    <h5 className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
                                      <HelpCircle className="w-4 h-4 text-amber-600" />
                                      Bộ câu hỏi trắc nghiệm ({quizQuestions.length} câu)
                                    </h5>
                                    <span className="text-[11px] text-amber-700">
                                      Học viên đạt từ <strong>90% điểm trở lên</strong> để hoàn thành bài kiểm tra và khóa học.
                                    </span>
                                  </div>

                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() =>
                                      setQuizQuestions((prev) => [
                                        ...prev,
                                        {
                                          question: `Câu hỏi trắc nghiệm ${prev.length + 1}`,
                                          options: ['Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
                                          correctOption: 0,
                                          explanation: '',
                                        },
                                      ])
                                    }
                                    className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs h-7 px-2.5"
                                  >
                                    <Plus className="w-3.5 h-3.5 mr-1" /> Thêm câu hỏi
                                  </Button>
                                </div>

                                <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                                  {quizQuestions.map((q, qIndex) => (
                                    <div key={qIndex} className="p-3.5 bg-white border border-amber-200 rounded-xl space-y-2.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-xs text-slate-800">
                                          Câu {qIndex + 1}:
                                        </span>
                                        {quizQuestions.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => setQuizQuestions(quizQuestions.filter((_, idx) => idx !== qIndex))}
                                            className="text-[11px] text-red-500 hover:text-red-700 font-semibold"
                                          >
                                            Xóa câu
                                          </button>
                                        )}
                                      </div>

                                      <Input
                                        type="text"
                                        placeholder="Nhập nội dung câu hỏi..."
                                        value={q.question}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setQuizQuestions((prev) =>
                                            prev.map((item, idx) => (idx === qIndex ? { ...item, question: val } : item))
                                          );
                                        }}
                                        className="text-xs h-8 bg-slate-50 border-slate-200"
                                      />

                                      <div className="space-y-1.5 pt-1">
                                        <span className="text-[10px] text-slate-500 font-semibold block">
                                          Các đáp án lựa chọn (Click nút tròn để chọn đáp án đúng):
                                        </span>
                                        {q.options.map((opt, optIndex) => (
                                          <div key={optIndex} className="flex items-center gap-2">
                                            <input
                                              type="radio"
                                              name={`correct-ans-${qIndex}`}
                                              checked={q.correctOption === optIndex}
                                              onChange={() =>
                                                setQuizQuestions((prev) =>
                                                  prev.map((item, idx) =>
                                                    idx === qIndex ? { ...item, correctOption: optIndex } : item
                                                  )
                                                )
                                              }
                                              className="w-3.5 h-3.5 text-amber-600"
                                              title="Chọn làm đáp án đúng"
                                            />
                                            <span className="text-xs font-bold text-slate-400 w-4">
                                              {String.fromCharCode(65 + optIndex)}.
                                            </span>
                                            <Input
                                              type="text"
                                              value={opt}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                setQuizQuestions((prev) =>
                                                  prev.map((item, idx) =>
                                                    idx === qIndex
                                                      ? {
                                                          ...item,
                                                          options: item.options.map((o, oIdx) =>
                                                            oIdx === optIndex ? val : o
                                                          ),
                                                        }
                                                      : item
                                                  )
                                                );
                                              }}
                                              className="text-xs h-7 bg-slate-50 border-slate-200"
                                            />
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {lessonType === 'video' ? (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <label className="font-semibold text-slate-700 block">
                                    Nguồn Video bài giảng
                                  </label>
                                  <div className="flex bg-slate-200/80 p-0.5 rounded-lg text-[11px] font-semibold">
                                    <button
                                      type="button"
                                      onClick={() => setVideoSourceType('upload')}
                                      className={`px-2.5 py-1 rounded-md transition-all ${
                                        videoSourceType === 'upload'
                                          ? 'bg-white text-blue-600 shadow-sm'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Tải từ máy tính
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setVideoSourceType('url')}
                                      className={`px-2.5 py-1 rounded-md transition-all ${
                                        videoSourceType === 'url'
                                          ? 'bg-white text-blue-600 shadow-sm'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Dán link (YouTube/URL)
                                    </button>
                                  </div>
                                </div>

                                {videoSourceType === 'upload' ? (
                                  videoUrl ? (
                                    <div className="space-y-2 bg-slate-900 rounded-xl p-3 border border-slate-800 text-white">
                                      <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-700">
                                        <div className="flex items-center gap-1.5 truncate">
                                          <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                                          <span className="truncate font-medium">{videoFileName || 'Video bài giảng'}</span>
                                          <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full font-semibold">
                                            Cloudflare R2
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <label className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 rounded-lg cursor-pointer border border-slate-700 transition-colors">
                                            Đổi video khác
                                            <input type="file" accept="video/*" className="hidden" onChange={handleVideoUpload} />
                                          </label>
                                        </div>
                                      </div>

                                      {/* Trình phát xem trước video trực tiếp trong Editor */}
                                      <div className="aspect-video w-full rounded-lg overflow-hidden bg-black max-h-[220px]">
                                        <video
                                          controls
                                          className="w-full h-full object-contain"
                                          src={videoUrl.startsWith('http') || videoUrl.startsWith('/') ? videoUrl : `/api/v1/media/${videoUrl}`}
                                        >
                                          Trình duyệt không hỗ trợ xem trước video.
                                        </video>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 text-center bg-white transition-all">
                                      <Video className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                                      <p className="text-xs font-semibold text-slate-700">Tải lên video bài giảng</p>
                                      <p className="text-[11px] text-slate-400 mt-0.5">MP4, WebM, MOV (Tải trực tiếp lên Cloudflare R2)</p>
                                      <label className="mt-3 inline-block cursor-pointer bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-sm">
                                        {isVideoUploading ? `Đang tải lên R2 (${videoUploadProgress}%)...` : 'Chọn tệp video từ máy'}
                                        <input type="file" accept="video/*" className="hidden" onChange={handleVideoUpload} />
                                      </label>
                                    </div>
                                  )
                                ) : (
                                  <div className="space-y-2">
                                    <Input
                                      type="text"
                                      placeholder="https://www.youtube.com/watch?v=... hoặc link video MP4 trực tiếp"
                                      value={videoUrl}
                                      onChange={(e) => setVideoUrl(e.target.value)}
                                      className="bg-white rounded-lg h-9 text-xs"
                                    />
                                    {videoUrl && (
                                      <div className="aspect-video w-full rounded-lg overflow-hidden bg-black max-h-[200px]">
                                        {(() => {
                                          const ytMatch = videoUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
                                          if (ytMatch && ytMatch[1]) {
                                            return (
                                              <iframe
                                                className="w-full h-full aspect-video"
                                                src={`https://www.youtube.com/embed/${ytMatch[1]}`}
                                                title="Xem trước YouTube"
                                                allowFullScreen
                                              />
                                            );
                                          }
                                          return (
                                            <video
                                              controls
                                              className="w-full h-full object-contain"
                                              src={videoUrl.startsWith('http') || videoUrl.startsWith('/') ? videoUrl : `/api/v1/media/${videoUrl}`}
                                            />
                                          );
                                        })()}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : lessonType === 'article' && (
                              <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                  <label className="font-semibold text-slate-700 block">Hình thức bài đọc / Tài liệu</label>
                                  <div className="flex bg-slate-200/80 p-0.5 rounded-lg text-[11px] font-semibold">
                                    <button
                                      type="button"
                                      onClick={() => setDocSourceType('file')}
                                      className={`px-2.5 py-1 rounded-md transition-all ${
                                        docSourceType === 'file'
                                          ? 'bg-white text-blue-600 shadow-sm'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Đính kèm File (PDF/DOCX)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDocSourceType('text')}
                                      className={`px-2.5 py-1 rounded-md transition-all ${
                                        docSourceType === 'text'
                                          ? 'bg-white text-blue-600 shadow-sm'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Soạn văn bản trực tiếp
                                    </button>
                                  </div>
                                </div>

                                {docSourceType === 'file' ? (
                                  <div className="space-y-2">
                                    {docFileUrl ? (
                                      <div className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-xl">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <Paperclip className="w-4 h-4 text-blue-600 shrink-0" />
                                          <span className="text-xs font-semibold text-slate-800 truncate">{docFileName || 'Tài liệu đính kèm'}</span>
                                        </div>
                                        <label className="text-[11px] text-blue-600 hover:underline cursor-pointer">
                                          Thay file khác
                                          <input type="file" accept=".pdf,.doc,.docx,.txt" className="hidden" onChange={handleDocFileUpload} />
                                        </label>
                                      </div>
                                    ) : (
                                      <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-5 text-center bg-white">
                                        <Paperclip className="w-6 h-6 mx-auto text-slate-400 mb-1" />
                                        <p className="text-xs font-medium text-slate-700">Tải lên tài liệu học tập (PDF, DOCX, TXT)</p>
                                        <label className="mt-2 inline-block cursor-pointer bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold">
                                          {isDocUploading ? `Đang tải (${docUploadProgress}%)...` : 'Chọn file tài liệu'}
                                          <input type="file" accept=".pdf,.doc,.docx,.txt" className="hidden" onChange={handleDocFileUpload} />
                                        </label>
                                      </div>
                                    )}

                                    <div>
                                      <label className="font-semibold text-slate-700 block mb-1">
                                        Ghi chú / Hướng dẫn thêm cho tài liệu (tùy chọn)
                                      </label>
                                      <textarea
                                        rows={2}
                                        placeholder="Ví dụ: Vui lòng đọc kỹ tài liệu PDF đính kèm trước khi làm bài tập thực hành..."
                                        value={articleText}
                                        onChange={(e) => setArticleText(e.target.value)}
                                        className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-blue-500 focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <label className="font-semibold text-slate-700 block mb-1">
                                      Nội dung bài đọc (Hỗ trợ định dạng HTML/Text)
                                    </label>
                                    <textarea
                                      rows={5}
                                      placeholder="Nhập nội dung hướng dẫn bài học..."
                                      value={articleText}
                                      onChange={(e) => setArticleText(e.target.value)}
                                      className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-blue-500 focus:outline-none"
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 pt-2">
                            <Button
                              size="sm"
                              onClick={handleDraftSaveLesson}
                              disabled={!lessonTitle.trim()}
                              className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold"
                            >
                              {editingLessonId ? 'Cập nhật bài học' : 'Thêm bài học'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={handleCancelLessonForm}
                              className="text-xs text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg"
                            >
                              Hủy
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleStartAddLesson(section._id)}
                          className="w-full mt-2 border-dashed border-slate-300 hover:border-blue-400 hover:text-blue-600 text-slate-600 text-xs rounded-xl"
                        >
                          <Plus className="w-3.5 h-3.5 mr-1" /> Thêm bài học vào chương này
                        </Button>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
