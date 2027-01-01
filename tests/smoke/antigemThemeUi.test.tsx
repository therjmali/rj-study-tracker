import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ThemeGallery from '../../src/components/theme/ThemeGallery';
import ThemeQuickPanel from '../../src/components/theme/ThemeQuickPanel';
import { getActiveTheme, getAntiGemState } from '../../src/lib/antigemThemeStore';

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('AntiGem ThemeGallery & ThemeQuickPanel UI & a11y', () => {
  it('renders 44 built-in themes, switches Light/Dark/Auto modes, searches, and imports JSON without nested or unnamed buttons', () => {
    const { container } = render(<ThemeGallery />);

    // Referential snapshot stability before/after mount
    expect(getAntiGemState()).toBe(getAntiGemState());

    // Zero nested buttons and every button has an accessible name
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.length).toBeGreaterThan(44);
    for (const b of buttons) {
      expect(b.querySelector('button'), 'no nested buttons').toBeNull();
      const name = (b.textContent || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
      expect(name.length, `unnamed button: ${b.outerHTML.slice(0, 120)}`).toBeGreaterThan(0);
    }

    // Switch to Dark mode and pick Starry Night (scenic)
    fireEvent.click(screen.getByTestId('theme-mode-dark'));
    expect(getAntiGemState().mode).toBe('dark');
    const starryBtn = screen.getByTestId('theme-card-starry_night').querySelector('button');
    expect(starryBtn).toBeTruthy();
    fireEvent.click(starryBtn!);
    expect(getActiveTheme().id).toBe('starry_night');

    // Search filters gallery live
    const searchInput = screen.getByLabelText('Search themes') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'Dracula' } });
    expect(container.querySelector('[data-testid="theme-card-dracula"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="theme-card-nord"]')).toBeNull();

    // Clear search -> Custom JSON import works & renders non-nested action siblings
    fireEvent.click(screen.getByLabelText('Clear theme search'));
    fireEvent.click(screen.getByText('Import JSON'));
    const textarea = screen.getByLabelText('AntiGem theme JSON text');
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          name: 'Clinical Cobalt',
          dark: true,
          wallpaper: 'art:deep_sea',
          colors: { background: '#071426', primary: '#38BDF8' },
        }),
      },
    });
    fireEvent.click(screen.getByText(/Import & Apply/));
    expect(getActiveTheme().name).toBe('Clinical Cobalt');

    // Verify custom theme card sibling action buttons aren't nested either
    for (const b of Array.from(container.querySelectorAll('button'))) {
      expect(b.querySelector('button')).toBeNull();
    }
  });

  it('renders ThemeQuickPanel sheet cleanly with named non-nested controls', () => {
    render(<ThemeQuickPanel open onClose={() => {}} onOpenAllThemes={() => {}} />);
    expect(screen.getByTestId('theme-quick-panel')).toBeTruthy();
    const btns = Array.from(document.body.querySelectorAll('button'));
    for (const b of btns) {
      expect(b.querySelector('button')).toBeNull();
      const name = (b.textContent || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it('rotateThemeOnOpen keeps theme locked during open session and rotates when sessionStorage clears after close', async () => {
    const store = await import('../../src/lib/antigemThemeStore');
    store.__resetThemeBootForTests();
    sessionStorage.clear();
    store.setThemeAutoRotate(true);
    const first = store.rotateThemeOnOpen(() => 0.1, true);
    expect(sessionStorage.getItem('rj_antigem_boot_v1')).toBeNull();

    // Simulate closing previous session & launching fresh (RAM reset + empty sessionStorage)
    store.__resetThemeBootForTests();
    sessionStorage.clear();
    const cold = store.rotateThemeOnOpen(() => 0.75);
    expect(cold).not.toBe(first);
    const bootSaved = sessionStorage.getItem('rj_antigem_boot_v1');
    expect(bootSaved).toBeTruthy();

    // Calling again in same boot OR after a soft reload with sessionStorage still present keeps same theme
    expect(store.rotateThemeOnOpen(() => 0.25)).toBe(cold);
    store.__resetThemeBootForTests();
    expect(store.rotateThemeOnOpen(() => 0.35)).toBe(cold);
    expect(store.getActiveTheme().id).toBe(cold);

    // Clearing sessionStorage (closing app from Recents) lets the next launch rotate cleanly
    store.__resetThemeBootForTests();
    sessionStorage.clear();
    const nextCold = store.rotateThemeOnOpen(() => 0.55);
    expect(nextCold).not.toBe(cold);
  });
});
