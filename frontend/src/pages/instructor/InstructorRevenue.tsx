/**
 * frontend/src/pages/instructor/InstructorRevenue.tsx
 *
 * Báo cáo Doanh thu, Tỷ lệ chia sẻ doanh thu (95/5) & Quản lý Rút tiền cho Giảng viên.
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Header } from '@/components/Header';
import { InstructorSubNav } from '@/components/InstructorSubNav';
import { instructorService } from '@/services/instructor.service';
import { payoutService, type BankInfo, type PayoutItem } from '@/services/payout.service';
import { formatCourseDuration } from '@/utils/duration';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  DollarSign, 
  Wallet, 
  ArrowDownToLine, 
  TrendingUp, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Layers, 
  ArrowLeft,
  PieChart,
  History,
  X,
  AlertCircle,
  Ban,
  BarChart3,
  ReceiptText
} from 'lucide-react';

const POPULAR_BANKS = [
  'Vietcombank (Ngoại thương Việt Nam)',
  'MB Bank (Quân đội)',
  'Techcombank (Kỹ thương Việt Nam)',
  'ACB (Á Châu)',
  'BIDV (Đầu tư và Phát triển)',
  'VietinBank (Công thương Việt Nam)',
  'VPBank (Việt Nam Thịnh Vượng)',
  'TPBank (Tiên Phong)',
  'Sacombank (Sài Gòn Thương Tín)',
  'VIB (Quốc tế Việt Nam)',
  'HDBank (Phát triển TP.HCM)',
  'Agribank (Nông nghiệp & PTNT)',
];

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `payout-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getCourseStatusBadge(status: string) {
  switch (status) {
    case 'published':
      return { label: 'Đang mở bán', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' };
    case 'pending_review':
      return { label: 'Chờ phê duyệt', cls: 'bg-amber-50 text-amber-800 border border-amber-200' };
    case 'rejected':
      return { label: 'Bị từ chối', cls: 'bg-red-50 text-red-700 border border-red-200' };
    case 'archived':
      return { label: 'Đã lưu trữ', cls: 'bg-purple-50 text-purple-700 border border-purple-200' };
    default:
      return { label: 'Bản nháp', cls: 'bg-slate-100 text-slate-600 border border-slate-200' };
  }
}

type RevenueTab = 'payouts' | 'courses' | 'analytics' | 'transactions';

export function InstructorRevenue() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryTab = searchParams.get('tab');
  const targetPayoutId = searchParams.get('payoutId');
  const targetEnrollmentId = searchParams.get('enrollmentId');
  const targetCourseId = searchParams.get('courseId');

  const urlTab: RevenueTab =
    queryTab === 'payouts' ||
    queryTab === 'courses' ||
    queryTab === 'analytics' ||
    queryTab === 'transactions'
      ? queryTab
      : targetEnrollmentId
      ? 'transactions'
      : targetCourseId
      ? 'courses'
      : 'payouts';

  const [tabOverride, setTabOverride] = useState<{ key: string; tab: RevenueTab } | null>(null);
  const activeTab: RevenueTab =
    tabOverride && tabOverride.key === location.key ? tabOverride.tab : urlTab;
  const setActiveTab = (tab: RevenueTab) => setTabOverride({ key: location.key, tab });

  const [txPage, setTxPage] = useState(1);
  const [txCourseFilter, setTxCourseFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [payoutIdempotencyKey, setPayoutIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [cancelTarget, setCancelTarget] = useState<PayoutItem | null>(null);

  // Form State Rút tiền
  const [withdrawAmount, setWithdrawAmount] = useState<number | string>('');
  const [bankName, setBankName] = useState(POPULAR_BANKS[0]);
  const [customBankName, setCustomBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [branch, setBranch] = useState('');
  const [formError, setFormError] = useState('');

  // Lấy dữ liệu báo cáo doanh thu & lịch sử rút tiền (chu kỳ 30s tránh lỗi 429)
  const { data: analytics, isLoading } = useQuery({
    queryKey: ['instructor-revenue-analytics'],
    queryFn: () => payoutService.getInstructorRevenueAnalytics(),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const instructorPct = Math.round((analytics?.instructorShareRate ?? 0.95) * 100);
  const platformPct = Math.round((analytics?.platformFeeRate ?? 0.05) * 100);

  // Lấy dữ liệu Phân tích học tập (Learning Analytics)
  const { data: learningAnalytics, isLoading: isLoadingLearning } = useQuery({
    queryKey: ['instructor-learning-analytics'],
    queryFn: () => instructorService.getLearningAnalytics(),
    enabled: activeTab === 'analytics',
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
  });

  // Lấy dữ liệu Sao kê đơn hàng trả phí (phân trang)
  const { data: txData, isLoading: isLoadingTx } = useQuery({
    queryKey: ['instructor-transactions', txPage, txCourseFilter, targetEnrollmentId],
    queryFn: () =>
      payoutService.getInstructorTransactions({
        page: txPage,
        limit: 20,
        courseId: txCourseFilter,
        focusId: txPage === 1 && targetEnrollmentId ? targetEnrollmentId : undefined,
      }),
    enabled: activeTab === 'transactions',
  });

  const highlightTargetId =
    activeTab === 'transactions'
      ? targetEnrollmentId
      : activeTab === 'payouts'
      ? targetPayoutId
      : activeTab === 'courses' || activeTab === 'analytics'
      ? targetCourseId
      : null;

  const isHighlightReady =
    activeTab === 'transactions'
      ? !isLoadingTx && Boolean(txData)
      : activeTab === 'analytics'
      ? !isLoadingLearning && Boolean(learningAnalytics)
      : !isLoading && Boolean(analytics);

  const { highlightedId } = useHighlightTarget(highlightTargetId, isHighlightReady);

  // Mutation gửi yêu cầu rút tiền
  const requestPayoutMutation = useMutation({
    mutationFn: (payload: { amount: number; bankInfo: BankInfo }) =>
      payoutService.requestPayout(payload, payoutIdempotencyKey),
    onSuccess: (res) => {
      toast.success(res.message || 'Tạo yêu cầu rút tiền thành công!');
      setIsModalOpen(false);
      setWithdrawAmount('');
      setAccountNumber('');
      setAccountHolderName('');
      setBranch('');
      setFormError('');
      setPayoutIdempotencyKey(generateIdempotencyKey());
      queryClient.invalidateQueries({ queryKey: ['instructor-revenue-analytics'] });
    },
    onError: (err: any) => {
      setFormError(parseErrorMessage(err) || 'Không thể tạo yêu cầu rút tiền.');
    },
  });

  // Mutation hủy yêu cầu rút tiền đang pending
  const cancelPayoutMutation = useMutation({
    mutationFn: (payoutId: string) => payoutService.cancelPayout(payoutId),
    onSuccess: (res) => {
      setCancelTarget(null);
      toast.success(res.message || 'Đã hủy yêu cầu rút tiền và hoàn lại số dư khả dụng.');
      queryClient.invalidateQueries({ queryKey: ['instructor-revenue-analytics'] });
    },
    onError: (err: any) => {
      setCancelTarget(null);
      toast.error(parseErrorMessage(err) || 'Không thể hủy yêu cầu rút tiền.');
    },
  });

  const availableBalance = analytics?.availableBalance || 0;

  const handleOpenModal = () => {
    setFormError('');
    setPayoutIdempotencyKey(generateIdempotencyKey());
    setIsModalOpen(true);
  };

  const handleQuickPercent = (pct: number) => {
    if (availableBalance > 0) {
      const calculated = Math.floor((availableBalance * pct) / 100);
      setWithdrawAmount(calculated);
    }
  };

  const handleSubmitPayout = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const numAmount = Number(withdrawAmount);
    if (!numAmount || numAmount < 200000) {
      setFormError('Hạn mức rút tiền tối thiểu là 200,000 VND.');
      return;
    }

    if (numAmount > availableBalance) {
      setFormError(`Số tiền yêu cầu vượt quá số dư khả dụng (${availableBalance.toLocaleString('vi-VN')} đ).`);
      return;
    }

    const finalBankName = bankName === 'other' ? customBankName.trim() : bankName;
    if (!finalBankName) {
      setFormError('Vui lòng chọn hoặc nhập tên Ngân hàng.');
      return;
    }

    if (!accountNumber.trim() || !accountHolderName.trim()) {
      setFormError('Vui lòng nhập đầy đủ Số tài khoản và Tên chủ tài khoản.');
      return;
    }

    requestPayoutMutation.mutate({
      amount: numAmount,
      bankInfo: {
        bankName: finalBankName,
        accountNumber: accountNumber.trim(),
        accountHolderName: accountHolderName.trim(),
        branch: branch.trim() || undefined,
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <Header />
      <InstructorSubNav />

      {/* ── Subheader ────────────────────────────────────────────────── */}
      <section className="bg-slate-900 text-white border-b border-slate-800 py-6 px-4">
        <div className="container mx-auto max-w-6xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
              <Link to="/instructor/courses" className="hover:text-white flex items-center gap-1 transition-colors">
                <ArrowLeft className="w-3.5 h-3.5" /> Studio Giảng viên
              </Link>
              <span>/</span>
              <span className="text-slate-200 font-semibold">Doanh thu & Rút tiền</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2.5">
              <Wallet className="w-6 h-6 text-emerald-400" />
              Doanh thu & Yêu cầu Rút tiền
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Button
              onClick={handleOpenModal}
              disabled={availableBalance < 200000}
              className={`rounded-xl font-semibold text-xs sm:text-sm px-4 py-2.5 shadow-md flex items-center gap-2 ${
                availableBalance >= 200000
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                  : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
              }`}
              title={availableBalance < 200000 ? 'Số dư khả dụng tối thiểu 200,000 đ để rút tiền' : 'Rút tiền về tài khoản ngân hàng'}
            >
              <ArrowDownToLine className="w-4 h-4" />
              Tạo yêu cầu rút tiền
            </Button>
          </div>
        </div>
      </section>

      {/* ── Main Content ─────────────────────────────────────────────── */}
      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1 space-y-8">
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs sm:text-sm text-slate-500 font-medium">Đang tính toán dữ liệu doanh thu...</p>
          </div>
        ) : (
          <>
            {/* ── 4 Thẻ Thống kê Doanh thu ────────────────────────────── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Số dư khả dụng rút */}
              <div className="bg-gradient-to-br from-emerald-900 to-slate-900 border border-emerald-500/30 rounded-2xl p-5 text-white shadow-sm relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-300">Số dư khả dụng rút</span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-300">
                    <Wallet className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-black tracking-tight text-white block">
                    {(analytics?.availableBalance || 0).toLocaleString('vi-VN')} đ
                  </span>
                  <span className="text-[11px] text-emerald-400 mt-1 block">
                    Hạn mức rút tối thiểu: 200,000 đ
                  </span>
                </div>
              </div>

              {/* Card 2: Doanh thu thực nhận */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    Doanh thu Giảng viên ({instructorPct}%)
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 block">
                    {(analytics?.totalInstructorEarned || 0).toLocaleString('vi-VN')} đ
                  </span>
                  <span className="text-[11px] text-blue-600 mt-1 block font-medium">
                    Hưởng {instructorPct}% từ tổng doanh số bán
                  </span>
                </div>
              </div>

              {/* Card 3: Tổng doanh số bán ra (Gross Sales) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Tổng doanh số khóa học</span>
                  <div className="w-8 h-8 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 block">
                    {(analytics?.totalGrossSales || 0).toLocaleString('vi-VN')} đ
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1 block">
                    Từ {analytics?.totalStudents || 0} học viên duy nhất ({analytics?.totalEnrollments ?? analytics?.totalStudents ?? 0} lượt ghi danh)
                  </span>
                </div>
              </div>

              {/* Card 4: Đã rút thành công */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Đã thanh toán thành công</span>
                  <div className="w-8 h-8 rounded-xl bg-purple-50 flex items-center justify-center text-purple-600">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 block">
                    {(analytics?.totalPaidOut || 0).toLocaleString('vi-VN')} đ
                  </span>
                  {analytics?.totalPendingPayout && analytics.totalPendingPayout > 0 ? (
                    <span className="text-[11px] text-amber-600 mt-1 block font-semibold flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Đang chờ duyệt: {analytics.totalPendingPayout.toLocaleString('vi-VN')} đ
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400 mt-1 block">Tất cả giao dịch đã hoàn tất</span>
                  )}
                </div>
              </div>
            </div>

            {/* ── Banner Phân chia Tỷ lệ Doanh thu ─────────────────────── */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="font-bold text-sm text-blue-900 flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-blue-600" />
                  Chính sách Tỷ lệ Chia sẻ Doanh thu (Revenue Sharing Policy)
                </h4>
                <p className="text-xs text-blue-800/80 leading-relaxed max-w-2xl">
                  Giảng viên nhận <strong>{instructorPct}%</strong> doanh thu trực tiếp từ mỗi đơn hàng. Nền tảng giữ lại <strong>{platformPct}%</strong> để duy trì hạ tầng máy chủ streaming video Cloudflare R2, cổng thanh toán tự động và hệ thống quản lý học tập.
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0 bg-white p-3 rounded-xl border border-blue-200 shadow-2xs text-xs font-semibold">
                <div className="text-center px-3 border-r border-slate-200">
                  <span className="text-emerald-600 text-base font-black block">{instructorPct}%</span>
                  <span className="text-slate-500 text-[10px]">Giảng viên</span>
                </div>
                <div className="text-center px-3">
                  <span className="text-blue-600 text-base font-black block">{platformPct}%</span>
                  <span className="text-slate-500 text-[10px]">Phí hạ tầng</span>
                </div>
              </div>
            </div>

            {/* ── Tabs Navigation ─────────────────────────────────────── */}
            <div className="space-y-4">
              <div className="flex border-b border-slate-200 gap-6 text-xs sm:text-sm font-semibold overflow-x-auto no-scrollbar">
                <button
                  onClick={() => setActiveTab('payouts')}
                  className={`pb-3 transition-colors flex items-center gap-2 whitespace-nowrap ${
                    activeTab === 'payouts'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <History className="w-4 h-4" />
                  Lịch sử rút tiền ({analytics?.payoutsHistory?.length || 0})
                </button>

                <button
                  onClick={() => setActiveTab('courses')}
                  className={`pb-3 transition-colors flex items-center gap-2 whitespace-nowrap ${
                    activeTab === 'courses'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  Doanh thu theo khóa học ({analytics?.coursesBreakdown?.length || 0})
                </button>

                <button
                  onClick={() => setActiveTab('analytics')}
                  className={`pb-3 transition-colors flex items-center gap-2 whitespace-nowrap ${
                    activeTab === 'analytics'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="w-4 h-4" />
                  Phân tích học tập
                </button>

                <button
                  onClick={() => setActiveTab('transactions')}
                  className={`pb-3 transition-colors flex items-center gap-2 whitespace-nowrap ${
                    activeTab === 'transactions'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <ReceiptText className="w-4 h-4" />
                  Sao kê đơn hàng
                </button>
              </div>

              {/* ── TAB 1: Lịch sử rút tiền ───────────────────────────── */}
              {activeTab === 'payouts' && (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                  {(!analytics?.payoutsHistory || analytics.payoutsHistory.length === 0) ? (
                    <div className="p-12 text-center text-slate-400 space-y-3">
                      <History className="w-10 h-10 mx-auto text-slate-300" />
                      <p className="text-xs sm:text-sm">Bạn chưa thực hiện yêu cầu rút tiền nào.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                          <tr>
                            <th className="py-3 px-4">Thời gian</th>
                            <th className="py-3 px-4">Số tiền rút</th>
                            <th className="py-3 px-4">Tài khoản thụ hưởng</th>
                            <th className="py-3 px-4">Trạng thái</th>
                            <th className="py-3 px-4">Ghi chú / Mã giao dịch</th>
                            <th className="py-3 px-4 text-right">Hành động</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {analytics.payoutsHistory.map((payout) => (
                            <tr
                              key={payout._id}
                              data-highlight-id={payout._id}
                              className={`hover:bg-slate-50/70 transition-colors ${
                                highlightedId === payout._id ? 'notification-highlight-target' : ''
                              }`}
                            >
                              <td className="py-3.5 px-4 text-slate-500 font-mono text-xs">
                                {new Date(payout.createdAt).toLocaleString('vi-VN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                })}
                              </td>
                              <td className="py-3.5 px-4 font-black text-slate-900">
                                {payout.amount.toLocaleString('vi-VN')} đ
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-slate-800">{payout.bankInfo.accountHolderName}</div>
                                <div className="text-xs text-slate-500 font-mono">
                                  {payout.bankInfo.accountNumber} • {payout.bankInfo.bankName}
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                {payout.status === 'completed' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-50 text-emerald-700 font-bold px-2.5 py-1 rounded-full border border-emerald-200">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Đã thanh toán
                                  </span>
                                ) : payout.status === 'rejected' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-red-50 text-red-700 font-bold px-2.5 py-1 rounded-full border border-red-200">
                                    <XCircle className="w-3 h-3 text-red-600" /> Bị từ chối
                                  </span>
                                ) : payout.status === 'cancelled' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-600 font-bold px-2.5 py-1 rounded-full border border-slate-200">
                                    <Ban className="w-3 h-3 text-slate-500" /> Đã hủy
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 font-bold px-2.5 py-1 rounded-full border border-amber-200">
                                    <Clock className="w-3 h-3 text-amber-600" /> Chờ xử lý
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600">
                                {payout.adminNote || '—'}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                {payout.status === 'pending' ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setCancelTarget(payout)}
                                    disabled={cancelPayoutMutation.isPending}
                                    className="border-red-200 text-red-600 hover:bg-red-50 rounded-lg h-7 px-2.5 text-xs font-semibold"
                                  >
                                    Hủy yêu cầu
                                  </Button>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 2: Chi tiết theo khóa học ─────────────────────── */}
              {activeTab === 'courses' && (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                  {(!analytics?.coursesBreakdown || analytics.coursesBreakdown.length === 0) ? (
                    <div className="p-12 text-center text-slate-400 space-y-3">
                      <Layers className="w-10 h-10 mx-auto text-slate-300" />
                      <p className="text-xs sm:text-sm">Chưa có dữ liệu khóa học nào.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                          <tr>
                            <th className="py-3 px-4">Khóa học</th>
                            <th className="py-3 px-4">Giá bán</th>
                            <th className="py-3 px-4">Số học viên</th>
                            <th className="py-3 px-4">Tổng doanh số</th>
                            <th className="py-3 px-4 text-right">Thực nhận ({instructorPct}%)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {analytics.coursesBreakdown.map((item) => {
                            const badge = getCourseStatusBadge(item.status);
                            return (
                              <tr
                                key={item.courseId}
                                data-highlight-id={item.courseId}
                                className={`hover:bg-slate-50/70 transition-colors ${
                                  highlightedId === item.courseId ? 'notification-highlight-target' : ''
                                }`}
                              >
                                <td className="py-3.5 px-4">
                                  <div className="font-bold text-slate-900">{item.title}</div>
                                  <span className={`inline-block mt-0.5 text-[10px] px-2 py-0.5 rounded-full font-semibold ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 font-semibold text-slate-700">
                                  {item.isFree || Number(item.price || 0) === 0 ? 'Miễn phí' : `${item.price.toLocaleString('vi-VN')} đ`}
                                </td>
                                <td className="py-3.5 px-4 text-slate-700 font-semibold">
                                  {item.studentCount} lượt ghi danh
                                </td>
                                <td className="py-3.5 px-4 text-slate-900 font-bold">
                                  {item.grossRevenue.toLocaleString('vi-VN')} đ
                                </td>
                                <td className="py-3.5 px-4 text-right font-black text-emerald-600">
                                  {item.instructorEarnings.toLocaleString('vi-VN')} đ
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 3: Phân tích học tập (Learning Analytics) ──────── */}
              {activeTab === 'analytics' && (
                <div className="space-y-4">
                  {isLoadingLearning ? (
                    <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
                      <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                      <p className="text-xs text-slate-500 mt-3">Đang tải dữ liệu phân tích học tập...</p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-white border border-slate-200 rounded-2xl p-4">
                          <span className="text-[11px] font-semibold text-slate-500">Tỷ lệ hoàn thành khóa</span>
                          <div className="text-xl font-bold text-emerald-600 mt-1">
                            {learningAnalytics?.summary?.completionRate || 0}%
                          </div>
                          <span className="text-[11px] text-slate-400">
                            {learningAnalytics?.summary?.completedStudents || 0} / {learningAnalytics?.summary?.totalEnrollments || 0} lượt
                          </span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4">
                          <span className="text-[11px] font-semibold text-slate-500">Học viên đang học</span>
                          <div className="text-xl font-bold text-blue-600 mt-1">
                            {learningAnalytics?.summary?.activeStudents || 0}
                          </div>
                          <span className="text-[11px] text-slate-400">Trạng thái active</span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4">
                          <span className="text-[11px] font-semibold text-slate-500">Lượt làm bài Quiz</span>
                          <div className="text-xl font-bold text-slate-900 mt-1">
                            {learningAnalytics?.summary?.quizAttemptsCount || 0}
                          </div>
                          <span className="text-[11px] text-slate-400">
                            Điểm TB: {learningAnalytics?.summary?.avgQuizScore || 0}%
                          </span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4">
                          <span className="text-[11px] font-semibold text-slate-500">Tỷ lệ vượt qua Quiz</span>
                          <div className="text-xl font-bold text-amber-600 mt-1">
                            {learningAnalytics?.summary?.quizPassRate || 0}%
                          </div>
                          <span className="text-[11px] text-slate-400">Đạt chuẩn qua môn</span>
                        </div>
                      </div>

                      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                        {(!learningAnalytics?.courses || learningAnalytics.courses.length === 0) ? (
                          <div className="p-10 text-center text-xs text-slate-400">
                            Chưa có dữ liệu học tập cho các khóa học của bạn.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs sm:text-sm">
                              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                                <tr>
                                  <th className="py-3 px-4">Khóa học</th>
                                  <th className="py-3 px-4">Đang học / Hoàn thành</th>
                                  <th className="py-3 px-4">Tỷ lệ hoàn thành</th>
                                  <th className="py-3 px-4">Lượt Quiz</th>
                                  <th className="py-3 px-4">Điểm TB Quiz</th>
                                  <th className="py-3 px-4 text-right">Tỷ lệ đạt Quiz</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {learningAnalytics.courses.map((item) => (
                                  <tr
                                    key={item.courseId}
                                    data-highlight-id={item.courseId}
                                    className={`hover:bg-slate-50/70 transition-colors ${
                                      highlightedId === item.courseId ? 'notification-highlight-target' : ''
                                    }`}
                                  >
                                    <td className="py-3.5 px-4">
                                      <div className="font-bold text-slate-900">{item.title}</div>
                                      <span className="text-[11px] text-slate-400">
                                        {item.totalLessons} bài giảng
                                        {item.totalDuration > 0 ? ` • ${formatCourseDuration(item.totalDuration)}` : ''}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-slate-700 font-semibold">
                                      {item.activeStudents} / <span className="text-emerald-600">{item.completedStudents}</span>
                                    </td>
                                    <td className="py-3.5 px-4 font-bold text-emerald-700">
                                      {item.completionRate}%
                                    </td>
                                    <td className="py-3.5 px-4 font-semibold text-slate-700">
                                      {item.quizAttemptsCount}
                                    </td>
                                    <td className="py-3.5 px-4 font-semibold text-blue-700">
                                      {item.avgQuizScore}%
                                    </td>
                                    <td className="py-3.5 px-4 text-right font-bold text-amber-700">
                                      {item.quizPassRate}%
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* ── TAB 4: Sao kê đơn hàng trả phí ────────────────────── */}
              {activeTab === 'transactions' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4">
                    <div className="text-xs text-slate-600 space-y-0.5">
                      <div>
                        Tổng giao dịch trả phí: <strong className="text-slate-900">{txData?.summary?.totalTransactions || 0}</strong>
                      </div>
                      <div>
                        Tổng thực nhận ({instructorPct}%):{' '}
                        <strong className="text-emerald-700">
                          {(txData?.summary?.totalInstructorEarned || 0).toLocaleString('vi-VN')} đ
                        </strong>{' '}
                        / Tổng bán:{' '}
                        <strong className="text-slate-900">
                          {(txData?.summary?.totalGross || 0).toLocaleString('vi-VN')} đ
                        </strong>
                      </div>
                    </div>

                    <select
                      value={txCourseFilter}
                      onChange={(e) => {
                        setTxCourseFilter(e.target.value);
                        setTxPage(1);
                      }}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700"
                    >
                      <option value="all">Tất cả khóa học</option>
                      {(txData?.courses || analytics?.coursesBreakdown || []).map((c: any) => (
                        <option key={c._id || c.courseId} value={c._id || c.courseId}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                    {isLoadingTx ? (
                      <div className="p-12 text-center">
                        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                      </div>
                    ) : (!txData?.transactions || txData.transactions.length === 0) ? (
                      <div className="p-12 text-center text-xs text-slate-400">
                        Chưa có giao dịch mua khóa học trả phí nào.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                            <tr>
                              <th className="py-3 px-4">Ngày ghi danh</th>
                              <th className="py-3 px-4">Học viên</th>
                              <th className="py-3 px-4">Khóa học</th>
                              <th className="py-3 px-4">Giá bán (100%)</th>
                              <th className="py-3 px-4">Phí hạ tầng ({platformPct}%)</th>
                              <th className="py-3 px-4 text-right">Thực nhận ({instructorPct}%)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {txData.transactions.map((tx) => (
                              <tr
                                key={tx._id}
                                data-highlight-id={tx._id}
                                className={`hover:bg-slate-50/70 transition-colors ${
                                  highlightedId === tx._id ? 'notification-highlight-target' : ''
                                }`}
                              >
                                <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                                  {new Date(tx.enrolledAt).toLocaleString('vi-VN')}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-900">{tx.studentName}</div>
                                  <div className="text-[11px] text-slate-400">{tx.studentEmail}</div>
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-800">
                                  {tx.courseTitle}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-700">
                                  {tx.grossAmount.toLocaleString('vi-VN')} đ
                                </td>
                                <td className="py-3 px-4 text-slate-500">
                                  -{tx.platformFee.toLocaleString('vi-VN')} đ
                                </td>
                                <td className="py-3 px-4 text-right font-bold text-emerald-600">
                                  +{tx.instructorEarned.toLocaleString('vi-VN')} đ
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {txData && txData.pagination.totalPages > 1 && (
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={txPage <= 1}
                        onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                        className="rounded-xl text-xs"
                      >
                        Trang trước
                      </Button>
                      <span className="text-xs text-slate-600 font-medium px-2">
                        Trang {txData.pagination.page} / {txData.pagination.totalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={txPage >= txData.pagination.totalPages}
                        onClick={() => setTxPage((p) => Math.min(txData.pagination.totalPages, p + 1))}
                        className="rounded-xl text-xs"
                      >
                        Trang sau
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* ── MODAL FORM YÊU CẦU RÚT TIỀN ──────────────────────────────── */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in duration-200">
            {/* Close Button */}
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 p-1 rounded-full hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <ArrowDownToLine className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900">Tạo yêu cầu rút tiền</h3>
                <p className="text-xs text-slate-500">
                  Số dư khả dụng: <strong className="text-emerald-600">{availableBalance.toLocaleString('vi-VN')} đ</strong>
                </p>
              </div>
            </div>

            {formError && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitPayout} className="space-y-4 mt-4 text-xs sm:text-sm">
              {/* Amount */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Số tiền muốn rút (VND) <span className="text-red-500">*</span>
                </label>
                <Input
                  type="number"
                  placeholder="Ví dụ: 1000000"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="rounded-xl h-10 text-xs sm:text-sm font-semibold"
                  autoFocus
                />

                {/* Quick Select % */}
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-[11px] text-slate-400">Chọn nhanh:</span>
                  {[25, 50, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleQuickPercent(pct)}
                      className="text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md font-semibold transition-colors"
                    >
                      {pct === 100 ? 'Tất cả (100%)' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bank Name */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Ngân hàng thụ hưởng <span className="text-red-500">*</span>
                </label>
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none font-medium"
                >
                  {POPULAR_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="other">Ngân hàng khác (Tự nhập)</option>
                </select>
                {bankName === 'other' && (
                  <Input
                    type="text"
                    placeholder="Nhập tên ngân hàng của bạn..."
                    value={customBankName}
                    onChange={(e) => setCustomBankName(e.target.value)}
                    className="mt-2 rounded-xl h-9 text-xs"
                  />
                )}
              </div>

              {/* Account Number & Account Holder Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Số tài khoản <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="text"
                    placeholder="Ví dụ: 0123456789"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    className="rounded-xl h-10 text-xs sm:text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Tên chủ tài khoản <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="text"
                    placeholder="NGUYEN VAN A"
                    value={accountHolderName}
                    onChange={(e) => setAccountHolderName(e.target.value.toUpperCase())}
                    className="rounded-xl h-10 text-xs sm:text-sm font-semibold uppercase"
                  />
                </div>
              </div>

              {/* Branch */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Chi nhánh (Tùy chọn)</label>
                <Input
                  type="text"
                  placeholder="Ví dụ: Chi nhánh Hà Nội / TP.HCM"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="rounded-xl h-9 text-xs"
                />
              </div>

              {/* Actions */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl text-xs font-semibold text-slate-600"
                >
                  Hủy
                </Button>

                <Button
                  type="submit"
                  disabled={requestPayoutMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold px-6 shadow-sm"
                >
                  {requestPayoutMutation.isPending ? 'Đang gửi...' : 'Gửi yêu cầu rút tiền'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ── MODAL XÁC NHẬN HỦY YÊU CẦU RÚT TIỀN ───────────────────────── */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative space-y-4">
            <button
              onClick={() => setCancelTarget(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 p-1 rounded-full hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-base font-bold text-slate-900">Hủy yêu cầu rút tiền</h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn hủy yêu cầu rút{' '}
              <strong>{cancelTarget.amount.toLocaleString('vi-VN')} đ</strong> về tài khoản{' '}
              <strong>{cancelTarget.bankInfo.bankName}</strong>? Số tiền sẽ được hoàn trả ngay vào số dư khả dụng của bạn.
            </p>
            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setCancelTarget(null)}
                className="rounded-xl text-xs font-semibold text-slate-600"
              >
                Đóng
              </Button>
              <Button
                type="button"
                disabled={cancelPayoutMutation.isPending}
                onClick={() => cancelPayoutMutation.mutate(cancelTarget._id)}
                className="bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold px-5"
              >
                {cancelPayoutMutation.isPending ? 'Đang hủy...' : 'Xác nhận hủy yêu cầu'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
