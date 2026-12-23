/**
 * frontend/src/lib/csv.ts
 *
 * Xuất file CSV chuẩn kế toán:
 * - Gắn UTF-8 BOM (\uFEFF) để Microsoft Excel hiển thị chuẩn tiếng Việt có dấu.
 * - Escape dấu ngoặc kép (") thành "".
 * - Chống CSV Formula Injection (thêm dấu ' vào đầu ô nếu bắt đầu bằng =, +, -, @, \t, \r).
 */

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (FORMULA_INJECTION_RE.test(str) || FORMULA_INJECTION_RE.test(str.trimStart())) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const csvContent = buildCsvContent(headers, rows);
  const safeFilename = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', safeFilename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
