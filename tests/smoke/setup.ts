import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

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
