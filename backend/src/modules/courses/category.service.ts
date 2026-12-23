import { Category } from './category.model';
import { Course } from './course.model';
import { Errors } from '../../common/errors/AppError';

/**
 * Chuẩn hóa slug tiếng Việt an toàn: tách dấu NFD, chuyển đ -> d, lowercase, thay ký tự đặc biệt thành '-'
 */
export function normalizeCategorySlug(raw: string): string {
  return String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export class CategoryService {
  static async getAllCategories() {
    return Category.find().sort({ order: 1 });
  }

  static async getCategoryBySlug(slug: string) {
    const category = await Category.findOne({ slug });
    if (!category) throw Errors.notFound('Danh mục');
    return category;
  }

  static async createCategory(data: any) {
    const name = typeof data?.name === 'string' ? data.name.trim() : '';
    if (!name) {
      throw Errors.badRequest('Tên danh mục không được để trống');
    }

    const rawSlug = typeof data?.slug === 'string' && data.slug.trim() ? data.slug : name;
    const slug = normalizeCategorySlug(rawSlug);
    if (!slug) {
      throw Errors.badRequest('Đường dẫn (slug) danh mục không hợp lệ');
    }

    const existing = await Category.findOne({ slug }).lean();
    if (existing) {
      throw Errors.conflict('Danh mục với đường dẫn (slug) này đã tồn tại');
    }

    const category = await Category.create({
      name,
      slug,
      description: typeof data?.description === 'string' ? data.description.trim() : '',
      icon: typeof data?.icon === 'string' && data.icon.trim() ? data.icon.trim() : 'BookOpen',
      parentId: data?.parentId || null,
      order: Number.isFinite(Number(data?.order)) ? Number(data.order) : 0,
      isActive: data?.isActive !== undefined ? Boolean(data.isActive) : true,
    });

    return category;
  }

  static async updateCategory(id: string, data: any) {
    if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
      throw Errors.badRequest('Mã danh mục không hợp lệ');
    }

    const category = await Category.findById(id);
    if (!category) throw Errors.notFound('Danh mục');

    // Whitelist tường minh các trường được phép cập nhật (chống Mass Assignment)
    const updatePayload: Record<string, any> = {};

    if (typeof data?.name === 'string') {
      const trimmedName = data.name.trim();
      if (!trimmedName) {
        throw Errors.badRequest('Tên danh mục không được để trống');
      }
      updatePayload.name = trimmedName;
    }

    if (typeof data?.slug === 'string' && data.slug.trim()) {
      const normalizedSlug = normalizeCategorySlug(data.slug);
      if (!normalizedSlug) {
        throw Errors.badRequest('Đường dẫn (slug) danh mục không hợp lệ');
      }
      const duplicate = await Category.findOne({
        slug: normalizedSlug,
        _id: { $ne: category._id },
      }).lean();
      if (duplicate) {
        throw Errors.conflict('Danh mục với đường dẫn (slug) này đã tồn tại');
      }
      updatePayload.slug = normalizedSlug;
    }

    if (data?.description !== undefined) {
      updatePayload.description = typeof data.description === 'string' ? data.description.trim() : '';
    }
    if (data?.icon !== undefined && typeof data.icon === 'string') {
      updatePayload.icon = data.icon.trim() || 'BookOpen';
    }
    if (data?.parentId !== undefined) {
      updatePayload.parentId = data.parentId || null;
    }
    if (data?.order !== undefined && Number.isFinite(Number(data.order))) {
      updatePayload.order = Number(data.order);
    }
    if (data?.isActive !== undefined) {
      updatePayload.isActive = Boolean(data.isActive);
    }

    const updated = await Category.findByIdAndUpdate(
      category._id,
      { $set: updatePayload },
      { new: true, runValidators: true }
    );
    if (!updated) throw Errors.notFound('Danh mục');
    return updated;
  }

  static async deleteCategory(id: string) {
    if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
      throw Errors.badRequest('Mã danh mục không hợp lệ');
    }

    const category = await Category.findById(id).lean();
    if (!category) throw Errors.notFound('Danh mục');

    const courseCount = await Course.countDocuments({ categoryId: id });
    if (courseCount > 0) {
      throw Errors.conflict(
        `Không thể xóa danh mục này vì đang có ${courseCount} khóa học liên quan`
      );
    }

    await Category.findByIdAndDelete(id);
    return category;
  }
}
