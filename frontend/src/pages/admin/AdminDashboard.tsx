import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminService } from '@/services/admin.service';
import { exportToCsv } from '@/lib/csv';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  DollarSign, 
  Users, 
  BookOpen, 
  CheckCircle2, 
  Calendar,
  ArrowRight,
  Download
} from 'lucide-react';
import { Link } from 'react-router-dom';

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function AdminDashboard() {
  const todayStr = formatLocalDate(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(''); // Rỗng = Tất cả

  const { data, isLoading } = useQuery({
    queryKey: ['admin-stats', selectedDate],
    queryFn: () => adminService.getStats({ date: selectedDate || undefined }),
  });

  const responseData = (data as any)?.data;
  const stats = responseData?.stats || {
    totalRevenue: 0,
    totalEnrollments: 0,
    totalUsers: 0,
    studentsCount: 0,
    instructorsCount: 0,
    adminsCount: 0,
    totalCourses: 0,
    publishedCoursesCount: 0,
    draftCoursesCount: 0,
  };

  const selectedDateStats = responseData?.selectedDateStats;
  const dailyBreakdown = responseData?.dailyBreakdown || [];
  const filteredOrders = responseData?.filteredOrders || [];
  const categoriesStats = responseData?.categoriesStats || [];

  const handleSelectToday = () => {
    setSelectedDate(todayStr);
  };

  const handleSelectYesterday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    setSelectedDate(formatLocalDate(d));
  };

  const handleSelectAll = () => {
    setSelectedDate('');
  };

  const handleExportDailyCsv = () => {
    if (!dailyBreakdown || dailyBreakdown.length === 0) {
      toast.warning('Chưa có dữ liệu doanh thu theo ngày để xuất CSV.');
      return;
    }
    const headers = ['Ngày', 'Số đơn hoàn thành', 'Doanh thu (VND)'];
    const rows = dailyBreakdown.map((item: any) => [item.date, item.count, item.revenue]);
    exportToCsv(`doanh-thu-ngay-lms-${todayStr}.csv`, headers, rows);
    toast.success('Đã xuất báo cáo doanh thu theo ngày CSV.');
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-500 font-medium">Đang tải số liệu hệ thống...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Title & Quick Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Tổng quan hệ thống</h2>
          <p className="text-xs text-slate-500">Thống kê hoạt động kinh doanh, người dùng và khóa học toàn nền tảng.</p>
        </div>

        {/* Quick Date Presets */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant={selectedDate === '' ? 'default' : 'outline'}
            size="sm"
            onClick={handleSelectAll}
            className={`h-8 text-xs rounded-xl ${selectedDate === '' ? 'bg-blue-600 text-white' : 'border-slate-200 text-slate-600'}`}
          >
            Tất cả
          </Button>
          <Button
            variant={selectedDate === todayStr ? 'default' : 'outline'}
            size="sm"
            onClick={handleSelectToday}
            className={`h-8 text-xs rounded-xl ${selectedDate === todayStr ? 'bg-blue-600 text-white' : 'border-slate-200 text-slate-600'}`}
          >
            Hôm nay
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleSelectYesterday}
            className="h-8 text-xs rounded-xl border-slate-200 text-slate-600"
          >
            Hôm qua
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportDailyCsv}
            className="h-8 text-xs rounded-xl border-slate-200 text-slate-700 hover:bg-slate-100"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" /> Xuất CSV
          </Button>
        </div>
      </div>

      {/* ── 4 KPI Metric Cards (Đơn giản & Rõ nét) ───────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Doanh thu */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Tổng doanh thu</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl font-bold text-slate-900 block">
            {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(stats.totalRevenue)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">Tích lũy từ đơn thanh toán</span>
        </div>

        {/* Học viên */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Học viên</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl font-bold text-slate-900 block">{stats.studentsCount}</span>
          <span className="text-[11px] text-slate-400 mt-1 block">{stats.totalEnrollments} lượt ghi danh khóa học</span>
        </div>

        {/* Giảng viên */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span className="font-semibold">Giảng viên</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl font-bold text-slate-900 block">{stats.instructorsCount}</span>
          <span className="text-[11px] text-slate-400 mt-1 block">{stats.adminsCount} Quản trị viên</span>
        </div>

        {/* Khóa học */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Tổng khóa học</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl font-bold text-slate-900 block">{stats.totalCourses}</span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {stats.publishedCoursesCount} đã xuất bản • {stats.draftCoursesCount} bản nháp
          </span>
        </div>
      </div>

      {/* ── Filter By Date Section ───────────────────────────────────── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2 text-slate-800">
            <Calendar className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold">Lịch sử giao dịch & Doanh thu theo ngày</h3>
          </div>

          {/* Date Picker Input */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Chọn ngày xem:</span>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-8 text-xs bg-slate-50 border-slate-200 rounded-xl w-auto"
            />
            {selectedDate && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSelectAll}
                className="h-8 text-xs text-slate-400 hover:text-slate-700"
              >
                Xóa lọc
              </Button>
            )}
          </div>
        </div>

        {/* Selected Date Summary Highlight Banner */}
        {selectedDate && selectedDateStats && (
          <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-blue-900">
                Thống kê ngày: <strong className="text-blue-700 font-bold">{new Date(selectedDate).toLocaleDateString('vi-VN')}</strong>
              </span>
              <p className="text-[11px] text-blue-700/80">
                Có <strong>{selectedDateStats.count}</strong> giao dịch thành công trong ngày này.
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs text-blue-600 font-medium block">Doanh thu trong ngày</span>
              <span className="text-lg font-bold text-blue-900">
                {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedDateStats.revenue)}
              </span>
            </div>
          </div>
        )}

        {/* Orders Table */}
        {filteredOrders.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-xs">
            {selectedDate 
              ? `Không có giao dịch nào phát sinh trong ngày ${new Date(selectedDate).toLocaleDateString('vi-VN')}.`
              : 'Chưa có giao dịch nào được ghi nhận trên hệ thống.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[360px] overflow-y-auto pr-1">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white shadow-2xs z-10">
                <tr className="border-b border-slate-100 text-slate-400 font-semibold">
                  <th className="pb-3 pt-1 pl-1">Học viên</th>
                  <th className="pb-3 pt-1">Khóa học</th>
                  <th className="pb-3 pt-1">Số tiền</th>
                  <th className="pb-3 pt-1">Thời gian</th>
                  <th className="pb-3 pt-1 text-right pr-1">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredOrders.map((order: any) => {
                  const buyerName = order.userId?.profile?.firstName
                    ? `${order.userId.profile.firstName} ${order.userId.profile.lastName || ''}`.trim()
                    : order.userId?.email || 'Học viên';

                  const formattedDate = new Date(order.createdAt).toLocaleDateString('vi-VN', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <tr key={order._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 pl-1">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-bold flex items-center justify-center text-[10px] shrink-0">
                            {buyerName.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-900 block">{buyerName}</span>
                            <span className="text-[10px] text-slate-400 block">{order.userId?.email}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 truncate max-w-[200px] font-medium" title={order.courseId?.title}>
                        {order.courseId?.title || 'Khóa học'}
                      </td>
                      <td className="py-3 font-semibold text-emerald-600">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(order.amount || 0)}
                      </td>
                      <td className="py-3 text-slate-400">{formattedDate}</td>
                      <td className="py-3 text-right pr-1">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" /> Thành công
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Bottom Grid: Daily Breakdown & Categories Distribution ───── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Lịch sử tổng kết theo các ngày gần đây */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Doanh thu tổng hợp theo từng ngày</h3>
            <span className="text-xs text-slate-400">{dailyBreakdown.length} ngày phát sinh giao dịch</span>
          </div>

          <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
            {dailyBreakdown.slice(0, 7).map((item: any) => {
              const isSelected = selectedDate === item.date;
              return (
                <div
                  key={item.date}
                  onClick={() => setSelectedDate(item.date)}
                  className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-all flex items-center justify-between ${
                    isSelected
                      ? 'bg-blue-50 border-blue-300 shadow-2xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Calendar className="w-4 h-4 text-blue-600" />
                      <span>{new Date(item.date).toLocaleDateString('vi-VN')}</span>
                    </div>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">
                      {item.count} đơn hàng hoàn tất
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="font-bold text-slate-900 block">
                      {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(item.revenue)}
                    </span>
                    <span className="text-[10px] text-blue-600 font-medium hover:underline">Nhấn để xem chi tiết →</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 1 Col: Categories Distribution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">Phân bố Khóa học theo Danh mục</h3>
            <Link to="/admin/categories" className="text-xs text-blue-600 font-semibold hover:underline flex items-center gap-1">
              <span>Quản lý</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="space-y-2.5 max-h-[300px] overflow-y-auto">
            {categoriesStats.map((cat: any) => (
              <Link
                key={cat._id}
                to="/admin/categories"
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs hover:border-blue-200 transition-colors block"
              >
                <div>
                  <p className="font-bold text-slate-800">{cat.name}</p>
                  <span className="text-[11px] text-slate-400">/{cat.slug}</span>
                </div>
                <span className="font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg text-xs shrink-0">
                  {cat.courseCount || 0} khóa học
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
