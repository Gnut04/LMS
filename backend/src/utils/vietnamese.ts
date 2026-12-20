/**
 * Chuyển chuỗi tìm kiếm thành biểu thức chính quy (Regex) không phân biệt dấu tiếng Việt (khớp 2 chiều).
 * Ví dụ: "co ban" hoặc "cơ bản" -> "c[oóòỏõọôốồổỗộơớờởỡợ]\s+b[aáàảãạâấầẩẫậăắằẳẵặ]n"
 * An toàn chống ReDoS: chuẩn hóa NFD, gộp khoảng trắng thừa, giới hạn tối đa 100 ký tự và escape ký tự Regex đặc biệt.
 */
const MAX_SEARCH_KEYWORD_LENGTH = 100;

export function buildVietnameseRegex(keyword: string): RegExp {
  if (!keyword || typeof keyword !== 'string' || !keyword.trim()) return /.*/;

  const charMap: Record<string, string> = {
    a: '[aáàảãạâấầẩẫậăắằẳẵặAÁÀẢÃẠÂẤẦẨẪẬĂẮẰẲẴẶ]',
    e: '[eéèẻẽẹêếềểễệEÉÈẺẼẸÊẾỀỂỄỆ]',
    i: '[iíìỉĩịIÍÌỈĨỊ]',
    o: '[oóòỏõọôốồổỗộơớờởỡợOÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢ]',
    u: '[uúùủũụưứừửữựUÚÙỦŨỤƯỨỪỬỮỰ]',
    y: '[yýỳỷỹỵYÝỲỶỸỴ]',
    d: '[dđDĐ]',
  };

  // 1. Trim, gộp nhiều khoảng trắng liên tiếp thành 1 dấu cách (tránh \s+\s+ gây ReDoS) và cắt giới hạn 100 ký tự
  const normalized = keyword
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_SEARCH_KEYWORD_LENGTH)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

  // 2. Escape toàn bộ ký tự Regex đặc biệt
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 3. Chuyển đổi sang pattern khớp mọi biến thể dấu tiếng Việt
  let regexPattern = '';
  for (const char of escaped) {
    if (charMap[char]) {
      regexPattern += charMap[char];
    } else if (char === ' ') {
      regexPattern += '\\s+';
    } else {
      regexPattern += char;
    }
  }

  return new RegExp(regexPattern, 'i');
}
