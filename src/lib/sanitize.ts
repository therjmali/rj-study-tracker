/**
 * Read-time guards for data that comes from storage, a backup file or the cloud. Old app versions, hand-edited
 * backups and interrupted writes can leave null entries, missing dates or numbers saved as text — one bad
 * record must never take a whole screen down. These return clean copies and never throw.
 */
import type { DbStudySession, DailyLog } from '../types';

const DATE = /^\d{4}-\d{2}-\d{2}/;
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number => { const n = typeof v === 'number' ? v : parseFloat(String(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

export function sanitizeSessions(list: unknown): DbStudySession[] {
  if (!Array.isArray(list)) return [];
  const out: DbStudySession[] = [];
  for (const s of list) {
    if (!isObj(s) || !s.id || typeof s.date !== 'string' || !DATE.test(s.date)) continue;
    out.push({ ...s, id: String(s.id), minutes: num(s.minutes) } as DbStudySession);
  }
  return out;
}

export function sanitizeLogs(list: unknown): DailyLog[] {
  if (!Array.isArray(list)) return [];
  const out: DailyLog[] = [];
  for (const l of list) {
    if (!isObj(l) || typeof l.date !== 'string' || !DATE.test(l.date)) continue;
    out.push({
      ...l,
      hoursStudied: num(l.hoursStudied),
      topicsCompleted: num(l.topicsCompleted),
      sessions: Array.isArray(l.sessions) ? l.sessions.filter(isObj) : [],
    } as DailyLog);
  }
  return out;
}

/** Time entries: keep objects with a real date; minutes become a number ≥ 0 (a 0-minute entry is harmless and kept, so nothing is lost on re-save). */
export function sanitizeTimeEntries(list: unknown): any[] {
  if (!Array.isArray(list)) return [];
  const out: any[] = [];
  for (const e of list) {
    if (!isObj(e) || typeof e.date !== 'string' || !DATE.test(e.date)) continue;
    out.push({ ...e, minutes: num(e.minutes) });
  }
  return out;
}

/** Revision rounds: only R1–R4, each a clean object. */
export function sanitizeRevisions(rev: unknown): Record<string, any> {
  const out: Record<string, any> = {};
  if (!isObj(rev)) return out;
  for (const k of ['R1', 'R2', 'R3', 'R4']) {
    const v = rev[k];
    if (!isObj(v)) continue;
    out[k] = {
      ...v,
      status: v.status === 'complete' || v.status === 'in_process' ? v.status : 'pending',
      timeEntries: sanitizeTimeEntries(v.timeEntries),
      timeSpent: num(v.timeSpent),
    };
  }
  return out;
}
