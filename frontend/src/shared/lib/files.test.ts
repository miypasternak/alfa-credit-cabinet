import { describe, expect, it } from 'vitest';
import { validateUpload } from './files';

const MB = 1024 * 1024;
describe('проверка документа до загрузки', () => {
  it('больше 15 МБ — понятный текст с размером', () => {
    expect(validateUpload({ name: 'scan.pdf', size: 23.4 * MB })).toBe('Файл «scan.pdf» весит 23,4 МБ — это больше 15 МБ. Сожмите его или разделите на части.');
  });
  it('ровно 15 МБ и меньше — можно', () => {
    expect(validateUpload({ name: 'scan.PDF', size: 15 * MB })).toBeNull();
    expect(validateUpload({ name: 'photo.jpg', size: 100 })).toBeNull();
  });
  it('формат и пустой файл', () => {
    expect(validateUpload({ name: 'virus.exe', size: 10 })).toMatch(/не подходит/);
    expect(validateUpload({ name: 'a.pdf', size: 0 })).toMatch(/пустой/);
  });
});
