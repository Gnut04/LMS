import DOMPurify from 'dompurify';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { resolveSafeFileUrl } from './player.utils';

interface DocumentLessonViewerProps {
  lesson: any;
}

export function DocumentLessonViewer({ lesson }: DocumentLessonViewerProps) {
  const rawUrl = lesson.content?.fileUrl;
  const resolvedUrl = resolveSafeFileUrl(rawUrl);

  return (
    <div className="p-4 sm:p-6 max-w-5xl w-full text-slate-100 overflow-y-auto max-h-[75vh] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2 text-blue-400 font-semibold text-xs uppercase tracking-wider mb-1">
            <FileText className="w-4 h-4" />
            <span>Bài đọc &amp; Tài liệu học tập</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">{lesson.title}</h2>
        </div>

        {resolvedUrl && (
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={resolvedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-medium transition-colors"
              title="Mở tài liệu trong tab mới"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Mở tab mới
            </a>
            <a
              href={resolvedUrl}
              download={lesson.content?.fileName || 'tai-lieu'}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Tải về
            </a>
          </div>
        )}
      </div>

      {/* Inline Document Reader Viewer */}
      {resolvedUrl &&
        (() => {
          const fileName = lesson.content?.fileName || rawUrl;
          const lowerName = String(fileName).toLowerCase();
          const isPdf = lowerName.endsWith('.pdf') || resolvedUrl.toLowerCase().includes('.pdf');
          const isDocx = lowerName.endsWith('.docx') || lowerName.endsWith('.doc');

          // Nếu là Word DOC/DOCX và URL là public http -> dùng Microsoft Office Web Viewer
          const isHttpPublic =
            resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://');
          const officeViewerUrl = isHttpPublic
            ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(resolvedUrl)}`
            : null;

          return (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
              <div className="bg-slate-850 px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                <div className="flex items-center gap-2 truncate">
                  <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-semibold text-white truncate">{fileName}</span>
                  {lesson.content?.fileSize && (
                    <span className="text-[11px] text-slate-400 shrink-0">
                      ({(lesson.content.fileSize / 1024 / 1024).toFixed(2)} MB)
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium shrink-0">
                  {isPdf
                    ? 'Trình đọc PDF trực tiếp'
                    : isDocx
                    ? 'Tài liệu Word'
                    : 'Văn bản đính kèm'}
                </span>
              </div>

              {/* Frame hiển thị trực tiếp nội dung */}
              <div className="w-full h-[620px] bg-slate-950 flex items-center justify-center">
                {isPdf ? (
                  <iframe
                    src={`${resolvedUrl}#toolbar=1&navpanes=1&scrollbar=1`}
                    className="w-full h-full border-0 rounded-b-2xl bg-white"
                    title={fileName}
                  />
                ) : isDocx && officeViewerUrl ? (
                  <iframe
                    src={officeViewerUrl}
                    className="w-full h-full border-0 rounded-b-2xl bg-white"
                    title={fileName}
                  />
                ) : (
                  <div className="p-8 text-center space-y-4 max-w-md">
                    <div className="w-14 h-14 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center mx-auto">
                      <FileText className="w-7 h-7" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-base mb-1">{fileName}</h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {isDocx
                          ? 'Tệp Word (.doc/.docx) có thể mở trực tiếp trong phần mềm văn phòng của bạn hoặc xem qua tab mới.'
                          : 'Tài liệu đã sẵn sàng để học viên nghiên cứu.'}
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <a
                        href={resolvedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" /> Mở toàn màn hình
                      </a>
                      <a
                        href={resolvedUrl}
                        download={fileName}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow transition-colors"
                      >
                        <Download className="w-4 h-4" /> Tải về máy
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {/* Text Content / Ghi chú đính kèm */}
      {lesson.content?.text ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            {lesson.content?.fileUrl ? 'Hướng dẫn & Ghi chú bài giảng:' : 'Nội dung bài học:'}
          </h3>
          <div
            className="prose prose-invert max-w-none text-slate-300 leading-relaxed text-sm bg-slate-900/70 p-6 rounded-2xl border border-slate-800"
            dangerouslySetInnerHTML={{
              __html: DOMPurify.sanitize(lesson.content.text, {
                ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/)/i,
              }),
            }}
          />
        </div>
      ) : !lesson.content?.fileUrl ? (
        <p className="text-slate-400 italic text-sm">
          Chưa có nội dung văn bản cho bài học này.
        </p>
      ) : null}
    </div>
  );
}
