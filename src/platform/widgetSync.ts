/**
 * Android Home Screen Widget Synchronization & Pinning Bridge.
 *
 * Keeps Android AppWidgets (Study Progress, Subject Mastery, Exam Countdown, Quick Focus) updated with live
 * stats, per-widget customization, profile photo and subject logos (payload de-duplicated: zero flicker), and
 * exposes the native "live preview" — the REAL widget rendered by Android and handed back as an image, so
 * the Studio preview is pixel-identical to what lands on the home screen.
 */

import type { WidgetKind } from '../lib/widgetConfig';

export interface ActiveSubjectWidgetData {
  id: string;
  name: string;
  shortName: string;
  icon?: string;
  image?: string;
  /** Small square data URL the widget can draw directly. */
  logoImage?: string;
  /** https logo the web view could not read back; Android downloads and caches it. */
  logoUrl?: string;
  iconShape?: 'square' | 'circle';
  color?: string;
  percent: number;
  completedTopics: number;
  totalTopics: number;
  totalMinutes?: number;
  activeUnitId?: string;
  activeUnitName?: string;
  activeUnitPercent?: number;
  /** Where the student last worked in this subject — a widget tap resumes exactly there. */
  lastTopicId?: string;
  lastTopicName?: string;
  lastKind?: 'completed' | 'studied' | 'revised';
  lastDate?: string;
}

export interface ExamWidgetData {
  title: string;
  date: string;
  daysRemaining: number;
  targetPace?: string;
}

export interface ExamListItem {
  id: string;
  title: string;
  date: string;
}

export interface WidgetUserProfileData {
  name?: string;
  avatarEmoji?: string;
  avatarPhoto?: string;
}

export interface WidgetStats {
  todayMinutes: number;
  totalMinutes: number;
  todayTopics: number;
  targetTopics: number;
  streakDays: number;
  syllabusPercent: number;
  activeTimer: boolean;
  timerDisplay?: string;
  appTheme?: 'light' | 'dark';
  /** yyyy-MM-dd the "today" figures were computed for — lets Android zero them after midnight. */
  payloadDate?: string;
  userProfile?: WidgetUserProfileData;
  /** One configuration block per widget (study / subject / exam / focus). */
  widgetConfigs?: Record<WidgetKind, Record<string, unknown>>;
  activeSubject?: ActiveSubjectWidgetData;
  /** Every subject, so the Subject widget's picker can offer them. */
  subjects?: ActiveSubjectWidgetData[];
  /** Subjects the student picked for the Subject widget (in the app). Widgets without their own picker use this. */
  widgetSubjectIds?: string[];
  examTarget?: ExamWidgetData;
  /** Upcoming exams, so the Exam widget can pin a specific one. */
  exams?: ExamListItem[];
}

export type WidgetType = WidgetKind;

interface NativeWidgetBridge {
  updateWidgetData?: (json: string) => void;
  isPinWidgetSupported?: () => boolean;
  requestPinWidget?: (widgetType: string) => boolean;
  renderWidgetPreview?: (json: string) => void;
  getWidgetStatus?: () => string;
  refreshWidgets?: () => void;
}

const getBridge = (): NativeWidgetBridge | undefined =>
  (window as unknown as { RJNative?: NativeWidgetBridge }).RJNative;

let lastSyncSignature = '';

/** Check if the Android launcher supports pinning widgets programmatically (Android 8.0+ / API 26+) */
export function isPinWidgetSupported(): boolean {
  try {
    const bridge = getBridge();
    return bridge?.isPinWidgetSupported ? Boolean(bridge.isPinWidgetSupported()) : false;
  } catch {
    return false;
  }
}

/** Request pinning a widget to the Android Home Screen */
export function requestPinWidget(widgetType: WidgetType): boolean {
  try {
    const bridge = getBridge();
    if (bridge?.requestPinWidget) {
      return Boolean(bridge.requestPinWidget(widgetType));
    }
  } catch {
    // best-effort
  }
  return false;
}

/** Sync latest stats to the Android Native AppWidgets */
export function updateNativeWidgets(stats: WidgetStats): void {
  try {
    const bridge = getBridge();
    if (!bridge?.updateWidgetData) return;
    const rawCore = JSON.stringify(stats);
    if (rawCore === lastSyncSignature) return;
    lastSyncSignature = rawCore;
    bridge.updateWidgetData(JSON.stringify({
      ...stats,
      updatedAt: Date.now(),
    }));
  } catch {
    // best-effort
  }
}

