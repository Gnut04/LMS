import { Link } from "react-router-dom";
import { Header } from "@/components/Header";
import { CourseCard } from "@/components/CourseCard";
import { Button } from "@/components/ui/button";
import { useQuery } from '@tanstack/react-query';
import { courseService } from '@/services/course.service';
import { 
  ArrowRight, 
  Award, 
  PlayCircle, 
  FileText, 
  MessageSquare, 
  ShieldCheck 
} from "lucide-react";

export function Home() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['publishedCourses', 'featured-home'],
    queryFn: () => courseService.getPublishedCourses({ sort: 'rating', limit: 8 })
  });

  const courses = data?.courses || [];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />
      
      <main className="flex-1">
        {/* Hero Section */}
        <section className="bg-gradient-to-b from-white via-blue-50/20 to-white border-b overflow-hidden">
          <div className="container mx-auto px-4 py-16 md:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              {/* Left Column: Heading & Single CTA */}
              <div className="lg:col-span-7 space-y-6">
                <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-slate-900 tracking-tight leading-[1.15]">
                  Học không giới hạn.<br/>
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700">
                    Xây dựng tương lai.
                  </span>
                </h1>

                <p className="text-base md:text-lg text-slate-600 leading-relaxed max-w-xl">
                  Trải nghiệm bài giảng Video tốc độ cao, nghiên cứu giáo trình tài liệu tương tác trực tiếp và làm bài kiểm tra đánh giá năng lực để hoàn thành khóa học.
                </p>

                <div className="pt-2">
                  <Link to="/explore">
                    <Button size="lg" className="bg-blue-600 hover:bg-blue-700 text-white text-base px-8 h-12 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center gap-2">
                      <span>Khám phá khóa học ngay</span>
                      <ArrowRight className="w-5 h-5" />
                    </Button>
                  </Link>
                </div>

                {/* Trust Badges */}
                <div className="pt-4 flex flex-wrap items-center gap-6 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Học thử miễn phí</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-500" />
                    <span>Đánh giá năng lực cuối khóa</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-blue-600" />
                    <span>Hỏi đáp cùng Giảng viên</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Feature Highlight Cards */}
              <div className="lg:col-span-5">
                <div className="relative">
                  {/* Decorative background glow */}
                  <div className="absolute -inset-1 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-3xl blur-xl opacity-20" />

                  <div className="relative bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-8 shadow-xl space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-rose-500" />
                        <div className="w-3 h-3 rounded-full bg-amber-500" />
                        <div className="w-3 h-3 rounded-full bg-emerald-500" />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        Trải nghiệm học tập
                      </span>
                    </div>

                    {/* Feature 1: Video HD Stream */}
                    <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-blue-50/50 border border-blue-100 hover:bg-blue-50 transition-colors">
                      <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <PlayCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Bài giảng Video chất lượng cao</h4>
                        <p className="text-xs text-slate-500 mt-0.5">Stream mượt mà, hỗ trợ tua timeline và học thử miễn phí.</p>
                      </div>
                    </div>

                    {/* Feature 2: Inline Documents */}
                    <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-100 hover:bg-emerald-50 transition-colors">
                      <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Đọc giáo trình PDF trực tiếp</h4>
                        <p className="text-xs text-slate-500 mt-0.5">Nghiên cứu tài liệu ngay trong lớp học mà không cần tải về.</p>
                      </div>
                    </div>

                    {/* Feature 3: Final Assessment */}
                    <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-amber-50/50 border border-amber-100 hover:bg-amber-50 transition-colors">
                      <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <Award className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Kiểm tra & Đánh giá Năng lực</h4>
                        <p className="text-xs text-slate-500 mt-0.5">Đạt từ 90% điểm bài kiểm tra cuối khóa để hoàn tất khóa học.</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Popular Courses Section */}
        <section className="container mx-auto px-4 py-12">
          <div className="flex justify-between items-end mb-8">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">Khóa học nổi bật</h2>
              <p className="text-muted-foreground mt-1">Được học viên đánh giá cao nhất</p>
            </div>
            <Link to="/explore" className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700 transition-colors">
              <span>Xem tất cả</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {isLoading ? (
              <p>Đang tải dữ liệu...</p>
            ) : error ? (
              <p className="text-red-500">Lỗi khi tải dữ liệu khóa học</p>
            ) : courses.length === 0 ? (
              <p>Chưa có khóa học nào.</p>
            ) : (
              courses.map((course: any) => (
                <CourseCard 
                  key={course._id}
                  id={course._id}
                  slug={course.slug}
                  title={course.title}
                  instructor={
                    course.instructorId
                      ? `${course.instructorId.profile?.firstName || ''} ${course.instructorId.profile?.lastName || ''}`.trim() || course.instructorId.email?.split('@')[0] || 'Giảng viên LMS'
                      : 'Giảng viên LMS'
                  }
                  thumbnail={course.thumbnail || 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&q=80'}
                  price={course.price ?? 0}
                  rating={course.rating ?? 0}
                  reviewsCount={course.ratingCount ?? 0}
                />
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
