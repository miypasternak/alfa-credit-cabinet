import { beforeEach, describe, expect, it } from 'vitest';
import { LAST_USER_KEY, safeNext } from './authRedirect';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  });
});

describe('safeNext — куда вести после входа', () => {
  it('тот же пользователь возвращается на свою заявку', () => {
    store.set(LAST_USER_KEY, 'u-coffee');
    expect(safeNext('/app/applications/a-1', 'u-coffee')).toBe('/app/applications/a-1');
  });
  it('другой пользователь попадает в список, а не на чужую заявку или кредит', () => {
    store.set(LAST_USER_KEY, 'u-coffee');
    expect(safeNext('/app/applications/a-1', 'u-vector')).toBe('/app/applications');
    expect(safeNext('/app/apply/a-1', 'u-vector')).toBe('/app/applications');
    expect(safeNext('/app/loans/l-1', 'u-vector')).toBe('/app/loans');
  });
  it('разделы без конкретной записи открываются любому; чужие адреса — нет', () => {
    expect(safeNext('/app/feed', 'u-vector')).toBe('/app/feed');
    expect(safeNext(null, 'u-vector')).toBe('/app');
    expect(safeNext('/bank', 'u-vector')).toBe('/app');
    expect(safeNext('https://example.com', 'u-vector')).toBe('/app');
  });
});
