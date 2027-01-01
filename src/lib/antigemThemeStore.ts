/**
 * AntiGem Unified Theme & Wallpaper Store for RJ Tracker Pro.
 *
 * Replaces the legacy display-mode + 7-skin layer with AntiGem's full interactive theme engine:
 *   - 3-way Color Mode: 'system' (Auto), 'light', 'dark'
 *   - Independent active Light theme (15 built-in) and Dark theme (29 built-in) + custom themes
 *   - Wallpaper mode: 'theme' (18 scenic procedural worlds), 'none', or 'picture' (user photo)
 *   - Contrast-enforced Fade & Soften blur for custom pictures, interactive motion toggle, auto-rotate
 *   - Migrates seamlessly from `nursing-settings-v2` and `rj_app_skin_v1`
 */
import { useSyncExternalStore } from 'react';
import {
  ANTIGEM_BUILT_IN_THEMES,
  DARK_DEFAULT_ID,
  LIGHT_DEFAULT_ID,
  WALLPAPER_ART_PREFIX,
  computeThemeCssVars,
  findTheme,
  getAllThemes,
  getThemeScenicArtId,
  importThemeJson,
  themeHasWallpaper,
  type AntiGemTheme,
  type ScenicArtId,
} from './antigemThemes.mjs';
import { loadUserWallpaper } from './wallpaperStore';
import { onRehydrated } from '../platform/cloud/changeBus';

export const ANTIGEM_THEME_KEY = 'rj_antigem_theme_v1';
export const ANTIGEM_EVENT = 'rj:antigem-theme-changed';
const ANTIGEM_BOOT_SESSION_KEY = 'rj_antigem_boot_v1';
const ROTATE_HISTORY_KEY = 'rj_antigem_rotate_history_v1';

export type ColorMode = 'system' | 'light' | 'dark';
export type WallpaperMode = 'theme' | 'none' | 'picture';

export interface AntiGemThemeState {
  mode: ColorMode;
  lightId: string;
  darkId: string;
  wallpaperMode: WallpaperMode;
  wallpaperFade: number;
  wallpaperSoften: boolean;
  wallpaperMotion: boolean;
  autoRotate: boolean;
  customThemes: AntiGemTheme[];
}

export const DEFAULT_ANTIGEM_STATE: AntiGemThemeState = {
  mode: 'system',
  lightId: LIGHT_DEFAULT_ID,
  darkId: DARK_DEFAULT_ID,
  wallpaperMode: 'theme',
  wallpaperFade: 0.55,
  wallpaperSoften: true,
  wallpaperMotion: true,
  autoRotate: false,
  customThemes: [],
};

const LEGACY_SKIN_MAP: Record<string, { light: string; dark: string }> = {
  classic: { light: LIGHT_DEFAULT_ID, dark: DARK_DEFAULT_ID },
  aurora: { light: 'mint', dark: 'aurora' },
  royal: { light: 'lavender', dark: 'nebula' },
  emerald: { light: 'green_meadow', dark: 'firefly_forest' },
  sunset: { light: 'autumn_leaves', dark: 'sunset' },
  ocean: { light: 'seaside', dark: 'deep_sea' },
  mono: { light: 'paper', dark: 'graphite' },
};

const LEGACY_MODES_DARK = new Set(['dark', 'amoled', 'ancient', 'vyxeldark', 'bitchorddark']);
const LEGACY_MODES_LIGHT = new Set(['light', 'vyxel', 'bitchord']);

const APPLIED_VAR_KEYS = new Set<string>();
let systemListenerBound = false;
let rotatedThisBoot = false;
let rotationOverride: { forRaw: string | null; lightId?: string; darkId?: string } | null = null;
let overlayBase: AntiGemThemeState | null = null;
let overlayOut: AntiGemThemeState | null = null;
let cachedRawJson: string | null | undefined;
let cachedLegacySig: string | null = null;
let cachedStateObj: AntiGemThemeState = DEFAULT_ANTIGEM_STATE;

function readStoredRaw(): string | null {
  try { return localStorage.getItem(ANTIGEM_THEME_KEY); } catch { return null; }
}

