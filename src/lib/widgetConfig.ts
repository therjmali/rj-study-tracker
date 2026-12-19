import { useCallback, useEffect, useState } from 'react';
import { isImageAvatar } from './avatar';
import { onRehydrated } from '../platform/cloud/changeBus';

/* ─────────────────────────────────────────────────────────────────────────────────────────────
 * Android Widget Studio — configuration model
 *
 * Every home-screen widget (Main / Subject / Exam / Focus) now has its OWN customisation block, plus a
 * "copy style to all widgets" shortcut. The stored value is versioned (v: 2); the previous shared
 * (flat) configuration is migrated automatically on first read, so nobody loses their theme.
 * ───────────────────────────────────────────────────────────────────────────────────────────── */

export type WidgetKind = 'study' | 'subject' | 'exam' | 'focus';
export const WIDGET_KINDS: readonly WidgetKind[] = ['study', 'subject', 'exam', 'focus'];

export type WidgetThemeId =
  | 'auto'
  | 'obsidian'
  | 'light'
  | 'amoled'
  | 'ocean'
  | 'forest'
  | 'royal'
  | 'sunset'
  | 'parchment'
  | 'midnight'
  | 'rose'
  | 'mint';

export type WidgetSizePreset = 'compact' | 'standard' | 'large';
export type WidgetBgMode = 'theme' | 'custom-color' | 'gradient' | 'image';
export type WidgetHeaderBrand = 'avatar' | 'app-logo' | 'none';
export type WidgetTextTone = 'auto' | 'light' | 'dark';
export type WidgetGradientDir = 'diagonal' | 'vertical' | 'horizontal';
export type WidgetTapAction = 'default' | 'stats-today' | 'progress' | 'timer' | 'exam';
export type SubjectLogoShape = 'rounded' | 'circle' | 'square';
export type SubjectLogoSize = 'small' | 'medium' | 'large';
export type SubjectSortMode = 'manual' | 'progress' | 'recent' | 'time' | 'name';
export type ExamCountdownStyle = 'days' | 'weeks';

export interface WidgetCustomizationConfig {
  theme: WidgetThemeId;
  textTone: WidgetTextTone;
  size: WidgetSizePreset;
  /** Fine text size, 80–140 (%), on top of the size preset. */
  fontScale: number;
  bgMode: WidgetBgMode;
  customBgColor: string;
  customGradientEnd: string;
  gradientDir: WidgetGradientDir;
  /** Background opacity, 0–100 (text always stays fully opaque). */
  bgOpacity: number;
  /** Corner radius in dp, 0–40. */
  cornerRadius: number;
  showBorder: boolean;
  /** Border width in dp, 1–4. */
  borderWidth: number;
  /** Photo background dimming, 0–85 (%). */
  photoDim: number;
  accentColor: string;
  customBgImage?: string;
  headerIdentity: WidgetHeaderBrand;
  headerTitle: string;
  tapAction: WidgetTapAction;
  showStreak: boolean;
  showTotalTime: boolean;
  showProgressBar: boolean;
  showCtaFooter: boolean;
  // ── Subject widget ──
  subjectLogoShape: SubjectLogoShape;
  logoSize: SubjectLogoSize;
  showLogos: boolean;
  showLastActivity: boolean;
  showSubjectTime: boolean;
  /** 0 = automatic (as many as fit), otherwise 1–5. */
  maxRows: number;
  sortMode: SubjectSortMode;
  // ── Exam widget ──
  /** '' = the next upcoming exam. */
  examId: string;
  countdownStyle: ExamCountdownStyle;
  showPace: boolean;
  // ── Focus widget ──
  buttonLabel: string;
}

export const DEFAULT_WIDGET_CONFIG: WidgetCustomizationConfig = {
  theme: 'auto',
  textTone: 'auto',
  size: 'standard',
  fontScale: 100,
  bgMode: 'theme',
  customBgColor: '#1B1F27',
  customGradientEnd: '#12161E',
  gradientDir: 'diagonal',
  bgOpacity: 96,
  cornerRadius: 24,
  showBorder: true,
  borderWidth: 1,
  photoDim: 40,
  accentColor: '',
  customBgImage: '',
  headerIdentity: 'avatar',
  headerTitle: '',
  tapAction: 'default',
  showStreak: true,
  showTotalTime: true,
  showProgressBar: true,
  showCtaFooter: true,
  subjectLogoShape: 'rounded',
  logoSize: 'medium',
  showLogos: true,
  showLastActivity: true,
  showSubjectTime: true,
  maxRows: 0,
  sortMode: 'manual',
  examId: '',
  countdownStyle: 'days',
  showPace: true,
  buttonLabel: '',
};

