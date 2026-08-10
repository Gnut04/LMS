import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Chuyển chuỗi tiếng Việt có dấu thành không dấu (lowercase, chuẩn hóa)
 * Giúp tìm kiếm không dấu vẫn ra kết quả chính xác
 * Ví dụ: "Lập Trình Cơ Bản" -> "lap trinh co ban"
 */
export function removeVietnameseTones(str: string): string {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}
