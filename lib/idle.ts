/**
 * Runs `callback` once the browser is idle, or after `fallbackMs` where it has
 * no requestIdleCallback. Returns a function that cancels it.
 *
 * Both idle functions are read together: Safari has neither, and carbon.js
 * adds a requestIdleCallback polyfill without cancelIdleCallback, so code that
 * checked only the first one called an undefined cancelIdleCallback on unmount.
 */
export function onIdle(
  callback: () => void,
  { timeout, fallbackMs }: { timeout: number; fallbackMs: number }
): () => void {
  const request = window.requestIdleCallback;
  const cancel = window.cancelIdleCallback;
  if (typeof request === 'function' && typeof cancel === 'function') {
    const handle = request.call(window, callback, { timeout });
    return () => cancel.call(window, handle);
  }
  const timer = window.setTimeout(callback, fallbackMs);
  return () => window.clearTimeout(timer);
}
