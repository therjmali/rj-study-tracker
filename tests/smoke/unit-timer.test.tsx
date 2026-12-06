import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, btn, tick, trapErrors, clearOverlays, waitForText } from './helpers';

const stored = () => JSON.parse(localStorage.getItem('nursing-tracker-v6') || '{}');
const sessions = () => JSON.parse(localStorage.getItem('nursing-dbsessions-v1') || '[]');

// One app per file (the global timer is a module singleton), like the other timer smoke tests.
describe('unit timer → saved study time (end to end)', () => {
  it('the unit window\'s Stopwatch saves ONE unit entry (no extra "unit session") and the unit total follows', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    const before = sessions().length;
    const { openUnitTime } = await import('../../src/lib/unitTime');
    openUnitTime('s1', 'u2');
    await waitForText(document.body, /Unit study time/);
    const body = document.body;
    fireEvent.click(btn(body, /Stopwatch/)!); await tick(400);
    fireEvent.click(btn(body, /^Start$/)!); await tick(600);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 5 * 60 * 1000);
    await tick(1500);
    const save = btn(body, /^Save \d+m$/);
    expect(save, 'Save after 5 minutes').toBeTruthy();
    fireEvent.click(save!); await tick(2800);
    vi.useRealTimers();
    const u2 = stored().subjects[0].units[1];
    expect(u2.timeEntries.length).toBe(1);
    expect(u2.timeEntries[0].minutes).toBeGreaterThanOrEqual(5);
    expect(u2.timeEntries[0].note).toMatch(/^\[Stopwatch\]/);
    expect(u2.timeSpent).toBe(u2.timeEntries[0].minutes);
    expect(sessions().length, 'the unit timer must not also save a session').toBe(before);
    expect(trap.errors).toEqual([]);
    trap.stop();
  });
});