/** Keys copied by "Use this style on all widgets" (look & feel only — never content toggles). */
export const WIDGET_STYLE_KEYS = [
  'theme', 'textTone', 'size', 'fontScale', 'bgMode', 'customBgColor', 'customGradientEnd', 'gradientDir',
  'bgOpacity', 'cornerRadius', 'showBorder', 'borderWidth', 'photoDim', 'accentColor', 'customBgImage',
] as const satisfies readonly (keyof WidgetCustomizationConfig)[];

export interface WidgetThemeMeta {
  id: WidgetThemeId;
  name: string;
  light: boolean;
  bgStart: string;
  bgEnd: string;
  border: string;
  titleText: string;
  mutedText: string;
  primaryStat: string;
  goalStat: string;
  streakText: string;
  ctaText: string;
}

export const WIDGET_THEME_PRESETS: WidgetThemeMeta[] = [
  {
    id: 'auto', name: 'Auto', light: false,
    bgStart: '#1B1F27', bgEnd: '#12161E', border: '#334155',
    titleText: '#F1F5F9', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#E0764F',
  },
  {
    id: 'obsidian', name: 'Obsidian', light: false,
    bgStart: '#1B1F27', bgEnd: '#12161E', border: '#334155',
    titleText: '#F1F5F9', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#E0764F',
  },
  {
    id: 'light', name: 'Light', light: true,
    bgStart: '#FFFFFF', bgEnd: '#EEF4FC', border: '#CBD5E1',
    titleText: '#0F172A', mutedText: '#475569', primaryStat: '#0284C7',
    goalStat: '#059669', streakText: '#EA580C', ctaText: '#C2410C',
  },
  {
    id: 'amoled', name: 'AMOLED', light: false,
    bgStart: '#000000', bgEnd: '#090B10', border: '#272B36',
    titleText: '#F8FAFC', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#F472B6',
  },
  {
    id: 'ocean', name: 'Ocean', light: false,
    bgStart: '#0E223D', bgEnd: '#0A172B', border: '#294B78',
    titleText: '#F0F9FF', mutedText: '#93C5FD', primaryStat: '#38BDF8',
    goalStat: '#2DD4BF', streakText: '#FBBF24', ctaText: '#60A5FA',
  },
  {
    id: 'forest', name: 'Forest', light: false,
    bgStart: '#0E2920', bgEnd: '#081B14', border: '#245242',
    titleText: '#ECFDF5', mutedText: '#A7F3D0', primaryStat: '#34D399',
    goalStat: '#6EE7B7', streakText: '#FBBF24', ctaText: '#34D399',
  },
  {
    id: 'royal', name: 'Royal', light: false,
    bgStart: '#21163A', bgEnd: '#140D26', border: '#443072',
    titleText: '#F5F3FF', mutedText: '#C4B5FD', primaryStat: '#C084FC',
    goalStat: '#4EDBD4', streakText: '#FBBF24', ctaText: '#E879F9',
  },
  {
    id: 'sunset', name: 'Sunset', light: false,
    bgStart: '#2B1618', bgEnd: '#1B1016', border: '#61302D',
    titleText: '#FFF7ED', mutedText: '#FDBA74', primaryStat: '#FB923C',
    goalStat: '#4ADE80', streakText: '#FBBF24', ctaText: '#F97316',
  },
  {
    id: 'midnight', name: 'Midnight', light: false,
    bgStart: '#0B1020', bgEnd: '#060913', border: '#1E2A4A',
    titleText: '#E8EEFF', mutedText: '#8FA0C8', primaryStat: '#7C9CFF',
    goalStat: '#5EEAD4', streakText: '#FBBF24', ctaText: '#A78BFA',
  },
  {
    id: 'parchment', name: 'Parchment', light: true,
    bgStart: '#FAF3E6', bgEnd: '#EFE2C8', border: '#D5C09D',
    titleText: '#2B2118', mutedText: '#6B5A49', primaryStat: '#9A3412',
    goalStat: '#15803D', streakText: '#C2410C', ctaText: '#B45309',
  },
  {
    id: 'rose', name: 'Rose', light: true,
    bgStart: '#FFF1F2', bgEnd: '#FFE0E4', border: '#F6BCC5',
    titleText: '#3B0A14', mutedText: '#7A4A55', primaryStat: '#BE123C',
    goalStat: '#0F766E', streakText: '#C2410C', ctaText: '#BE123C',
  },
  {
    id: 'mint', name: 'Mint', light: true,
    bgStart: '#F0FDF7', bgEnd: '#D5F5E5', border: '#A7E3C6',
    titleText: '#052E1C', mutedText: '#3F6B58', primaryStat: '#047857',
    goalStat: '#0369A1', streakText: '#C2410C', ctaText: '#047857',
  },
];

