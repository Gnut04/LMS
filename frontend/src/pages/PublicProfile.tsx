/**
 * frontend/src/pages/PublicProfile.tsx
 *
 * Trang Hồ sơ Công khai (Public Profile) hiển thị thông tin chuyên môn, danh sách khóa học
 * của Giảng viên hoặc thành tích học tập của Học viên.
 */

import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { userService } from '@/services/user.service';
import { Button } from '@/components/ui/button';
import { 
  User, 
  Calendar, 
  BookOpen, 
  Users, 
  Star, 
  ArrowLeft, 
  ExternalLink,
  Mail,
  Phone,
  Cake
} from 'lucide-react';

export function PublicProfile() {
  const { id } = useParams<{ id: string }>();

  const { data: profileData, isLoading, error } = useQuery({
    queryKey: ['public-profile', id],
    queryFn: () => userService.getPublicProfile(id!),
    enabled: !!id,
  });

  const userData = profileData?.user;
  const instructorData = profileData?.instructorData;
  const studentData = profileData?.studentData;

  const isInstructor = userData?.role === 'instructor' || userData?.role === 'admin' || (userData?.role as string) === 'super_admin';
  const fullName = userData?.fullName || `${userData?.profile?.firstName || ''} ${userData?.profile?.lastName || ''}`.trim() || 'Người dùng LMS';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <Header />

      {/* ── Breadcrumb Bar ────────────────────────────────────────────── */}
      <div className="bg-slate-900 border-b border-slate-800 text-slate-400 text-xs py-3 px-4">
        <div className="container mx-auto max-w-5xl flex items-center gap-2">
          <Link to="/" className="hover:text-white flex items-center gap-1 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" /> Trang chủ
          </Link>
          <span>/</span>
          <span className="text-slate-200">
            {isInstructor ? 'Hồ sơ Giảng viên' : 'Hồ sơ Học viên'}
          </span>
          <span>/</span>
          <span className="text-blue-400 font-semibold truncate max-w-xs">{fullName}</span>
        </div>
      </div>

      {isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 space-y-4">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-500 font-medium">Đang tải hồ sơ công khai...</p>
        </div>
      ) : error || !userData ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 px-4 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-slate-200 flex items-center justify-center text-slate-500">
            <User className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Không tìm thấy người dùng</h2>
          <p className="text-xs text-slate-500 max-w-md">
            Hồ sơ người dùng này không tồn tại hoặc tài khoản hiện đang ở trạng thái bảo trì.
          </p>
          <Link to="/">
            <Button className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6">
              Quay về Trang chủ
            </Button>
          </Link>
        </div>
      ) : (
        <>
          {/* ── Header Profile Hero Card ────────────────────────────────── */}
          <section className="bg-slate-900 text-white border-b border-slate-800 py-10 px-4">
            <div className="container mx-auto max-w-5xl">
              <div className="flex flex-col md:flex-row items-center md:items-start gap-6 sm:gap-8">
                {/* Avatar */}
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-br from-blue-600 to-indigo-700 border-4 border-slate-700/80 overflow-hidden flex items-center justify-center text-white font-black text-4xl shadow-2xl shrink-0">
                  {userData.profile?.avatar ? (
                    <img
                      src={userData.profile.avatar}
                      alt={fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    fullName.charAt(0).toUpperCase()
                  )}
                </div>

                {/* Info */}
                <div className="space-y-3 text-center md:text-left flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                    <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">{fullName}</h1>
                    <span className={`text-[11px] font-bold px-3 py-1 rounded-full border shadow-2xs ${
                      isInstructor
                        ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                    }`}>
                      {userData.role === 'admin' || (userData.role as string) === 'super_admin'
                        ? 'Quản trị viên'
                        : userData.role === 'instructor'
                        ? 'Giảng viên LMS'
                        : 'Học viên LMS'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 text-xs text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-500" />
                      Tham gia nền tảng từ {new Date(userData.createdAt).toLocaleDateString('vi-VN', { month: '2-digit', year: 'numeric' })}
                    </span>
                    {userData.profile?.gender && (
                      <span className="capitalize">
                        • {userData.profile.gender === 'male' ? 'Nam' : userData.profile.gender === 'female' ? 'Nữ' : 'Khác'}
                      </span>
                    )}
                    {userData.profile?.dateOfBirth && (
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <Cake className="w-3.5 h-3.5 text-pink-400" />
                        <span>Sinh ngày {new Date(userData.profile.dateOfBirth).toLocaleDateString('vi-VN')}</span>
                      </span>
                    )}
                    {userData.profile?.phone && (
                      <a
                        href={`tel:${userData.profile.phone}`}
                        className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 hover:underline transition-colors font-medium"
                        title="Gọi điện liên hệ"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{userData.profile.phone}</span>
                      </a>
                    )}
                    {isInstructor && userData.email && (
                      <a
                        href={`mailto:${userData.email}`}
                        className="inline-flex items-center gap-1.5 text-blue-400 hover:text-blue-300 hover:underline transition-colors font-medium"
                        title="Gửi email trao đổi cho Giảng viên"
                      >
                        <Mail className="w-3.5 h-3.5 text-blue-400" />
                        <span>{userData.email}</span>
                      </a>
                    )}
                  </div>

                  {/* Bio */}
                  {userData.profile?.bio ? (
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl bg-slate-800/60 p-3.5 rounded-2xl border border-slate-700/50">
                      {userData.profile.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 italic">Chưa có lời giới thiệu bản thân.</p>
                  )}
                </div>

                {/* Quick Stats Pill */}
                {isInstructor && instructorData && (
                  <div className="flex items-center gap-4 bg-slate-800/90 border border-slate-700/80 px-6 py-4 rounded-3xl shadow-lg shrink-0">
                    <div className="text-center px-3 border-r border-slate-700">
                      <span className="text-xl sm:text-2xl font-black text-white block">
                        {instructorData.totalStudents}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Học viên</span>
                    </div>
                    <div className="text-center px-3 border-r border-slate-700">
                      <span className="text-xl sm:text-2xl font-black text-blue-400 block">
                        {instructorData.totalCourses}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Khóa học</span>
                    </div>
                    <div className="text-center px-3">
                      <span className="text-xl sm:text-2xl font-black text-amber-400 flex items-center justify-center gap-1">
                        {Number(instructorData.averageRating || 0) > 0 ? (
                          <>
                            {instructorData.averageRating} <Star className="w-4 h-4 fill-amber-400" />
                          </>
                        ) : (
                          <span className="text-sm font-semibold text-slate-400">Chưa có</span>
                        )}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Đánh giá</span>
                    </div>
                  </div>
                )}

                {!isInstructor && studentData && (
                  <div className="flex items-center gap-4 bg-slate-800/90 border border-slate-700/80 px-6 py-4 rounded-3xl shadow-lg shrink-0">
                    <div className="text-center px-3">
                      <span className="text-xl sm:text-2xl font-black text-emerald-400 block">
                        {studentData.completedCoursesCount}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Khóa học hoàn thành</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ── Main Content Area ────────────────────────────────────────── */}
          <main className="container mx-auto max-w-5xl px-4 py-8 flex-1 space-y-8">
            {/* 👨‍🏫 DÀNH CHO GIẢNG VIÊN: DANH SÁCH KHÓA HỌC */}
            {isInstructor && instructorData && (
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-blue-600" />
                    Khóa học đang giảng dạy ({instructorData.totalCourses})
                  </h3>
                </div>

                {instructorData.courses.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-3">
                    <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-xs sm:text-sm text-slate-500">Giảng viên hiện chưa xuất bản khóa học công khai nào.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {instructorData.courses.map((course: any) => (
                      <Link
                        key={course._id}
                        to={`/courses/${course.slug}`}
                        className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs hover:shadow-xl transition-all duration-300 group flex flex-col"
                      >
                        {/* Thumbnail */}
                        <div className="aspect-video relative overflow-hidden bg-slate-900">
                          <img
                            src={course.thumbnail || "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80"}
                            alt={course.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          {(course.categoryId?.name || course.category?.name) && (
                            <span className="absolute top-3 left-3 bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-bold px-2.5 py-1 rounded-xl">
                              {course.categoryId?.name || course.category?.name}
                            </span>
                          )}
                        </div>

                        {/* Content */}
                        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                          <div>
                            <h4 className="font-bold text-sm text-slate-900 line-clamp-2 group-hover:text-blue-600 transition-colors">
                              {course.title}
                            </h4>
                            <div className="flex items-center gap-3 text-xs text-slate-500 mt-2">
                              <span className="flex items-center gap-1">
                                <Users className="w-3.5 h-3.5 text-slate-400" />
                                {course.enrollmentCount || 0} học viên
                              </span>
                              {course.ratingCount > 0 && (
                                <span className="flex items-center gap-1 text-amber-600 font-semibold">
                                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                                  {course.rating} ({course.ratingCount})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                            <span className="font-black text-sm text-slate-900">
                              {course.isFree ? (
                                <span className="text-emerald-600">Miễn phí</span>
                              ) : (
                                new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(course.price)
                              )}
                            </span>

                            <span className="text-xs font-semibold text-blue-600 flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                              Chi tiết <ExternalLink className="w-3 h-3" />
                            </span>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        </>
      )}
    </div>
  );
}
