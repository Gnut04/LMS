import { Category } from './category.model';

export class CategoryService {
  static async getAllCategories() {
    return Category.find().sort({ order: 1 });
  }

  static async getCategoryBySlug(slug: string) {
    const category = await Category.findOne({ slug });
    if (!category) throw new Error('Category not found');
    return category;
  }

  static async createCategory(data: any) {
    const { name, slug, description, icon, parentId, order } = data;
    
    // Simple validation
    if (!name || !slug) {
      throw new Error('Name and slug are required');
    }

    const category = await Category.create({
      name,
      slug,
      description,
      icon,
      parentId: parentId || null,
      order: order || 0,
    });

    return category;
  }

  static async updateCategory(id: string, data: any) {
    const category = await Category.findByIdAndUpdate(id, data, { new: true, runValidators: true });
    if (!category) throw new Error('Category not found');
    return category;
  }

  static async deleteCategory(id: string) {
    const category = await Category.findByIdAndDelete(id);
    if (!category) throw new Error('Category not found');
    return category;
  }
}
