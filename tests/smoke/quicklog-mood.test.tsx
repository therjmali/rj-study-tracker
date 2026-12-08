import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { QuickLogSheet } from '../../src/components/DailyTracker';

afterEach(() => cleanup());

const subjects: any[] = [];
const base = { hoursStudied: 1, topicsCompleted: 0, subjectFocus: '', notes: '', sessions: [] as any[] };
const A = '2026-12-01', B = '2026-12-02';

function setup(activeDate: string, dailyLogs: any[]) {
  const onUpdate = vi.fn(), onCreateSession = vi.fn(), onClose = vi.fn();
  const ui = (date: string, logs: any[]) => (
    <QuickLogSheet open onClose={onClose} dailyLogs={logs} subjects={subjects} onUpdate={onUpdate}
      activeDate={date} trackingMode={'topics' as any} onCreateSession={onCreateSession} />
  );
  const r = render(ui(activeDate, dailyLogs));
  return { ...r, onUpdate, rerenderFor: (date: string, logs: any[]) => r.rerender(ui(date, logs)) };
}
const click = (text: RegExp) => fireEvent.click([...document.body.querySelectorAll('button')].find(b => text.test(b.textContent || ''))!);
const savedLog = (onUpdate: any, date: string) => onUpdate.mock.calls.at(-1)![0].find((l: any) => l.date === date);

describe('Quick Log: a mood belongs to ONE day', () => {
  it('a mood picked for one day is never written onto the next day', () => {
    const { onUpdate, rerenderFor } = setup(A, [{ date: A, ...base }]);
    click(/Happy/);                                   // pick a mood for day A
    click(/Save Log/);
    expect(savedLog(onUpdate, A).mood).toBe('Happy');

    // the student moves to the next day (same sheet instance) and logs without choosing a mood
    rerenderFor(B, [{ date: A, ...base, mood: 'Happy' }]);
    click(/Save Log/);
    const b = savedLog(onUpdate, B);
    expect(b).toBeTruthy();
    expect(b.mood, 'no mood was chosen for day B').toBeUndefined();
    expect(savedLog(onUpdate, A).mood, 'day A keeps its own mood').toBe('Happy');
  });

  it('a day that already has a mood keeps it when other details are saved, and a mood can be cleared', () => {
    const { onUpdate, rerenderFor } = setup(A, [{ date: A, ...base, mood: 'Tired' }]);
    click(/Save Log/);
    expect(savedLog(onUpdate, A).mood).toBe('Tired');           // untouched → preserved

    rerenderFor(A, [{ date: A, ...base, mood: 'Tired' }]);
    click(/Clear/);
    click(/Save Log/);
    expect(savedLog(onUpdate, A).mood).toBeUndefined();         // explicit clear
  });

  it('choosing a mood on a brand-new day stores it', () => {
    const { onUpdate } = setup(B, []);
    click(/Motivated/);
    click(/Save Log/);
    expect(savedLog(onUpdate, B).mood).toBe('Motivated');
  });
});
