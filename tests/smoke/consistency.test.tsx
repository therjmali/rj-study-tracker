import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, waitFor, tick, trapErrors, clearOverlays, waitForText } from './helpers';
import { TODAY } from './fixtures';

const flat = (el: ParentNode) => ((el as HTMLElement).textContent || '').replace(/\s+/g, ' ');

/**
 * Fixture truth for today: topic 40m + revision R1 20m + MCQ session 30m = 1h 30m studied;
 * topics done = 1 topic + 1 finished revision round = 2. (The timer's 40m mirror session must NOT be added again.)
 */
describe('cross-screen consistency for today', () => {
  it('every screen tells the same story', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);

    // Home dashboard
    await waitForText(container, /1h 30m/);
    expect(flat(container)).toMatch(/2\/10/);            // floating pill: 2 topics done today

    // Stats → Daily Log
    await click(container, 'Stats', 500);
    await waitFor(container, /Daily Log/);
    await click(container, /Daily Log/, 1500);
    await waitForText(container, /in topic time/);

    // calendar cell for today: 2 topics done (topic + revision round) and 1h 30m
    const dayNum = String(Number(TODAY.slice(8)));
    const cell = Array.from(container.querySelectorAll('button')).find(b => (b.textContent || '').startsWith(dayNum) && /✓/.test(b.textContent || ''));
    expect(cell, 'today cell').toBeTruthy();
    expect(flat(cell!)).toMatch(new RegExp(`^${dayNum}2 ✓`));
    expect(flat(cell!)).toMatch(/1h 30m/);

    // Session Manager: the timer copy of topic time is labelled and not added twice
    const text = flat(container);
    expect(text).toMatch(/in topic time/);
    expect(text).toMatch(/Total30m/);                      // MCQ session only
    expect(text).toMatch(/2 · 30m/);                       // the day group header agrees (no 1h 10m)
    expect(text).toMatch(/timer copy of topic time is listed here/);

    // Charts → Progress Calendar → today's day card
    await click(container, /Charts/, 500);
    await waitForText(container, /Progress Calendar/);
    const todayBtn = container.querySelector('button.rj-cal-day[aria-label*=", Today"]') as HTMLElement | null;
    expect(todayBtn, 'today cell in the Progress Calendar').toBeTruthy();
    fireEvent.click(todayBtn!);
    await waitForText(container, /Topic & Revision Time/);
    const day = flat(container);
    // the Total card: Topic 40m · Revision 20m · Session 30m = 1h 30m — and NOT the timer's 40m copy again
    expect(day).toMatch(/Total1h 30m/);
    expect(day).toMatch(/📖 Topic40m/);
    expect(day).toMatch(/🔁 Revision20m/);
    expect(day).toMatch(/⏱ Session30m/);
    // revision rows carry their own R1 badge
    expect(day).toMatch(/R1/);

    // Charts tab: one subject, ONE number everywhere (topic 40m + 15m earlier entry + revision 20m + MCQ 30m = 1h 45m)
    const full = flat(container);
    const nums = [...full.matchAll(/ANAT(.{0,30})/g)]
      .map(m => m[1].replace(/\d+%/g, ' ').replace(/\d+\/\d+/g, ' '))
      .flatMap(seg => seg.match(/\d+h \d+m|\d+m/g) || []);
    console.log('ANAT numbers:', JSON.stringify(nums));
    expect(nums.length).toBeGreaterThan(1);
    for (const v of nums.filter(n => /h/.test(n))) expect(['1h 45m', '1h 48m']).toContain(v);   // 1h 48m = the same 1.75h shown to one decimal
    expect(full).toMatch(/ANAT1\/41h 45m/);        // Subject Breakdown + Subject Progress
    expect(full).toMatch(/ANAT: 1h 45m/);           // Time Distribution

    expect(trap.errors).toEqual([]);
    trap.stop();
  });
});
