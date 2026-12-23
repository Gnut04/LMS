import { Link } from 'react-router-dom';
import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Home, Compass, FileQuestion } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 text-center shadow-sm space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto">
            <FileQuestion className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <p className="text-5xl font-extrabold text-blue-600 tracking-tight">404</p>
            <h1 className="text-xl font-bold text-slate-900">Không tìm thấy trang</h1>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi. Vui lòng quay lại trang chủ hoặc khám phá các khóa học đang mở.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link to="/" className="w-full sm:w-auto">
              <Button className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-5 h-10">
                <Home className="w-4 h-4 mr-1.5" />
                Về Trang chủ
              </Button>
            </Link>
            <Link to="/explore" className="w-full sm:w-auto">
              <Button
                variant="outline"
                className="w-full border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold px-5 h-10"
              >
                <Compass className="w-4 h-4 mr-1.5" />
                Khám phá khóa học
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