/* ── sanitising ────────────────────────────────────────────────────────────────────────────── */

const THEME_IDS = WIDGET_THEME_PRESETS.map(p => p.id) as readonly WidgetThemeId[];
const SIZES = ['compact', 'standard', 'large'] as const;
const BG_MODES = ['theme', 'custom-color', 'gradient', 'image'] as const;
const IDENTITIES = ['avatar', 'app-logo', 'none'] as const;
const TONES = ['auto', 'light', 'dark'] as const;
const DIRS = ['diagonal', 'vertical', 'horizontal'] as const;
const TAPS = ['default', 'stats-today', 'progress', 'timer', 'exam'] as const;
const SHAPES = ['rounded', 'circle', 'square'] as const;
const LOGO_SIZES = ['small', 'medium', 'large'] as const;
const SORTS = ['manual', 'progress', 'recent', 'time', 'name'] as const;
const COUNTDOWNS = ['days', 'weeks'] as const;

function oneOf<T extends string>(v: unknown, allowed: readonly T[], d: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d;
}
function int(v: unknown, lo: number, hi: number, d: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
}
function bool(v: unknown, d: boolean): boolean {
  return typeof v === 'boolean' ? v : d;
}
function hex(v: unknown, d: string): string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : d;
}
function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Coerces anything (old saved data, cloud-synced data, a half-typed form) into a valid config. */
export function sanitizeWidgetConfig(raw: unknown): WidgetCustomizationConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_WIDGET_CONFIG;
  const bg = typeof r.customBgImage === 'string' && r.customBgImage.startsWith('data:image/') ? r.customBgImage : '';
  return {
    theme: oneOf(r.theme, THEME_IDS, d.theme),
    textTone: oneOf(r.textTone, TONES, d.textTone),
    size: oneOf(r.size, SIZES, d.size),
    fontScale: int(r.fontScale, 80, 140, d.fontScale),
    bgMode: oneOf(r.bgMode, BG_MODES, d.bgMode),
    customBgColor: hex(r.customBgColor, d.customBgColor),
    customGradientEnd: hex(r.customGradientEnd, d.customGradientEnd),
    gradientDir: oneOf(r.gradientDir, DIRS, d.gradientDir),
    bgOpacity: int(r.bgOpacity, 0, 100, d.bgOpacity),
    cornerRadius: int(r.cornerRadius, 0, 40, d.cornerRadius),
    showBorder: bool(r.showBorder, d.showBorder),
    borderWidth: int(r.borderWidth, 1, 4, d.borderWidth),
    photoDim: int(r.photoDim, 0, 85, d.photoDim),
    accentColor: r.accentColor === '' ? '' : hex(r.accentColor, ''),
    customBgImage: bg,
    headerIdentity: oneOf(r.headerIdentity, IDENTITIES, d.headerIdentity),
    headerTitle: text(r.headerTitle, 28),
    tapAction: oneOf(r.tapAction, TAPS, d.tapAction),
    showStreak: bool(r.showStreak, d.showStreak),
    showTotalTime: bool(r.showTotalTime, d.showTotalTime),
    showProgressBar: bool(r.showProgressBar, d.showProgressBar),
    showCtaFooter: bool(r.showCtaFooter, d.showCtaFooter),
    subjectLogoShape: oneOf(r.subjectLogoShape, SHAPES, d.subjectLogoShape),
    logoSize: oneOf(r.logoSize, LOGO_SIZES, d.logoSize),
    showLogos: bool(r.showLogos, d.showLogos),
    showLastActivity: bool(r.showLastActivity, d.showLastActivity),
    showSubjectTime: bool(r.showSubjectTime, d.showSubjectTime),
    maxRows: int(r.maxRows, 0, 5, d.maxRows),
    sortMode: oneOf(r.sortMode, SORTS, d.sortMode),
    examId: text(r.examId, 80),
    countdownStyle: oneOf(r.countdownStyle, COUNTDOWNS, d.countdownStyle),
    showPace: bool(r.showPace, d.showPace),
    buttonLabel: text(r.buttonLabel, 24),
  };
}

