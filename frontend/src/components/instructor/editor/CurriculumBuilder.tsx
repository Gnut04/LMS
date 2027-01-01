import { useMemo, useState } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ArrowDown,
  ArrowUp,
  Edit,
  FileText,
  HelpCircle,
  Layers,
  PlayCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import type { DraftLesson, DraftSection } from './editor.types';
import { LessonInlineForm } from './LessonInlineForm';

interface CurriculumBuilderProps {
  realCourseId?: string;
  curriculumDraft: DraftSection[];
  isParentUploading: boolean;
  onLessonUploadingChange: (uploading: boolean) => void;
  onAddSection: (title: string) => void;
  onUpdateSectionTitle: (sectionId: string, title: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onMoveSection: (secIdx: number, direction: -1 | 1) => void;
  onMoveLesson: (sectionId: string, lesIdx: number, direction: -1 | 1) => void;
  onSaveLesson: (sectionId: string, lessonData: DraftLesson, editingLessonId: string | null) => void;
  onDeleteLesson: (sectionId: string, lessonId: string, targetTitle: string) => void;
}

export function CurriculumBuilder({
  realCourseId,
  curriculumDraft,
  isParentUploading,
  onLessonUploadingChange,
  onAddSection,
  onUpdateSectionTitle,
  onDeleteSection,
  onMoveSection,
  onMoveLesson,
  onSaveLesson,
  onDeleteLesson,
}: CurriculumBuilderProps) {
  // Section inline form state
  const [isAddingSection, setIsAddingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionTitle, setEditingSectionTitle] = useState('');

  // Active LessonInlineForm state
  const [activeSectionIdForLesson, setActiveSectionIdForLesson] = useState<string | null>(null);
  const [editingLesson, setEditingLesson] = useState<DraftLesson | null>(null);

  // Kiểm tra xem chương đang soạn thảo đã có bài kiểm tra (Quiz) hay chưa (tối đa 1 Quiz / chương)
  const hasExistingQuizInActiveSection = useMemo(() => {
    if (!activeSectionIdForLesson) return false;
    const activeSec = curriculumDraft.find((s) => s._id === activeSectionIdForLesson);
    if (!activeSec) return false;
    return Boolean(
      activeSec.lessons?.find((l) => l.type === 'quiz' && l._id !== editingLesson?._id)
    );
  }, [curriculumDraft, activeSectionIdForLesson, editingLesson?._id]);

  const handleConfirmAddSection = () => {
    if (!newSectionTitle.trim()) return;
    onAddSection(newSectionTitle.trim());
    setNewSectionTitle('');
    setIsAddingSection(false);
  };

  const handleConfirmUpdateSectionTitle = (sectionId: string) => {
    if (!editingSectionTitle.trim()) return;
    onUpdateSectionTitle(sectionId, editingSectionTitle.trim());
    setEditingSectionId(null);
    setEditingSectionTitle('');
  };

  const handleCloseLessonForm = () => {
    setActiveSectionIdForLesson(null);
    setEditingLesson(null);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
        <div>
          <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-600" />
            Nội dung chương trình học
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Xây dựng các chương học và bài giảng. Nhấn <strong>"Lưu thay đổi"</strong> ở góc trên
            để lưu lại.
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
                if (e.key === 'Enter') handleConfirmAddSection();
                if (e.key === 'Escape') setIsAddingSection(false);
              }}
            />
            <Button
              onClick={handleConfirmAddSection}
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
        <Accordion
          type="multiple"
          defaultValue={curriculumDraft.map((_, i) => `sec-${i}`)}
          className="space-y-4"
        >
          {curriculumDraft.map((section, secIdx) => (
            <AccordionItem
              key={section._id}
              value={`sec-${secIdx}`}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm"
            >
              <AccordionTrigger className="hover:no-underline px-5 py-4 bg-slate-50/80 border-b border-slate-100">
                {editingSectionId === section._id ? (
                  <div
                    className="flex items-center gap-2 w-full pr-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="font-bold text-sm text-slate-900 shrink-0">
                      {secIdx + 1}.
                    </span>
                    <Input
                      type="text"
                      value={editingSectionTitle}
                      onChange={(e) => setEditingSectionTitle(e.target.value)}
                      className="h-8 text-xs bg-white flex-1"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleConfirmUpdateSectionTitle(section._id);
                        if (e.key === 'Escape') setEditingSectionId(null);
                      }}
                    />
                    <Button
                      size="sm"
                      onClick={() => handleConfirmUpdateSectionTitle(section._id)}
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
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-slate-500 font-normal mr-1">
                        {section.lessons?.length || 0} bài học
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={secIdx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveSection(secIdx, -1);
                        }}
                        className="h-7 w-7 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg disabled:opacity-30"
                        title="Di chuyển chương lên"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={secIdx === curriculumDraft.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveSection(secIdx, 1);
                        }}
                        className="h-7 w-7 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg disabled:opacity-30"
                        title="Di chuyển chương xuống"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </Button>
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
                          onDeleteSection(section._id);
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
                            Kiểm tra (≥ {lesson.quizPassingScore ?? 90}%)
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
                          disabled={lesIdx === 0}
                          onClick={() => onMoveLesson(section._id, lesIdx, -1)}
                          className="h-7 w-7 text-slate-400 hover:text-blue-600 rounded-lg disabled:opacity-30"
                          title="Di chuyển bài học lên"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={lesIdx === (section.lessons?.length || 1) - 1}
                          onClick={() => onMoveLesson(section._id, lesIdx, 1)}
                          className="h-7 w-7 text-slate-400 hover:text-blue-600 rounded-lg disabled:opacity-30"
                          title="Di chuyển bài học xuống"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setActiveSectionIdForLesson(section._id);
                            setEditingLesson(lesson);
                          }}
                          className="h-7 w-7 text-slate-400 hover:text-blue-600 rounded-lg"
                          title="Chỉnh sửa bài học"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => onDeleteLesson(section._id, lesson._id, lesson.title)}
                          className="h-7 w-7 text-slate-400 hover:text-red-600 rounded-lg"
                          title="Xóa bài học"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Inline Form thêm / sửa bài học */}
                {activeSectionIdForLesson === section._id ? (
                  <LessonInlineForm
                    key={editingLesson?._id || `new-${section._id}`}
                    sectionIndex={secIdx}
                    realCourseId={realCourseId}
                    editingLesson={editingLesson}
                    hasExistingQuizInSection={hasExistingQuizInActiveSection}
                    isParentUploading={isParentUploading}
                    onUploadingChange={onLessonUploadingChange}
                    onSave={(lessonData) => {
                      onSaveLesson(section._id, lessonData, editingLesson?._id || null);
                      handleCloseLessonForm();
                    }}
                    onCancel={handleCloseLessonForm}
                  />
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActiveSectionIdForLesson(section._id);
                      setEditingLesson(null);
                    }}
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
  );
}
