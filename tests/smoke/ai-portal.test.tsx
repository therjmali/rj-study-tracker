import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AIChat from '@/components/AIChat';
import { PORTAL_SETTINGS_KEY, setPortalContextTier } from '@/platform/aiPortal';

const sampleSubjects: any[] = [
  {
    id: 'obg',
    name: 'Obstetrics & Gynecology',
    shortName: 'OBG',
    color: '#D97757',
    examDate: '2027-01-25',
    units: [
      {
        id: 'u1',
        name: 'Antenatal Care',
        subTopics: [
          {
            id: 't1',
            name: 'Pre-eclampsia',
            completed: false,
            difficulty: 'Hard',
            important: true,
            norcetRelevance: 'High',
            timeSpent: 45,
            notes: 'High yield magnesium sulfate monitoring AIzaSySHOULDNOTAPPEAR1234567890 email@hospital.org',
          },
          {
            id: 't2',
            name: 'Normal Labor',
            completed: true,
            completedDate: '2026-12-19',
            difficulty: 'Medium',
            important: false,
            timeSpent: 30,
            notes: 'Partograph active phase alert line',
            revisions: { R1: { status: 'complete', timeSpent: 10, timeEntries: [] } },
          },
        ],
      },
    ],
  },
];

describe('In-App Personalized AI Tutor & Share to Claude/Gemini', () => {
  beforeEach(() => {
    localStorage.clear();
    setPortalContextTier('smart');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as any).RJNative;
  });

  it('auto-attaches full redacted study context (including notes) for personalized tutor responses and supports toggle off', async () => {
    localStorage.setItem('rj-ai-settings-v1', JSON.stringify({
      provider: 'groq',
      keys: { groq: 'gsk_testkey1234567890' },
      models: {},
      fallback: false,
      thinking: false,
      verify: false,
      status: {},
    }));
    const requests: any[] = [];
    const enc = new TextEncoder();
    let replyIdx = 0;
    globalThis.fetch = vi.fn(async (_url: any, init: any) => {
      requests.push(JSON.parse(init?.body || '{}'));
      const n = ++replyIdx;
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: `Personalized answer #${n}.` } }] })}\n\n`));
          c.enqueue(enc.encode('data: [DONE]\n\n'));
          c.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }) as any;

    render(<AIChat subjects={sampleSubjects} dailyLogs={[]} userName="Ananya" onClose={() => {}} />);

    // Live data chip & Share to AI button are present; WebView dropdown switcher is gone
    expect(screen.getByRole('button', { name: /Preview and configure attached study data/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Share study data to Claude or Gemini/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /AI engine:/i })).toBeNull();

    // Send first message — full study digest + notes (redacted) + personalization rules sent to model
    const box = screen.getByPlaceholderText(/Ask a nursing question/i);
    fireEvent.change(box, { target: { value: 'Plan today' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByText(/Personalized answer #1\./)).toBeTruthy());

    const sys1 = JSON.stringify(requests[0].messages[0]);
    expect(sys1).toContain('ATTACHED STUDY DATA');
    expect(sys1).toContain('PERSONALIZATION RULES');
    expect(sys1).toContain('OBG');
    expect(sys1).toContain('magnesium sulfate monitoring');
    expect(sys1).not.toContain('AIzaSySHOULDNOTAPPEAR1234567890');
    expect(sys1).not.toContain('email@hospital.org');

    // Open preview sheet and switch tier immediately + toggle off for this chat
    fireEvent.click(screen.getByRole('button', { name: /Preview and configure attached study data/i }));
    fireEvent.click(await screen.findByRole('radio', { name: /Full data/i }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(PORTAL_SETTINGS_KEY) || '{}').contextTier).toBe('full'));
    expect(screen.getByText(/RJ-Tracker-Context-\d{4}-\d{2}-\d{2}\.json/)).toBeTruthy();

    const toggle = screen.getByRole('switch', { name: /Attach to this chat/i });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: /Close/i }));

    fireEvent.change(box, { target: { value: 'Second question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByText(/Personalized answer #2\./)).toBeTruthy());
    expect(requests.length).toBe(2);
    expect(JSON.stringify(requests[1].messages[0])).not.toContain('ATTACHED STUDY DATA');
  });

  it('opens Share to AI sheet and shares directly to Claude or Gemini apps via native FileProvider bridge', async () => {
    const shareSpy = vi.fn(() => JSON.stringify({ ok: true, target: 'app' }));
    (window as any).RJNative = {
      aiPortalIsAppInstalled: vi.fn((p: string) => p === 'claude' || p === 'gemini'),
      aiPortalOpenOfficialApp: vi.fn(() => true),
      aiPortalShareToApp: shareSpy,
      aiPortalCleanupCache: vi.fn(),
    };

    render(<AIChat subjects={sampleSubjects} dailyLogs={[]} userName="Ananya" onClose={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Share study data to Claude or Gemini/i }));
    expect(await screen.findByText(/Share study data to Claude or Gemini/i)).toBeTruthy();

    // Select a quick starter instruction and share to Claude
    fireEvent.click(screen.getByRole('button', { name: 'Plan my week' }));
    fireEvent.click(screen.getByRole('button', { name: /Share to Claude/i }));

    await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
    const [target, fileName, mime, content, starter] = shareSpy.mock.calls[0] as unknown as [string, string, string, string, string];
    expect(target).toBe('claude');
    expect(fileName).toMatch(/^RJ-Tracker-Context-\d{4}-\d{2}-\d{2}\.md$/);
    expect(mime).toBe('text/markdown');
    expect(content).toContain('OBG');
    expect(content).not.toContain('AIzaSySHOULDNOTAPPEAR1234567890');
    expect(starter).toContain('7-day study plan');

    // Open again and share Full JSON to Gemini
    fireEvent.click(screen.getByRole('button', { name: /Share study data to Claude or Gemini/i }));
    fireEvent.click(await screen.findByRole('radio', { name: /Full JSON/i }));
    fireEvent.click(screen.getByRole('button', { name: /Share to Gemini/i }));

    await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(2));
    const [target2, fileName2, mime2] = shareSpy.mock.calls[1] as unknown as [string, string, string];
    expect(target2).toBe('gemini');
    expect(fileName2).toMatch(/\.json$/);
    expect(mime2).toBe('application/json');
  });

  it('supports copying starter prompt + study data on web when native share is unavailable', async () => {
    render(<AIChat subjects={sampleSubjects} dailyLogs={[]} userName="Ananya" onClose={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Share study data to Claude or Gemini/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Copy prompt \+ data/i }));

    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1));
    const copied = (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(copied).toContain('RJ Tracker Pro study data');
    expect(copied).toContain('OBG');
    expect(copied).not.toContain('AIzaSySHOULDNOTAPPEAR1234567890');
  });
});
