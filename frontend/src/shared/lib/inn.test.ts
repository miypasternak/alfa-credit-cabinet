import { describe, expect, it } from 'vitest';
import { innError, isValidInn } from './inn';

describe('isValidInn', () => {
  it('принимает корректные ИНН', () => {
    expect(isValidInn('7705123452')).toBe(true);
    expect(isValidInn('771345678963')).toBe(true);
  });
  it('отклоняет опечатки', () => {
    expect(isValidInn('7705123453')).toBe(false);
    expect(isValidInn('771345678964')).toBe(false);
    expect(isValidInn('123')).toBe(false);
  });
  it('даёт понятные ошибки', () => {
    expect(innError('')).toMatch(/Укажите/);
    expect(innError('12ab')).toMatch(/цифр/);
    expect(innError('7705123453')).toMatch(/контрольная/);
    expect(innError('7705123452')).toBeNull();
  });
});
