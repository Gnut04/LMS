import type { Dispatch, SetStateAction } from 'react';
import type { QuizQuestionItem } from '@/services/quiz.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HelpCircle, Plus, X } from 'lucide-react';

interface QuizQuestionEditorProps {
  quizPassingScore: number;
  onPassingScoreChange: (score: number) => void;
  quizQuestions: QuizQuestionItem[];
  setQuizQuestions: Dispatch<SetStateAction<QuizQuestionItem[]>>;
}

export function QuizQuestionEditor({
  quizPassingScore,
  onPassingScoreChange,
  quizQuestions,
  setQuizQuestions,
}: QuizQuestionEditorProps) {
  return (
    <div className="space-y-4 bg-amber-50/50 border border-amber-200/80 rounded-2xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h5 className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-amber-600" />
            Bộ câu hỏi trắc nghiệm ({quizQuestions.length} câu)
          </h5>
          <span className="text-[11px] text-amber-700">
            Học viên đạt từ <strong>{quizPassingScore}% điểm trở lên</strong> để hoàn thành bài kiểm
            tra.
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-amber-200 px-2.5 py-1 rounded-xl">
            <label className="text-[11px] font-semibold text-amber-900 whitespace-nowrap">
              Điểm đạt (%):
            </label>
            <input
              type="number"
              min={50}
              max={100}
              value={quizPassingScore}
              onChange={(e) => onPassingScoreChange(Number(e.target.value))}
              className="w-14 text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 text-center focus:outline-none"
            />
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
      </div>

      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
        {quizQuestions.map((q, qIndex) => (
          <div
            key={qIndex}
            className="p-3.5 bg-white border border-amber-200 rounded-xl space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-xs text-slate-800">Câu {qIndex + 1}:</span>
              {quizQuestions.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setQuizQuestions(quizQuestions.filter((_, idx) => idx !== qIndex))
                  }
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
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500 font-semibold">
                  Các đáp án lựa chọn (2–6 đáp án, chọn tròn cho đáp án đúng):
                </span>
                {q.options.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      setQuizQuestions((prev) =>
                        prev.map((item, idx) =>
                          idx === qIndex
                            ? {
                                ...item,
                                options: [
                                  ...item.options,
                                  `Đáp án ${String.fromCharCode(65 + item.options.length)}`,
                                ],
                              }
                            : item
                        )
                      )
                    }
                    className="text-[11px] text-amber-700 hover:text-amber-900 font-semibold"
                  >
                    + Thêm đáp án
                  </button>
                )}
              </div>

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
                    className="text-xs h-7 bg-slate-50 border-slate-200 flex-1"
                  />
                  {q.options.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQuizQuestions((prev) =>
                          prev.map((item, idx) => {
                            if (idx !== qIndex) return item;
                            const nextOptions = item.options.filter((_, oIdx) => oIdx !== optIndex);
                            let nextCorrect = item.correctOption ?? 0;
                            if (optIndex === nextCorrect) {
                              nextCorrect = 0;
                            } else if (optIndex < nextCorrect) {
                              nextCorrect = nextCorrect - 1;
                            }
                            if (nextCorrect >= nextOptions.length) {
                              nextCorrect = 0;
                            }
                            return {
                              ...item,
                              options: nextOptions,
                              correctOption: nextCorrect,
                            };
                          })
                        )
                      }
                      className="text-slate-400 hover:text-red-500 p-1"
                      title="Xóa đáp án này"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-1">
              <label className="text-[10px] text-slate-500 font-semibold block mb-1">
                Giải thích đáp án (hiển thị sau khi học viên nộp bài - tùy chọn):
              </label>
              <Input
                type="text"
                placeholder="Giải thích ngắn gọn vì sao đáp án này đúng..."
                value={q.explanation || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuizQuestions((prev) =>
                    prev.map((item, idx) =>
                      idx === qIndex ? { ...item, explanation: val } : item
                    )
                  );
                }}
                className="text-xs h-7 bg-amber-50/40 border-amber-200/80"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
