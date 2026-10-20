import { describe, expect, it } from 'vitest';
import { phaseStates, STATUS_META } from './statusMeta';
import type { ApplicationStatus } from '@/api/types';

const ALL: ApplicationStatus[] = ['DRAFT', 'SUBMITTED', 'CHECKING', 'NEEDS_INFO', 'SCORING', 'MANUAL_REVIEW', 'APPROVED', 'COUNTER_OFFER', 'REJECTED', 'SIGNING', 'DISBURSING', 'ISSUED', 'CANCELLED', 'CLOSED'];

describe('STATUS_META', () => {
  it('описывает каждый статус', () => {
    for (const s of ALL) {
      expect(STATUS_META[s].title.length).toBeGreaterThan(3);
      expect(STATUS_META[s].hint.length).toBeGreaterThan(10);
    }
  });
  it('статусы, требующие действия, подписывают кнопку', () => {
    for (const s of ALL) if (STATUS_META[s].needsClientAction) expect(STATUS_META[s].actionLabel).toBeTruthy();
  });
  it('финальные статусы не опрашиваются', () => {
    for (const s of ALL) if (STATUS_META[s].isFinal) expect(STATUS_META[s].isProcessing).toBe(false);
  });
});

describe('phaseStates', () => {
  it('проверка — второй этап', () => {
    expect(phaseStates('CHECKING')).toEqual(['done', 'current', 'upcoming', 'upcoming', 'upcoming']);
  });
  it('выдача — всё пройдено', () => {
    expect(phaseStates('ISSUED').every((s) => s === 'done')).toBe(true);
  });
  it('отказ останавливает на решении', () => {
    expect(phaseStates('REJECTED')).toEqual(['done', 'done', 'stopped', 'upcoming', 'upcoming']);
  });
});
