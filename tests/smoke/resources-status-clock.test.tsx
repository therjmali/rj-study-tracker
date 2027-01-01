import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, tick, trapErrors, clearOverlays, waitFor, waitForText } from './helpers';

describe('v27 resources auto-categorization, status & HeroClock popup', () => {
  it('HeroClock shows left telemetry + live streak fire and opens Clock Style popup on tap', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    await waitForText(container, /What to Study Next|Today's Focus/i);

    const telemetry = container.querySelector('[data-testid="hero-telemetry"]');
    expect(telemetry).toBeTruthy();
    expect(telemetry?.textContent).toMatch(/Streak/i);
    expect(telemetry?.textContent).toMatch(/Today/i);
    expect(telemetry?.textContent).toMatch(/Progress/i);
    expect(container.textContent).not.toMatch(/tap to change|tap card to switch style/i);

    const clockBtn = container.querySelector('[data-testid="clock-card"]') as HTMLElement | null;
    expect(clockBtn).toBeTruthy();
    fireEvent.click(clockBtn!);
    await waitForText(document.body, /Clock style/i);

    const popup = document.body.querySelector('[data-testid="popup-clock"]');
    expect(popup).toBeTruthy();
    const radios = popup?.querySelectorAll('[role="radio"]');
    expect(radios?.length).toBe(3);

    const flipChoice = popup?.querySelector('[data-choice="flip"]') as HTMLElement | null;
    expect(flipChoice).toBeTruthy();
    fireEvent.click(flipChoice!);
    await tick(500);
    expect(document.body.querySelector('[data-testid="popup-clock"]')).toBeNull();

    trap.stop();
    expect(trap.errors).toEqual([]);
  }, 30000);

  it('auto-categorizes Telegram links by title, toggles resource Done status, and filters minimalist pills', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    await click(container, 'Syllabus', 800);
    await waitFor(container, /Show Units \(2\)/);
    await click(container, /Show Units \(2\)/, 1200);
    await waitFor(container, /Cardiovascular/);
    fireEvent.click(btn(container, /Cardiovascular/)!);
    await waitFor(container, /Anatomy of Heart/);
    fireEvent.click(btn(container, /Anatomy of Heart/)!);
    await waitFor(document.body, /Resources.*Video, audio/);

    fireEvent.click(btn(document.body, /Resources.*Video, audio/)!);
    await waitFor(document.body, 'Add a link');

    const addResource = async (url: string, title: string) => {
      fireEvent.click(btn(document.body, 'Add a link')!);
      await tick(200);
      const urlInput = document.body.querySelector('input[placeholder*="Paste URL"]') as HTMLInputElement;
      const titleInput = document.body.querySelector('input[placeholder*="Title (auto-detects"]') as HTMLInputElement;
      fireEvent.change(urlInput, { target: { value: url } });
      fireEvent.change(titleInput, { target: { value: title } });
      await tick(150);
      const submitBtn = Array.from(document.body.querySelectorAll('button')).find(b => /^Add (Video|Audio|PDF \(Notes\)|Test|Other)$/.test((b.textContent || '').trim()));
      expect(submitBtn).toBeTruthy();
      fireEvent.click(submitBtn!);
      await tick(250);
    };

    await addResource('https://t.me/nursing/101', 'Cardiac Cycle Lecture Video');
    await addResource('https://t.me/nursing/102', 'ECG Handwritten Notes PDF');
    await addResource('https://t.me/nursing/103', 'Heart Sounds Audio Podcast');
    await addResource('https://t.me/nursing/104', 'NORCET Grand Test 01');

    expect(document.body.textContent).toMatch(/Video\s*·\s*t\.me/);
    expect(document.body.textContent).toMatch(/PDF \(Notes\)\s*·\s*t\.me/);
    expect(document.body.textContent).toMatch(/Audio\s*·\s*t\.me/);
    expect(document.body.textContent).toMatch(/Test\s*·\s*t\.me/);

    const doneBtn = btn(document.body, /Mark Cardiac Cycle Lecture Video done/);
    expect(doneBtn).toBeTruthy();
    fireEvent.click(doneBtn!);
    await tick(200);
    expect(document.body.textContent).toMatch(/1\/4 done/);

    const testFilterTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find(el => /Test/.test(el.textContent || ''));
    expect(testFilterTab).toBeTruthy();
    fireEvent.click(testFilterTab!);
    await tick(200);
    const visibleLinks = Array.from(document.body.querySelectorAll('a[href^="https://t.me/"]')).map(a => a.textContent || '');
    expect(visibleLinks.length).toBe(1);
    expect(visibleLinks[0]).toContain('NORCET Grand Test 01');
    expect(visibleLinks.join(' ')).not.toContain('Cardiac Cycle Lecture Video');

    await tick(2000);
    const stored = JSON.parse(localStorage.getItem('nursing-tracker-v6') || '{}');
    const savedLinks = stored.subjects[0].units[0].subTopics[0].resourceLinks;
    expect(savedLinks.length).toBe(4);
    expect(savedLinks.map((l: any) => l.type)).toEqual(['video', 'pdf', 'audio', 'test']);
    expect(savedLinks[0].status).toBe('done');

    trap.stop();
    expect(trap.errors).toEqual([]);
  }, 45000);
});
