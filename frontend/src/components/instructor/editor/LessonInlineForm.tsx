import { useEffect, useRef, useState } from 'react';
import apiClient, { parseErrorMessage } from '@/services/api';
import { uploadService } from '@/services/upload.service';
import { quizService, type QuizQuestionItem } from '@/services/quiz.service';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Edit, FileVideo, Lock, Paperclip, Video, X } from 'lucide-react';
import type { DraftLesson } from './editor.types';
import { extractVideoDurationFromFile } from './editor.utils';
import { QuizQuestionEditor } from './QuizQuestionEditor';

interface LessonInlineFormProps {
  sectionIndex: number;
  realCourseId?: string;
  editingLesson: DraftLesson | null;
  hasExistingQuizInSection: boolean;
  isParentUploading: boolean;
  onUploadingChange: (uploading: boolean) => void;
  onSave: (lessonData: DraftLesson) => void;
  onCancel: () => void;
}

const DEFAULT_QUIZ_QUESTIONS: QuizQuestionItem[] = [
  {
    question: 'Câu hỏi trắc nghiệm 1',
    options: ['Đáp án A (Đúng)', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
    correctOption: 0,
    explanation: 'Giải thích cho đáp án đúng...',
  },
];

function isExternalVideoUrl(vUrl: string): boolean {
  return (
    vUrl.includes('youtube.com') ||
    vUrl.includes('youtu.be') ||
    (vUrl.startsWith('http') &&
      !vUrl.includes('/media/') &&
      !vUrl.includes('r2.cloudflarestorage.com'))
  );
}

export function LessonInlineForm({
  sectionIndex,
  realCourseId,
  editingLesson,
  hasExistingQuizInSection,
  isParentUploading,
  onUploadingChange,
  onSave,
  onCancel,
}: LessonInlineFormProps) {
  const initialVideoUrl = editingLesson?.type === 'video' ? editingLesson.content?.videoUrl || '' : '';
  const initialIsExternal = initialVideoUrl ? isExternalVideoUrl(initialVideoUrl) : false;

  const [lessonTitle, setLessonTitle] = useState(editingLesson?.title || '');
  const [lessonType, setLessonType] = useState<DraftLesson['type']>(
    editingLesson?.type || 'video'
  );
  const [lessonIsPreview, setLessonIsPreview] = useState(
    editingLesson?.type === 'quiz' ? false : Boolean(editingLesson?.isPreview)
  );

  // Video state
  const [videoUrl, setVideoUrl] = useState(initialVideoUrl);
  const [videoSourceType, setVideoSourceType] = useState<'upload' | 'url'>(
    initialIsExternal ? 'url' : 'upload'
  );
  const [videoFileName, setVideoFileName] = useState(
    initialVideoUrl ? 'Video bài giảng đã tải lên' : ''
  );
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [isVideoUploading, setIsVideoUploading] = useState(false);
  const [videoPreviewBlobUrl, setVideoPreviewBlobUrl] = useState('');
  const [signedPreviewUrl, setSignedPreviewUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState<number | undefined>(
    editingLesson?.content?.videoDuration ?? editingLesson?.content?.duration
  );
  const videoBlobRef = useRef('');
  const videoUploadAbortRef = useRef<AbortController | null>(null);

  // Document / Article state
  const [articleText, setArticleText] = useState(editingLesson?.content?.text || '');
  const [docFileUrl, setDocFileUrl] = useState(editingLesson?.content?.fileUrl || '');
  const [docFileName, setDocFileName] = useState(editingLesson?.content?.fileName || '');
  const [docFileSize, setDocFileSize] = useState<number>(editingLesson?.content?.fileSize || 0);
  const [docFileType, setDocFileType] = useState(editingLesson?.content?.fileType || '');
  const [docSourceType, setDocSourceType] = useState<'file' | 'text'>(
    editingLesson?.content?.fileUrl ? 'file' : 'text'
  );
  const [docUploadProgress, setDocUploadProgress] = useState(0);
  const [isDocUploading, setIsDocUploading] = useState(false);

  // Quiz state
  const [quizPassingScore, setQuizPassingScore] = useState<number>(
    editingLesson?.quizPassingScore ?? 90
  );
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>(
    editingLesson?.quizQuestions && editingLesson.quizQuestions.length > 0
      ? editingLesson.quizQuestions
      : DEFAULT_QUIZ_QUESTIONS
  );

  const revokeVideoBlob = () => {
    if (videoBlobRef.current) {
      URL.revokeObjectURL(videoBlobRef.current);
      videoBlobRef.current = '';
    }
    setVideoPreviewBlobUrl('');
  };

  // Cleanup blob URL & abort active upload on unmount
  useEffect(() => {
    return () => {
      videoUploadAbortRef.current?.abort();
      videoUploadAbortRef.current = null;
      if (videoBlobRef.current) {
        URL.revokeObjectURL(videoBlobRef.current);
        videoBlobRef.current = '';
      }
      onUploadingChange(false);
    };
  }, [onUploadingChange]);

  // Nạp Signed Stream URL cho video nội bộ hoặc bộ câu hỏi Quiz khi chỉnh sửa bài học đã lưu
  useEffect(() => {
    if (!editingLesson || editingLesson.isNew || editingLesson._id.startsWith('temp-')) return;
    let cancelled = false;

    if (editingLesson.type === 'video') {
      const vUrl = editingLesson.content?.videoUrl || '';
      if (vUrl && !isExternalVideoUrl(vUrl)) {
        apiClient
          .get(`/lessons/${editingLesson._id}/stream`)
          .then((streamRes: any) => {
            if (cancelled) return;
            const streamUrl = streamRes?.data?.streamUrl || streamRes?.streamUrl;
            if (streamUrl) setSignedPreviewUrl(streamUrl);
          })
          .catch(() => {
            // Không chặn chỉnh sửa nếu chưa có token stream tạm thời
          });
      }
    } else if (
      editingLesson.type === 'quiz' &&
      (!editingLesson.quizQuestions || editingLesson.quizQuestions.length === 0)
    ) {
      quizService
        .getQuiz(editingLesson._id)
        .then((quizRes) => {
          if (cancelled) return;
          if (quizRes?.passingScore !== undefined) {
            setQuizPassingScore(quizRes.passingScore);
          }
          if (quizRes?.questions?.length > 0) {
            setQuizQuestions(quizRes.questions);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            toast.error(parseErrorMessage(err) || 'Không thể tải bộ câu hỏi Quiz');
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [editingLesson]);

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!['.mp4', '.webm', '.mov'].includes(ext)) {
      toast.warning('Định dạng video không hỗ trợ. Chỉ chấp nhận .mp4, .webm, .mov');
      e.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024 * 1024) {
      toast.warning('Kích thước video không được vượt quá 2GB');
      e.target.value = '';
      return;
    }

    videoUploadAbortRef.current?.abort();
    const abortController = new AbortController();
    videoUploadAbortRef.current = abortController;

    revokeVideoBlob();
    setSignedPreviewUrl('');
    const localBlobUrl = URL.createObjectURL(file);
    videoBlobRef.current = localBlobUrl;
    setVideoPreviewBlobUrl(localBlobUrl);

    extractVideoDurationFromFile(file).then((dur) => {
      if (dur) setVideoDuration(dur);
    });

    setIsVideoUploading(true);
    onUploadingChange(true);
    setVideoUploadProgress(0);
    setVideoFileName(file.name);
    try {
      const res = await uploadService.uploadVideoDirectToR2(
        file,
        realCourseId,
        (pct) => {
          setVideoUploadProgress(pct);
        },
        abortController.signal
      );
      setVideoUrl(res.url);
      toast.success(
        res.mode === 'r2'
          ? 'Đã tải video trực tiếp lên Cloudflare R2 thành công!'
          : 'Đã tải video bài giảng lên thành công!'
      );
    } catch (err: any) {
      if (
        err?.name === 'CanceledError' ||
        err?.code === 'ERR_CANCELED' ||
        abortController.signal.aborted
      ) {
        revokeVideoBlob();
        setVideoUrl('');
        setVideoFileName('');
        toast.info('Đã hủy quá trình tải video lên.');
      } else {
        revokeVideoBlob();
        toast.error(parseErrorMessage(err) || 'Lỗi upload video');
      }
    } finally {
      if (videoUploadAbortRef.current === abortController) {
        videoUploadAbortRef.current = null;
      }
      setIsVideoUploading(false);
      onUploadingChange(false);
    }
  };

  const handleCancelVideoUpload = () => {
    if (videoUploadAbortRef.current) {
      videoUploadAbortRef.current.abort();
      videoUploadAbortRef.current = null;
    }
  };

  const handleDocFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.warning('Kích thước tài liệu không được vượt quá 20MB');
      e.target.value = '';
      return;
    }
    setIsDocUploading(true);
    onUploadingChange(true);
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
      toast.success('Đã tải tài liệu đính kèm lên thành công');
    } catch (err: any) {
      toast.error(parseErrorMessage(err) || 'Lỗi upload tài liệu');
    } finally {
      setIsDocUploading(false);
      onUploadingChange(false);
    }
  };

  const handleSubmit = () => {
    if (!lessonTitle.trim()) return;

    if (lessonType === 'quiz') {
      if (hasExistingQuizInSection) {
        toast.warning('Mỗi chương học chỉ được phép có tối đa 01 bài kiểm tra (Quiz).');
        return;
      }
      const parsedPassing = Number(quizPassingScore);
      if (!Number.isFinite(parsedPassing) || parsedPassing < 50 || parsedPassing > 100) {
        toast.warning('Điểm đạt tối thiểu của bài Quiz phải từ 50% đến 100%.');
        return;
      }
      if (!quizQuestions.length) {
        toast.warning('Bài kiểm tra Quiz phải có ít nhất 1 câu hỏi.');
        return;
      }
      for (let i = 0; i < quizQuestions.length; i++) {
        const q = quizQuestions[i];
        if (!q.question.trim()) {
          toast.warning(`Câu hỏi số ${i + 1} không được để trống nội dung.`);
          return;
        }
        if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
          toast.warning(`Câu hỏi số ${i + 1} phải có từ 2 đến 6 đáp án lựa chọn.`);
          return;
        }
        if (q.options.some((opt) => !opt.trim())) {
          toast.warning(`Câu hỏi số ${i + 1} có đáp án đang để trống.`);
          return;
        }
      }
    }

    const isReadingLesson =
      lessonType === 'article' || lessonType === 'document' || lessonType === 'text';

    const lessonData: DraftLesson = {
      _id: editingLesson?._id || `temp-les-${Date.now()}`,
      title: lessonTitle.trim(),
      type: lessonType,
      isPreview: lessonType === 'quiz' ? false : lessonIsPreview,
      content: {
        videoUrl: lessonType === 'video' ? videoUrl : undefined,
        videoProvider:
          lessonType === 'video' ? (videoSourceType === 'upload' ? 'upload' : 'youtube') : undefined,
        videoDuration: lessonType === 'video' ? videoDuration : undefined,
        text: isReadingLesson ? articleText : undefined,
        fileUrl: isReadingLesson ? (docSourceType === 'file' ? docFileUrl : undefined) : undefined,
        fileName: isReadingLesson ? (docSourceType === 'file' ? docFileName : undefined) : undefined,
        fileSize: isReadingLesson ? (docSourceType === 'file' ? docFileSize : undefined) : undefined,
        fileType: isReadingLesson ? (docSourceType === 'file' ? docFileType : undefined) : undefined,
      },
      quizQuestions: lessonType === 'quiz' ? quizQuestions : undefined,
      quizPassingScore: lessonType === 'quiz' ? Number(quizPassingScore) : undefined,
      isNew: !editingLesson,
      isModified: Boolean(editingLesson),
    };

    onSave(lessonData);
  };

  const isUploadingAny = isParentUploading || isVideoUploading || isDocUploading;

  return (
    <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-4 space-y-3 mt-3 shadow-inner">
      <div className="flex items-center justify-between">
        <h5 className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
          <Edit className="w-3.5 h-3.5 text-blue-600" />
          {editingLesson
            ? 'Chỉnh sửa bài học'
            : `Thêm bài học mới vào Chương ${sectionIndex + 1}`}
        </h5>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCancel}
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
                const nextType = e.target.value as DraftLesson['type'];
                setLessonType(nextType);
                if (nextType === 'quiz') {
                  setLessonIsPreview(false);
                }
              }}
              className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-medium text-slate-800"
            >
              <option value="video">Bài giảng Video (YouTube / MP4)</option>
              <option value="article">Bài đọc &amp; Tài liệu (PDF / DOCX / Text)</option>
              {lessonType === 'document' && (
                <option value="document">Tài liệu đính kèm (Định dạng Document)</option>
              )}
              {lessonType === 'text' && (
                <option value="text">Bài đọc văn bản (Định dạng Text)</option>
              )}
              <option value="quiz" disabled={hasExistingQuizInSection}>
                {hasExistingQuizInSection
                  ? 'Bài kiểm tra (Quiz) - Chương này đã có 1 bài'
                  : 'Bài kiểm tra trắc nghiệm (Quiz chương)'}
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

        {/* Quiz Question Editor */}
        {lessonType === 'quiz' && (
          <QuizQuestionEditor
            quizPassingScore={quizPassingScore}
            onPassingScoreChange={setQuizPassingScore}
            quizQuestions={quizQuestions}
            setQuizQuestions={setQuizQuestions}
          />
        )}

        {/* Video vs Document/Article */}
        {lessonType === 'video' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-700 block">Nguồn Video bài giảng</label>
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
                  onClick={() => {
                    revokeVideoBlob();
                    setSignedPreviewUrl('');
                    setVideoSourceType('url');
                  }}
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
              videoPreviewBlobUrl || videoUrl ? (
                <div className="space-y-2 bg-slate-900 rounded-xl p-3 border border-slate-800 text-white">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-700">
                    <div className="flex items-center gap-1.5 truncate">
                      <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                      <span className="truncate font-medium">
                        {videoFileName || 'Video bài giảng'}
                      </span>
                      <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full font-semibold">
                        {isVideoUploading ? `Đang tải (${videoUploadProgress}%)` : 'Cloudflare R2'}
                      </span>
                      {videoDuration ? (
                        <span className="text-[10px] text-slate-400 font-normal">
                          ({Math.floor(videoDuration / 60)}:
                          {String(videoDuration % 60).padStart(2, '0')})
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isVideoUploading ? (
                        <button
                          type="button"
                          onClick={handleCancelVideoUpload}
                          className="text-[11px] bg-red-600 hover:bg-red-700 text-white px-2.5 py-1 rounded-lg font-semibold transition-colors"
                        >
                          Hủy tải lên
                        </button>
                      ) : (
                        <label className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 rounded-lg cursor-pointer border border-slate-700 transition-colors">
                          Đổi video khác
                          <input
                            type="file"
                            accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                            className="hidden"
                            onChange={handleVideoUpload}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  {isVideoUploading && (
                    <div className="space-y-1">
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-500 transition-all duration-200"
                          style={{ width: `${videoUploadProgress}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-slate-400 text-right">
                        Đang tải lên Cloudflare R2: {videoUploadProgress}%
                      </p>
                    </div>
                  )}

                  <div className="aspect-video w-full rounded-lg overflow-hidden bg-black max-h-[220px]">
                    {videoPreviewBlobUrl || signedPreviewUrl || videoUrl.startsWith('http') ? (
                      <video
                        controls
                        className="w-full h-full object-contain"
                        src={
                          videoPreviewBlobUrl ||
                          signedPreviewUrl ||
                          (videoUrl.startsWith('http') || videoUrl.startsWith('/')
                            ? videoUrl
                            : `/api/v1/media/${videoUrl}`)
                        }
                        onLoadedMetadata={(e) => {
                          const dur = Math.round(e.currentTarget.duration);
                          if (Number.isFinite(dur) && dur > 0) {
                            setVideoDuration(dur);
                          }
                        }}
                      >
                        Trình duyệt không hỗ trợ xem trước video.
                      </video>
                    ) : (
                      <div className="w-full h-full min-h-[140px] flex items-center justify-center text-xs text-slate-400 px-4 text-center">
                        Video đã được lưu an toàn trên Cloudflare R2. Bạn có thể bấm &ldquo;Xem
                        thử&rdquo; khóa học để phát qua luồng Stream bảo mật.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 text-center bg-white transition-all">
                  <Video className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                  <p className="text-xs font-semibold text-slate-700">Tải lên video bài giảng</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    MP4, WebM, MOV (Tải trực tiếp lên Cloudflare R2)
                  </p>
                  <label className="mt-3 inline-block cursor-pointer bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-sm">
                    {isVideoUploading
                      ? `Đang tải lên R2 (${videoUploadProgress}%)...`
                      : 'Chọn tệp video từ máy'}
                    <input
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={handleVideoUpload}
                    />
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
                      const ytMatch = videoUrl.match(
                        /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/
                      );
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
                          src={
                            videoUrl.startsWith('http') || videoUrl.startsWith('/')
                              ? videoUrl
                              : `/api/v1/media/${videoUrl}`
                          }
                        />
                      );
                    })()}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          (lessonType === 'article' || lessonType === 'document' || lessonType === 'text') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-700 block">
                  Hình thức bài đọc / Tài liệu
                </label>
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
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {docFileName || 'Tài liệu đính kèm'}
                        </span>
                      </div>
                      <label className="text-[11px] text-blue-600 hover:underline cursor-pointer">
                        Thay file khác
                        <input
                          type="file"
                          accept=".pdf,.docx,.txt"
                          className="hidden"
                          onChange={handleDocFileUpload}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-5 text-center bg-white">
                      <Paperclip className="w-6 h-6 mx-auto text-slate-400 mb-1" />
                      <p className="text-xs font-medium text-slate-700">
                        Tải lên tài liệu học tập (PDF, DOCX, TXT - tối đa 20MB)
                      </p>
                      <label className="mt-2 inline-block cursor-pointer bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold">
                        {isDocUploading ? `Đang tải (${docUploadProgress}%)...` : 'Chọn file tài liệu'}
                        <input
                          type="file"
                          accept=".pdf,.docx,.txt"
                          className="hidden"
                          onChange={handleDocFileUpload}
                        />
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
          )
        )}
      </div>

      <div className="flex items-center gap-2 pt-2">
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={!lessonTitle.trim() || isUploadingAny}
          className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold"
        >
          {isUploadingAny
            ? 'Đang tải tệp...'
            : editingLesson
            ? 'Cập nhật bài học'
            : 'Thêm bài học'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="text-xs text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg"
        >
          Hủy
        </Button>
      </div>
    </div>
  );
}
