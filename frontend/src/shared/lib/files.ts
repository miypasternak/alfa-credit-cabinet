/** Проверка документа до загрузки — те же правила, что на бэкенде (MAX_UPLOAD_MB, ALLOWED в storage.py). */
export const MAX_UPLOAD_MB = 15;
export const ALLOWED_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.xlsx', '.xls'];

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;

/** Текст ошибки или null, если файл подходит */
export function validateUpload(file: { name: string; size: number }): string | null {
  const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
  if (!ALLOWED_EXT.includes(ext)) return `Файл «${file.name}» не подходит: загрузите PDF, JPG, PNG или XLSX.`;
  if (file.size === 0) return `Файл «${file.name}» пустой.`;
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024)
    return `Файл «${file.name}» весит ${formatSize(file.size)} — это больше ${MAX_UPLOAD_MB} МБ. Сожмите его или разделите на части.`;
  return null;
}