/* ── store (one config per widget + per-subject logo choices) ─────────────────────────────── */

export type SubjectLogoMode = 'auto' | 'subject' | 'emoji' | 'initials' | 'upload';

export interface SubjectLogoChoice {
  mode: SubjectLogoMode;
  /** Used when mode === 'emoji'. */
  emoji?: string;
  /** Square PNG data URL, used when mode === 'upload'. */
  data?: string;
}

export interface WidgetConfigStore {
  v: 2;
  kinds: Record<WidgetKind, WidgetCustomizationConfig>;
  subjectLogos: Record<string, SubjectLogoChoice>;
}

export function defaultWidgetStore(): WidgetConfigStore {
  return {
    v: 2,
    kinds: {
      study: { ...DEFAULT_WIDGET_CONFIG },
      subject: { ...DEFAULT_WIDGET_CONFIG },
      exam: { ...DEFAULT_WIDGET_CONFIG },
      focus: { ...DEFAULT_WIDGET_CONFIG },
    },
    subjectLogos: {},
  };
}

const LOGO_MODES = ['auto', 'subject', 'emoji', 'initials', 'upload'] as const;

function sanitizeLogos(raw: unknown): Record<string, SubjectLogoChoice> {
  const out: Record<string, SubjectLogoChoice> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const mode = oneOf(o.mode, LOGO_MODES, 'auto');
    if (mode === 'auto') continue;
    const choice: SubjectLogoChoice = { mode };
    if (mode === 'emoji') choice.emoji = text(o.emoji, 8).trim();
    if (mode === 'upload') {
      if (typeof o.data !== 'string' || !o.data.startsWith('data:image/')) continue;
      choice.data = o.data;
    }
    out[id] = choice;
  }
  return out;
}

/** Reads the stored value. Understands v2 and the legacy shared (flat) config. */
export function parseWidgetStore(raw: string | null | undefined): WidgetConfigStore {
  const base = defaultWidgetStore();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return base;
    if (parsed.v === 2 && parsed.kinds && typeof parsed.kinds === 'object') {
      const kinds = parsed.kinds as Record<string, unknown>;
      for (const k of WIDGET_KINDS) base.kinds[k] = sanitizeWidgetConfig(kinds[k]);
      base.subjectLogos = sanitizeLogos(parsed.subjectLogos);
      return base;
    }
    // Legacy: one shared config for every widget.
    const legacy = sanitizeWidgetConfig(parsed);
    for (const k of WIDGET_KINDS) base.kinds[k] = { ...legacy };
    return base;
  } catch {
    return base;
  }
}

export const WIDGET_CONFIG_KEY = 'nursetrack-widget-config-v1';
const WIDGET_CONFIG_EVENT = 'rj:widget-config-changed';

// Widget customisation merged from another device while the app is open: refresh every widget view in place.
if (typeof window !== 'undefined') {
  onRehydrated(keys => {
    if (keys.has('nursetrack-widget-config-v1')) {
      try { window.dispatchEvent(new Event(WIDGET_CONFIG_EVENT)); } catch { /* ignore */ }
    }
  });
}

export function loadWidgetStore(): WidgetConfigStore {
  try {
    if (typeof localStorage === 'undefined') return defaultWidgetStore();
    return parseWidgetStore(localStorage.getItem(WIDGET_CONFIG_KEY));
  } catch {
    return defaultWidgetStore();
  }
}

