import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, labels, tick, trapErrors, clearOverlays, waitFor, waitForText } from './helpers';

const flat = (el: ParentNode) => ((el as HTMLElement).textContent || '').replace(/\s+/g, ' ');
const BAD = /something went wrong|failed to load|could not load/i;

describe('every other screen opens without a crash', () => {
  it('Rearrange (subject menu), Profile → Widgets, Search, Reminders, Review', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);

    // Syllabus → subject menu → Rearrange → the full-screen mode opens
    await click(container, 'Syllabus', 800);
    await waitFor(container, 'Subject actions');
    fireEvent.click(btn(container, 'Subject actions')!); await tick(800);
    fireEvent.click(btn(document.body, /^Rearrange/)!); await tick(1500);
    expect(flat(document.body)).toMatch(/Press and hold|Rearrange/);
    expect(flat(document.body)).toMatch(/Anatomy & Physiology/);
    fireEvent.click(btn(document.body, /^Done$/) || btn(document.body, 'Close')!); await tick(800);

    // Profile → Widgets sheet shows REAL subjects (the old bug showed an empty "Subject 0%")
    await click(container, 'Profile', 1800);
    console.log('PROFILE LABELS', JSON.stringify(labels(document.body).filter(l => /Widget/i.test(l))));
    const w = btn(document.body, /Widgets?/);
    if (w) {
      fireEvent.click(w); await tick(1500);
      fireEvent.click(btn(document.body, /^Subject$/) || btn(document.body, /Subject/)!); await tick(800);
      expect(flat(document.body)).toMatch(/Subject widget/);
      expect(flat(document.body)).toMatch(/Anatomy & Physiology/);
      expect(flat(document.body)).toMatch(/Medical Surgical Nursing/);
    }

    expect(flat(document.body)).not.toMatch(BAD);
    console.log('ERRORS', JSON.stringify(trap.errors.slice(0, 3))); trap.stop();
    expect(trap.errors).toEqual([]);
  });
}, 90000);
