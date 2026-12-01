import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, tick, trapErrors, clearOverlays, waitFor, labels } from './helpers';

const stored = (k: string) => JSON.parse(localStorage.getItem(k) || 'null');

async function openTopicByName(container: HTMLElement, name: RegExp) {
  await clearOverlays(container);
  await click(container, 'Syllabus', 800);
  await waitFor(container, /Show Units \(2\)/);
  await click(container, /Show Units \(2\)/, 1200);
  fireEvent.click(btn(container, /Cardiovascular/)!);
  await tick(1200);
  fireEvent.click(btn(container, name)!);
  await tick(1800);
}
const openFirstTopic = (c: HTMLElement) => openTopicByName(c, /ECG Basics/);   // an untouched topic
const last = <T,>(a: T[]) => a[a.length - 1];

describe('timer → saved study time (end to end)', () => {
  it('stopwatch in the topic window saves a topic entry + mirrored session; Save shows after 30s', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await openFirstTopic(container);
    const body = document.body;
    fireEvent.click(btn(body, /Stopwatch/)!); await tick(400);
    fireEvent.click(btn(body, /^Start$/)!); await tick(600);
    expect(btn(body, /Pause/)).toBeTruthy();
    // 3 minutes later
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3 * 60 * 1000);
    await tick(1500);
    const save = btn(body, /^Save \d+m$/);
    console.log('LABELS', JSON.stringify(labels(body).filter(l => /Save|Pause|Resume|Start/.test(l))));
    expect(save, 'Save button after 3 minutes').toBeTruthy();
    fireEvent.click(save!); await tick(2500);
    vi.useRealTimers();

    const app = stored('nursing-tracker-v6');
    const t = app.subjects[0].units[0].subTopics.find((x: any) => x.id === 't3');
    expect(t.timeEntries.length).toBe(1);
    expect(t.timeEntries[0].minutes).toBeGreaterThanOrEqual(3);
    expect(t.timeSpent).toBe(t.timeEntries[0].minutes);
    const sessions = stored('nursing-dbsessions-v1');
    const mirror = sessions.find((s: any) => s.topicId === 't3');
    expect(mirror.description).toMatch(/^\[Stopwatch\]/);
    console.log('ERRORS', JSON.stringify(trap.errors)); trap.stop();
    expect(trap.errors).toEqual([]);
  });

  it('Revision window: Stopwatch Save marks the round Done and logs revision time (not main time)', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await openTopicByName(container, /Anatomy of Heart/);   // completed, R1 already done → the window opens on R2
    const body = document.body;
    fireEvent.click(btn(body, /R1R2R3R4/)!); await tick(1500);
    // the Revision window is the top-most sheet → use ITS tabs / buttons
    const tabs = Array.from(body.querySelectorAll('[role="tab"]')).filter(t => /Stopwatch/.test(t.textContent || ''));
    fireEvent.click(last(tabs)); await tick(400);
    const starts = Array.from(body.querySelectorAll('button')).filter(b => (b.textContent || '').trim() === 'Start');
    fireEvent.click(last(starts)); await tick(600);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 4 * 60 * 1000);
    await tick(1500);
    const saves = Array.from(body.querySelectorAll('button')).filter(b => /^Save \d+m$/.test((b.textContent || '').trim()));
    expect(saves.length, 'Save button in the Revision window').toBeGreaterThan(0);
    fireEvent.click(last(saves)); await tick(2500);
    vi.useRealTimers();

    const app = stored('nursing-tracker-v6');
    const t = app.subjects[0].units[0].subTopics.find((x: any) => x.id === 't1');
    expect(t.revisions.R2.status).toBe('complete');                  // saving the session marks the round Done
    expect(t.revisions.R2.completedDate).toBeTruthy();
    expect(t.revisions.R2.timeEntries.length).toBe(1);
    expect(t.revisions.R2.timeSpent).toBeGreaterThanOrEqual(4);
    expect(t.revisions.R1.timeSpent).toBe(20);                       // R1 untouched
    expect(t.timeEntries.length).toBe(1);                            // main topic time untouched (the 40m fixture entry)
    expect(t.timeSpent).toBe(40);
    const mirror = stored('nursing-dbsessions-v1').find((s: any) => /Revision R2/.test(s.description || ''));
    expect(mirror.description).toMatch(/^\[Revision R2 Stopwatch\]/);
    console.log('ERRORS', JSON.stringify(trap.errors)); trap.stop();
    expect(trap.errors).toEqual([]);
  });
});
