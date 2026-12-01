import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { makeSubjects, makeSessions, TODAY } from './fixtures';
import { TimerProvider } from '../../src/contexts/TimerContext';
import { useGlobalTimer } from '../../src/hooks/useGlobalTimer';
import { useMemo } from 'react';

export const POMODORO = { focusDuration: 25, shortBreak: 5, longBreak: 15, sessionsBeforeLong: 4, autoStartBreaks: false, autoStartFocus: false, soundEnabled: false } as any;

/** The real global timer, provided exactly as App provides it. */
export function TimerHost({ children, onComplete = () => {} }: { children: React.ReactNode; onComplete?: (d: any) => void }) {
  const [state, actions] = useGlobalTimer(POMODORO, onComplete);
  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <TimerProvider value={value as any}>{children}</TimerProvider>;
}

const wrap = (ui: React.ReactElement) => render(<MotionConfig reducedMotion="always">{ui}</MotionConfig>);

describe('study time card (topic window)', () => {
  it('renders the Manual · Stopwatch · Countdown tabs and the added-time list open by default', async () => {
    const { default: StudyTimeCard } = await import('../../src/components/syllabus/topicSheet/StudyTimeCard');
    const subjects = makeSubjects();
    const topic = subjects[0].units[0].subTopics[0];
    const addTime = vi.fn();
    wrap(
      <TimerHost>
        <StudyTimeCard draft={topic} addTime={addTime} deleteTimeEntry={() => {}} editTimeEntry={() => {}} setField={() => {}}
          subjectId="s1" unitId="u1" subjectName="ANAT" />
      </TimerHost>,
    );
    expect(screen.getByRole('tab', { name: /Manual/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Stopwatch/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Countdown/i })).toBeTruthy();
    // manual tab is first/open by default and can add time
    fireEvent.click(screen.getByRole('button', { name: /Add 30m/i }));
    expect(addTime).toHaveBeenCalled();
    // the added-time list is open by default
    expect(screen.getByText(/Added time/i)).toBeTruthy();
    // switching tabs does not crash
    fireEvent.click(screen.getByRole('tab', { name: /Stopwatch/i }));
    expect(screen.getByRole('button', { name: /Start/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Countdown/i }));
    expect(screen.getByRole('button', { name: /Start/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Manual/i }));
  });
});
