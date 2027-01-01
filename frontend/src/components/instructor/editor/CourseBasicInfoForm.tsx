import { useState } from 'react';
import type { Category } from '@/services/course.service';
import { uploadService } from '@/services/upload.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Info, Save, Upload } from 'lucide-react';

interface CourseBasicInfoFormProps {
  isNew: boolean;
  categories: Category[];
  title: string;
  onTitleChange: (val: string) => void;
  slug: string;
  onSlugChange: (val: string) => void;
  categoryId: string;
  onCategoryIdChange: (val: string) => void;
  level: string;
  onLevelChange: (val: string) => void;
  price: number | string;
  onPriceChange: (val: number | string) => void;
  isFree: boolean;
  onIsFreeChange: (val: boolean) => void;
  thumbnail: string;
  onThumbnailChange: (val: string) => void;
  shortDescription: string;
  onShortDescriptionChange: (val: string) => void;
  description: string;
  onDescriptionChange: (val: string) => void;
  isSaving: boolean;
  isAnyFileUploading: boolean;
  onThumbnailUploadingChange: (uploading: boolean) => void;
  onCancel: () => void;
  onSaveAll: () => void;
}

export function CourseBasicInfoForm({
  isNew,
  categories,
  title,
  onTitleChange,
  slug,
  onSlugChange,
  categoryId,
  onCategoryIdChange,
  level,
  onLevelChange,
  price,
  onPriceChange,
  isFree,
  onIsFreeChange,
  thumbnail,
  onThumbnailChange,
  shortDescription,
  onShortDescriptionChange,
  description,
  onDescriptionChange,
  isSaving,
  isAnyFileUploading,
  onThumbnailUploadingChange,
  onCancel,
  onSaveAll,
}: CourseBasicInfoFormProps) {
  const [thumbnailUploadProgress, setThumbnailUploadProgress] = useState(0);
  const [isThumbnailUploading, setIsThumbnailUploading] = useState(false);

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.warning('Kích thước ảnh bìa không được vượt quá 5MB');
      e.target.value = '';
      return;
    }
    setIsThumbnailUploading(true);
    onThumbnailUploadingChange(true);
    setThumbnailUploadProgress(0);
    try {
      const res = await uploadService.uploadFile(file, 'thumbnails', (pct) => {
        setThumbnailUploadProgress(pct);
      });
      onThumbnailChange(res.url);
      toast.success('Đã tải ảnh bìa lên thành công');
    } catch (err: any) {
      toast.error(parseErrorMessage(err) || 'Lỗi upload ảnh bìa');
    } finally {
      setIsThumbnailUploading(false);
      onThumbnailUploadingChange(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 max-w-4xl">
      <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
        <Info className="w-5 h-5 text-blue-600" />
        <h2 className="text-lg font-bold text-slate-900">Thông tin cơ bản của khóa học</h2>
      </div>

      <div className="space-y-4 text-xs sm:text-sm">
        {/* Title */}
        <div>
          <label className="font-semibold text-slate-700 block mb-1.5">
            Tiêu đề khóa học <span className="text-red-500">*</span>
          </label>
          <Input
            type="text"
            placeholder="Ví dụ: Lập trình Node.js & Express Toàn Tập"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            className="rounded-xl h-10 text-xs sm:text-sm"
          />
        </div>

        {/* Slug */}
        <div>
          <label className="font-semibold text-slate-700 block mb-1.5">
            Đường dẫn tĩnh (Slug URL)
          </label>
          <Input
            type="text"
            placeholder="lap-trinh-nodejs-express-toan-tap (Tùy chọn, hệ thống tự sinh nếu để trống)"
            value={slug}
            onChange={(e) => onSlugChange(e.target.value)}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono text-slate-600"
          />
        </div>

        {/* Category & Level */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="font-semibold text-slate-700 block mb-1.5">Danh mục</label>
            <select
              value={categoryId}
              onChange={(e) => onCategoryIdChange(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Chọn danh mục</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1.5">Cấp độ</label>
            <select
              value={level}
              onChange={(e) => onLevelChange(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500"
            >
              <option value="all_levels">Tất cả cấp độ</option>
              <option value="beginner">Cơ bản (Beginner)</option>
              <option value="intermediate">Trung cấp (Intermediate)</option>
              <option value="advanced">Nâng cao (Advanced)</option>
            </select>
          </div>
        </div>

        {/* Price & IsFree */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="font-semibold text-slate-700 block mb-1.5">Giá bán (VND)</label>
            <Input
              type="number"
              disabled={isFree}
              placeholder="Ví dụ: 499000"
              value={isFree ? 0 : price}
              onChange={(e) => onPriceChange(e.target.value)}
              className="rounded-xl h-10 text-xs sm:text-sm"
            />
          </div>

          <div className="flex items-center pt-6">
            <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isFree}
                onChange={(e) => {
                  onIsFreeChange(e.target.checked);
                  if (e.target.checked) onPriceChange(0);
                }}
                className="w-4 h-4 rounded text-blue-600"
              />
              <span>Khóa học miễn phí (Miễn phí 100%)</span>
            </label>
          </div>
        </div>

        {/* Thumbnail URL */}
        <div className="space-y-2 pt-2">
          <label className="font-semibold text-slate-700 block">
            Ảnh đại diện khóa học (Thumbnail)
          </label>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {thumbnail ? (
              <div className="relative w-40 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                <img
                  src={thumbnail}
                  alt="Thumbnail preview"
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-40 h-24 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 text-xs shrink-0">
                Chưa có ảnh
              </div>
            )}

            <div className="space-y-2 flex-1 w-full">
              <div className="flex items-center gap-2">
                <label className="cursor-pointer bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-2xs">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>
                    {isThumbnailUploading
                      ? `Đang tải (${thumbnailUploadProgress}%)...`
                      : 'Tải ảnh từ máy'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleThumbnailUpload}
                  />
                </label>
                <span className="text-xs text-slate-400">hoặc dán URL:</span>
              </div>

              <Input
                type="text"
                placeholder="https://images.unsplash.com/..."
                value={thumbnail}
                onChange={(e) => onThumbnailChange(e.target.value)}
                className="rounded-xl h-9 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Short Description */}
        <div className="pt-2">
          <label className="font-semibold text-slate-700 block mb-1.5">Mô tả ngắn gọn</label>
          <textarea
            rows={2}
            placeholder="Tóm tắt ngắn 1-2 câu về giá trị khóa học mang lại..."
            value={shortDescription}
            onChange={(e) => onShortDescriptionChange(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>

        {/* Full Description */}
        <div className="pt-2">
          <label className="font-semibold text-slate-700 block mb-1.5">
            Mô tả chi tiết khóa học
          </label>
          <textarea
            rows={6}
            placeholder="Giới thiệu đầy đủ về kiến thức, đối tượng phù hợp, lộ trình giảng dạy..."
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Bottom Actions on Tab 1 */}
      <div className="pt-6 border-t border-slate-100 flex justify-end gap-3">
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          className="text-slate-600 hover:text-slate-900 rounded-xl text-xs font-semibold"
        >
          Hủy
        </Button>
        <Button
          onClick={onSaveAll}
          disabled={isSaving || isAnyFileUploading || !title.trim()}
          className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6 shadow-sm"
        >
          <Save className="w-4 h-4 mr-1.5" />
          {isSaving
            ? 'Đang lưu...'
            : isAnyFileUploading
            ? 'Đang tải tệp...'
            : isNew
            ? 'Tiếp tục: Tạo chương trình học'
            : 'Lưu thay đổi'}
        </Button>
      </div>
    </div>
  );
}