function writeSessionBootPick(pick: { forRaw: string | null; lightId?: string; darkId?: string } | null): void {
  const payload = pick ? JSON.stringify(pick) : '';
  try {
    if (pick) sessionStorage.setItem(ANTIGEM_BOOT_SESSION_KEY, payload);
    else sessionStorage.removeItem(ANTIGEM_BOOT_SESSION_KEY);
  } catch { /* ignore */ }
  try {
    const bridge = (window as unknown as { RJNative?: { setSessionBootTheme?: (json: string) => void } }).RJNative;
    bridge?.setSessionBootTheme?.(payload);
  } catch { /* ignore */ }
}

function readSessionBootPick(forRaw: string | null, customThemes: AntiGemTheme[]): { forRaw: string | null; lightId?: string; darkId?: string } | null {
  const candidates: string[] = [];
  try {
    const ss = sessionStorage.getItem(ANTIGEM_BOOT_SESSION_KEY);
    if (ss) candidates.push(ss);
  } catch { /* ignore */ }
  try {
    const bridge = (window as unknown as { RJNative?: { getSessionBootTheme?: () => string } }).RJNative;
    const nat = bridge?.getSessionBootTheme?.();
    if (nat) candidates.push(nat);
  } catch { /* ignore */ }

  for (const raw of candidates) {
    try {
      const p = JSON.parse(raw) as { forRaw?: string | null; lightId?: string; darkId?: string };
      if ((p.forRaw ?? null) !== (forRaw ?? null)) continue;
      if (p.lightId && !findTheme(p.lightId, customThemes)) continue;
      if (p.darkId && !findTheme(p.darkId, customThemes)) continue;
      if (!p.lightId && !p.darkId) continue;
      return { forRaw, ...(p.lightId ? { lightId: p.lightId } : {}), ...(p.darkId ? { darkId: p.darkId } : {}) };
    } catch { /* ignore malformed session pick */ }
  }
  return null;
}

export function systemPrefersDark(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function sanitizeCustomThemes(raw: unknown): AntiGemTheme[] {
  if (!Array.isArray(raw)) return [];
  const out: AntiGemTheme[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 40) : '';
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!name || !id) continue;
    const colors: Record<string, string> = {};
    if (rec.colors && typeof rec.colors === 'object') {
      for (const [k, v] of Object.entries(rec.colors as Record<string, unknown>)) {
        if (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) colors[k] = v.toUpperCase();
      }
    }
    const wp = typeof rec.wallpaper === 'string' && (rec.wallpaper === 'image' || rec.wallpaper.startsWith(WALLPAPER_ART_PREFIX))
      ? rec.wallpaper
      : undefined;
    const fadeNum = Number(rec.wallpaperFade);
    out.push({
      id,
      name,
      dark: Boolean(rec.dark),
      about: typeof rec.about === 'string' ? rec.about.slice(0, 200) : '',
      builtIn: false,
      base: typeof rec.base === 'string' ? rec.base : undefined,
      colors,
      wallpaper: wp,
      wallpaperFade: Number.isFinite(fadeNum) ? Math.max(0, Math.min(0.95, fadeNum)) : undefined,
      hasArt: !!wp?.startsWith(WALLPAPER_ART_PREFIX),
    });
  }
  return out;
}

