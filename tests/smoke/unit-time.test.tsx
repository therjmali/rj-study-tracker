import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, cleanup } from '@testing-library/react';
import { bootApp, click, btn, tick, trapErrors, clearOverlays, waitForText } from './helpers';
import { makeSubjects, TODAY } from './fixtures';

const stored = () => JSON.parse(localStorage.getItem('nursing-tracker-v6') || '{}');
const sessions = () => JSON.parse(localStorage.getItem('nursing-dbsessions-v1') || '[]');

// Several tests share this file: unmount the previous app so a test never clicks buttons of an older one.
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.useRealTimers(); });

describe('unit study time works like a topic\'s', () => {
  it('the unit window has Manual · Stopwatch · Countdown; adding time makes ONE unit entry and NO session; edit/delete/reset work', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    const before = sessions().length;
    const { openUnitTime } = await import('../../src/lib/unitTime');
    openUnitTime('s1', 'u2');
    await waitForText(document.body, /Unit study time/);
    const body = document.body;
    expect(btn(body, /Manual/)).toBeTruthy();
    expect(btn(body, /Stopwatch/)).toBeTruthy();
    expect(btn(body, /Countdown/)).toBeTruthy();
    expect(body.textContent).toMatch(/Added time/);
    fireEvent.click(btn(body, /Stopwatch/)!); await tick(300);
    fireEvent.click(btn(body, /Manual/)!); await tick(300);

    fireEvent.click(btn(body, /Add 30m study time/)!); await tick(2600);
    let u2 = stored().subjects[0].units[1];
    expect(u2.timeEntries.length).toBe(1);
    expect(u2.timeEntries[0].minutes).toBe(30);
    expect(u2.timeSpent).toBe(30);
    expect(sessions().length, 'no duplicate "Unit study session" is saved').toBe(before);
    expect(body.textContent).toMatch(/1 entry/);

    // edit: the pencil opens the inline editor
    fireEvent.click(body.querySelector('[aria-label="Edit entry"]')!); await tick(300);
    expect(body.textContent).toMatch(/Save/);
    fireEvent.click(btn(body, /^Save$|Save$/)!); await tick(2600);

    // delete the entry
    fireEvent.click(body.querySelector('[aria-label="Delete entry"]')!); await tick(2600);
    u2 = stored().subjects[0].units[1];
    expect(u2.timeEntries.length).toBe(0);
    expect(u2.timeSpent).toBe(0);
    expect(trap.errors).toEqual([]);
    trap.stop();
  });

  it('Stats: a unit row (old data with its duplicate session) counts once, and tapping it opens the unit window', async () => {
    const trap = trapErrors();
    const subjects = makeSubjects();
    (subjects[0].units[1] as any).timeEntries = [{ date: TODAY, minutes: 60, time: '10:00', note: 'Unit study session' }];
    (subjects[0].units[1] as any).timeSpent = 60;
    const state = { subjects, dailyLogs: [], semesterConfig: { startDate: TODAY, endDate: TODAY, exams: [] }, lastUpdated: new Date().toISOString() };
    const dup = [{ id: 'dup1', date: TODAY, minutes: 60, type: 'Unit', subjectId: 's1', unitId: 'u2', subjectName: 'ANAT', description: '[Unit 2: Respiratory] Unit study session', startTime: '10:00' }];
    const { container } = await bootApp({ 'nursing-tracker-v6': state, 'nursing-dbsessions-v1': dup });
    await clearOverlays(container);
    await click(container, 'Stats', 1800);
    await waitForText(document.body, /Respiratory.*\(Unit\)/);
    const txt = document.body.textContent || '';
    // the duplicate "Unit study session" row is gone from Session Time
    expect(txt).not.toMatch(/Unit study session\s*Unit 2/);
    const row = btn(document.body, /Respiratory.*\(Unit\)/)!;
    fireEvent.click(row);
    await waitForText(document.body, /Unit study time/);
    expect(document.body.textContent).toMatch(/1h/);
    expect(trap.errors).toEqual([]);
    trap.stop();
  });

  it('Reset all clears the unit\'s entries AND the old duplicate "Unit study session" copies (no ghost time left)', async () => {
    const trap = trapErrors();
    const subjects = makeSubjects();
    (subjects[0].units[1] as any).timeEntries = [{ date: TODAY, minutes: 60, time: '10:00' }, { date: TODAY, minutes: 30, time: '12:00' }];
    (subjects[0].units[1] as any).timeSpent = 90;
    const state = { subjects, dailyLogs: [], semesterConfig: { startDate: TODAY, endDate: TODAY, exams: [] }, lastUpdated: new Date().toISOString() };
    const dup = [
      { id: 'dup1', date: TODAY, minutes: 60, type: 'Unit', subjectId: 's1', unitId: 'u2', description: '[Unit 2: Respiratory] Unit study session' },
      { id: 'real1', date: TODAY, minutes: 20, type: 'Other', subjectId: 's1', description: '[MCQ] free quiz' },   // unrelated: must survive
    ];
    const { container } = await bootApp({ 'nursing-tracker-v6': state, 'nursing-dbsessions-v1': dup });
    await clearOverlays(container);
    const { openUnitTime } = await import('../../src/lib/unitTime');
    openUnitTime('s1', 'u2');
    await waitForText(document.body, /Unit study time/);
    expect(document.body.textContent).toMatch(/2 entries/);
    fireEvent.click(btn(document.body, /Reset all/)!); await tick(2800);
    const u2 = stored().subjects[0].units[1];
    expect(u2.timeEntries).toEqual([]);
    expect(u2.timeSpent).toBe(0);
    expect(sessions().map((x: any) => x.id), 'only the duplicate copy is removed').toEqual(['real1']);
    expect(trap.errors).toEqual([]);
    trap.stop();
  });
});
