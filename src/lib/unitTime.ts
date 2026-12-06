/**
 * Unit-level study time — the SAME model as a topic's time.
 *
 * A unit's time lives ONLY in `unit.timeEntries` (+ the `timeSpent` total). Nothing else records it: the old unit
 * logger also saved a "Unit study session" next to every entry, and both were counted (every hour showed twice).
 * These helpers are pure so every screen (Syllabus, Stats day card, timer) edits unit time the same way.
 */
import type { DbStudySession, Subject, TimeEntry, Unit } from '../types';
import { isIndependentSession } from './studySlices';

const sum = (entries?: TimeEntry[]) => (entries || []).reduce((a, e) => a + (e.minutes || 0), 0);
const total = (u: Unit) => (typeof u.timeSpent === 'number' ? u.timeSpent : sum(u.timeEntries));

function mapUnit(subjects: Subject[], subjectId: string, unitId: string, fn: (u: Unit) => Unit): Subject[] {
  let changed = false;
  const next = subjects.map(s => s.id !== subjectId ? s : { ...s, units: s.units.map(u => { if (u.id !== unitId) return u; const n = fn(u); if (n !== u) changed = true; return n; }) });
  return changed ? next : subjects;
}

export interface NewUnitEntry { date: string; minutes: number; time?: string; note?: string }

export function addUnitEntry(subjects: Subject[], subjectId: string, unitId: string, e: NewUnitEntry): Subject[] {
  const minutes = Math.round(e.minutes);
  if (!(minutes > 0) || !e.date) return subjects;
  const entry: TimeEntry = { date: e.date, minutes, ...(e.time ? { time: e.time } : {}), ...(e.note ? { note: e.note } : {}) };
  return mapUnit(subjects, subjectId, unitId, u => ({ ...u, timeEntries: [...(u.timeEntries || []), entry], timeSpent: total(u) + minutes }));
}

export function editUnitEntry(subjects: Subject[], subjectId: string, unitId: string, idx: number,
  patch: { minutes: number; note?: string; date?: string; time?: string }): Subject[] {
  return mapUnit(subjects, subjectId, unitId, u => {
    const entries = [...(u.timeEntries || [])];
    const old = entries[idx];
    if (!old) return u;
    const minutes = Math.max(0, Math.round(patch.minutes));
    entries[idx] = { ...old, minutes, note: patch.note ?? old.note, date: patch.date || old.date, time: patch.time || undefined };
    return { ...u, timeEntries: entries, timeSpent: Math.max(0, total(u) + (minutes - old.minutes)) };
  });
}

export function deleteUnitEntry(subjects: Subject[], subjectId: string, unitId: string, idx: number): Subject[] {
  return mapUnit(subjects, subjectId, unitId, u => {
    const entries = [...(u.timeEntries || [])];
    const [removed] = entries.splice(idx, 1);
    if (!removed) return u;
    return { ...u, timeEntries: entries, timeSpent: Math.max(0, total(u) - (removed.minutes || 0)) };
  });
}

export function setUnitTotal(subjects: Subject[], subjectId: string, unitId: string, minutes: number): Subject[] {
  return mapUnit(subjects, subjectId, unitId, u => ({ ...u, timeSpent: Math.max(0, Math.round(minutes) || 0) }));
}

export function resetUnitTime(subjects: Subject[], subjectId: string, unitId: string): Subject[] {
  return mapUnit(subjects, subjectId, unitId, u => ({ ...u, timeSpent: 0, timeEntries: [] }));
}

export const unitDates = (u: Unit): Set<string> => new Set((u.timeEntries || []).map(e => e.date));

/**
 * Sessions that only mirror a unit's own entries (saved by the old unit logger / a unit timer).
 * Hand-logged "Add Study Time" sessions ([MCQ] …) are real time and are never returned.
 */
export function unitMirrorSessionIds(sessions: DbStudySession[], unitId: string, date?: string): string[] {
  return sessions
    .filter(s => !s.topicId && s.unitId === unitId && (!date || s.date === date) && (s.type === 'Unit' || !isIndependentSession(s)))
    .map(s => s.id);
}

/* ── open the unit time window from anywhere (Stats day card, Syllabus, widgets) ── */
const EVT = 'rj:open-unit-time';
export function openUnitTime(subjectId: string, unitId: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVT, { detail: { subjectId, unitId } }));
}
export function onOpenUnitTime(cb: (t: { subjectId: string; unitId: string }) => void): () => void {
  const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.subjectId && d?.unitId) cb(d); };
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}
