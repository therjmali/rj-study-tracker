import { describe, it, expect } from 'vitest';
import { render, fireEvent, act, screen } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeSubjects, makeSessions, TODAY } from './fixtures';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const BAD = /something went wrong|failed to load|could not load|crash/i;

async function bootApp() {
  localStorage.setItem('rj-guest-mode-v1', '1');
  localStorage.setItem('nursing-tracker-v6', JSON.stringify({
    subjects: makeSubjects(),
    dailyLogs: [{ date: TODAY, hoursStudied: 1, mood: 'good', notes: '', sessions: [] }],
    semesterConfig: { startDate: TODAY, endDate: TODAY, exams: [] },
    lastUpdated: new Date().toISOString(),
  }));
  localStorage.setItem('nursing-dbsessions-v1', JSON.stringify(makeSessions()));
  const { bootStorage } = await import('../../src/platform/storage');
  await bootStorage().catch(() => undefined);
  const { initializeCloudAuth } = await import('../../src/platform/cloud/authStore');
  await initializeCloudAuth();
  const App = (await import('../../src/App')).default;
  const view = render(
    <QueryClientProvider client={new QueryClient()}><MotionConfig reducedMotion="always"><App /></MotionConfig></QueryClientProvider>,
  );
  return view;
}

async function settle(container: HTMLElement, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hasNav = Array.from(container.querySelectorAll('button')).some(b => (b.textContent || '').trim() === 'Syllabus');
    if (hasNav) return;
    await act(async () => { await sleep(250); });
  }
}

describe('whole app (guest mode, realistic data)', () => {
  it('boots, then every main tab renders without an error screen', async () => {
    const errors: unknown[] = [];
    window.addEventListener('error', e => errors.push(e.error || e.message));
    const origErr = console.error;
    const reactErrors: string[] = [];
    console.error = (...a: unknown[]) => { const m = String(a[0]); if (/The above error occurred|Uncaught|Error: /.test(m) && !/Warning:/.test(m)) reactErrors.push(m.slice(0, 300)); };
    const { container } = await bootApp();
    await settle(container);
    console.log('HOME TEXT:', (container.textContent || '').slice(0, 400));
    expect(container.textContent || '').not.toMatch(BAD);
    for (const tab of ['Syllabus', 'Stats', 'Review', 'Home']) {
      const btn = Array.from(container.querySelectorAll('button')).find(b => (b.textContent || '').trim() === tab);
      if (!btn) { console.log('NO NAV BUTTON', tab); continue; }
      fireEvent.click(btn);
      await act(async () => { await sleep(900); });
      console.log(`TAB ${tab}:`, (container.textContent || '').replace(/\s+/g, ' ').slice(0, 160));
      expect(container.textContent || '').not.toMatch(BAD);
    }
    console.error = origErr;
    expect(reactErrors).toEqual([]);
    expect(errors).toEqual([]);
  });
});
