import { useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { CourseCurriculumPreview } from '@/components/course-detail/CourseCurriculumPreview';
import { CourseReviewsSection } from '@/components/course-detail/CourseReviewsSection';
import { CoursePurchaseCard } from '@/components/course-detail/CoursePurchaseCard';
import { formatCourseDuration } from '@/utils/duration';
import { courseService } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { enrollmentService } from '@/services/enrollment.service';
import { orderService } from '@/services/order.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { BookOpen, Clock, Info } from 'lucide-react';

export function CourseDetail() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, user } = useAuthStore();
  const [checkoutErrorState, setCheckoutErrorState] = useState<{ slug?: string; message: string }>({
    slug,
    message: '',
  });
  const checkoutError = checkoutErrorState.slug === slug ? checkoutErrorState.message : '';
  const setCheckoutError = (message: string) => setCheckoutErrorState({ slug, message });

  // Lấy thông tin khóa học
  const { data: courseData, isLoading: isLoadingCourse, error: courseError } = useQuery({
    queryKey: ['course', slug],
    queryFn: () => courseService.getCourseDetails(slug!),
    enabled: !!slug,
    retry: 1,
  });

  const course = courseData?.data;

  // Lấy syllabus (danh sách section + lessons)
  const { data: syllabusData } = useQuery({
    queryKey: ['course-syllabus', course?._id],
    queryFn: () => sectionService.getSectionsByCourse(course!._id),
    enabled: !!course?._id,
  });

  const syllabus = (syllabusData as any)?.data || [];
  const allLessons = syllabus.flatMap((sec: any) => sec.lessons || []);
  const videoLessonsCount = allLessons.filter((l: any) => l.type === 'video').length;
  const articleLessonsCount = allLessons.filter(
    (l: any) => l.type === 'article' || l.type === 'document' || l.type === 'text'
  ).length;
  const quizLessonsCount = allLessons.filter((l: any) => l.type === 'quiz').length;

  // Kiểm tra đã mua hay chưa
  const { data: enrollmentData, isLoading: isLoadingEnrollment } = useQuery({
    queryKey: ['course-enrollment', course?._id],
    queryFn: () => enrollmentService.checkEnrollment(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken,
  });

  const isEnrolled = Boolean(
    (enrollmentData as any)?.data?.isEnrolled ?? (enrollmentData as any)?.isEnrolled
  );

  // Lấy tiến độ học tập (nếu đã mua khóa học)
  const { data: progressData } = useQuery({
    queryKey: ['course-progress', course?._id],
    queryFn: () => enrollmentService.getCourseProgress(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken && isEnrolled,
  });

  const progress = (progressData as any)?.data;
  const isCompleted100 =
    progress?.totalLessons > 0 && progress?.completedCount >= progress?.totalLessons;
  const completedLessonIds: string[] = progress?.completedLessonIds || [];

  const isCourseOwner = Boolean(
    user?.id &&
      ((course?.instructorId as any)?._id === user.id || (course?.instructorId as any) === user.id)
  );
  const isAdminUser = user?.role === 'admin' || (user?.role as string) === 'super_admin';
  const canInspectCourse = isCourseOwner || isAdminUser;

  // Xử lý nút Enroll / Thanh toán
  const isFreeCourse = Boolean(course?.isFree || course?.price === 0);

  const checkoutFreeMutation = useMutation({
    mutationFn: () => orderService.checkoutFree(course!._id),
    onSuccess: () => {
      setCheckoutError('');
      toast.success('Ghi danh khóa học miễn phí thành công!');
      queryClient.setQueryData(['course-enrollment', course?._id], {
        success: true,
        data: { isEnrolled: true },
      });
      queryClient.invalidateQueries({ queryKey: ['course-enrollment', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['player-enrollment'] });
      queryClient.invalidateQueries({ queryKey: ['player-syllabus'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
      navigate(`/courses/${course?.slug}/learn`);
    },
    onError: (error: any) => {
      const errorMsg = parseErrorMessage(error) || 'Đã có lỗi xảy ra';
      if (errorMsg.toLowerCase().includes('already enrolled') || errorMsg.includes('trước đó')) {
        queryClient.setQueryData(['course-enrollment', course?._id], {
          success: true,
          data: { isEnrolled: true },
        });
        setCheckoutError('');
        navigate(`/courses/${course?.slug}/learn`);
      } else {
        setCheckoutError(errorMsg);
        toast.error(errorMsg);
      }
    },
  });

  const vietqrPaymentMutation = useMutation({
    mutationFn: (couponCode?: string) =>
      orderService.createPayment(course!._id, 'vietqr', undefined, couponCode),
    onSuccess: (res) => {
      setCheckoutError('');
      if (res.data?.isEnrolled) {
        toast.success('Ghi danh khóa học thành công!');
        queryClient.setQueryData(['course-enrollment', course?._id], {
          success: true,
          data: { isEnrolled: true },
        });
        queryClient.invalidateQueries({ queryKey: ['course-enrollment', course?._id] });
        queryClient.invalidateQueries({ queryKey: ['my-courses'] });
        queryClient.invalidateQueries({ queryKey: ['my-orders'] });
        queryClient.invalidateQueries({ queryKey: ['cart'] });
        navigate(`/courses/${course?.slug}/learn`);
      } else if (res.data?.payUrl) {
        navigate(res.data.payUrl);
      } else if (res.data?.alreadyEnrolled) {
        queryClient.setQueryData(['course-enrollment', course?._id], {
          success: true,
          data: { isEnrolled: true },
        });
        navigate(`/courses/${course?.slug}/learn`);
      } else {
        toast.error(res.data?.message || 'Không thể tạo đơn hàng thanh toán.');
      }
    },
    onError: (error: any) => {
      const errorMsg = parseErrorMessage(error) || 'Lỗi khởi tạo thanh toán VietQR';
      setCheckoutError(errorMsg);
      toast.error(errorMsg);
    },
  });

  const handleEnroll = (couponCode?: string) => {
    if (!isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    if (course?.status && course.status !== 'published') {
      toast.warning('Khóa học này hiện không ở trạng thái mở bán công khai.');
      return;
    }
    if (isFreeCourse) {
      checkoutFreeMutation.mutate();
    } else {
      vietqrPaymentMutation.mutate(couponCode);
    }
  };

  const handleLessonClick = (lesson: any) => {
    if (isEnrolled || canInspectCourse || lesson.isPreview) {
      navigate(`/courses/${slug}/learn?lessonId=${lesson._id}`);
    } else if (course?.status === 'published') {
      handleEnroll();
    } else {
      toast.warning('Khóa học này hiện không mở đăng ký mới.');
    }
  };

  if (isLoadingCourse) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <Header />
        <div className="flex-1 flex items-center justify-center py-20">
          <div className="text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 font-medium">Đang tải thông tin khóa học...</p>
          </div>
        </div>
      </div>
    );
  }

  if (courseError || !course) {
    const errorMsg =
      parseErrorMessage(courseError) ||
      'Khóa học này đang ở trạng thái bản nháp hoặc chưa được Ban Quản trị phê duyệt xuất bản.';
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <Header />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md text-center shadow-sm space-y-4">
            <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Khóa học chưa sẵn sàng</h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">{errorMsg}</p>
            </div>
            <Button
              onClick={() => navigate('/explore')}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6"
            >
              Khám phá khóa học khác
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />

      {/* Banner trạng thái khóa học phân tách rõ theo đúng vai trò người xem */}
      {course.status !== 'published' && canInspectCourse && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-2 text-center shadow-xs">
          <Clock className="w-4 h-4 shrink-0" />
          <span>
            CHẾ ĐỘ XEM TRƯỚC: Khóa học này đang ở trạng thái{' '}
            <strong>
              [
              {course.status === 'pending_review'
                ? 'Chờ duyệt'
                : course.status === 'rejected'
                ? 'Bị từ chối'
                : course.status === 'archived'
                ? 'Đã lưu trữ'
                : 'Bản nháp'}
              ]
            </strong>{' '}
            và chỉ hiển thị với Giảng viên sở hữu / Ban Quản trị (cùng học viên đã ghi danh trước
            đó).
          </span>
        </div>
      )}

      {course.status !== 'published' && isEnrolled && !canInspectCourse && (
        <div className="bg-blue-600 text-white px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-2 text-center shadow-xs">
          <Info className="w-4 h-4 shrink-0" />
          <span>
            {course.status === 'archived'
              ? 'Khóa học này đã ngừng nhận đăng ký mới. Quyền học tập trọn đời của bạn vẫn hoạt động bình thường.'
              : 'Khóa học hiện đang được giảng viên cập nhật phiên bản mới. Quyền học tập của bạn vẫn hoạt động bình thường.'}
          </span>
        </div>
      )}

      {/* Hero Section */}
      <div className="bg-gray-900 text-white py-16">
        <div className="container mx-auto px-4 grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <div className="text-sm text-blue-400 font-semibold uppercase tracking-wider mb-2">
              {course.categoryId?.name}
            </div>
            <h1 className="text-3xl md:text-5xl font-bold mb-4">{course.title}</h1>
            <p className="text-lg text-gray-300 mb-6">{course.description}</p>

            <div className="flex flex-wrap items-center gap-6 text-sm text-gray-400">
              <div className="flex items-center gap-2">
                {course.instructorId?._id ? (
                  <Link
                    to={`/user/${course.instructorId._id}`}
                    className="flex items-center gap-2 text-gray-200 hover:text-blue-400 transition-colors group"
                    title="Xem hồ sơ giảng viên"
                  >
                    <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white font-bold text-[10px] overflow-hidden">
                      {course.instructorId?.profile?.avatar ? (
                        <img
                          src={course.instructorId.profile.avatar}
                          alt="Avatar"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        course.instructorId?.profile?.firstName?.charAt(0) || 'G'
                      )}
                    </div>
                    <span className="font-semibold underline-offset-4 group-hover:underline">
                      Giảng viên:{' '}
                      {course.instructorId?.profile
                        ? `${course.instructorId.profile.firstName} ${course.instructorId.profile.lastName}`.trim()
                        : course.instructorId?.fullName || 'Giảng viên LMS'}
                    </span>
                  </Link>
                ) : (
                  <span className="font-semibold text-gray-200">Giảng viên: Giảng viên LMS</span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Clock className="w-4 h-4" />
                <span>
                  {Number(course.totalDuration || 0) > 0
                    ? `Thời lượng: ${formatCourseDuration(course.totalDuration)}`
                    : 'Cập nhật mới nhất'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <BookOpen className="w-4 h-4" />
                <span>Tiếng Việt</span>
              </div>
            </div>
          </div>

          {/* Floating Sidebar Placeholder (will be sticky on desktop) */}
          <div className="hidden lg:block" />
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto px-4 py-12 grid grid-cols-1 lg:grid-cols-3 gap-12 relative -mt-8">
        <div className="lg:col-span-2 space-y-12">
          <CourseCurriculumPreview
            syllabus={syllabus}
            completedLessonIds={completedLessonIds}
            isEnrolled={isEnrolled}
            canInspectCourse={canInspectCourse}
            onLessonClick={handleLessonClick}
          />

          <CourseReviewsSection
            key={course._id}
            courseId={course._id}
            slug={slug}
            fallbackRating={course.rating}
            fallbackRatingCount={course.ratingCount}
            isAuthenticated={isAuthenticated}
            accessToken={accessToken}
            isEnrolled={isEnrolled}
            isCourseOwner={isCourseOwner}
            isAdminUser={isAdminUser}
          />
        </div>

        <CoursePurchaseCard
          course={course}
          syllabus={syllabus}
          isLoadingEnrollment={isLoadingEnrollment}
          isCourseOwner={isCourseOwner}
          isEnrolled={isEnrolled}
          isAdminUser={isAdminUser}
          isFreeCourse={isFreeCourse}
          isCompleted100={isCompleted100}
          progress={progress}
          videoLessonsCount={videoLessonsCount}
          articleLessonsCount={articleLessonsCount}
          quizLessonsCount={quizLessonsCount}
          checkoutError={checkoutError}
          isFreeCheckoutPending={checkoutFreeMutation.isPending}
          isVietqrPending={vietqrPaymentMutation.isPending}
          onEnroll={handleEnroll}
        />
      </div>
    </div>
  );
}
