import { afterEach, describe, expect, it, vi } from 'vitest';
import { onIdle } from '@/lib/idle';
import { isLoadError, reloadForLoadError, shouldReload } from '@/lib/load-error';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('onIdle', () => {
  it('falls back to a timer when requestIdleCallback has no cancelIdleCallback (carbon.js polyfill)', () => {
    vi.useFakeTimers();
    const polyfill = vi.fn();
    vi.stubGlobal('window', {
      requestIdleCallback: polyfill,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const run = vi.fn();
    const cancel = onIdle(run, { timeout: 3000, fallbackMs: 1500 });
    expect(polyfill).not.toHaveBeenCalled();
    expect(() => cancel()).not.toThrow();
    vi.advanceTimersByTime(2000);
    expect(run).not.toHaveBeenCalled();
  });

  it('uses and cancels the native pair', () => {
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal('window', { requestIdleCallback: vi.fn(() => 7), cancelIdleCallback });
    onIdle(() => {}, { timeout: 3000, fallbackMs: 1500 })();
    expect(cancelIdleCallback).toHaveBeenCalledWith(7);
  });
});

describe('load errors', () => {
  it('detects chunk and fetch failures only', () => {
    const chunk = Object.assign(new Error('Failed to load chunk /_next/static/chunks/a.js'), {
      name: 'ChunkLoadError',
    });
    expect(isLoadError(chunk)).toBe(true);
    expect(isLoadError(new TypeError('Load failed'))).toBe(true);
    expect(isLoadError(new TypeError('window.cancelIdleCallback is not a function'))).toBe(false);
    expect(isLoadError(null)).toBe(false);
  });

  it('reloads a path once, then shows the error', () => {
    const store = new Map<string, string>();
    const reload = vi.fn();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    vi.stubGlobal('window', { location: { pathname: '/posts/a', reload } });
    const error = new TypeError('Failed to fetch');
    expect(shouldReload(error)).toBe(true);
    reloadForLoadError();
    expect(reload).toHaveBeenCalledOnce();
    expect(shouldReload(error)).toBe(false);
  });

  it('never reloads without sessionStorage', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
    });
    vi.stubGlobal('window', { location: { pathname: '/posts/a' } });
    expect(shouldReload(new TypeError('Failed to fetch'))).toBe(false);
  });
});
