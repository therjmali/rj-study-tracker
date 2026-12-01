import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, tick, trapErrors, clearOverlays, waitForText, waitFor } from './helpers';

const flat = (el: ParentNode) => ((el as HTMLElement).textContent || '').replace(/\s+/g, ' ');

/** A fake Groq: pass 1 returns <analysis>/<answer>, pass 2 streams the verified answer as SSE. */
function mockGroq() {
  const calls: any[] = [];
  const enc = new TextEncoder();
  globalThis.fetch = vi.fn(async (url: any, init: any) => {
    const body = JSON.parse(init?.body || '{}');
    calls.push({ url: String(url), body });
    if (!String(url).includes('api.groq.com')) return new Response('{}', { status: 200 });
    if (body.stream) {
      const parts = ['The 12 cranial nerves: ', '<think>hidden</think>', 'I Olfactory, II Optic ✔'];
      const stream = new ReadableStream({ start(c) {
        for (const p of parts) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
        c.enqueue(enc.encode('data: [DONE]\n\n')); c.close();
      } });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: '<analysis>check each nerve</analysis><answer>DRAFT: I Olfactory…</answer>' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return calls;
}

describe('AI Tutor', () => {
  it('full-screen: no bottom bar, ❌ closes it; asks twice (think → verify) with low temperature; shows stages and the verified badge', async () => {
    localStorage.setItem('rj-ai-settings-v1', JSON.stringify({ provider: 'groq', keys: { groq: 'gsk_testkey1234567890' }, models: {}, fallback: false, thinking: true, verify: true, status: {} }));
    const calls = mockGroq();
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    await click(container, /AI Tutor/, 2500);
    await waitForText(container, /Ask NurseBot anything/);

    // bottom nav is gone, ❌ is there
    expect(btn(container, 'Profile'), 'bottom bar hidden on the AI Tutor').toBeFalsy();
    expect(btn(container, 'Close AI Tutor')).toBeTruthy();
    expect(flat(container)).toMatch(/Thinking on/);
    expect(flat(container)).toMatch(/Double-check on/);

    // ask something
    const input = container.querySelector('input[placeholder*="nursing question"], textarea') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Give me a mnemonic for the 12 cranial nerves' } });
    fireEvent.click(btn(container, 'Send')!);
    await waitForText(container, /Double-checked/, 15000);

    const text = flat(container);
    expect(text).toMatch(/The 12 cranial nerves: I Olfactory, II Optic ✔/);   // verified answer streamed
    expect(text).not.toMatch(/hidden/);                                         // <think> never shown
    expect(text).not.toMatch(/DRAFT/);                                          // the draft is never shown
    const groq = calls.filter(c => c.url.includes('api.groq.com'));
    expect(groq.length).toBe(2);                                                // asked twice
    expect(groq[0].body.stream).toBeFalsy();                                    // pass 1 silent
    expect(groq[1].body.stream).toBe(true);                                     // pass 2 streamed
    expect(groq[0].body.temperature).toBeLessThanOrEqual(0.3);
    expect(groq[1].body.temperature).toBeLessThanOrEqual(0.3);
    expect(JSON.stringify(groq[1].body.messages)).toMatch(/FIRST-PASS DRAFT ANSWER/);

    // ❌ takes you back
    fireEvent.click(btn(container, 'Close AI Tutor')!); await tick(1200);
    expect(btn(container, 'Profile')).toBeTruthy();

    console.log('ERRORS', JSON.stringify(trap.errors)); trap.stop();
    expect(trap.errors).toEqual([]);
  });
}, 60000);