/** Re-render every installed widget from the data Android already holds. */
export function refreshNativeWidgets(): void {
  try {
    getBridge()?.refreshWidgets?.();
  } catch {
    // best-effort
  }
}

/* ── live native preview ───────────────────────────────────────────────────────────────────── */

export interface NativeWidgetPreviewRequest {
  kind: WidgetType;
  wDp: number;
  hDp: number;
  /** Unsaved/just-changed settings; merged over the stored config of that widget. Keep it free of big images. */
  cfg?: Record<string, unknown>;
}

export interface NativeWidgetPreviewResult {
  ok: boolean;
  dataUrl?: string;
  w: number;
  h: number;
  error?: string;
}

export function isNativeWidgetPreviewSupported(): boolean {
  try {
    return typeof getBridge()?.renderWidgetPreview === 'function';
  } catch {
    return false;
  }
}

let previewSeq = 0;
const pendingPreviews = new Map<string, (r: NativeWidgetPreviewResult) => void>();
let previewListenerInstalled = false;

function ensurePreviewListener(): void {
  if (previewListenerInstalled || typeof window === 'undefined') return;
  previewListenerInstalled = true;
  window.addEventListener('rj:widget-preview', (e: Event) => {
    const d = (e as CustomEvent<{ id?: string; ok?: boolean; dataUrl?: string; w?: number; h?: number; error?: string }>).detail;
    if (!d || typeof d.id !== 'string') return;
    const cb = pendingPreviews.get(d.id);
    if (!cb) return;
    pendingPreviews.delete(d.id);
    cb({ ok: !!d.ok, dataUrl: d.dataUrl, w: d.w ?? 0, h: d.h ?? 0, error: d.error });
  });
}

/** Asks Android to render the real widget at the given size. Never rejects; resolves {ok:false} on failure. */
export function requestNativeWidgetPreview(req: NativeWidgetPreviewRequest, timeoutMs = 7000): Promise<NativeWidgetPreviewResult> {
  return new Promise(resolve => {
    const bridge = getBridge();
    if (!bridge?.renderWidgetPreview) {
      resolve({ ok: false, w: 0, h: 0, error: 'unsupported' });
      return;
    }
    ensurePreviewListener();
    const id = `p${++previewSeq}`;
    const timer = setTimeout(() => {
      pendingPreviews.delete(id);
      resolve({ ok: false, w: 0, h: 0, error: 'timeout' });
    }, timeoutMs);
    pendingPreviews.set(id, r => {
      clearTimeout(timer);
      resolve(r);
    });
    try {
      bridge.renderWidgetPreview(JSON.stringify({ id, ...req }));
    } catch (e) {
      clearTimeout(timer);
      pendingPreviews.delete(id);
      resolve({ ok: false, w: 0, h: 0, error: e instanceof Error ? e.message : 'bridge error' });
    }
  });
}

/* ── widget health ─────────────────────────────────────────────────────────────────────────── */

export interface InstalledWidgetStatus {
  id: number;
  kind: WidgetType;
  wDp: number;
  hDp: number;
  ok?: boolean;
  ts?: number;
  /** full | lite | safe | none — how much of the widget Android managed to deliver. */
  mode?: string;
  err?: string;
}

export interface NativeWidgetStatus {
  sdk?: number;
  hasData?: boolean;
  widgets: InstalledWidgetStatus[];
}

export function getNativeWidgetStatus(): NativeWidgetStatus | null {
  try {
    const raw = getBridge()?.getWidgetStatus?.();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NativeWidgetStatus>;
    return { sdk: parsed.sdk, hasData: parsed.hasData, widgets: Array.isArray(parsed.widgets) ? parsed.widgets : [] };
  } catch {
    return null;
  }
}

/** Fires when the launcher confirms the student really added a widget. Returns an unsubscribe function. */
export function onWidgetPinned(handler: (kind: WidgetType | '') => void): () => void {
  const listener = (e: Event) => {
    const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind ?? '';
    handler(kind as WidgetType | '');
  };
  window.addEventListener('rj:widget-pinned', listener);
  return () => window.removeEventListener('rj:widget-pinned', listener);
}
