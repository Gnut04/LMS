import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { formatLessonDuration } from '@/utils/duration';
import { CheckCircle2, FileText, HelpCircle, Lock, PlayCircle, Unlock } from 'lucide-react';

interface CourseCurriculumPreviewProps {
  syllabus: any[];
  completedLessonIds: string[];
  isEnrolled: boolean;
  canInspectCourse: boolean;
  onLessonClick: (lesson: any) => void;
}

export function CourseCurriculumPreview({
  syllabus,
  completedLessonIds,
  isEnrolled,
  canInspectCourse,
  onLessonClick,
}: CourseCurriculumPreviewProps) {
  return (
    <div>
      <h2 className="text-2xl font-bold mb-6">Nội dung khóa học</h2>
      <div className="bg-white border rounded-xl shadow-sm overflow-hidden p-6">
        {syllabus.length === 0 ? (
          <p className="text-gray-500 text-sm">Chưa có nội dung bài học.</p>
        ) : (
          <Accordion type="multiple" className="w-full">
            {syllabus.map((section: any, index: number) => (
              <AccordionItem key={section._id} value={`item-${index}`}>
                <AccordionTrigger className="hover:no-underline hover:bg-gray-50 px-4 rounded-md">
                  <div className="flex justify-between w-full pr-4 text-left font-semibold text-base">
                    <span>{section.title}</span>
                    <span className="text-sm font-normal text-gray-500">
                      {section.lessons?.length || 0} bài học
                    </span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pt-2 pb-4">
                  <ul className="space-y-1">
                    {section.lessons?.map((lesson: any) => {
                      const isDone = completedLessonIds.includes(lesson._id);
                      return (
                        <li
                          key={lesson._id}
                          onClick={() => onLessonClick(lesson)}
                          className="flex items-center justify-between py-3 px-4 hover:bg-blue-50/70 rounded-lg group cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            {isDone ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            ) : lesson.type === 'video' ? (
                              <PlayCircle className="w-4 h-4 text-gray-400 group-hover:text-blue-500 shrink-0" />
                            ) : lesson.type === 'quiz' ? (
                              <HelpCircle className="w-4 h-4 text-amber-500 group-hover:text-amber-600 shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 text-gray-400 group-hover:text-blue-500 shrink-0" />
                            )}
                            <span className="text-gray-800 font-medium group-hover:text-blue-600 transition-colors">
                              {lesson.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-gray-400 shrink-0">
                            {lesson.type === 'quiz' ? (
                              <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded font-bold">
                                Bài kiểm tra
                              </span>
                            ) : lesson.isPreview ? (
                              <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded font-medium">
                                Học thử
                              </span>
                            ) : isEnrolled || canInspectCourse ? (
                              <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-amber-500" />
                            )}
                            <span>
                              {lesson.type === 'video'
                                ? formatLessonDuration(
                                    lesson.content?.videoDuration ?? lesson.content?.duration
                                  ) || 'Video'
                                : lesson.type === 'quiz'
                                ? 'Trắc nghiệm'
                                : 'Bài đọc'}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>
    </div>
  );
}
