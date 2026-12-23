import { REVISION_KEYS, type RevisionKey, type Unit } from '../types';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate and parse YYYY-MM-DD strictly without timezone drift. */
function parseIsoUtcMs(raw?: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const m = ISO_DATE_RE.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

export interface UnitDateSpan {
  startDate: string | null;
  endDate: string | null;
  totalDays: number;
  activeDaysCount: number;
  hasDates: boolean;
}

export interface UnitRevisionRoundStat {
  key: RevisionKey;
  label: string;
  done: number;
  inProcess: number;
  remaining: number;
  pct: number;
  inProcessPct: number;
  ofCompletedPct: number;
  timeSpent: number;
  isComplete: boolean;
  isStarted: boolean;
}

export interface UnitMasteryStats {
  total: number;
  completed: number;
  inProcess: number;
  remaining: number;
  completionPct: number;
  inProcessPct: number;
  totalTimeMin: number;
  dateSpan: UnitDateSpan;
  rounds: UnitRevisionRoundStat[];
  anyRevisionStarted: boolean;
  completedRoundsCount: number;
  allRevisionsComplete: boolean;
  activeRound: RevisionKey;
  activeRoundStat: UnitRevisionRoundStat;
  highestCompletedRound: RevisionKey | null;
  totalRevisionPasses: number;
  overallRevisionPct: number;
}

/** Collect every valid calendar date (topic completions, time logs, revision logs, unit logs) inside a unit. */
export function computeUnitDateSpan(unit: Unit): UnitDateSpan {
  const uniqueDates = new Set<string>();
  const addDate = (raw?: string) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (parseIsoUtcMs(trimmed) !== null) uniqueDates.add(trimmed);
  };

  unit.timeEntries?.forEach(e => addDate(e?.date));

  for (const t of unit.subTopics) {
    addDate(t.completedDate);
    t.timeEntries?.forEach(e => addDate(e?.date));
    if (t.revisions) {
      for (const k of REVISION_KEYS) {
        const rev = t.revisions[k];
        if (!rev) continue;
        addDate(rev.startedDate);
        addDate(rev.completedDate);
        rev.timeEntries?.forEach(e => addDate(e?.date));
      }
    }
  }

  if (uniqueDates.size === 0) {
    return { startDate: null, endDate: null, totalDays: 0, activeDaysCount: 0, hasDates: false };
  }

  const sorted = Array.from(uniqueDates).sort();
  const startDate = sorted[0];
  const endDate = sorted[sorted.length - 1];
  const startMs = parseIsoUtcMs(startDate)!;
  const endMs = parseIsoUtcMs(endDate)!;
  const totalDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);

  return {
    startDate,
    endDate,
    totalDays,
    activeDaysCount: uniqueDates.size,
    hasDates: true,
  };
}