function migrateFromLegacyStorage(): AntiGemThemeState {
  let rawSettings: string | null = null;
  let rawSkin: string | null = null;
  let rawRotate: string | null = null;
  try {
    rawSettings = localStorage.getItem('nursing-settings-v2');
    rawSkin = localStorage.getItem('rj_app_skin_v1');
    rawRotate = localStorage.getItem('rj_skin_auto_rotate_v1');
  } catch { /* ignore */ }

  let mode: ColorMode = 'system';
  let themeAccent: string | undefined;
  if (rawSettings) {
    try {
      const parsed = JSON.parse(rawSettings) as { themeMode?: string; theme?: string; glassTone?: string };
      themeAccent = parsed.theme;
      if (parsed.themeMode === 'glass') {
        if (parsed.glassTone === 'dark') mode = 'dark';
        else if (parsed.glassTone === 'light') mode = 'light';
        else mode = 'system';
      } else if (parsed.themeMode && LEGACY_MODES_DARK.has(parsed.themeMode)) {
        mode = 'dark';
      } else if (parsed.themeMode && LEGACY_MODES_LIGHT.has(parsed.themeMode)) {
        mode = 'light';
      }
    } catch { /* ignore */ }
  }

  let pair = (rawSkin && LEGACY_SKIN_MAP[rawSkin]) || LEGACY_SKIN_MAP.classic;
  if ((!rawSkin || rawSkin === 'classic') && themeAccent) {
    if (themeAccent === 'teal') pair = { light: 'mint', dark: 'aurora' };
    else if (themeAccent === 'violet') pair = { light: 'lavender', dark: 'dracula' };
    else if (themeAccent === 'emerald') pair = { light: 'green_meadow', dark: 'forest' };
    else if (themeAccent === 'rose') pair = { light: 'sakura', dark: 'velvet' };
    else if (themeAccent === 'ocean') pair = { light: 'sky', dark: 'ocean' };
    else if (themeAccent === 'amber') pair = { light: 'linen', dark: 'antigem_dark' };
  }

  const autoRotate = rawRotate === '1' || rawRotate === 'true';

  return {
    ...DEFAULT_ANTIGEM_STATE,
    mode,
    lightId: pair.light,
    darkId: pair.dark,
    autoRotate,
  };
}

function normalizeState(raw: unknown): AntiGemThemeState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ANTIGEM_STATE };
  const rec = raw as Record<string, unknown>;
  const customThemes = sanitizeCustomThemes(rec.customThemes);
  const mode: ColorMode = rec.mode === 'light' || rec.mode === 'dark' || rec.mode === 'system' ? rec.mode : 'system';
  const wallpaperMode: WallpaperMode =
    rec.wallpaperMode === 'none' || rec.wallpaperMode === 'picture' || rec.wallpaperMode === 'theme'
      ? rec.wallpaperMode
      : 'theme';

  const lightCandidate = findTheme(typeof rec.lightId === 'string' ? rec.lightId : '', customThemes);
  const darkCandidate = findTheme(typeof rec.darkId === 'string' ? rec.darkId : '', customThemes);
  const fadeNum = Number(rec.wallpaperFade);

  return {
    mode,
    lightId: lightCandidate && !lightCandidate.dark ? lightCandidate.id : LIGHT_DEFAULT_ID,
    darkId: darkCandidate && darkCandidate.dark ? darkCandidate.id : DARK_DEFAULT_ID,
    wallpaperMode,
    wallpaperFade: Number.isFinite(fadeNum) ? Math.max(0, Math.min(0.95, fadeNum)) : 0.55,
    wallpaperSoften: typeof rec.wallpaperSoften === 'boolean' ? rec.wallpaperSoften : true,
    wallpaperMotion: typeof rec.wallpaperMotion === 'boolean' ? rec.wallpaperMotion : true,
    autoRotate: Boolean(rec.autoRotate),
    customThemes,
  };
}

function withRotation(base: AntiGemThemeState): AntiGemThemeState {
  if (!rotationOverride) return base;
  if ((rotationOverride.forRaw ?? null) !== (readStoredRaw() ?? null)) {
    rotationOverride = null;
    return base;
  }
  if (overlayBase === base && overlayOut) return overlayOut;
  overlayBase = base;
  overlayOut = {
    ...base,
    lightId: rotationOverride.lightId ?? base.lightId,
    darkId: rotationOverride.darkId ?? base.darkId,
  };
  return overlayOut;
}

