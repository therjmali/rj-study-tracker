import { describe, it, expect } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { bootApp, click, btn, labels, tick, trapErrors, clearOverlays, waitFor } from './helpers';

describe('syllabus: subject menu, widgets, rearrange', () => {
  it('subject menu has Rearrange + Widget (no Move up/down) and both open their screens', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    await click(container, 'Syllabus', 800);
    await waitFor(container, 'Subject actions');
    fireEvent.click(btn(container, 'Subject actions')!);
    await tick(800);
    const body = document.body;
    expect(body.textContent).toMatch(/Rearrange/);
    expect(body.textContent).toMatch(/Widget/);
    expect(body.textContent).not.toMatch(/Move up|Move down/);

    // Widget → the Widgets sheet opens on the Subject tab with the real subjects
    fireEvent.click(btn(body, /^Widget/)!);
    await tick(1200);
    expect(body.textContent).toMatch(/Subject widget/);
    expect(body.textContent).toMatch(/Anatomy & Physiology/);
    expect(body.textContent).toMatch(/Medical Surgical Nursing/);
    // the subject we came from was added to the widget
    const stored = JSON.parse(localStorage.getItem('nursing-settings-v2') || '{}');
    expect(stored.widgetSubjectIds).toEqual(['s1']);
    // the live preview shows its last-activity row
    expect(body.textContent).toMatch(/Anatomy of Heart/);
    // choose the second subject too
    fireEvent.click(btn(body, /Add Medical Surgical Nursing to the widget/)!);
    await tick(500);
    expect(JSON.parse(localStorage.getItem('nursing-settings-v2') || '{}').widgetSubjectIds).toEqual(['s1', 's2']);

    console.log('ERRORS:', JSON.stringify(trap.errors));
    trap.stop();
    expect(trap.errors).toEqual([]);
  });
});