/** Minimalist DD/MM or DD/MM/YYYY date formatting for unit spans. */
function shortDate(iso: string, includeYear: boolean): string {
  const [y, m, d] = iso.split('-');
  return includeYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

export function formatUnitDateSpan(span: UnitDateSpan, opts?: { alwaysShowYear?: boolean }): string {
  if (!span.hasDates || !span.startDate || !span.endDate) return '—';
  const dayTag = `${span.totalDays}d`;
  if (span.startDate === span.endDate) {
    return `${shortDate(span.startDate, true)} (${dayTag})`;
  }
  const sameYear = span.startDate.slice(0, 4) === span.endDate.slice(0, 4);
  if (sameYear && !opts?.alwaysShowYear) {
    return `${shortDate(span.startDate, false)} → ${shortDate(span.endDate, false)} (${dayTag})`;
  }
  const sShort = `${span.startDate.slice(8, 10)}/${span.startDate.slice(5, 7)}/${span.startDate.slice(2, 4)}`;
  const eShort = `${span.endDate.slice(8, 10)}/${span.endDate.slice(5, 7)}/${span.endDate.slice(2, 4)}`;
  return `${sShort} → ${eShort} (${dayTag})`;
}

/**
 * Compute complete, canonical unit study + R1..R4 revision statistics from a Unit.
 * Pure and side-effect-free for cards, unit headers, matrix rows, and unit tests.
 */
export function computeUnitMasteryStats(unit: Unit): UnitMasteryStats {
  const topics = unit.subTopics || [];
  const total = topics.length;
  let completed = 0;
  let inProcess = 0;
  let topicTime = 0;

  const doneByRound: Record<RevisionKey, number> = { R1: 0, R2: 0, R3: 0, R4: 0 };
  const inProcessByRound: Record<RevisionKey, number> = { R1: 0, R2: 0, R3: 0, R4: 0 };
  const timeByRound: Record<RevisionKey, number> = { R1: 0, R2: 0, R3: 0, R4: 0 };

  for (const t of topics) {
    topicTime += t.timeSpent || 0;
    const isComplete = t.completed === true || t.status === 'complete';
    if (isComplete) completed++;
    else if (t.status === 'in_process') inProcess++;

    if (t.revisions) {
      for (const k of REVISION_KEYS) {
        const rev = t.revisions[k];
        if (!rev) continue;
        timeByRound[k] += rev.timeSpent || 0;
        if (rev.status === 'complete') doneByRound[k]++;
        else if (rev.status === 'in_process') inProcessByRound[k]++;
      }
    }
  }

  const remaining = Math.max(0, total - completed - inProcess);
  const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const rawInProcessPct = total > 0 ? Math.round((inProcess / total) * 100) : 0;
  const inProcessPct = Math.min(rawInProcessPct, Math.max(0, 100 - completionPct));

  const rounds: UnitRevisionRoundStat[] = REVISION_KEYS.map((key) => {
    const done = doneByRound[key];
    const revInProc = inProcessByRound[key];
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const rawRevInProcPct = total > 0 ? Math.round((revInProc / total) * 100) : 0;
    return {
      key,
      label: key,
      done,
      inProcess: revInProc,
      remaining: Math.max(0, total - done - revInProc),
      pct,
      inProcessPct: Math.min(rawRevInProcPct, Math.max(0, 100 - pct)),
      ofCompletedPct: completed > 0 ? Math.round((done / completed) * 100) : 0,
      timeSpent: timeByRound[key],
      isComplete: total > 0 && done === total,
      isStarted: done > 0 || revInProc > 0,
    };
  });

  const anyRevisionStarted = rounds.some(r => r.isStarted);
  const completedRoundsCount = rounds.filter(r => r.isComplete).length;
  const allRevisionsComplete = total > 0 && completedRoundsCount === REVISION_KEYS.length;

  let highestCompletedRound: RevisionKey | null = null;
  for (const r of rounds) {
    if (r.isComplete) highestCompletedRound = r.key;
  }

  // Pick the active revision round for concise badges:
  // 1) In-progress round with partial done or active work
  // 2) Next round after the highest completed round (when R1 is 100%, active is R2)
  // 3) First started round, or R1 fallback
  const partialRound = rounds.find(r => !r.isComplete && r.isStarted);
  const firstIncompleteRound = rounds.find(r => !r.isComplete);
  const activeRound: RevisionKey = allRevisionsComplete
    ? 'R4'
    : partialRound?.key || firstIncompleteRound?.key || 'R1';
  const activeRoundStat = rounds.find(r => r.key === activeRound) || rounds[0];

  const totalRevisionPasses = rounds.reduce((acc, r) => acc + r.done, 0);
  const overallRevisionPct = total > 0 ? Math.round((totalRevisionPasses / (total * REVISION_KEYS.length)) * 100) : 0;

  return {
    total,
    completed,
    inProcess,
    remaining,
    completionPct,
    inProcessPct,
    totalTimeMin: topicTime + (unit.timeSpent || 0),
    dateSpan: computeUnitDateSpan(unit),
    rounds,
    anyRevisionStarted,
    completedRoundsCount,
    allRevisionsComplete,
    activeRound,
    activeRoundStat,
    highestCompletedRound,
    totalRevisionPasses,
    overallRevisionPct,
  };
}
