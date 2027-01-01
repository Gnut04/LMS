/**
 * frontend/src/pages/instructor/InstructorCoupons.tsx
 *
 * Trang Quản lý Mã giảm giá do Giảng viên tạo trong Instructor Studio.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { InstructorSubNav } from '@/components/InstructorSubNav';
import {
  couponService,
  type CouponDiscountType,
  type CouponItem,
} from '@/services/coupon.service';
import { instructorService } from '@/services/instructor.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Copy,
  Edit,
  Plus,
  Power,
  Tag,
  Trash2,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

function toLocalDateTimeInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDefaultExpiryInput(): string {
  const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return toLocalDateTimeInput(d.toISOString());
}

export function InstructorCoupons() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'inactive'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponItem | null>(null);

  // Modal Form State
  const [code, setCode] = useState('');
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [discountType, setDiscountType] = useState<CouponDiscountType>('percentage');
  const [discountValue, setDiscountValue] = useState<string>('20');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState<string>('');
  const [minOrderAmount, setMinOrderAmount] = useState<string>('0');
  const [maxUses, setMaxUses] = useState<string>('50');
  const [startsAt, setStartsAt] = useState<string>(() => toLocalDateTimeInput());
  const [expiresAt, setExpiresAt] = useState<string>(() => getDefaultExpiryInput());

  // Lấy danh sách khóa học trả phí của giảng viên
  const { data: coursesData } = useQuery({
    queryKey: ['instructor-courses'],
    queryFn: () => instructorService.getMyCourses(),
  });
  const rawCourses = (coursesData as any)?.data?.courses ?? (coursesData as any)?.courses ?? coursesData;
  const allMyCourses: any[] = Array.isArray(rawCourses) ? rawCourses : [];
  const paidCourses = allMyCourses.filter((c) => !c.isFree && Number(c.price || 0) > 0);

  // Lấy danh sách mã giảm giá
  const { data: couponsRes, isLoading } = useQuery({
    queryKey: ['instructor-coupons', statusFilter],
    queryFn: () =>
      couponService.getMyCoupons({
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: 50,
      }),
  });
  const coupons = couponsRes?.coupons || [];

  const openCreateModal = () => {
    setEditingCoupon(null);
    setCode('');
    setSelectedCourseIds(paidCourses.length === 1 ? [paidCourses[0]._id] : []);
    setDiscountType('percentage');
    setDiscountValue('20');
    setMaxDiscountAmount('');
    setMinOrderAmount('0');
    setMaxUses('50');
    setStartsAt(toLocalDateTimeInput());
    setExpiresAt(getDefaultExpiryInput());
    setIsModalOpen(true);
  };

  const openEditModal = (c: CouponItem) => {
    setEditingCoupon(c);
    setCode(c.code);
    setSelectedCourseIds(
      (c.courseIds || []).map((item: any) => (typeof item === 'string' ? item : item._id))
    );
    setDiscountType(c.discountType);
    setDiscountValue(String(c.discountValue));
    setMaxDiscountAmount(c.maxDiscountAmount ? String(c.maxDiscountAmount) : '');
    setMinOrderAmount(String(c.minOrderAmount || 0));
    setMaxUses(String(c.maxUses));
    setStartsAt(toLocalDateTimeInput(c.startsAt));
    setExpiresAt(toLocalDateTimeInput(c.expiresAt));
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        code: code.trim().toUpperCase(),
        courseIds: selectedCourseIds,
        discountType,
        discountValue: Number(discountValue),
        maxDiscountAmount:
          discountType === 'percentage' && maxDiscountAmount.trim()
            ? Number(maxDiscountAmount)
            : null,
        minOrderAmount: Number(minOrderAmount || 0),
        maxUses: Number(maxUses),
        startsAt: new Date(startsAt).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
      };
      if (editingCoupon) {
        return couponService.updateCoupon(editingCoupon._id, payload);
      }
      return couponService.createCoupon(payload);
    },
    onSuccess: (res) => {
      toast.success(res.message || 'Đã lưu mã giảm giá thành công!');
      setIsModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['instructor-coupons'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể lưu mã giảm giá.');
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      couponService.updateCoupon(id, { isActive }),
    onSuccess: () => {
      toast.success('Đã cập nhật trạng thái mã giảm giá.');
      queryClient.invalidateQueries({ queryKey: ['instructor-coupons'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể cập nhật trạng thái mã.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => couponService.deleteCoupon(id),
    onSuccess: (res) => {
      toast.success(res.message || 'Đã xóa mã giảm giá.');
      queryClient.invalidateQueries({ queryKey: ['instructor-coupons'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa mã giảm giá.');
    },
  });

  const toggleCourseSelection = (cid: string) => {
    setSelectedCourseIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
    );
  };

  // Kiểm tra cảnh báo mã có thể giảm về 0đ (tối đa 50 lượt)
  const selectedPaidCourses = paidCourses.filter((c) => selectedCourseIds.includes(c._id));
  const minSelectedPrice =
    selectedPaidCourses.length > 0
      ? Math.min(...selectedPaidCourses.map((c) => Number(c.price || 0)))
      : 0;
  const numericVal = Number(discountValue || 0);
  const canReduceToZero =
    selectedPaidCourses.length > 0 &&
    ((discountType === 'percentage' && numericVal === 100 && !maxDiscountAmount.trim()) ||
      (discountType === 'fixed' && numericVal >= minSelectedPrice));

  const getStatusBadge = (c: CouponItem) => {
    const now = Date.now();
    if (!c.isActive) {
      return { label: 'Đã tắt', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    }
    if (new Date(c.expiresAt).getTime() < now) {
      return { label: 'Hết hạn', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    }
    if (c.usedCount >= c.maxUses) {
      return { label: 'Hết lượt', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    }
    return { label: 'Hoạt động', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const handleCopyCode = (couponCode: string) => {
    navigator.clipboard.writeText(couponCode).then(
      () => toast.success(`Đã sao chép mã ${couponCode}`),
      () => toast.info(`Mã giảm giá: ${couponCode}`)
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />
      <InstructorSubNav />

      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Tag className="w-6 h-6 text-blue-600" />
              Quản lý Mã giảm giá (Coupons)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Tạo mã khuyến mãi cho các khóa học trả phí của bạn. Doanh thu chia{' '}
              <strong className="text-slate-700">95% Giảng viên / 5% Phí hạ tầng</strong> trên giá
              thực thu sau giảm.
            </p>
          </div>

          <Button
            onClick={openCreateModal}
            disabled={paidCourses.length === 0}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-semibold shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Tạo mã giảm giá
          </Button>
        </div>

        {paidCourses.length === 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              Bạn chưa có khóa học trả phí nào. Hãy tạo khóa học có giá bán &gt; 0đ để tạo mã giảm
              giá.
            </span>
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'active', label: 'Đang hoạt động' },
            { id: 'expired', label: 'Đã hết hạn' },
            { id: 'inactive', label: 'Đã tắt' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Coupons Table */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Đang tải danh sách mã giảm giá...
            </div>
          ) : coupons.length === 0 ? (
            <div className="py-16 text-center space-y-2 text-slate-400">
              <Tag className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">Chưa có mã giảm giá nào</p>
              <p className="text-xs">
                Bấm &ldquo;Tạo mã giảm giá&rdquo; để bắt đầu chiến dịch ưu đãi cho học viên.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Mã giảm giá</th>
                    <th className="py-3 px-4">Mức giảm</th>
                    <th className="py-3 px-4">Khóa học áp dụng</th>
                    <th className="py-3 px-4">Lượt dùng</th>
                    <th className="py-3 px-4">Thời hạn</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {coupons.map((c) => {
                    const badge = getStatusBadge(c);
                    const courseList = Array.isArray(c.courseIds) ? c.courseIds : [];
                    return (
                      <tr key={c._id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg">
                              {c.code}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(c.code)}
                              className="p-1 text-slate-400 hover:text-blue-600 rounded"
                              title="Sao chép mã"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-bold text-blue-700">
                          {c.discountType === 'percentage'
                            ? `Giảm ${c.discountValue}%`
                            : `Giảm ${Number(c.discountValue).toLocaleString('vi-VN')} đ`}
                          {c.maxDiscountAmount ? (
                            <span className="block text-[10px] font-normal text-slate-500">
                              Tối đa {Number(c.maxDiscountAmount).toLocaleString('vi-VN')} đ
                            </span>
                          ) : null}
                          {c.minOrderAmount > 0 ? (
                            <span className="block text-[10px] font-normal text-slate-500">
                              Đơn tối thiểu {Number(c.minOrderAmount).toLocaleString('vi-VN')} đ
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-4 max-w-[220px]">
                          <div className="space-y-0.5">
                            {courseList.slice(0, 2).map((item: any, idx: number) => (
                              <p
                                key={typeof item === 'string' ? item : item._id || idx}
                                className="truncate text-slate-700 font-medium"
                              >
                                • {typeof item === 'string' ? item : item.title}
                              </p>
                            ))}
                            {courseList.length > 2 && (
                              <span className="text-[10px] text-blue-600 font-semibold">
                                +{courseList.length - 2} khóa học khác
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800">
                          {c.usedCount} / {c.maxUses}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                          <div>{new Date(c.startsAt).toLocaleDateString('vi-VN')}</div>
                          <div className="text-[11px] text-slate-400">
                            → {new Date(c.expiresAt).toLocaleDateString('vi-VN')}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(c)}
                              className="h-7 w-7 text-slate-500 hover:text-blue-600"
                              title="Chỉnh sửa"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={toggleActiveMutation.isPending}
                              onClick={() =>
                                toggleActiveMutation.mutate({ id: c._id, isActive: !c.isActive })
                              }
                              className={`h-7 w-7 ${
                                c.isActive
                                  ? 'text-emerald-600 hover:text-amber-600'
                                  : 'text-slate-400 hover:text-emerald-600'
                              }`}
                              title={c.isActive ? 'Tắt mã' : 'Bật lại mã'}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={deleteMutation.isPending}
                              onClick={() => deleteMutation.mutate(c._id)}
                              className="h-7 w-7 text-slate-400 hover:text-red-600"
                              title={c.usedCount > 0 ? 'Vô hiệu hóa mã' : 'Xóa mã'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Modal Tạo / Sửa Mã giảm giá */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-blue-600" />
                {editingCoupon ? `Chỉnh sửa mã ${editingCoupon.code}` : 'Tạo mã giảm giá mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Mã giảm giá (3–30 ký tự A-Z, 0-9, _, -) *
                </label>
                <Input
                  type="text"
                  placeholder="VD: GIAM20, TET2026"
                  value={code}
                  disabled={Boolean(editingCoupon && editingCoupon.usedCount > 0)}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="font-mono uppercase rounded-xl h-9 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Loại giảm giá *</label>
                  <select
                    value={discountType}
                    disabled={Boolean(editingCoupon && editingCoupon.usedCount > 0)}
                    onChange={(e) => setDiscountType(e.target.value as CouponDiscountType)}
                    className="w-full bg-white border border-slate-200 rounded-xl h-9 px-3 text-xs font-medium"
                  >
                    <option value="percentage">Theo phần trăm (%)</option>
                    <option value="fixed">Số tiền cố định (VND)</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    {discountType === 'percentage' ? 'Mức giảm (1–100%) *' : 'Số tiền giảm (VND) *'}
                  </label>
                  <Input
                    type="number"
                    min={discountType === 'percentage' ? 1 : 1000}
                    max={discountType === 'percentage' ? 100 : undefined}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="rounded-xl h-9 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {discountType === 'percentage' && (
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Giảm tối đa (VND, tùy chọn)
                    </label>
                    <Input
                      type="number"
                      min={1000}
                      placeholder="Không giới hạn"
                      value={maxDiscountAmount}
                      onChange={(e) => setMaxDiscountAmount(e.target.value)}
                      className="rounded-xl h-9 text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Đơn tối thiểu (VND)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={minOrderAmount}
                    onChange={(e) => setMinOrderAmount(e.target.value)}
                    className="rounded-xl h-9 text-xs"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Giới hạn tổng lượt dùng *
                  </label>
                  <Input
                    type="number"
                    min={editingCoupon?.usedCount || 1}
                    max={canReduceToZero ? 50 : undefined}
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    className="rounded-xl h-9 text-xs"
                    required
                  />
                </div>
              </div>

              {canReduceToZero && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    Mã giảm giá này có thể đưa khóa học về <strong>0đ</strong>, hệ thống giới hạn
                    tối đa <strong>50 lượt sử dụng</strong>.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Bắt đầu từ *</label>
                  <Input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="rounded-xl h-9 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Hết hạn lúc *</label>
                  <Input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="rounded-xl h-9 text-xs"
                    required
                  />
                </div>
              </div>

              {/* Chọn khóa học trả phí */}
              <div className="space-y-2">
                <label className="font-semibold text-slate-700 block">
                  Áp dụng cho khóa học trả phí ({selectedCourseIds.length} đã chọn) *
                </label>
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {paidCourses.map((c) => {
                    const checked = selectedCourseIds.includes(c._id);
                    return (
                      <label
                        key={c._id}
                        className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCourseSelection(c._id)}
                            className="w-4 h-4 rounded text-blue-600"
                          />
                          <span className="truncate font-medium text-slate-800">{c.title}</span>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                          {Number(c.price).toLocaleString('vi-VN')} đ
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl text-xs"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saveMutation.isPending || selectedCourseIds.length === 0 || !code.trim()}
                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                  {saveMutation.isPending ? 'Đang lưu...' : editingCoupon ? 'Lưu cập nhật' : 'Tạo mã'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
