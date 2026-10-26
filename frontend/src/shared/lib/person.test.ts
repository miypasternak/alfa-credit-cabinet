import { describe, expect, it } from 'vitest';
import { firstName } from './person';

describe('firstName', () => {
  it('«Имя Фамилия» → имя', () => expect(firstName('Анна Смирнова')).toBe('Анна'));
  it('ФИО → имя, а не фамилия', () => expect(firstName('Смирнова Анна Сергеевна')).toBe('Анна'));
  it('одно слово и пусто', () => {
    expect(firstName('Анна')).toBe('Анна');
    expect(firstName('  ')).toBe('');
    expect(firstName(undefined)).toBe('');
  });
});
