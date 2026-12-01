import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { click, tick, trapErrors, clearOverlays, btn } from './helpers';
import { TODAY } from './fixtures';

const BAD = /something went wrong|failed to load|could not load/i;
const flat = (el: ParentNode) => ((el as HTMLElement).textContent || '').replace(/\s+/g, ' ');

async function bootWith(seed: Record<string, string>) {
  localStorage.setItem('rj-guest-mode-v1', '1');
  for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  const { bootStorage } = await import('../../src/platform/storage');
  await bootStorage().catch(() => undefined);
  const { initializeCloudAuth } = await import('../../src/platform/cloud/authStore');
  await initializeCloudAuth();
  const App = (await import('../../src/App')).default;
  const view = render(<QueryClientProvider client={new QueryClient()}><MotionConfig reducedMotion="always"><App /></MotionConfig></QueryClientProvider>);
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && !btn(view.container, 'Syllabus')) await tick(250);
  return view;
}

async function walkEveryTab(container: HTMLElement) {
  await clearOverlays(container);
  for (const tab of ['Syllabus', 'Stats', 'Review', 'Profile', 'Home']) {
    const b = btn(container, tab);
    if (!b) continue;
    b.click();
    await tick(2200);
    expect(flat(container), `tab ${tab}`).not.toMatch(BAD);
  }
}

describe('old, partial and damaged saved data never crashes a screen', () => {
  it('very old topics (no revisions / timeEntries / dates) and sessions without fields', async () => {
    const trap = trapErrors();
    const legacy = {
      subjects: [{ id: 's1', name: 'Old Subject', shortName: 'OLD', color: '#123456', units: [
        { id: 'u1', name: 'Unit 1', subTopics: [
          { id: 'a', name: 'No fields at all' },
          { id: 'b', name: 'Completed, no date', completed: true },
          { id: 'c', name: 'Total but no entries', completed: true, completedDate: TODAY, timeSpent: 50 },
          { id: 'd', name: 'Bad entries', timeEntries: [{ date: TODAY }, { minutes: 5 }, null, { date: TODAY, minutes: 'x' }], revisions: { R1: null, R2: { status: 'complete' }, R9: {} } },
        ] },
        { id: 'u2', name: 'Empty unit', subTopics: [] },
        { id: 'u3', name: 'Unit without subTopics' },
      ] },
      { id: 's2', name: 'No units' }],
      dailyLogs: [{ date: TODAY }, { date: 'bad-date', hoursStudied: 'x', sessions: [{}] }],
    };
    const sessions = [{ id: 'x1', date: TODAY }, { id: 'x2', date: TODAY, minutes: '30' }, { id: 'x3', minutes: 20 }, null];
    const { container } = await bootWith({ 'nursing-tracker-v6': JSON.stringify(legacy), 'nursing-dbsessions-v1': JSON.stringify(sessions) });
    await walkEveryTab(container);
    console.log('ERRORS', JSON.stringify(trap.errors.slice(0, 3))); trap.stop();
    expect(trap.errors).toEqual([]);
  });

  it('corrupted JSON in storage still opens the app', async () => {
    const trap = trapErrors();
    const { container } = await bootWith({ 'nursing-tracker-v6': '{"subjects": [', 'nursing-dbsessions-v1': 'not json', 'nursing-settings-v2': '[[[' });
    expect(btn(container, 'Syllabus'), 'app reached the main screen').toBeTruthy();
    await walkEveryTab(container);
    console.log('ERRORS', JSON.stringify(trap.errors.slice(0, 3))); trap.stop();
    expect(trap.errors).toEqual([]);
  });
}, 90000);
