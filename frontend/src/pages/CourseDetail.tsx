import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { formatCourseDuration, formatLessonDuration } from '@/utils/duration';
import { courseService } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { enrollmentService } from '@/services/enrollment.service';
import { orderService } from '@/services/order.service';
import { reviewService } from '@/services/review.service';
import { adminService } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { BookOpen, Clock, PlayCircle, Lock, Unlock, FileText, CheckCircle2, Trophy, Star, MessageSquare, Send, ShieldCheck, HelpCircle, Trash2, Edit, Info } from 'lucide-react';

export function CourseDetail() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, user } = useAuthStore();
  const [checkoutError, setCheckoutError] = useState('');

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
    enabled: !!course?._id
  });

  const syllabus = (syllabusData as any)?.data || [];
  const allLessons = syllabus.flatMap((sec: any) => sec.lessons || []);
  const videoLessonsCount = allLessons.filter((l: any) => l.type === 'video').length;
  const articleLessonsCount = allLessons.filter((l: any) => l.type === 'article' || l.type === 'document' || l.type === 'text').length;
  const quizLessonsCount = allLessons.filter((l: any) => l.type === 'quiz').length;

  // Kiểm tra đã mua hay chưa
  const { data: enrollmentData, isLoading: isLoadingEnrollment } = useQuery({
    queryKey: ['course-enrollment', course?._id],
    queryFn: () => enrollmentService.checkEnrollment(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken
  });

  const isEnrolled = Boolean((enrollmentData as any)?.data?.isEnrolled ?? (enrollmentData as any)?.isEnrolled);

  // Lấy tiến độ học tập (nếu đã mua khóa học)
  const { data: progressData } = useQuery({
    queryKey: ['course-progress', course?._id],
    queryFn: () => enrollmentService.getCourseProgress(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken && isEnrolled
  });

  const progress = (progressData as any)?.data;
  const isCompleted100 = progress?.totalLessons > 0 && progress?.completedCount >= progress?.totalLessons;
  const completedLessonIds: string[] = progress?.completedLessonIds || [];

  // Lấy danh sách đánh giá của khóa học
  const { data: reviewsData } = useQuery({
    queryKey: ['course-reviews', course?._id],
    queryFn: () => reviewService.getCourseReviews(course!._id),
    enabled: !!course?._id,
  });

  const reviewsResponse = (reviewsData as any)?.data;
  const reviewsList: any[] = reviewsResponse?.reviews || [];
  const fallbackTotalReviews = Number(course?.ratingCount || 0);
  const reviewsStats = reviewsResponse?.stats || {
    totalReviews: fallbackTotalReviews,
    averageRating: fallbackTotalReviews > 0 ? Number(course?.rating || 0) : 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  };

  // Lấy đánh giá của bản thân nếu đã ghi danh
  const { data: myReviewData } = useQuery({
    queryKey: ['my-review', course?._id],
    queryFn: () => reviewService.getMyReview(course!._id),
    enabled: !!course?._id && isAuthenticated && !!accessToken && isEnrolled,
  });

  const myReview = (myReviewData as any)?.data;

  // State cho form đánh giá
  const [ratingInput, setRatingInput] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [commentInput, setCommentInput] = useState('');
  const [hasInitializedReview, setHasInitializedReview] = useState(false);
  const [deletingReview, setDeletingReview] = useState<any | null>(null);

  const isCourseOwner = Boolean(
    user?.id &&
    ((course?.instructorId as any)?._id === user.id || (course?.instructorId as any) === user.id)
  );
  const isAdminUser = user?.role === 'admin' || (user?.role as string) === 'super_admin';
  const canInspectCourse = isCourseOwner || isAdminUser;

  // Reset form state khi chuyển sang khóa học khác
  useEffect(() => {
    setCheckoutError('');
    setRatingInput(5);
    setHoverRating(0);
    setCommentInput('');
    setHasInitializedReview(false);
  }, [slug]);

  // Đồng bộ đánh giá đã viết của học viên trong useEffect (tránh gọi setState trực tiếp trong thân render)
  useEffect(() => {
    if (myReview && !hasInitializedReview) {
      setRatingInput(myReview.rating || 5);
      setCommentInput(myReview.comment || '');
      setHasInitializedReview(true);
    }
  }, [course?._id, myReview, hasInitializedReview]);

  const adminDeleteReviewMutation = useMutation({
    mutationFn: (reviewId: string) => adminService.deleteReview(reviewId),
    onSuccess: () => {
      setDeletingReview(null);
      toast.success('Đã xóa đánh giá vi phạm thành công');
      queryClient.invalidateQueries({ queryKey: ['course-reviews', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['course', slug] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa đánh giá');
    },
  });

  // Mutation gửi đánh giá
  const submitReviewMutation = useMutation({
    mutationFn: () =>
      reviewService.submitReview(course!._id, {
        rating: ratingInput,
        comment: commentInput,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course-reviews', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['my-review', course?._id] });
      queryClient.invalidateQueries({ queryKey: ['course', slug] });
      toast.success('Đã lưu đánh giá khóa học thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi: ${parseErrorMessage(err) || 'Không thể gửi đánh giá'}`);
    },
  });

  const handleLessonClick = (lesson: any) => {
    if (isEnrolled || canInspectCourse || lesson.isPreview) {
      navigate(`/courses/${slug}/learn?lessonId=${lesson._id}`);
    } else if (course?.status === 'published') {
      handleEnroll();
    } else {
      toast.warning('Khóa học này hiện không mở đăng ký mới.');
    }
  };

  // Xử lý nút Enroll / Thanh toán
  const isFreeCourse = Boolean(course?.isFree || course?.price === 0);

  const checkoutFreeMutation = useMutation({
    mutationFn: () => orderService.checkoutFree(course!._id),
    onSuccess: () => {
      setCheckoutError('');
      toast.success('Ghi danh khóa học miễn phí thành công!');
      queryClient.setQueryData(['course-enrollment', course?._id], {
        success: true,
        data: { isEnrolled: true }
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
          data: { isEnrolled: true }
        });
        setCheckoutError('');
        navigate(`/courses/${course?.slug}/learn`);
      } else {
        setCheckoutError(errorMsg);
        toast.error(errorMsg);
      }
    }
  });

  const vietqrPaymentMutation = useMutation({
    mutationFn: () => orderService.createPayment(course!._id, 'vietqr'),
    onSuccess: (res) => {
      setCheckoutError('');
      if (res.data?.payUrl) {
        navigate(res.data.payUrl);
      } else if (res.data?.alreadyEnrolled) {
        queryClient.setQueryData(['course-enrollment', course?._id], {
          success: true,
          data: { isEnrolled: true }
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
    }
  });

  const handleEnroll = () => {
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
      vietqrPaymentMutation.mutate();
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
    const errorMsg = parseErrorMessage(courseError) || 'Khóa học này đang ở trạng thái bản nháp hoặc chưa được Ban Quản trị phê duyệt xuất bản.';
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
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {errorMsg}
              </p>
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
            và chỉ hiển thị với Giảng viên sở hữu / Ban Quản trị (cùng học viên đã ghi danh trước đó).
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
                        <img src={course.instructorId.profile.avatar} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        course.instructorId?.profile?.firstName?.charAt(0) || 'G'
                      )}
                    </div>
                    <span className="font-semibold underline-offset-4 group-hover:underline">
                      Giảng viên: {course.instructorId?.profile ? `${course.instructorId.profile.firstName} ${course.instructorId.profile.lastName}`.trim() : (course.instructorId?.fullName || 'Giảng viên LMS')}
                    </span>
                  </Link>
                ) : (
                  <span className="font-semibold text-gray-200">
                    Giảng viên: Giảng viên LMS
                  </span>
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
          <div className="hidden lg:block"></div>
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto px-4 py-12 grid grid-cols-1 lg:grid-cols-3 gap-12 relative -mt-8">
        
        <div className="lg:col-span-2 space-y-12">
          {/* Syllabus */}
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
                                onClick={() => handleLessonClick(lesson)}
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
                                    <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded font-medium">Học thử</span>
                                  ) : (
                                    isEnrolled || canInspectCourse ? <Unlock className="w-3.5 h-3.5 text-emerald-600" /> : <Lock className="w-3.5 h-3.5 text-amber-500" />
                                  )}
                                  <span>
                                    {lesson.type === 'video'
                                      ? formatLessonDuration(lesson.content?.videoDuration ?? lesson.content?.duration) || 'Video'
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

            {/* ── 4. REVIEWS & RATINGS SECTION ──────────────────────── */}
            <div className="pt-8 border-t border-slate-200">
              <h3 className="text-xl font-bold text-slate-900 mb-6 flex items-center gap-2">
                <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
                Đánh giá từ học viên
              </h3>

              {/* Rating Summary Card & Breakdown */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 mb-8 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                {/* Left: Big Rating Number */}
                <div className="text-center md:border-r border-slate-200 md:pr-6">
                  {reviewsStats.totalReviews > 0 ? (
                    <>
                      <span className="text-5xl font-black text-slate-900 block tracking-tight">
                        {Number(reviewsStats.averageRating || 0).toFixed(1)}
                      </span>
                      <div className="flex items-center justify-center gap-1 my-2">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-5 h-5 ${
                              star <= Math.round(reviewsStats.averageRating)
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-slate-500 block">
                        {reviewsStats.totalReviews} lượt đánh giá khóa học
                      </span>
                    </>
                  ) : (
                    <div className="py-3 space-y-1.5">
                      <span className="text-lg font-bold text-slate-500 block">
                        Chưa có đánh giá
                      </span>
                      <div className="flex items-center justify-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star key={star} className="w-4 h-4 text-slate-300" />
                        ))}
                      </div>
                      <span className="text-xs text-slate-400 block">
                        0 lượt đánh giá khóa học
                      </span>
                    </div>
                  )}
                </div>

                {/* Right: Star Breakdown Bars */}
                <div className="md:col-span-2 space-y-2">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = reviewsStats.breakdown?.[stars] || 0;
                    const percent =
                      reviewsStats.totalReviews > 0
                        ? Math.round((count / reviewsStats.totalReviews) * 100)
                        : 0;

                    return (
                      <div key={stars} className="flex items-center gap-3 text-xs">
                        <span className="w-12 font-semibold text-slate-700 flex items-center gap-1">
                          {stars} <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                        </span>
                        <div className="flex-1 h-2.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-400 rounded-full transition-all duration-500"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className="w-12 text-right text-slate-500">{percent}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Form Đánh giá (chỉ hiện cho học viên đã ghi danh, ẩn với chính Giảng viên chủ khóa) */}
              {isEnrolled && !isCourseOwner && (
                <div className="bg-white border border-blue-100 rounded-2xl p-6 mb-8 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-blue-600" />
                      {myReview ? 'Cập nhật đánh giá của bạn' : 'Viết đánh giá của bạn về khóa học'}
                    </h4>
                    {myReview && (
                      <span className="text-[11px] bg-emerald-50 text-emerald-700 font-semibold px-2.5 py-0.5 rounded-full border border-emerald-200">
                        Đã đánh giá
                      </span>
                    )}
                  </div>

                  {/* Interactive Star Picker */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-600 font-semibold mr-1">Chất lượng:</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const isFilled = (hoverRating || ratingInput) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onMouseEnter={() => setHoverRating(star)}
                            onMouseLeave={() => setHoverRating(0)}
                            onClick={() => setRatingInput(star)}
                            className="p-1 hover:scale-110 transition-transform focus:outline-none"
                          >
                            <Star
                              className={`w-6 h-6 transition-colors ${
                                isFilled
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-slate-200 hover:text-amber-200'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-xs font-bold text-amber-600 ml-2">
                      {hoverRating || ratingInput} sao
                    </span>
                  </div>

                  {/* Comment Textarea */}
                  <div>
                    <textarea
                      rows={3}
                      placeholder="Chia sẻ trải nghiệm học tập của bạn, nội dung bài giảng, chất lượng hỗ trợ..."
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button
                      onClick={() => submitReviewMutation.mutate()}
                      disabled={submitReviewMutation.isPending}
                      className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-5"
                    >
                      <Send className="w-3.5 h-3.5 mr-1.5" />
                      {submitReviewMutation.isPending
                        ? 'Đang gửi...'
                        : myReview
                        ? 'Cập nhật nhận xét'
                        : 'Gửi đánh giá'}
                    </Button>
                  </div>
                </div>
              )}

              {/* Danh sách các nhận xét */}
              {reviewsList.length === 0 ? (
                <div className="text-center py-8 text-slate-400 space-y-2">
                  <MessageSquare className="w-8 h-8 mx-auto text-slate-300" />
                  <p className="text-xs sm:text-sm">Chưa có nhận xét nào. Hãy là người đầu tiên đánh giá khóa học này!</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {reviewsList.map((review) => {
                    const studentName = review.userId?.profile?.firstName
                      ? `${review.userId.profile.firstName} ${review.userId.profile.lastName || ''}`.trim()
                      : review.userId?.email?.split('@')[0] || 'Học viên ẩn danh';
                    const reviewerAvatar = review.userId?.profile?.avatar || review.userId?.avatar;

                    const dateFormatted = new Date(review.createdAt).toLocaleDateString('vi-VN', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    });

                    return (
                      <div
                        key={review._id}
                        className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:border-slate-200 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <Link
                              to={review.userId?._id ? `/user/${review.userId._id}` : '#'}
                              className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden border border-blue-200 hover:opacity-85 transition-opacity"
                              title="Xem hồ sơ học viên"
                            >
                              {reviewerAvatar ? (
                                <img
                                  src={reviewerAvatar}
                                  alt={studentName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                studentName.charAt(0).toUpperCase()
                              )}
                            </Link>
                            <div>
                              <div className="flex items-center gap-2">
                                <Link
                                  to={review.userId?._id ? `/user/${review.userId._id}` : '#'}
                                  className="font-bold text-sm text-slate-900 hover:text-blue-600 transition-colors"
                                  title="Xem hồ sơ người dùng"
                                >
                                  {studentName}
                                </Link>
                                {review.userId?.role === 'admin' || (review.userId?.role as string) === 'super_admin' ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                                    Quản trị viên
                                  </span>
                                ) : review.userId?.role === 'instructor' ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                                    Giảng viên
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                    Học viên
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <div className="flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <Star
                                      key={star}
                                      className={`w-3.5 h-3.5 ${
                                        star <= review.rating
                                          ? 'text-amber-400 fill-amber-400'
                                          : 'text-slate-200'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[11px] text-slate-400">• {dateFormatted}</span>
                              </div>
                            </div>
                          </div>

                          {isAdminUser && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeletingReview(review)}
                              className="h-7 px-2 text-xs text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0"
                              title="Xóa đánh giá vi phạm"
                            >
                              <Trash2 className="w-3.5 h-3.5 mr-1" /> Xóa đánh giá
                            </Button>
                          )}
                        </div>

                        {review.comment && (
                          <p className="text-xs sm:text-sm text-slate-600 mt-3 leading-relaxed pl-13">
                            {review.comment}
                          </p>
                        )}

                        {review.instructorReply?.content && (
                          <div className="mt-3 ml-0 sm:ml-13 bg-blue-50/70 border border-blue-200/80 rounded-xl p-3.5 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-blue-900">Phản hồi từ Giảng viên</span>
                              {review.instructorReply.repliedAt && (
                                <span className="text-[11px] text-blue-600/80">
                                  • {new Date(review.instructorReply.repliedAt).toLocaleDateString('vi-VN')}
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                              {review.instructorReply.content}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Admin xác nhận xóa đánh giá */}
        {deletingReview && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Xác nhận xóa đánh giá</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Bạn có chắc chắn muốn xóa đánh giá ({deletingReview.rating} sao) này? Điểm trung bình và tổng số đánh giá của khóa học sẽ được cập nhật lại ngay lập tức.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeletingReview(null)}
                  className="text-xs rounded-xl"
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={adminDeleteReviewMutation.isPending}
                  onClick={() => adminDeleteReviewMutation.mutate(deletingReview._id)}
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  {adminDeleteReviewMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Sidebar Card */}
        <div className="lg:col-span-1">
          <div className="bg-white border rounded-2xl shadow-xl p-6 sticky top-6 z-10 lg:-mt-32">
            <div className="aspect-video bg-gray-200 rounded-lg mb-6 overflow-hidden relative group">
              <img 
                src={course.thumbnail || course.thumbnailUrl || "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80"} 
                alt={course.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                <PlayCircle className="w-16 h-16 text-white opacity-80" />
              </div>
            </div>

            <div className="mb-6">
              {course.isFree ? (
                <div className="text-3xl font-bold text-green-600">Miễn phí</div>
              ) : (
                <div className="text-3xl font-bold text-gray-900">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(course.price)}
                </div>
              )}
            </div>

            <div className="space-y-4">
              {/* Banner quyền Quản trị viên */}
              {(user?.role === 'admin' || (user?.role as string) === 'super_admin') && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800 flex items-center gap-2 font-semibold shadow-2xs">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Quyền Quản trị viên: Toàn quyền truy cập mọi bài học</span>
                </div>
              )}

              {/* Banner chúc mừng hoàn thành 100% */}
              {isCompleted100 && (
                <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-300 rounded-xl p-4 flex items-center gap-3 text-emerald-900 shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center shrink-0 text-emerald-600">
                    <Trophy className="w-5 h-5 text-amber-500" />
                  </div>
                  <div>
                    <h5 className="font-bold text-sm text-emerald-900 flex items-center gap-1.5">
                      Bạn đã hoàn thành khóa học này!
                    </h5>
                    <p className="text-xs text-emerald-700 mt-0.5">
                      Tiến độ 100% ({progress.completedCount}/{progress.totalLessons} bài học)
                    </p>
                  </div>
                </div>
              )}

              {isLoadingEnrollment ? (
                <Button className="w-full text-lg py-6 shadow-md bg-slate-100 text-slate-400" size="lg" disabled>
                  Đang kiểm tra...
                </Button>
              ) : isCourseOwner ? (
                <div className="space-y-2.5">
                  <Button
                    className="w-full text-base py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl"
                    size="lg"
                    onClick={() => {
                      const hasLessons = syllabus && syllabus.some((s: any) => s.lessons && s.lessons.length > 0);
                      if (!hasLessons) {
                        toast.warning('Khóa học chưa có bài giảng nào. Vui lòng thêm chương trình học trong Studio!');
                        return;
                      }
                      navigate(`/courses/${course.slug}/learn`);
                    }}
                  >
                    Xem phòng học (Giảng viên)
                  </Button>
                  {course.status !== 'archived' && (
                    <Button
                      variant="outline"
                      className="w-full text-xs py-4 border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold rounded-xl"
                      onClick={() => navigate(`/instructor/courses/${course._id}/edit`)}
                    >
                      <Edit className="w-4 h-4 mr-1.5" />
                      Chỉnh sửa trong Studio
                    </Button>
                  )}
                </div>
              ) : isEnrolled || isAdminUser ? (
                <Button 
                  className={`w-full text-lg py-6 shadow-md text-white ${
                    isCompleted100 ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                  size="lg"
                  onClick={() => {
                    const hasLessons = syllabus && syllabus.some((s: any) => s.lessons && s.lessons.length > 0);
                    if (!hasLessons) {
                      toast.warning('Khóa học này hiện đang trong quá trình cập nhật bài giảng. Giảng viên chưa phát hành bài học nào!');
                      return;
                    }
                    navigate(`/courses/${course.slug}/learn`);
                  }}
                >
                  {isCompleted100 ? "Ôn tập lại khóa học" : isAdminUser && !isEnrolled ? "Vào học ngay (Quyền Admin)" : "Tiếp tục học"}
                </Button>
              ) : course.status !== 'published' ? (
                <div className="space-y-2">
                  <Button
                    disabled
                    className="w-full text-sm py-6 bg-slate-200 text-slate-500 font-semibold rounded-xl cursor-not-allowed"
                    size="lg"
                  >
                    Khóa học hiện ngừng nhận đăng ký mới
                  </Button>
                  <p className="text-[11px] text-slate-500 text-center">
                    Khóa học chưa xuất bản công khai hoặc đã chuyển sang trạng thái lưu trữ.
                  </p>
                </div>
              ) : isFreeCourse ? (
                <Button 
                  className="w-full text-lg py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl" 
                  size="lg"
                  onClick={handleEnroll}
                  disabled={checkoutFreeMutation.isPending}
                >
                  {checkoutFreeMutation.isPending ? "Đang ghi danh..." : "Bắt đầu học miễn phí"}
                </Button>
              ) : (
                <Button 
                  className="w-full text-lg py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition-all" 
                  size="lg"
                  onClick={handleEnroll}
                  disabled={vietqrPaymentMutation.isPending}
                >
                  {vietqrPaymentMutation.isPending ? "Đang tạo mã VietQR..." : "Thanh toán Chuyển khoản VietQR"}
                </Button>
              )}
              {checkoutError && <p className="text-sm text-red-500 text-center">{checkoutError}</p>}
            </div>

            <div className="mt-8 space-y-4">
              <h4 className="font-semibold text-gray-900">Khóa học này bao gồm:</h4>
              <ul className="space-y-3 text-sm text-gray-600">
                {videoLessonsCount > 0 && (
                  <li className="flex items-center gap-3">
                    <PlayCircle className="w-4 h-4 text-blue-600 shrink-0" /> {videoLessonsCount} video bài giảng
                  </li>
                )}
                {articleLessonsCount > 0 && (
                  <li className="flex items-center gap-3">
                    <FileText className="w-4 h-4 text-emerald-600 shrink-0" /> {articleLessonsCount} bài đọc / tài liệu
                  </li>
                )}
                {quizLessonsCount > 0 && (
                  <li className="flex items-center gap-3">
                    <HelpCircle className="w-4 h-4 text-amber-500 shrink-0" /> {quizLessonsCount} bài kiểm tra trắc nghiệm
                  </li>
                )}
                <li className="flex items-center gap-3">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" /> Truy cập trọn đời
                </li>
                {quizLessonsCount > 0 ? (
                  <li className="flex items-center gap-3 font-medium text-emerald-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> Đánh giá năng lực cuối khóa (Đạt ≥ 90%)
                  </li>
                ) : (
                  <li className="flex items-center gap-3 text-slate-400">
                    <CheckCircle2 className="w-4 h-4 text-slate-300 shrink-0" /> Không có bài kiểm tra cuối khóa
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
