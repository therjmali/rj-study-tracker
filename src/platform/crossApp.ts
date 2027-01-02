/**
 * Cross-app integration bridge between RJ Tracker Pro (`app.rjtracker.pro`)
 * and Quiz Master Pro (`com.rjmali.quizmaster`).
 *
 * Uses custom URI schemes (`rjquiz://` and `rjtracker://`) on Android (and structured clipboard/web fallbacks).
 */
import type { QuickMCQ } from '../types';

export const QUIZ_MASTER_PKG = 'com.rjmali.quizmaster';
const SYNCED_IDS_KEY = 'rj-cross-synced-ids-v1';

export interface PracticeLaunchPayload {
  subject: string;
  unit?: string;
  topic?: string;
  mode?: 'practice' | 'exam' | 'weak';
  testUrl?: string;
  testTitle?: string;
  mcqs?: QuickMCQ[];
}

export interface IncomingQuizSyncPayload {
  id: string;
  subject: string;
  topic: string;
  minutes: number;
  correct: number;
  wrong: number;
  total: number;
  pct: number;
  ts: number;
}

interface RJCrossBridge {
  isPackageInstalled?: (pkg: string) => boolean;
  openExternalUri?: (uri: string, fallbackPkg?: string) => boolean;
  takePendingDeepLink?: () => string;
}

function bridge(): RJCrossBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { RJNative?: RJCrossBridge }).RJNative;
}

export function isQuizMasterInstalled(): boolean {
  try {
    return Boolean(bridge()?.isPackageInstalled?.(QUIZ_MASTER_PKG));
  } catch {
    return false;
  }
}

export function buildQuizMasterPracticeUrl(opts: PracticeLaunchPayload): string {
  const params = new URLSearchParams();
  params.set('v', '1');
  if (opts.subject) params.set('subject', opts.subject.slice(0, 80));
  if (opts.unit) params.set('unit', opts.unit.slice(0, 100));
  if (opts.topic) params.set('topic', opts.topic.slice(0, 140));
  if (opts.mode) params.set('mode', opts.mode);
  if (opts.testUrl) params.set('testUrl', opts.testUrl.slice(0, 500));
  if (opts.testTitle) params.set('testTitle', opts.testTitle.slice(0, 140));

  if (Array.isArray(opts.mcqs) && opts.mcqs.length > 0) {
    const compact = opts.mcqs.slice(0, 20).map(m => ({
      q: String(m.q || '').slice(0, 320),
      a: String(m.a || '').slice(0, 200),
      ...(m.explanation ? { e: String(m.explanation).slice(0, 240) } : {}),
    }));
    const serialized = JSON.stringify(compact);
    if (serialized.length <= 6000) params.set('mcqs', serialized);
  }
  return `rjquiz://practice?${params.toString()}`;
}

export function parseRjTrackerDeepLink(rawUrl: string): IncomingQuizSyncPayload | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.toLowerCase().startsWith('rjtracker://')) return null;

  try {
    // Normalise custom scheme for URL parser
    const fakeHttp = trimmed.replace(/^rjtracker:\/\//i, 'https://rjtracker.local/');
    const parsed = new URL(fakeHttp);
    const route = parsed.pathname.replace(/^\/+/, '').toLowerCase();
    if (!route.startsWith('log-quiz')) return null;

    const sp = parsed.searchParams;
    const id = (sp.get('id') || '').trim();
    const subject = (sp.get('subject') || '').trim();
    const topic = (sp.get('topic') || '').trim();
    const minutes = Math.max(1, Math.min(720, Math.round(Number(sp.get('minutes')) || 1)));
    const correct = Math.max(0, Math.round(Number(sp.get('correct')) || 0));
    const wrong = Math.max(0, Math.round(Number(sp.get('wrong')) || 0));
    const total = Math.max(0, Math.round(Number(sp.get('total')) || 0));
    const pct = Math.max(0, Math.min(100, Math.round(Number(sp.get('pct')) || 0)));
    const ts = Number(sp.get('ts')) || Date.now();
    if (!id && !subject && !topic) return null;

    return {
      id: id || `${ts}`,
      subject: subject || 'General',
      topic: topic || 'Quiz Session',
      minutes,
      correct,
      wrong,
      total,
      pct,
      ts,
    };
  } catch {
    return null;
  }
}

export function hasCrossAppSynced(syncId: string): boolean {
  if (!syncId) return false;
  try {
    const arr = JSON.parse(localStorage.getItem(SYNCED_IDS_KEY) || '[]');
    return Array.isArray(arr) && arr.includes(syncId);
  } catch {
    return false;
  }
}

export function markCrossAppSynced(syncId: string): void {
  if (!syncId) return;
  try {
    const arr = JSON.parse(localStorage.getItem(SYNCED_IDS_KEY) || '[]');
    const next = Array.isArray(arr) ? arr.filter((x: unknown) => typeof x === 'string') : [];
    if (!next.includes(syncId)) {
      next.push(syncId);
      // Retain recent 300 IDs
      localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify(next.slice(-300)));
    }
  } catch { /* ignore */ }
}

export function launchQuizMasterPractice(opts: PracticeLaunchPayload): { launched: boolean; url: string } {
  const url = buildQuizMasterPracticeUrl(opts);
  try {
    const b = bridge();
    if (b?.openExternalUri && b.openExternalUri(url, QUIZ_MASTER_PKG)) {
      return { launched: true, url };
    }
  } catch { /* ignore */ }
  return { launched: false, url };
}

export function consumePendingDeepLink(): string {
  try {
    return bridge()?.takePendingDeepLink?.() || '';
  } catch {
    return '';
  }
}
