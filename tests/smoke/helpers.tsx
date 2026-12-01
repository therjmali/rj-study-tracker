import { render, fireEvent, act } from '@testing-library/react';
import { Profiler } from 'react';
import { MotionConfig } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeSubjects, makeSessions, TODAY } from './fixtures';

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const tick = (ms = 400) => act(async () => { await sleep(ms); });

/** Boot the REAL app (guest mode) with realistic data and wait until the navigation bar is there. */
export async function bootApp(extra: Record<string, unknown> = {}) {
  localStorage.setItem('rj-guest-mode-v1', '1');
  localStorage.setItem('nursing-tracker-v6', JSON.stringify({
    subjects: makeSubjects(),
    dailyLogs: [{ date: TODAY, hoursStudied: 1, mood: 'good', notes: '', sessions: [] }],
    semesterConfig: { startDate: TODAY, endDate: TODAY, exams: [] },
    lastUpdated: new Date().toISOString(),
  }));
  localStorage.setItem('nursing-dbsessions-v1', JSON.stringify(makeSessions()));
  // dismiss first-run tours / banners so they don't cover the screen
  for (const [k, v] of Object.entries({ 'rj-onboarded-v1': '1', 'nursing-onboarding-done': '1', ...extra })) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const { bootStorage } = await import('../../src/platform/storage');
  await bootStorage().catch(() => undefined);
  const { initializeCloudAuth } = await import('../../src/platform/cloud/authStore');
  await initializeCloudAuth();
  const App = (await import('../../src/App')).default;
  const prof = (globalThis as any).__onRender as undefined | ((id: string, phase: string, d: number) => void);
  const tree = <QueryClientProvider client={new QueryClient()}><MotionConfig reducedMotion="always"><App /></MotionConfig></QueryClientProvider>;
  const view = render(prof ? <Profiler id="app" onRender={prof}>{tree}</Profiler> : tree);
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    if (btn(view.container, 'Syllabus')) break;
    await tick(250);
  }
  return view;
}

export const btn = (root: ParentNode, label: string | RegExp) =>
  Array.from(root.querySelectorAll('button, [role="button"], [role="tab"]')).find(b => {
    const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
    const a = b.getAttribute('aria-label') || '';
    return typeof label === 'string' ? (t === label || a === label) : (label.test(t) || label.test(a));
  }) as HTMLElement | undefined;

export async function click(root: ParentNode, label: string | RegExp, ms = 500) {
  const b = btn(root, label);
  if (!b) throw new Error(`Button not found: ${String(label)}`);
  fireEvent.click(b);
  await tick(ms);
}

export const labels = (root: ParentNode) =>
  Array.from(root.querySelectorAll('button, [role="button"], [role="tab"]')).map(b => ((b.textContent || '').replace(/\s+/g, ' ').trim() || b.getAttribute('aria-label') || '').slice(0, 40)).filter(Boolean);

/** Collect every uncaught error / React error / console.error that is not a known-benign warning. */
export function trapErrors() {
  const errors: string[] = [];
  const onErr = (e: ErrorEvent) => errors.push(String(e.error?.stack || e.message).slice(0, 500));
  window.addEventListener('error', onErr);
  const orig = console.error;
  console.error = (...a: unknown[]) => {
    const m = a.map(String).join(' ');
    if (/width\(0\) and height\(0\) of chart|Reduced Motion|not wrapped in act|ReactDOMTestUtils|validateDOMNesting|Each child in a list|act\(\.\.\.\)/.test(m)) return;
    errors.push(m.slice(0, 500));
  };
  return { errors, stop() { window.removeEventListener('error', onErr); console.error = orig; } };
}

/** Wait until a control with this label exists (lazy chunks load on demand). */
export async function waitFor(root: ParentNode, label: string | RegExp, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const b = btn(root, label); if (b) return b; await tick(250); }
  throw new Error(`Timed out waiting for ${String(label)}`);
}

/** Close the first-run tour, install prompt and banners that sit on top of the app. */
export async function clearOverlays(root: ParentNode) {
  for (const l of ['Close', 'Not now', 'Dismiss']) { const b = btn(root, l); if (b) { fireEvent.click(b); await tick(300); } }
}

/** Wait until the page text matches (lazy screens load on demand). */
export async function waitForText(root: ParentNode, re: RegExp, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (re.test(((root as HTMLElement).textContent || '').replace(/\s+/g, ' '))) return;
    await tick(300);
  }
  throw new Error(`Timed out waiting for text ${String(re)}. Got: ${((root as HTMLElement).textContent || '').replace(/\s+/g, ' ').slice(0, 300)}`);
}
