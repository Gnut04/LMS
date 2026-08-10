/**
 * frontend/src/pages/instructor/InstructorRevenue.tsx
 *
 * Báo cáo Doanh thu, Tỷ lệ chia sẻ doanh thu (80/20) & Quản lý Rút tiền cho Giảng viên.
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Header } from '@/components/Header';
import { payoutService, type BankInfo } from '@/services/payout.service';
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
  AlertCircle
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

export function InstructorRevenue() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'payouts' | 'courses'>('payouts');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form State Rút tiền
  const [withdrawAmount, setWithdrawAmount] = useState<number | string>('');
  const [bankName, setBankName] = useState(POPULAR_BANKS[0]);
  const [customBankName, setCustomBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [branch, setBranch] = useState('');
  const [formError, setFormError] = useState('');

  // Lấy dữ liệu báo cáo doanh thu & lịch sử rút tiền (Tự động đồng bộ mỗi 3 giây)
  const { data: analytics, isLoading } = useQuery({
    queryKey: ['instructor-revenue-analytics'],
    queryFn: () => payoutService.getInstructorRevenueAnalytics(),
    refetchInterval: 3000,
  });

  // Mutation gửi yêu cầu rút tiền
  const requestPayoutMutation = useMutation({
    mutationFn: (payload: { amount: number; bankInfo: BankInfo }) =>
      payoutService.requestPayout(payload),
    onSuccess: (res) => {
      alert(res.message || 'Tạo yêu cầu rút tiền thành công!');
      setIsModalOpen(false);
      setWithdrawAmount('');
      setAccountNumber('');
      setAccountHolderName('');
      setBranch('');
      setFormError('');
      queryClient.invalidateQueries({ queryKey: ['instructor-revenue-analytics'] });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.error || err.message || 'Không thể tạo yêu cầu rút tiền.');
    },
  });

  const availableBalance = analytics?.availableBalance || 0;

  const handleOpenModal = () => {
    setFormError('');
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

              {/* Card 2: Doanh thu thực nhận (80%) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Doanh thu Giảng viên (80%)</span>
                  <div className="w-8 h-8 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 block">
                    {(analytics?.totalInstructorEarned || 0).toLocaleString('vi-VN')} đ
                  </span>
                  <span className="text-[11px] text-blue-600 mt-1 block font-medium">
                    Hưởng 80% từ tổng doanh số bán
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
                    Từ {analytics?.totalStudents || 0} lượt học viên đăng ký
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

            {/* ── Banner Phân chia Tỷ lệ Doanh thu 80 / 20 ────────────── */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="font-bold text-sm text-blue-900 flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-blue-600" />
                  Chính sách Tỷ lệ Chia sẻ Doanh thu (Revenue Sharing Policy)
                </h4>
                <p className="text-xs text-blue-800/80 leading-relaxed max-w-2xl">
                  Giảng viên nhận <strong>80%</strong> doanh thu trực tiếp từ mỗi đơn hàng. Nền tảng giữ lại <strong>20%</strong> để duy trì hạ tầng máy chủ streaming video Cloudflare R2, cổng thanh toán tự động và hệ thống quản lý học tập.
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0 bg-white p-3 rounded-xl border border-blue-200 shadow-2xs text-xs font-semibold">
                <div className="text-center px-3 border-r border-slate-200">
                  <span className="text-emerald-600 text-base font-black block">80%</span>
                  <span className="text-slate-500 text-[10px]">Giảng viên</span>
                </div>
                <div className="text-center px-3">
                  <span className="text-blue-600 text-base font-black block">20%</span>
                  <span className="text-slate-500 text-[10px]">Phí hạ tầng</span>
                </div>
              </div>
            </div>

            {/* ── Tabs Navigation ─────────────────────────────────────── */}
            <div className="space-y-4">
              <div className="flex border-b border-slate-200 gap-6 text-xs sm:text-sm font-semibold">
                <button
                  onClick={() => setActiveTab('payouts')}
                  className={`pb-3 transition-colors flex items-center gap-2 ${
                    activeTab === 'payouts'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <History className="w-4 h-4" />
                  Lịch sử yêu cầu rút tiền ({analytics?.payoutsHistory?.length || 0})
                </button>

                <button
                  onClick={() => setActiveTab('courses')}
                  className={`pb-3 transition-colors flex items-center gap-2 ${
                    activeTab === 'courses'
                      ? 'text-blue-600 border-b-2 border-blue-600'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  Chi tiết doanh thu theo khóa học ({analytics?.coursesBreakdown?.length || 0})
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
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {analytics.payoutsHistory.map((payout) => (
                            <tr key={payout._id} className="hover:bg-slate-50/70 transition-colors">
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
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 font-bold px-2.5 py-1 rounded-full border border-amber-200">
                                    <Clock className="w-3 h-3 text-amber-600" /> Chờ xử lý
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600">
                                {payout.adminNote || '—'}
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
                            <th className="py-3 px-4 text-right">Thực nhận (80%)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {analytics.coursesBreakdown.map((item) => (
                            <tr key={item.courseId} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3.5 px-4">
                                <div className="font-bold text-slate-900">{item.title}</div>
                                <span className={`text-[10px] px-2 py-0.2 rounded-full font-semibold ${
                                  item.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                                }`}>
                                  {item.status === 'published' ? 'Đang mở bán' : 'Bản nháp / Tạm ẩn'}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 font-semibold text-slate-700">
                                {item.isFree ? 'Miễn phí' : `${item.price.toLocaleString('vi-VN')} đ`}
                              </td>
                              <td className="py-3.5 px-4 text-slate-700 font-semibold">
                                {item.studentCount} học viên
                              </td>
                              <td className="py-3.5 px-4 text-slate-900 font-bold">
                                {item.grossRevenue.toLocaleString('vi-VN')} đ
                              </td>
                              <td className="py-3.5 px-4 text-right font-black text-emerald-600">
                                {item.instructorEarnings.toLocaleString('vi-VN')} đ
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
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
    </div>
  );
}