function readStoredState(): AntiGemThemeState {
  try {
    const raw = localStorage.getItem(ANTIGEM_THEME_KEY);
    if (raw) {
      if (raw === cachedRawJson) return cachedStateObj;
      const parsed = normalizeState(JSON.parse(raw));
      cachedRawJson = raw;
      cachedLegacySig = null;
      cachedStateObj = parsed;
      return parsed;
    }
    const sig = [
      localStorage.getItem('nursing-settings-v2'),
      localStorage.getItem('rj_app_skin_v1'),
      localStorage.getItem('rj_skin_auto_rotate_v1'),
    ].join('\0');
    if (cachedRawJson === null && cachedLegacySig === sig) return cachedStateObj;
    const migrated = migrateFromLegacyStorage();
    cachedRawJson = null;
    cachedLegacySig = sig;
    cachedStateObj = migrated;
    return migrated;
  } catch {
    return cachedStateObj;
  }
}

export function getAntiGemState(): AntiGemThemeState {
  return withRotation(readStoredState());
}

export function resolveEffectiveDark(state: AntiGemThemeState = getAntiGemState()): boolean {
  if (state.mode === 'dark') return true;
  if (state.mode === 'light') return false;
  return systemPrefersDark();
}

export function getActiveTheme(state: AntiGemThemeState = getAntiGemState(), forcedDark?: boolean): AntiGemTheme {
  const dark = forcedDark ?? resolveEffectiveDark(state);
  const targetId = dark ? state.darkId : state.lightId;
  const found = findTheme(targetId, state.customThemes);
  if (found && found.dark === dark) return found;
  return findTheme(dark ? DARK_DEFAULT_ID : LIGHT_DEFAULT_ID, state.customThemes) ?? ANTIGEM_BUILT_IN_THEMES[0];
}

function saveState(next: AntiGemThemeState): void {
  rotationOverride = null;
  overlayBase = null;
  overlayOut = null;
  writeSessionBootPick(null);
  const normalized = normalizeState(next);
  const json = JSON.stringify(normalized);
  cachedRawJson = json;
  cachedStateObj = normalized;
  try {
    localStorage.setItem(ANTIGEM_THEME_KEY, json);
  } catch { /* ignore */ }
  applyThemeToDocument(normalized);
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event(ANTIGEM_EVENT)); } catch { /* ignore */ }
  }
}

// Theme / skin choices follow the account. When another device's choice is merged onto this one while the app is
// open, drop the cached copy, repaint the document and tell every subscriber — no reload needed.
if (typeof window !== 'undefined') {
  const THEME_KEYS = [ANTIGEM_THEME_KEY, 'nursing-settings-v2', 'rj_app_skin_v1', 'rj_skin_auto_rotate_v1'];
  onRehydrated(keys => {
    if (!THEME_KEYS.some(k => keys.has(k))) return;
    cachedRawJson = undefined;
    cachedLegacySig = null;
    try { applyThemeToDocument(); } catch { /* ignore */ }
    try { window.dispatchEvent(new Event(ANTIGEM_EVENT)); } catch { /* ignore */ }
  });
}

function bindSystemListener() {
  if (systemListenerBound || typeof window === 'undefined' || !window.matchMedia) return;
  systemListenerBound = true;
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const s = getAntiGemState();
      if (s.mode === 'system') {
        applyThemeToDocument(s);
        window.dispatchEvent(new Event(ANTIGEM_EVENT));
      }
    };
    mq.addEventListener?.('change', onChange);
  } catch { /* ignore */ }
}

