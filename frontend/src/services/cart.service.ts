import apiClient from './api';

export interface CartCourseItem {
  courseId: string;
  addedAt: string;
  course: {
    _id: string;
    title: string;
    slug: string;
    thumbnail?: string;
    price: number;
    isFree?: boolean;
    status: string;
    rating?: number;
    ratingCount?: number;
    instructorId?: {
      _id: string;
      profile?: {
        firstName?: string;
        lastName?: string;
        avatar?: string;
      };
    };
  };
}

export interface CartResponse {
  items: CartCourseItem[];
  itemCount: number;
  subtotal: number;
  removedUnavailableCount: number;
}

export const cartService = {
  getCart: async () => {
    const res = await apiClient.get<any, { success: boolean; data: CartResponse }>('/cart');
    return res.data;
  },

  addItem: async (courseId: string) => {
    const res = await apiClient.post<
      any,
      { success: boolean; message: string; data: CartResponse }
    >('/cart/items', { courseId });
    return res;
  },

  removeItem: async (courseId: string) => {
    const res = await apiClient.delete<
      any,
      { success: boolean; message: string; data: CartResponse }
    >(`/cart/items/${courseId}`);
    return res;
  },

  clearCart: async () => {
    const res = await apiClient.delete<
      any,
      { success: boolean; message: string; data: CartResponse }
    >('/cart');
    return res;
  },
};
