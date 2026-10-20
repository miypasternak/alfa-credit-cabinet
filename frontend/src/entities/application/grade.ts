import type { Grade } from '@/api/types';

export const gradeVariant: Record<Grade, 'success' | 'progress' | 'action' | 'negative'> = { A: 'success', B: 'progress', C: 'action', D: 'negative' };
