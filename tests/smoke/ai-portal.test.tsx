import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AIChat from '@/components/AIChat';
import {
  PORTAL_CONSENT_KEY,
  PORTAL_SETTINGS_KEY,
  createAttachController,
  resetPortalConsent,
  setPortalProvider,
} from '@/platform/aiPortal';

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
            notes: 'Secret leak check AIzaSySHOULDNOTAPPEAR1234567890 email@hospital.org',
          },
          {
            id: 't2',
            name: 'Normal Labor',
            completed: true,
            completedDate: '2026-12-19',
            difficulty: 'Medium',
            important: false,
            timeSpent: 30,
            notes: '',
            revisions: { R1: { status: 'complete', timeSpent: 10, timeEntries: [] } },
          },
        ],
      },
    ],
  },
];

describe('AI Portal integration', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPortalConsent();
    setPortalProvider('ai-in-app');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as any).RJNative;
  });

  it('auto-attaches redacted digest on AI in App, supports preview toggle off, and keeps chat alive across switches', async () => {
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

    // Chip is visible above composer
    expect(screen.getByRole('button', { name: /Preview and configure attached study data/i })).toBeTruthy();

    // Send first message — digest should be auto-attached and secret scrubbed
    const box = screen.getByPlaceholderText(/Ask a nursing question/i);
    fireEvent.change(box, { target: { value: 'Plan today' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByText(/Personalized answer #1\./)).toBeTruthy());

    const sys1 = JSON.stringify(requests[0].messages[0]);
    expect(sys1).toContain('ATTACHED STUDY DATA');
    expect(sys1).toContain('OBG');
    expect(sys1).not.toContain('AIzaSySHOULDNOTAPPEAR1234567890');
    expect(sys1).not.toContain('email@hospital.org');

    // Open preview sheet and toggle off for this chat
    fireEvent.click(screen.getByRole('button', { name: /Preview and configure attached study data/i }));
    const toggle = await screen.findByRole('switch', { name: /Attach to this chat/i });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: /Close/i }));

    fireEvent.change(box, { target: { value: 'Second question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByText(/Personalized answer #2\./)).toBeTruthy());
    expect(requests.length).toBe(2);
    expect(JSON.stringify(requests[1].messages[0])).not.toContain('ATTACHED STUDY DATA');

    // Switch to Claude → Consent sheet opens → Agree → Quick prompt copies → Switch back keeps AI chat messages!
    fireEvent.click(screen.getByRole('button', { name: /AI engine: AI in App/i }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Claude/i }));
    expect(await screen.findByText(/Connect to Claude\?/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Agree & continue/i }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(PORTAL_CONSENT_KEY) || '{}').claude).toBeTruthy());
    expect(JSON.parse(localStorage.getItem(PORTAL_SETTINGS_KEY) || '{}').provider).toBe('claude');

    // Quick prompt copies on Claude
    fireEvent.click(screen.getByRole('button', { name: 'Plan my week' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled());

    // Switch back to AI in App — previous answers are still alive!
    fireEvent.click(screen.getByRole('button', { name: /AI engine: Claude/i }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /AI in App/i }));
    expect(screen.getByText(/Personalized answer #1\./)).toBeTruthy();
    expect(screen.getByText(/Personalized answer #2\./)).toBeTruthy();
  });

  it('integration: mocked native bridge runs consent -> build -> arm attach -> consumed flow', async () => {
    const armSpy = vi.fn(() => JSON.stringify({ ok: true, expiresAt: Date.now() + 60_000 }));
    const showSpy = vi.fn(() => true);
    const hideSpy = vi.fn();
    (window as any).RJNative = {
      aiPortalShow: showSpy,
      aiPortalHide: hideSpy,
      aiPortalReload: vi.fn(),
      aiPortalGoBack: vi.fn(() => false),
      aiPortalOpenExternal: vi.fn(() => true),
      aiPortalOpenOfficialApp: vi.fn(() => true),
      aiPortalIsAppInstalled: vi.fn(() => true),
      aiPortalGetAuthStatus: vi.fn(() => 'signed-in'),
      aiPortalSignOut: vi.fn(() => true),
      aiPortalArmAttach: armSpy,
      aiPortalCancelAttach: vi.fn(),
      aiPortalShareToApp: vi.fn(() => JSON.stringify({ ok: true, target: 'app' })),
      aiPortalCleanupCache: vi.fn(),
    };

    render(<AIChat subjects={sampleSubjects} dailyLogs={[]} userName="Ananya" onClose={() => {}} />);

    // Switch to Gemini → consent sheet → agree
    fireEvent.click(screen.getByRole('button', { name: /AI engine: AI in App/i }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Gemini/i }));
    expect(await screen.findByText(/Connect to Gemini\?/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Agree & continue/i }));

    // Trigger Attach my data → calls native aiPortalArmAttach and shows one-shot banner
    const attachBtn = await screen.findByRole('button', { name: /Attach my study data to Gemini/i });
    fireEvent.click(attachBtn);
    await waitFor(() => expect(armSpy).toHaveBeenCalledTimes(1));
    const [providerArg, fileArg, , contentArg] = armSpy.mock.calls[0] as unknown as [string, string, string, string];
    expect(providerArg).toBe('gemini');
    expect(fileArg).toMatch(/^RJ-Tracker-Context-\d{4}-\d{2}-\d{2}\.md$/);
    expect(contentArg).toContain('OBG');
    expect(contentArg).not.toContain('AIzaSySHOULDNOTAPPEAR1234567890');
    expect(screen.getByText(/Tap the site's attach button/i)).toBeTruthy();

    // Native reports file chooser consumed → banner clears
    window.dispatchEvent(new CustomEvent('rj:portal-event', { detail: { provider: 'gemini', type: 'attach-consumed' } }));
    await waitFor(() => expect(screen.queryByText(/Tap the site's attach button/i)).toBeNull());
  });

  it('one-shot attach controller arms, consumes strictly once, cancels, and expires after 60s', () => {
    let now = 1000;
    const ctl = createAttachController(60_000, () => now);
    expect(ctl.consume('claude')).toBeNull();

    ctl.arm('claude', 'RJ-Tracker-Context-2026-12-20.md');
    expect(ctl.isArmed('claude')).toBe(true);
    expect(ctl.isArmed('gemini')).toBe(false);
    expect(ctl.consume('gemini')).toBeNull();
    expect(ctl.consume('claude')).toBe('RJ-Tracker-Context-2026-12-20.md');
    expect(ctl.consume('claude')).toBeNull(); // one-shot only

    ctl.arm('gemini', 'RJ-Tracker-Context-2026-12-20.md');
    now += 61_000;
    expect(ctl.isArmed('gemini')).toBe(false);
    expect(ctl.consume('gemini')).toBeNull(); // expired

    ctl.arm('claude', 'RJ-Tracker-Context-2026-12-20.md');
    ctl.cancel();
    expect(ctl.consume('claude')).toBeNull();
  });
});