export function saveWidgetStore(store: WidgetConfigStore): void {
  try {
    localStorage.setItem(WIDGET_CONFIG_KEY, JSON.stringify(store));
    window.dispatchEvent(new Event(WIDGET_CONFIG_EVENT));
  } catch {
    // quota / private mode: keep working with in-memory state
  }
}

export interface WidgetStoreApi {
  store: WidgetConfigStore;
  updateKind: (kind: WidgetKind, patch: Partial<WidgetCustomizationConfig>) => void;
  /** Copies the look & feel (not the content toggles) of one widget onto the other three. */
  applyStyleToAll: (from: WidgetKind) => void;
  resetKind: (kind: WidgetKind) => void;
  setSubjectLogo: (subjectId: string, choice: SubjectLogoChoice | null) => void;
}

export function useWidgetStore(): WidgetStoreApi {
  const [store, setStore] = useState<WidgetConfigStore>(() => loadWidgetStore());

  useEffect(() => {
    const refresh = () => setStore(loadWidgetStore());
    window.addEventListener(WIDGET_CONFIG_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(WIDGET_CONFIG_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const commit = useCallback((fn: (prev: WidgetConfigStore) => WidgetConfigStore) => {
    setStore(prev => {
      const next = fn(prev);
      saveWidgetStore(next);
      return next;
    });
  }, []);

  const updateKind = useCallback((kind: WidgetKind, patch: Partial<WidgetCustomizationConfig>) => {
    commit(prev => ({
      ...prev,
      kinds: { ...prev.kinds, [kind]: sanitizeWidgetConfig({ ...prev.kinds[kind], ...patch }) },
    }));
  }, [commit]);

  const applyStyleToAll = useCallback((from: WidgetKind) => {
    commit(prev => {
      const src = prev.kinds[from];
      const kinds = { ...prev.kinds };
      for (const k of WIDGET_KINDS) {
        if (k === from) continue;
        const patch: Partial<WidgetCustomizationConfig> = {};
        for (const key of WIDGET_STYLE_KEYS) (patch as Record<string, unknown>)[key] = src[key];
        kinds[k] = sanitizeWidgetConfig({ ...kinds[k], ...patch });
      }
      return { ...prev, kinds };
    });
  }, [commit]);

  const resetKind = useCallback((kind: WidgetKind) => {
    commit(prev => ({ ...prev, kinds: { ...prev.kinds, [kind]: { ...DEFAULT_WIDGET_CONFIG } } }));
  }, [commit]);

  const setSubjectLogo = useCallback((subjectId: string, choice: SubjectLogoChoice | null) => {
    commit(prev => {
      const logos = { ...prev.subjectLogos };
      if (!choice || choice.mode === 'auto') delete logos[subjectId];
      else logos[subjectId] = choice;
      return { ...prev, subjectLogos: sanitizeLogos(logos) };
    });
  }, [commit]);

  return { store, updateKind, applyStyleToAll, resetKind, setSubjectLogo };
}

/** Back-compat shim: the Main widget's config. */
export function useWidgetConfig(): [WidgetCustomizationConfig, (patch: Partial<WidgetCustomizationConfig>) => void] {
  const { store, updateKind } = useWidgetStore();
  const update = useCallback((patch: Partial<WidgetCustomizationConfig>) => updateKind('study', patch), [updateKind]);
  return [store.kinds.study, update];
}

/**
 * What the Android side reads: one block per widget. The photo background is only included when it is
 * actually used (bgMode 'image'); the Subject block also carries the per-subject logo choices.
 */
export function buildNativeWidgetConfigs(store: WidgetConfigStore): Record<WidgetKind, Record<string, unknown>> {
  const out = {} as Record<WidgetKind, Record<string, unknown>>;
  for (const kind of WIDGET_KINDS) {
    const { customBgImage, ...rest } = store.kinds[kind];
    const cfg: Record<string, unknown> = { ...rest };
    if (rest.bgMode === 'image' && customBgImage) cfg.customBgData = customBgImage;
    if (kind === 'subject') {
      const logos: Record<string, SubjectLogoChoice> = {};
      for (const [id, c] of Object.entries(store.subjectLogos)) {
        logos[id] = c.mode === 'upload' ? { mode: c.mode, data: c.data } : { ...c };
      }
      cfg.logos = logos;
    }
    out[kind] = cfg;
  }
  return out;
}

/* ── in-app (web fallback) theme resolution ────────────────────────────────────────────────── */

function hexLuminance(h: string): number {
  const clean = h.replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function resolveWidgetThemePreview(cfg: WidgetCustomizationConfig, appTheme: 'light' | 'dark'): WidgetThemeMeta {
  const id = cfg.theme === 'auto' ? (appTheme === 'light' ? 'light' : 'obsidian') : cfg.theme;
  const base = WIDGET_THEME_PRESETS.find(p => p.id === id) || WIDGET_THEME_PRESETS[1];
  let out = { ...base };
  if (cfg.bgMode === 'custom-color' || cfg.bgMode === 'gradient') {
    const c1 = /^#[0-9a-f]{6}$/i.test(cfg.customBgColor) ? cfg.customBgColor : base.bgStart;
    const c2 = cfg.bgMode === 'gradient' && /^#[0-9a-f]{6}$/i.test(cfg.customGradientEnd) ? cfg.customGradientEnd : c1;
    const bright = hexLuminance(c1) >= 0.56;
    const palette = bright ? WIDGET_THEME_PRESETS.find(p => p.id === 'light')! : WIDGET_THEME_PRESETS.find(p => p.id === 'obsidian')!;
    out = { ...palette, id: out.id, name: out.name, bgStart: c1, bgEnd: c2 };
  }
  if (cfg.textTone === 'light') {
    const p = WIDGET_THEME_PRESETS.find(x => x.id === 'obsidian')!;
    out = { ...out, light: false, titleText: '#F8FAFC', mutedText: '#CBD5E1', primaryStat: p.primaryStat, goalStat: p.goalStat, streakText: p.streakText, ctaText: p.ctaText };
  } else if (cfg.textTone === 'dark') {
    const p = WIDGET_THEME_PRESETS.find(x => x.id === 'light')!;
    out = { ...out, light: true, titleText: '#0F172A', mutedText: '#334155', primaryStat: p.primaryStat, goalStat: p.goalStat, streakText: p.streakText, ctaText: p.ctaText };
  }
  if (cfg.accentColor && /^#[0-9a-f]{6}$/i.test(cfg.accentColor)) {
    out.primaryStat = cfg.accentColor;
    out.ctaText = cfg.accentColor;
  }
  return out;
}

/* ── image preparation (avatar, background photo, subject logos) ───────────────────────────── */

const IMAGE_CACHE = new Map<string, string>();
const LOGO_CACHE = new Map<string, PreparedWidgetLogo>();
const MAX_CACHE = 64;

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
}

async function fetchBlob(src: string, ms = 6000): Promise<Blob | null> {
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), ms) : null;
    try {
      const resp = await fetch(src, ctl ? { signal: ctl.signal } : undefined);
      if (!resp.ok) return null;
      return await resp.blob();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function blobToBitmap(blob: Blob): Promise<ImageBitmap | HTMLImageElement | null> {
  try {
    if (typeof createImageBitmap === 'function') return await createImageBitmap(blob);
    return await loadHtmlImage(URL.createObjectURL(blob), true);
  } catch {
    return null;
  }
}

function drawSquare(img: ImageBitmap | HTMLImageElement, maxPx: number, mime: 'image/png' | 'image/jpeg', quality: number): string | undefined {
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  if (!w || !h) return undefined;
  const side = Math.min(w, h);
  const sx = Math.round((w - side) / 2);
  const sy = Math.round((h - side) / 2);
  const dst = Math.max(24, Math.min(maxPx, side));
  const canvas = document.createElement('canvas');
  canvas.width = dst;
  canvas.height = dst;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img as CanvasImageSource, sx, sy, side, side, 0, 0, dst, dst);
  try {
    return canvas.toDataURL(mime, quality);
  } catch {
    return undefined; // tainted canvas (cross-origin image without CORS)
  }
}

/** Profile / generic image → small JPEG data URL (square, centre-cropped). */
export async function prepareWidgetImageDataUrl(source: string | undefined | null, maxPx = 96, quality = 0.84): Promise<string | undefined> {
  if (!source || typeof source !== 'string') return undefined;
  if (!isImageAvatar(source)) return undefined;
  if (source.startsWith('data:image/') && source.length <= 28_000) return source;

  const cacheKey = `${maxPx}:${source.length}:${source.slice(0, 48)}:${source.slice(-24)}`;
  const cached = IMAGE_CACHE.get(cacheKey);
  if (cached) return cached;

  const blob = await fetchBlob(source);
  const bmp = blob ? await blobToBitmap(blob) : null;
  if (!bmp) return undefined;
  const out = drawSquare(bmp, maxPx, 'image/jpeg', quality);
  if ('close' in bmp && typeof bmp.close === 'function') bmp.close();
  return out ? remember(IMAGE_CACHE, cacheKey, out) : undefined;
}

export interface PreparedWidgetLogo {
  /** Small square PNG the widget can use directly. */
  dataUrl?: string;
  /** https image the web view could display but not read back (no CORS) — Android downloads it itself. */
  url?: string;
}

/**
 * Subject logo → something Android can draw. Tries, in order: the image as-is (small data URL), a normal
 * fetch (same-origin / blob / __files / CORS-enabled), an <img crossOrigin> canvas read, and finally hands
 * the https URL to the native side, which downloads and caches it (no CSP / CORS limits there).
 */
export async function prepareWidgetLogo(source: string | undefined | null, maxPx = 96): Promise<PreparedWidgetLogo> {
  if (!source || typeof source !== 'string' || !isImageAvatar(source)) return {};
  if (source.startsWith('data:image/') && source.length <= 28_000) return { dataUrl: source };

  const cacheKey = `${maxPx}:${source.length}:${source.slice(0, 64)}:${source.slice(-32)}`;
  const cached = LOGO_CACHE.get(cacheKey);
  if (cached) return cached;

  let bmp: ImageBitmap | HTMLImageElement | null = null;
  const blob = await fetchBlob(source);
  if (blob) bmp = await blobToBitmap(blob);
  if (!bmp && /^https?:/i.test(source)) {
    try {
      bmp = await loadHtmlImage(source, false, 'anonymous', 6000);
    } catch {
      bmp = null;
    }
  }
  if (bmp) {
    const dataUrl = drawSquare(bmp, maxPx, 'image/png', 0.92);
    if ('close' in bmp && typeof bmp.close === 'function') bmp.close();
    if (dataUrl) return remember(LOGO_CACHE, cacheKey, { dataUrl });
  }
  if (/^https:\/\//i.test(source)) return remember(LOGO_CACHE, cacheKey, { url: source });
  return {};
}

export async function fileToWidgetBgDataUrl(file: File, maxEdge = 360): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Image is too large (max 15 MB).');
  const url = URL.createObjectURL(file);
  const img = await loadHtmlImage(url, true);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('Could not read that image.');
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const dw = Math.max(64, Math.round(w * scale));
  const dh = Math.max(64, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** A user-uploaded subject logo → 128×128 square PNG (keeps transparency). */
export async function fileToWidgetLogoDataUrl(file: File, size = 128): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Image is too large (max 10 MB).');
  const url = URL.createObjectURL(file);
  const img = await loadHtmlImage(url, true);
  const out = drawSquare(img, size, 'image/png', 0.92);
  if (!out) throw new Error('Could not read that image.');
  return out;
}

function loadHtmlImage(url: string, revokeAfter: boolean, crossOrigin?: 'anonymous', timeoutMs = 0): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => { if (timer) clearTimeout(timer); if (revokeAfter) URL.revokeObjectURL(url); };
    img.onload = () => { done(); resolve(img); };
    img.onerror = () => { done(); reject(new Error('Failed to load image.')); };
    if (crossOrigin) img.crossOrigin = crossOrigin;
    if (timeoutMs > 0) timer = setTimeout(() => { done(); reject(new Error('Image timed out.')); }, timeoutMs);
    img.src = url;
  });
}

export function stripLeadingEmoji(textValue: string, emoji?: string | null): string {
  const s = (textValue || '').trim();
  if (!emoji) return s;
  const clean = emoji.trim();
  if (clean && s.startsWith(clean)) return s.slice(clean.length).trim() || s;
  return s;
}