export function applyThemeToDocument(stateOverride?: AntiGemThemeState): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  bindSystemListener();

  const state = stateOverride ?? getAntiGemState();
  const dark = resolveEffectiveDark(state);
  const active = getActiveTheme(state, dark);
  const { cssVars, bgHex } = computeThemeCssVars(active, state.customThemes);

  const root = document.documentElement;
  if (root.classList) {
    root.classList.remove('light', 'dark', 'amoled-mode', 'ancient-mode', 'glass-mode', 'glass-light', 'glass-dark', 'vyxel-mode', 'bitchord-mode');
    root.classList.add(dark ? 'dark' : 'light');
  }
  root.setAttribute?.('data-theme', dark ? 'dark' : 'light');
  root.setAttribute?.('data-ag-theme', active.id);
  if (root.style) root.style.colorScheme = dark ? 'dark' : 'light';

  const hasWp =
    state.wallpaperMode === 'picture' ||
    (state.wallpaperMode === 'theme' && themeHasWallpaper(active));
  root.setAttribute?.('data-ag-wallpaper', hasWp ? 'on' : 'off');

  for (const oldKey of APPLIED_VAR_KEYS) {
    if (!(oldKey in cssVars)) root.style?.removeProperty?.(oldKey);
  }
  APPLIED_VAR_KEYS.clear();
  for (const [k, v] of Object.entries(cssVars)) {
    root.style?.setProperty?.(k, v);
    APPLIED_VAR_KEYS.add(k);
  }

  try {
    document.querySelector?.('meta[name="theme-color"]')?.setAttribute?.('content', bgHex);
    const bridge = (window as unknown as { RJNative?: { setBars?: (c: string, lightIcons: boolean) => void } }).RJNative;
    bridge?.setBars?.(bgHex, !dark);
  } catch { /* ignore */ }

  if (state.wallpaperMode === 'picture') {
    void loadUserWallpaper();
  }
}

export function setColorMode(mode: ColorMode): void {
  const s = getAntiGemState();
  saveState({ ...s, mode });
}

export function selectTheme(themeOrId: AntiGemTheme | string, opts?: { switchMode?: boolean }): { switchedMode?: ColorMode } {
  const s = getAntiGemState();
  const theme = typeof themeOrId === 'string' ? findTheme(themeOrId, s.customThemes) : themeOrId;
  if (!theme) return {};
  const next: AntiGemThemeState = {
    ...s,
    lightId: theme.dark ? s.lightId : theme.id,
    darkId: theme.dark ? theme.id : s.darkId,
  };
  let switchedMode: ColorMode | undefined;
  const switchMode = opts?.switchMode ?? true;
  if (switchMode) {
    const wantMode: ColorMode = theme.dark ? 'dark' : 'light';
    if (s.mode !== 'system' && s.mode !== wantMode) {
      next.mode = wantMode;
      switchedMode = wantMode;
    }
  }
  saveState(next);
  return { switchedMode };
}

export function setWallpaperMode(wallpaperMode: WallpaperMode): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperMode });
}

export function setWallpaperFade(fade: number): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperFade: Math.max(0, Math.min(0.95, fade)) });
}

export function setWallpaperSoften(wallpaperSoften: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperSoften });
}

export function setWallpaperMotion(wallpaperMotion: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperMotion });
}

export function setThemeAutoRotate(autoRotate: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, autoRotate });
}

