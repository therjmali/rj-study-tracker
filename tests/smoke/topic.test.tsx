import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, labels, tick, trapErrors, clearOverlays, waitFor } from './helpers';

async function openTopic(container: HTMLElement, name = /Anatomy of Heart/) {
  await clearOverlays(container);
  await click(container, 'Syllabus', 800);
  await waitFor(container, /Show Units \(2\)/);
  await click(container, /Show Units \(2\)/, 1200);
  fireEvent.click(btn(container, /Cardiovascular/)!);
  await tick(1200);
  const t = btn(container, name);
  fireEvent.click(t!);
  await tick(1800);
}

describe('topic window + revision window', () => {
  it('opens a topic, shows the three-tab time card, then the Revision window with the same card', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await openTopic(container);
    const body = document.body;
    console.log('TOPIC LABELS:', JSON.stringify(labels(body).filter(l => !/^\d/.test(l)).slice(0, 70)));
    expect(body.textContent).toMatch(/Added time/);           // list open by default
    expect(btn(body, /Manual/)).toBeTruthy();
    expect(btn(body, /Stopwatch/)).toBeTruthy();
    expect(btn(body, /Countdown/)).toBeTruthy();
    fireEvent.click(btn(body, /Stopwatch/)!); await tick(400);
    fireEvent.click(btn(body, /Countdown/)!); await tick(400);
    fireEvent.click(btn(body, /Manual/)!); await tick(300);
    // Manual add logs time on the topic
    fireEvent.click(btn(body, /Add 30m study time/)!); await tick(2600); // the topic window autosaves after a short pause
    const stored = JSON.parse(localStorage.getItem('nursing-tracker-v6') || '{}');
    const t1 = stored.subjects[0].units[0].subTopics[0];
    expect(t1.timeEntries.length).toBe(2);
    expect(t1.timeSpent).toBe(70);

    // Revision window: same tabs, swipe/arrow navigation, timer card for the selected round
    fireEvent.click(btn(body, /R1R2R3R4/)!); await tick(1500);
    expect(body.textContent).toMatch(/Revision/);
    console.log('REV LABELS:', JSON.stringify(labels(body).slice(-40)));
    const tabsNow = Array.from(body.querySelectorAll('[role="tab"]')).map(t => t.textContent);
    console.log('TABS:', JSON.stringify(tabsNow));
    fireEvent.click(btn(body, /Next topic/)!); await tick(900);
    fireEvent.click(btn(body, /Previous topic/)!); await tick(900);
    // switching to the stopwatch tab inside the revision window must not crash
    const swTabs = Array.from(body.querySelectorAll('[role="tab"]')).filter(t => /Stopwatch/.test(t.textContent || ''));
    fireEvent.click(swTabs[swTabs.length - 1]); await tick(500);
    console.log('ERRORS:', JSON.stringify(trap.errors));
    trap.stop();
    expect(trap.errors).toEqual([]);
  });
});
