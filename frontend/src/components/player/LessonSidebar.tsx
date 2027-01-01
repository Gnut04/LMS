import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import type { SectionQuizUnlockInfo } from '@/services/enrollment.service';
import { formatLessonDuration } from '@/utils/duration';
import { CheckCircle2, FileText, HelpCircle, Lock, PlayCircle } from 'lucide-react';

interface LessonSidebarProps {
  isSidebarOpen: boolean;
  sections: any[];
  allLessonsCount: number;
  activeLessonId?: string;
  completedLessonIds: string[];
  sectionQuizStatusMap: Record<string, SectionQuizUnlockInfo>;
  isEnrolled: boolean;
  isInspectorMode: boolean;
  isLoadingProgress: boolean;
  togglingLessonId: string | null | undefined;
  onSelectLesson: (lessonId: string) => void;
  onToggleLessonComplete: (lessonId: string) => void;
}

export function LessonSidebar({
  isSidebarOpen,
  sections,
  allLessonsCount,
  activeLessonId,
  completedLessonIds,
  sectionQuizStatusMap,
  isEnrolled,
  isInspectorMode,
  isLoadingProgress,
  togglingLessonId,
  onSelectLesson,
  onToggleLessonComplete,
}: LessonSidebarProps) {
  return (
    <aside
      className={`fixed top-16 right-0 bottom-0 w-full sm:w-96 bg-white border-l border-slate-200 flex flex-col z-20 transition-transform duration-300 shadow-sm ${
        isSidebarOpen ? 'translate-x-0' : 'translate-x-full'
      }`}
    >
      <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
        <h3 className="font-bold text-slate-900 text-sm">Nội dung khóa học</h3>
        <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
          {completedLessonIds.length}/{allLessonsCount} bài
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        <Accordion type="multiple" defaultValue={sections.map((_: any, i: number) => `sec-${i}`)}>
          {sections.map((section: any, secIdx: number) => (
            <AccordionItem
              key={section._id}
              value={`sec-${secIdx}`}
              className="border-b border-slate-100"
            >
              <AccordionTrigger className="hover:no-underline hover:bg-slate-50 py-3 px-3 rounded-xl text-left text-xs font-bold text-slate-800">
                <div className="flex justify-between items-center w-full pr-2">
                  <span className="line-clamp-1">
                    {secIdx + 1}. {section.title}
                  </span>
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
                    const lessonSecId = String(lesson.sectionId || section._id || '');
                    const secQuizInfo = sectionQuizStatusMap[lessonSecId] || {
                      totalContentLessons: 0,
                      completedContentLessons: 0,
                      canTakeQuiz: true,
                    };
                    const isQuizPrerequisiteLocked =
                      lesson.type === 'quiz' &&
                      isEnrolled &&
                      !isInspectorMode &&
                      !isLoadingProgress &&
                      !secQuizInfo.canTakeQuiz;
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
                              onClick={() => onToggleLessonComplete(lesson._id)}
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
                            onClick={() => onSelectLesson(lesson._id)}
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
                                  {secQuizInfo.completedContentLessons}/{secQuizInfo.totalContentLessons} bài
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
  );
}
