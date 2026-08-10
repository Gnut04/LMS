/**
 * Chuyển chuỗi tìm kiếm thành biểu thức chính quy (Regex) không phân biệt dấu tiếng Việt.
 * Ví dụ: "co ban" -> "c[oóòỏõọôốồổỗộơớờởỡợ]\s+b[aáàảãạâấầẩẫậăắằẳẵặ]n"
 * Giúp tìm kiếm "co ban" sẽ khớp với cả "Cơ bản", "CO BAN", "cơ bản"...
 */
export function buildVietnameseRegex(keyword: string): RegExp {
  if (!keyword || !keyword.trim()) return /.*/;

  const charMap: Record<string, string> = {
    a: '[aáàảãạâấầẩẫậăắằẳẵặAÁÀẢÃẠÂẤẦẨẪẬĂẮẰẲẴẶ]',
    e: '[eéèẻẽẹêếềểễệEÉÈẺẼẸÊẾỀỂỄỆ]',
    i: '[iíìỉĩịIÍÌỈĨỊ]',
    o: '[oóòỏõọôốồổỗộơớờởỡợOÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢ]',
    u: '[uúùủũụưứừửữựUÚÙỦŨỤƯỨỪỬỮỰ]',
    y: '[yýỳỷỹỵYÝỲỶỸỴ]',
    d: '[dđDĐ]',
  };

  const escaped = keyword
    .trim()
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
