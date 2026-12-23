const listeners = new Set();
export function onEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function emitEvent(type, data = {}) {
  for (const fn of listeners) {
    try {
      fn(type, data);
    } catch {
      /* ignore */
    }
  }
}
