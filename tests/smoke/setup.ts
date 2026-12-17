import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Node 25+ defines globalThis.localStorage with a getter returning undefined unless --localstorage-file is given,
// which can leave jsdom's Storage undefined in Vitest workers. Provide an in-memory Storage shim when missing.
function ensureWebStorage(name: 'localStorage' | 'sessionStorage') {
  const existing = (globalThis as Record<string, unknown>)[name] ?? (typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>)[name] : undefined);
  if (existing && typeof (existing as Storage).setItem === 'function') return;
  const store = new Map<string, string>();
  const shim: Storage = {
    get length() { return store.size; },
    clear() { store.clear(); },
    getItem(k: string) { return store.has(String(k)) ? store.get(String(k))! : null; },
    key(i: number) { return Array.from(store.keys())[i] ?? null; },
    removeItem(k: string) { store.delete(String(k)); },
    setItem(k: string, v: string) { store.set(String(k), String(v)); },
  };
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: shim });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, name, { configurable: true, writable: true, value: shim });
  }
}
ensureWebStorage('localStorage');
ensureWebStorage('sessionStorage');

// jsdom lacks several browser APIs the app relies on
class RO { observe() {} unobserve() {} disconnect() {} }
class IO { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } root = null; rootMargin = ''; thresholds = []; }
(globalThis as any).ResizeObserver ??= RO;
(globalThis as any).IntersectionObserver ??= IO;
Element.prototype.scrollIntoView ??= function () {};
Element.prototype.scrollTo ??= function () {} as any;
window.scrollTo = (() => {}) as any;
(navigator as any).vibrate ??= () => true;
window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as any;
(window as any).requestIdleCallback ??= (cb: any) => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 10 }), 1);
(window as any).cancelIdleCallback ??= (id: any) => clearTimeout(id);
HTMLCanvasElement.prototype.getContext = (() => null) as any;

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.useRealTimers(); });