function readRotateHistory(): string[] {
  try {
    const raw = localStorage.getItem(ROTATE_HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function pushRotateHistory(id: string): void {
  try {
    const next = [...readRotateHistory().filter(x => x !== id), id].slice(-8);
    localStorage.setItem(ROTATE_HISTORY_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
}

/** @internal Reset in-memory boot latch for tests. */
export function __resetThemeBootForTests(): void {
  rotatedThisBoot = false;
  rotationOverride = null;
  overlayBase = null;
  overlayOut = null;
  cachedRawJson = undefined;
  cachedLegacySig = null;
}

/**
 * Rotates theme cleanly ONLY once per fresh app session (after closing previous session).
 * Returning from Home button / background or soft WebView restoration preserves the active theme.
 */
export function rotateThemeOnOpen(randomFn: () => number = Math.random, force = false): string {
  const stored = readStoredState();
  const s = withRotation(stored);
  if (!s.autoRotate) {
    applyThemeToDocument(s);
    return getActiveTheme(s).id;
  }
  const forRaw = readStoredRaw();
  if (!force) {
    if (rotatedThisBoot) {
      applyThemeToDocument(s);
      return getActiveTheme(s).id;
    }
    const existingSessionPick = readSessionBootPick(forRaw, s.customThemes);
    if (existingSessionPick) {
      rotationOverride = existingSessionPick;
      overlayBase = null;
      overlayOut = null;
      rotatedThisBoot = true;
      // Keep native/session caches synchronized without modifying synced localStorage
      writeSessionBootPick(existingSessionPick);
      const restored = getAntiGemState();
      applyThemeToDocument(restored);
      return getActiveTheme(restored).id;
    }
  }
  rotatedThisBoot = true;
  const dark = resolveEffectiveDark(s);
  const currentId = dark ? s.darkId : s.lightId;
  const history = readRotateHistory();
  const lastId = history[history.length - 1];
  const basePool = getAllThemes(s.customThemes).filter(t => t.dark === dark && t.id !== currentId && t.id !== lastId);
  const recentSet = new Set(history);
  const freshPool = basePool.filter(t => !recentSet.has(t.id));
  const pool = freshPool.length > 0 ? freshPool : basePool;
  if (pool.length === 0) {
    applyThemeToDocument(s);
    return currentId;
  }
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  const picked = pool[idx];
  pushRotateHistory(picked.id);
  if (force) {
    saveState({
      ...stored,
      lightId: dark ? stored.lightId : picked.id,
      darkId: dark ? picked.id : stored.darkId,
    });
    return picked.id;
  }
  const sessionPick = {
    forRaw,
    ...(dark ? { darkId: picked.id } : { lightId: picked.id }),
  };
  rotationOverride = sessionPick;
  overlayBase = null;
  overlayOut = null;
  writeSessionBootPick(sessionPick);
  const shown = getAntiGemState();
  applyThemeToDocument(shown);
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event(ANTIGEM_EVENT)); } catch { /* ignore */ }
  }
  return picked.id;
}

export function saveCustomTheme(theme: AntiGemTheme, apply = true): AntiGemTheme {
  const s = getAntiGemState();
  const cleanId = theme.id.trim() || `custom_${theme.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20)}_${Math.random().toString(36).slice(2, 6)}`;
  const saved: AntiGemTheme = {
    ...theme,
    id: cleanId,
    builtIn: false,
    hasArt: !!getThemeScenicArtId(theme),
  };
  const customThemes = [...s.customThemes.filter(t => t.id !== cleanId), saved];
  const next: AntiGemThemeState = { ...s, customThemes };
  if (apply) {
    if (saved.dark) next.darkId = saved.id;
    else next.lightId = saved.id;
    if (s.mode !== 'system') next.mode = saved.dark ? 'dark' : 'light';
  }
  saveState(next);
  return saved;
}

export function deleteCustomTheme(id: string): void {
  const s = getAntiGemState();
  const customThemes = s.customThemes.filter(t => t.id !== id);
  const next: AntiGemThemeState = {
    ...s,
    customThemes,
    lightId: s.lightId === id ? LIGHT_DEFAULT_ID : s.lightId,
    darkId: s.darkId === id ? DARK_DEFAULT_ID : s.darkId,
  };
  saveState(next);
}

export function importCustomThemeFromJson(raw: string, apply = true): { theme?: AntiGemTheme; error?: string } {
  const res = importThemeJson(raw);
  if (!res.theme) return res;
  const saved = saveCustomTheme(res.theme, apply);
  return { theme: saved };
}

export function resetAppearanceToDefault(): void {
  const s = getAntiGemState();
  saveState({
    ...DEFAULT_ANTIGEM_STATE,
    customThemes: s.customThemes,
  });
}

export function getActiveScenicArt(state: AntiGemThemeState = getAntiGemState()): ScenicArtId | null {
  if (state.wallpaperMode !== 'theme') return null;
  return getThemeScenicArtId(getActiveTheme(state));
}

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === ANTIGEM_THEME_KEY || e.key === 'nursing-settings-v2') {
      cachedRawJson = undefined;
      applyThemeToDocument();
      cb();
    }
  };
  window.addEventListener(ANTIGEM_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ANTIGEM_EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function useAntiGemTheme(): AntiGemThemeState & { effectiveDark: boolean; activeTheme: AntiGemTheme } {
  const state = useSyncExternalStore(subscribe, getAntiGemState, () => DEFAULT_ANTIGEM_STATE);
  const effectiveDark = resolveEffectiveDark(state);
  const activeTheme = getActiveTheme(state, effectiveDark);
  return { ...state, effectiveDark, activeTheme };
}
