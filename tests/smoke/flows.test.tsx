import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, tick, trapErrors, clearOverlays, waitForText, labels } from './helpers';
import { TODAY } from './fixtures';

const flat = (el: ParentNode) => ((el as HTMLElement).textContent || '').replace(/\s+/g, ' ');
const stored = (k: string) => JSON.parse(localStorage.getItem(k) || 'null');

async function openTodayCard(container: HTMLElement) {
  await clearOverlays(container);
  await click(container, 'Stats', 2500);
  await waitForText(container, /Progress Calendar/);
  // today is selected by default — its day card is already open
  await waitForText(container, /Topic & Revision Time/);
  await waitForText(container, /Activity Type/);   // the Add Study Time form loads lazily
}

describe('Study Time card: sessions and Add Study Time', () => {
  it('tap a session → edit (with confirmation) and delete (with confirmation); Add Study Time tabs + manual log', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await openTodayCard(container);
    const body = document.body;

    // ── Add Study Time is open by default with the three tabs
    expect(btn(body, /Manual/)).toBeTruthy();
    expect(flat(body)).toMatch(/Activity Type/);
    for (const a of ['MCQ', 'Self-Study', 'Lecture', 'Other', 'Custom']) expect(flat(body)).toContain(a);

    // ── tap the MCQ session row → Edit / Duplicate / Delete appear
    const row = btn(body, /heart quiz|ANAT.*MCQ/) || Array.from(body.querySelectorAll('button[aria-expanded]')).find(b => /MCQ/.test(b.textContent || ''));
    expect(row, 'MCQ session row').toBeTruthy();
    fireEvent.click(row!); await tick(500);
    expect(btn(body, /Edit/)).toBeTruthy(); expect(btn(body, /Duplicate/)).toBeTruthy(); expect(btn(body, /Delete/)).toBeTruthy();

    // ── Edit → editor opens (date, duration, activity, subject, notes) → change duration → confirmation lists the change
    fireEvent.click(btn(body, /^Edit$/)!); await tick(1000);
    expect(flat(body)).toMatch(/Edit Study Session/);
    expect(flat(body)).toMatch(/Date/);
    // the editor is the LAST sheet in the DOM — pick its own 1h chip, not the one in Add Study Time
    const chips = Array.from(body.querySelectorAll('button')).filter(b => (b.textContent || '').trim() === '1h');
    fireEvent.click(chips[chips.length - 1]); await tick(300);
    fireEvent.click(btn(body, /Update Session/)!); await tick(700);
    expect(flat(body)).toMatch(/Save these changes\?/);
    expect(flat(body)).toMatch(/Duration: 30m → 1h/);
    fireEvent.click(btn(body, /Save changes/)!); await tick(900);
    const sess = stored('nursing-dbsessions-v1').find((s: any) => s.id === 'ss1');
    expect(sess.minutes).toBe(60);
    expect(sess.description).toMatch(/^\[MCQ\]/);        // activity tag survives the edit

    // ── Delete asks first
    const row2 = Array.from(body.querySelectorAll('button[aria-expanded]')).find(b => /MCQ/.test(b.textContent || ''));
    expect(btn(body, /^Delete$/), 'actions collapsed after editing').toBeFalsy();
    fireEvent.click(row2!); await tick(400);
    fireEvent.click(btn(body, /^Delete$/)!); await tick(700);
    expect(flat(body)).toMatch(/Delete|Remove/);
    expect(stored('nursing-dbsessions-v1').some((s: any) => s.id === 'ss1')).toBe(true);   // not deleted yet
    console.log('AFTER DELETE CLICK:', JSON.stringify(labels(body).slice(-14)), JSON.stringify(flat(body).match(/.{0,80}(Remove|Delete this|Delete session).{0,120}/)?.[0]));
    const confirm = btn(body, /^Delete$/) || btn(body, /Delete session|Yes/);
    fireEvent.click(confirm!); await tick(900);
    expect(stored('nursing-dbsessions-v1').some((s: any) => s.id === 'ss1')).toBe(false);

    console.log('ERRORS', JSON.stringify(trap.errors)); trap.stop();
    expect(trap.errors).toEqual([]);
  });
});
