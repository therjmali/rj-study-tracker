import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { bootApp, click, btn, clearOverlays, tick, trapErrors, waitFor, waitForText } from './helpers';

const NESTED_INTERACTIVE_SELECTOR = [
  'button button',
  'button [role="button"]',
  '[role="button"] button',
  'button a',
  'a button',
].join(', ');

function collectA11yViolations(root: ParentNode, viewName: string) {
  const nested = Array.from(root.querySelectorAll(NESTED_INTERACTIVE_SELECTOR)).map(el => ({
    view: viewName,
    tag: el.tagName,
    text: (el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60),
  }));

  const unnamed: Array<{ view: string; tag: string; html: string }> = [];
  for (const el of Array.from(root.querySelectorAll('button, [role="button"]'))) {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const ariaLabel = (el.getAttribute('aria-label') || '').trim();
    const labelledBy = (el.getAttribute('aria-labelledby') || '').trim();
    const title = (el.getAttribute('title') || '').trim();
    if (!text && !ariaLabel && !labelledBy && !title) {
      unnamed.push({
        view: viewName,
        tag: el.tagName,
        html: el.outerHTML.slice(0, 140),
      });
    }
  }

  const tinyText: Array<{ view: string; cls: string; text: string }> = [];
  const tinyRe = /(?:^|\s)text-\[(?:[1-9](?:\.\d+)?px)\](?:\s|$)/;
  for (const el of Array.from(root.querySelectorAll('[class*="text-["]'))) {
    const cls = el.getAttribute('class') || '';
    if (tinyRe.test(cls)) {
      tinyText.push({
        view: viewName,
        cls: cls.slice(0, 100),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      });
    }
  }

  return { nested, unnamed, tinyText };
}

describe('accessibility audit across primary views', () => {
  it('Home, Syllabus (expanded unit), Stats, and Review pass interactive nesting, naming & font floor checks', async () => {
    const trap = trapErrors();
    const { container } = await bootApp();
    await clearOverlays(container);
    await waitForText(container, /What to Study Next|Today's Focus/i);
    await tick(300);

    const home = collectA11yViolations(container, 'Home');
    expect(home.nested, `Home nested interactive: ${JSON.stringify(home.nested)}`).toEqual([]);
    expect(home.unnamed, `Home unnamed buttons: ${JSON.stringify(home.unnamed)}`).toEqual([]);
    expect(home.tinyText, `Home tiny text (<10px): ${JSON.stringify(home.tinyText)}`).toEqual([]);

    // Syllabus view with expanded subject & unit
    await click(container, 'Syllabus', 900);
    await waitFor(container, /Anatomy & Physiology/);
    fireEvent.click(btn(container, /Anatomy & Physiology/)!);
    await tick(600);
    const expandUnit = btn(container, 'Expand unit');
    if (expandUnit) {
      fireEvent.click(expandUnit);
      await tick(500);
    }
    const syllabus = collectA11yViolations(container, 'Syllabus');
    expect(syllabus.nested, `Syllabus nested interactive: ${JSON.stringify(syllabus.nested)}`).toEqual([]);
    expect(syllabus.unnamed, `Syllabus unnamed buttons: ${JSON.stringify(syllabus.unnamed)}`).toEqual([]);
    expect(syllabus.tinyText, `Syllabus tiny text (<10px): ${JSON.stringify(syllabus.tinyText)}`).toEqual([]);

    // Stats view
    await click(container, 'Stats', 1000);
    await waitForText(container, /Statistics/);
    await tick(500);
    const stats = collectA11yViolations(container, 'Stats');
    expect(stats.nested, `Stats nested interactive: ${JSON.stringify(stats.nested)}`).toEqual([]);
    expect(stats.unnamed, `Stats unnamed buttons: ${JSON.stringify(stats.unnamed)}`).toEqual([]);
    expect(stats.tinyText, `Stats tiny text (<10px): ${JSON.stringify(stats.tinyText)}`).toEqual([]);

    // Review view (both Topics and Subject Progress sub-views)
    await click(container, 'Review', 1000);
    await waitForText(container, /Revision Center/);
    await tick(500);
    const reviewTopics = collectA11yViolations(container, 'Review:Topics');
    expect(reviewTopics.nested, `Review:Topics nested interactive: ${JSON.stringify(reviewTopics.nested)}`).toEqual([]);
    expect(reviewTopics.unnamed, `Review:Topics unnamed buttons: ${JSON.stringify(reviewTopics.unnamed)}`).toEqual([]);
    expect(reviewTopics.tinyText, `Review:Topics tiny text (<10px): ${JSON.stringify(reviewTopics.tinyText)}`).toEqual([]);

    const subjProgressTab = btn(container, 'Subject Progress');
    if (subjProgressTab) {
      fireEvent.click(subjProgressTab);
      await tick(500);
      const reviewSubj = collectA11yViolations(container, 'Review:Subjects');
      expect(reviewSubj.nested, `Review:Subjects nested interactive: ${JSON.stringify(reviewSubj.nested)}`).toEqual([]);
      expect(reviewSubj.unnamed, `Review:Subjects unnamed buttons: ${JSON.stringify(reviewSubj.unnamed)}`).toEqual([]);
      expect(reviewSubj.tinyText, `Review:Subjects tiny text (<10px): ${JSON.stringify(reviewSubj.tinyText)}`).toEqual([]);
    }

    trap.stop();
    expect(trap.errors).toEqual([]);
  });
}, 90000);
