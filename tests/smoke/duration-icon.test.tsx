import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { useMemo } from 'react';
import { makeSubjects } from './fixtures';
import { TimerProvider } from '../../src/contexts/TimerContext';
import { useGlobalTimer } from '../../src/hooks/useGlobalTimer';
import StudyTimeCard from '../../src/components/syllabus/topicSheet/StudyTimeCard';
import AppIconPanel from '../../src/components/platform/AppIconPanel';

function LocalTimerHost({ children }: { children: React.ReactNode }) {
  const settings = useMemo(() => ({ focusMin: 25, shortMin: 5, longMin: 15, autoBreak: false }), []);
  const [state, actions] = useGlobalTimer(settings, () => {});
  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <TimerProvider value={value}>{children}</TimerProvider>;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('instant minute typing & custom gallery app icon', () => {
  it('removes Set button, auto-formats typed minutes live, and logs exact typed duration on first tap', () => {
    const subjects = makeSubjects();
    const topic = subjects[0].units[0].subTopics[0];
    const addTime = vi.fn();

    const { container } = render(
      <MotionConfig reducedMotion="user">
        <LocalTimerHost>
          <StudyTimeCard
            draft={topic}
            addTime={addTime}
            deleteTimeEntry={() => {}}
            editTimeEntry={() => {}}
            setField={() => {}}
            subjectId="s1"
            unitId="u1"
            subjectName="ANAT"
          />
        </LocalTimerHost>
      </MotionConfig>,
    );

    const setButtons = Array.from(container.querySelectorAll('button'))
      .filter((b) => (b.textContent || '').trim() === 'Set');
    expect(setButtons, 'Set button must be removed').toHaveLength(0);
    const customButtons = Array.from(container.querySelectorAll('button'))
      .filter((b) => /Custom/i.test(b.textContent || ''));
    expect(customButtons, 'Extra Custom chip row must be hidden').toHaveLength(0);

    let input = container.querySelector<HTMLInputElement>('input[aria-label="Duration in minutes"]');
    if (!input) {
      const clockTrigger = container.querySelector<HTMLButtonElement>('button[title="Tap to type exact minutes"]');
      expect(clockTrigger).toBeTruthy();
      fireEvent.click(clockTrigger!);
      input = container.querySelector<HTMLInputElement>('input[aria-label="Duration in minutes"]');
    }
    expect(input).toBeTruthy();

    fireEvent.change(input!, { target: { value: '70' } });
    expect(container.textContent).not.toContain('= 70 min');
    const btn70 = Array.from(container.querySelectorAll('button'))
      .find((b) => /Add\s*1h 10m\s*study time/i.test(b.textContent || ''));
    expect(btn70, 'CTA updates immediately to Add 1h 10m study time').toBeTruthy();

    fireEvent.change(input!, { target: { value: '90' } });
    expect(container.textContent).not.toContain('= 90 min');
    const btn90 = Array.from(container.querySelectorAll('button'))
      .find((b) => /Add\s*1h 30m\s*study time/i.test(b.textContent || ''));
    expect(btn90, 'CTA updates immediately to Add 1h 30m study time').toBeTruthy();

    fireEvent.click(btn90!);
    expect(addTime).toHaveBeenCalledTimes(1);
    expect(addTime.mock.calls[0][0]).toBe(90);
  });

  it('highlights My Photo as active icon when a custom gallery photo is saved without preset and allows image/* gallery upload', () => {
    const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    localStorage.setItem('rj-app-icon-v1', JSON.stringify({ dataUrl: pixel, bg: '#7C3AED', updatedAt: Date.now() }));

    const { container } = render(
      <MotionConfig reducedMotion="user">
        <AppIconPanel />
      </MotionConfig>,
    );

    const myPhotoBtn = container.querySelector<HTMLButtonElement>('button[aria-label="My gallery photo icon"]');
    expect(myPhotoBtn, 'My Photo tile renders in gallery grid').toBeTruthy();
    expect(myPhotoBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(myPhotoBtn?.querySelector('img')?.getAttribute('src')).toBe(pixel);

    const classicBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Classic icon"]');
    expect(classicBtn?.getAttribute('aria-pressed')).toBe('false');

    const uploadBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Upload custom icon from gallery"]');
    expect(uploadBtn).toBeTruthy();
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput?.getAttribute('accept')).toBe('image/*');
  });
});
