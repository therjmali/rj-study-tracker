import { revisionMinutes, revisionMinutesOn, forEachRevisionEntry, completionsOn } from './topicActivity';
import { getDayIndex, undatedStudyMinutes, isIndependentSession } from './studySlices';

/** A Topic/Unit session that merely mirrors topic time (the timer's copy) — NOT one logged by hand via Add Study Time. */
export function isOverlapSession(s: { type?: string; description?: string; topicId?: string }): boolean {
  return (s.type === 'Topic' || s.type === 'Unit') && !isIndependentSession(s);
}

/**
 * Normalize a session's subjectId — empty string, null, undefined, 'general'
 * all map to '' (no subject). Use this everywhere to avoid _general/__other__ mismatches.
 */
export function normalizeSubjectId(id: string | null | undefined): string {
  if (!id || id === 'general' || id === '_general' || id === '__other__') return '';
  return id;
}

/**
 * Strip everything after the first `#` (including separators like ` — ` before it).
 * Used for clean copy-to-clipboard of topic/unit names.
 * "Anatomy Part-1 — #1221 / #15" → "Anatomy Part-1"
 * "Antenatal Care — #1020 / #721" → "Antenatal Care"
 * "Simple Name" → "Simple Name"
 */
/** Map per-subject font size setting to CSS pixel value */
export function getSubjectFontSize(level: 'unit' | 'module' | 'topic', size?: string): string | undefined {
  if (!size || size === 'normal') return undefined; // use CSS variable default
  // Support custom:NNpx format
  if (size.startsWith('custom:')) {
    return size.replace('custom:', '');
  }
  const map: Record<string, Record<string, string>> = {
    small:  { unit: '18px', module: '11px', topic: '13px' },
    large:  { unit: '28px', module: '17px', topic: '19px' },
    xlarge: { unit: '32px', module: '20px', topic: '22px' },
  };
  return map[size]?.[level];
}

export function getCleanName(name: string): string {
  if (!name) return '';
  const hashIdx = name.indexOf('#');
  if (hashIdx < 0) return name.trim();
  let clean = name.slice(0, hashIdx);
  // Strip trailing separators like " — ", " - ", " "
  clean = clean.replace(/\s*[—–-]\s*$/, '').trim();
  return clean || name.trim();
}

/**
 * Get topic display name — strips `#` suffix when `hideHash` is true.
 * Use this for rendering topic names; the stored name is never modified.
 */
export function getDisplayTopicName(name: string, hideHash?: boolean): string {
  if (!name) return '';
  if (hideHash) return getCleanName(name);
  return name;
}

export function cn(...classes: (string | false | null | undefined | Record<string, boolean>)[]): string {
  return classes
    .flatMap(c => {
      if (!c) return [];
      if (typeof c === 'string') return [c];
      return Object.entries(c).filter(([, v]) => v).map(([k]) => k);
    })
    .join(' ');
}

/**
 * Get YYYY-MM-DD string in the user's LOCAL timezone.
 * Fixes the critical UTC bug where toISOString().split('T')[0]
 * returns yesterday's date between midnight and 5:30 AM IST.
 */
export function getLocalDateStr(date?: Date): string {
  const d = date ?? new Date();
  return d.toLocaleDateString('en-CA'); // returns YYYY-MM-DD in local TZ
}

/** Convert YYYY-MM-DD to crisp DD/MM/YYYY for display without breakable spaces. */
export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/** Format date with relative label (Today, Yesterday) or DD / MM / YYYY */
export function formatDateRelative(dateStr: string): string {
  const today = getLocalDateStr();
  const yd = new Date();
  yd.setDate(yd.getDate() - 1);
  const yesterday = getLocalDateStr(yd);
  if (dateStr === today) return 'Today';
  if (dateStr === yesterday) return 'Yesterday';
  return formatDate(dateStr);
}

/** Get the Monday of the current week (ISO week start) */
export function getCurrentWeekStart(): string {
  const d = new Date();
  const day = d.getDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? 6 : day - 1; // days since Monday
  d.setDate(d.getDate() - diff);
  return getLocalDateStr(d);
}

/** Get the first day of the current month */
export function getCurrentMonthStart(): string {
  const d = new Date();
  d.setDate(1);
  return getLocalDateStr(d);
}

/**
 * Robust 12-hour time formatter.
 * Handles colon, period, and malformed separators; guards against NaN.
 */
/** "8:17 – 8:47 PM" for a block that starts at `start` (HH:mm) and lasts `minutes`. */
export function formatTimeRange12h(start: string | undefined, minutes = 0): string {
  if (!start) return '';
  const [h, m] = start.replace(/\./g, ':').split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return formatTime12h(start);
  const startMin = h * 60 + m;
  const endMin = startMin + Math.max(0, Math.round(minutes));
  const fmt = (mm: number) => { const t = ((mm % 1440) + 1440) % 1440; return formatTime12h(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`); };
  const a = fmt(startMin), b = fmt(endMin);
  return a.slice(-2) === b.slice(-2) && endMin < 1440 ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

export function formatTime12h(t: string | undefined): string {
  if (!t) return '';
  const normalized = t.replace(/\./g, ':');
  const [hRaw, mRaw] = normalized.split(':').map(Number);
  const h = isNaN(hRaw) ? 0 : hRaw;
  const m = isNaN(mRaw) ? 0 : mRaw;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * Format minutes into a clear h m study-time display.
 * 0 → "0m", 45 → "45m", 60 → "1h 00m", 74 → "1h 14m", 140 → "2h 20m"
 */
export function formatStudyTime(minutes: number): string {
  if (!minutes || minutes <= 0) return '0m';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (m === 0) return `${h}h 00m`;
  return `${h}h ${m.toString().padStart(2, '0')}m`;
}

/**
 * Format hours (e.g. dailyLog.hoursStudied) into the standard h:mm display.
 * Converts hours → minutes then delegates to formatStudyTime.
 */
export function formatStudyHours(hours: number): string {
  return formatStudyTime(Math.round((hours || 0) * 60));
}

/**
 * Compact duration badge for calendar day cells (e.g. 45m, 2h, 1h45) so 60–119m days
 * never silently truncate to "1h" via Math.floor while still fitting tight tiles.
 */
export function formatCompactCalendarMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '0m';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/**
 * Clean rounded-hour readout for calendar day boxes (e.g. 2h30m → "3h", 3h46m → "4h").
 * Active sessions under 30m keep exact minutes (e.g. "20m") so short days stay visible.
 */
export function formatCalendarRoundedHours(minutes: number): string {
  if (!minutes || minutes <= 0) return '0m';
  const rounded = Math.round(minutes);
  if (rounded < 30) return `${rounded}m`;
  return `${Math.round(rounded / 60)}h`;
}

/** Exact whole-day difference between two YYYY-MM-DD strings without UTC/DST shift. */
export function diffCalendarDays(fromIso: string, toIso: string): number {
  const parse = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  return Math.round((parse(toIso) - parse(fromIso)) / 86400000);
}

/*
 * ═══════════════════════════════════════════════════════════════════
 * UNIFIED STUDY-TIME CALCULATION — SINGLE SOURCE OF TRUTH
 *
 * Study time comes from TWO non-overlapping pools:
 *   Pool A — dbSessions: first-class logged sessions (ALL types)
 *   Pool B — topic/unit timeSpent: embedded time on syllabus items
 *
 * Overlap occurs because Pomodoro & StudyTimeLogger create BOTH
 * a dbSession (type='Topic'/'Unit') AND update topic/unit timeSpent.
 * The deduction formula avoids double counting:
 *
 *   total = allSessions + max(0, topicUnitTime - overlappingSessions)
 *
 * where overlappingSessions = sessions with type 'Topic' or 'Unit'
 * (these are the ones that also update syllabus timeSpent).
 * ═══════════════════════════════════════════════════════════════════
 */

/** Internal: compute topic+unit time from syllabus for a single date */
function _getTopicUnitDayMinutes(
  subjects: { id?: string; units: { id?: string; timeEntries?: { date: string; minutes: number }[]; subTopics: { id?: string; completed: boolean; completedDate?: string; timeSpent: number; timeEntries?: { date: string; minutes: number }[] }[] }[] }[],
  dateStr: string,
): { mins: number; topicIds: Set<string> } {
  let topicMin = 0;
  let unitMin = 0;
  const topicIds = new Set<string>();
  subjects.forEach(s => s.units.forEach(u => {
    const uEntryMins = u.timeEntries?.filter(e => e.date === dateStr).reduce((a, e) => a + e.minutes, 0) || 0;
    unitMin += uEntryMins;
    u.subTopics.forEach(t => {
      const entryMins = t.timeEntries?.filter(e => e.date === dateStr).reduce((a, e) => a + e.minutes, 0) || 0;
      // Revision rounds (R1–R4) are study time too — same pool, same de-duplication as the topic itself
      const revMins = revisionMinutesOn(t as any, dateStr);
      if (revMins > 0) {
        topicMin += revMins;
        if (t.id) topicIds.add(t.id);
      }
      if (entryMins > 0) {
        topicMin += entryMins;
        if (t.id) topicIds.add(t.id);
      } else if (
        // Legacy fallback: only use topic.timeSpent when the topic has NO
        // timeEntries at all (pre-entries era data).  If timeEntries exist
        // (even for other dates), the per-date breakdown is authoritative
        // and this date simply had 0 minutes logged.
        (!t.timeEntries || t.timeEntries.length === 0) &&
        t.completed && t.completedDate === dateStr && (t.timeSpent || 0) > 0
      ) {
        topicMin += t.timeSpent;
        if (t.id) topicIds.add(t.id);
      }
    });
  }));
  return { mins: topicMin + unitMin, topicIds };
}

/**
 * Internal: merge dbSessions + legacy dailyLog.sessions for a single date.
 * dbSessions are canonical; legacy sessions are only used when NO dbSessions
 * exist for the date (same fallback logic DayDetailPanel uses).
 * This ensures getEffectiveDayMinutes and getDayStudyBreakdown NEVER disagree
 * with the detailed STUDY TIME UI section.
 */
function _getAllDaySessions(
  dailyLogs: { date: string; hoursStudied: number; sessions?: any[] }[],
  dateStr: string,
  dbSessions?: { date: string; minutes: number; type: string; topicId?: string; unitId?: string }[],
): { minutes: number; topicId?: string }[] {
  const dbForDay = (dbSessions || []).filter(s => s.date === dateStr);
  if (dbForDay.length > 0) return dbForDay;
  // Fallback to legacy sessions embedded in dailyLogs
  const dayLog = dailyLogs.find(l => l.date === dateStr);
  if (dayLog?.sessions?.length) {
    return dayLog.sessions.map((s: any) => ({
      minutes: s.durationMinutes || s.minutes || 0,
      topicId: s.topicId || undefined,
    }));
  }
  return [];
}

/**
 * Get effective study minutes for a SINGLE date.
 *
 * Uses the unified formula:
 *   allSessions(date) + max(0, topicUnitTime(date) - overlappingSessions(date))
 */
export function getEffectiveDayMinutes(
  subjects: { id?: string; units: { id?: string; timeEntries?: { date: string; minutes: number }[]; subTopics: { id?: string; completed: boolean; completedDate?: string; timeSpent: number; timeEntries?: { date: string; minutes: number }[] }[] }[] }[],
  dailyLogs: { date: string; hoursStudied: number; sessions?: any[] }[],
  dateStr: string,
  dbSessions?: { date: string; minutes: number; type: string; topicId?: string; unitId?: string; description?: string }[],
): number {
  // One engine for every screen: topic + revision + unit entries + non-mirrored sessions (see studySlices.ts)
  return getDayIndex(subjects as any, dailyLogs, dbSessions as any).get(dateStr)?.total || 0;
}

/**
 * Shared breakdown of study time for a day — used by both the top stat card
 * and the Study Time detail card so they can never disagree.
 *
 * Returns { topicMins, sessionMins, totalMins } where:
 * - topicMins: time from syllabus topics/units (via timeEntries)
 * - sessionMins: time from manually logged sessions that are NOT linked to any topic/unit
 * - totalMins: topicMins + sessionMins (no overlap possible)
 */
export function getDayStudyBreakdown(
  subjects: { id?: string; units: { id?: string; timeEntries?: { date: string; minutes: number }[]; subTopics: { id?: string; completed: boolean; completedDate?: string; timeSpent: number; timeEntries?: { date: string; minutes: number }[] }[] }[] }[],
  dateStr: string,
  dbSessions: { date: string; minutes: number; type: string; topicId?: string; unitId?: string; description?: string }[],
  dailyLogs?: { date: string; hoursStudied: number; sessions?: any[] }[],
): { topicMins: number; revisionMins: number; sessionMins: number; totalMins: number } {
  const a = getDayIndex(subjects as any, dailyLogs, dbSessions as any).get(dateStr);
  if (!a) return { topicMins: 0, revisionMins: 0, sessionMins: 0, totalMins: 0 };
  return { topicMins: a.topicMin + a.unitMin, revisionMins: a.revisionMin, sessionMins: a.sessionMin, totalMins: a.total };
}

/**
 * Get the raw daily-log minutes for a date (for display/comparison only).
 */
export function getLogDayMinutes(
  dailyLogs: { date: string; hoursStudied: number }[],
  dateStr: string,
): number {
  const log = dailyLogs.find(l => l.date === dateStr);
  return log ? Math.round(log.hoursStudied * 60) : 0;
}

/**
 * Get the pure topic-tracked minutes for a date (for display/comparison only).
 */
export function getTopicDayMinutes(
  subjects: { id?: string; units: { id?: string; timeEntries?: { date: string; minutes: number }[]; subTopics: { id?: string; completed: boolean; completedDate?: string; timeSpent: number; timeEntries?: { date: string; minutes: number }[] }[] }[] }[],
  dateStr: string,
): number {
  return _getTopicUnitDayMinutes(subjects, dateStr).mins;
}

/**
 * Get total topic-tracked time across ALL topics (matches syllabus display).
 * Includes timeSpent from ALL topics — completed or not — since users
 * track time on topics they are still studying.
 */
export function getTotalTopicMinutes(
  subjects: { units: { timeSpent?: number; subTopics: { timeSpent: number }[] }[] }[],
): number {
  let total = 0;
  subjects.forEach(s => s.units.forEach(u => {
    total += u.timeSpent || 0;
    u.subTopics.forEach(t => {
      total += t.timeSpent || 0;
      total += revisionMinutes(t as any); // revision rounds are study time too
    });
  }));
  return total;
}

/**
 * Get UNIFIED total study minutes — sessions + non-overlapping topic/unit time.
 * This is the single source of truth for total study time across the app.
 *
 * Formula: allSessions + max(0, topicUnitTime - overlappingSessions)
 */
export function getUnifiedTotalMinutes(
  subjects: { units: { timeSpent?: number; subTopics: { timeSpent: number }[] }[] }[],
  dbSessions?: { id: string; minutes: number; type: string; description?: string }[],
  dailyLogs?: { hoursStudied: number; sessions?: { id: string; durationMinutes: number }[] }[],
): number {
  const topicUnitTime = getTotalTopicMinutes(subjects);

  // Collect legacy sessions from dailyLogs that aren't in dbSessions
  const dbIds = new Set((dbSessions || []).map(s => s.id));
  let legacyOnlyMins = 0;
  if (dailyLogs) {
    dailyLogs.forEach(l => {
      (l.sessions || []).forEach(s => {
        if (!dbIds.has(s.id) && s.durationMinutes > 0) {
          legacyOnlyMins += s.durationMinutes;
        }
      });
    });
  }

  if (!dbSessions || dbSessions.length === 0) {
    // No db sessions — total is topic time + any legacy sessions (non-overlapping)
    return topicUnitTime + legacyOnlyMins;
  }

  // Count ALL session types (db + legacy)
  const allSessionTime = dbSessions.reduce((a, s) => a + (s.minutes || 0), 0) + legacyOnlyMins;
  // Sessions with type 'Topic'/'Unit' also update syllabus timeSpent — deduct overlap
  const overlapping = dbSessions
    .filter(s => isOverlapSession(s))
    .reduce((a, s) => a + (s.minutes || 0), 0);
  return allSessionTime + Math.max(0, topicUnitTime - overlapping);
}

/**
 * Get ALL session minutes per subject (for unified per-subject totals).
 */
export function getAllSessionMinutesBySubject(
  dbSessions: { subjectId: string; minutes: number; type: string }[],
): Map<string, number> {
  const map = new Map<string, number>();
  dbSessions.forEach(s => {
    if (s.subjectId) {
      map.set(s.subjectId, (map.get(s.subjectId) || 0) + (s.minutes || 0));
    }
  });
  return map;
}

/**
 * Get overlapping (Topic+Unit type) session minutes per subject.
 * These sessions also update syllabus timeSpent, so they overlap.
 */
export function getOverlappingSessionMinutesBySubject(
  dbSessions: { subjectId: string; minutes: number; type: string; description?: string }[],
): Map<string, number> {
  const map = new Map<string, number>();
  dbSessions.forEach(s => {
    if (isOverlapSession(s) && s.subjectId) {
      map.set(s.subjectId, (map.get(s.subjectId) || 0) + (s.minutes || 0));
    }
  });
  return map;
}

/**
 * Merge dbSessions + legacy dailyLog sessions into a single deduplicated list.
 * Legacy sessions embedded in dailyLogs[].sessions[] that aren't already in dbSessions
 * are included so that per-subject totals account for ALL historical data.
 */
function _mergeLegacySessions(
  dbSessions: { id: string; subjectId: string; minutes: number; type: string }[],
  dailyLogs?: { sessions?: { id: string; subjectId: string; durationMinutes: number }[] }[],
): { subjectId: string; minutes: number; type: string }[] {
  if (!dailyLogs) return dbSessions;
  const dbIds = new Set(dbSessions.map(s => s.id));
  const legacySessions: { subjectId: string; minutes: number; type: string }[] = [];
  dailyLogs.forEach(l => {
    (l.sessions || []).forEach(s => {
      if (!dbIds.has(s.id) && s.durationMinutes > 0) {
        legacySessions.push({
          subjectId: s.subjectId || '',
          minutes: s.durationMinutes,
          type: 'Other',
        });
      }
    });
  });
  if (legacySessions.length === 0) return dbSessions;
  return [...dbSessions, ...legacySessions];
}

/**
 * Get ALL session minutes per subject, INCLUDING legacy sessions from dailyLogs.
 * This is the single source of truth for per-subject session time.
 */
export function getMergedAllSessionMinutesBySubject(
  dbSessions: { id: string; subjectId: string; minutes: number; type: string }[],
  dailyLogs?: { sessions?: { id: string; subjectId: string; durationMinutes: number }[] }[],
): Map<string, number> {
  return getAllSessionMinutesBySubject(_mergeLegacySessions(dbSessions, dailyLogs));
}

/**
 * Get overlapping session minutes per subject, INCLUDING legacy sessions from dailyLogs.
 */
export function getMergedOverlappingSessionMinutesBySubject(
  dbSessions: { id: string; subjectId: string; minutes: number; type: string }[],
  dailyLogs?: { sessions?: { id: string; subjectId: string; durationMinutes: number }[] }[],
): Map<string, number> {
  return getOverlappingSessionMinutesBySubject(_mergeLegacySessions(dbSessions, dailyLogs));
}

/**
 * @deprecated Use getAllSessionMinutesBySubject + getOverlappingSessionMinutesBySubject instead.
 * Kept for backward compatibility — now returns ALL session minutes per subject.
 */
export function getSessionMinutesBySubject(
  dbSessions: { subjectId: string; minutes: number; type: string }[],
): Map<string, number> {
  return getAllSessionMinutesBySubject(dbSessions);
}

/**
 * Get effective study time (in minutes) across a date range.
 *
 * Unified formula per date:
 *   allSessions(date) + max(0, topicUnitTime(date) - overlappingSessions(date))
 */
export function getEffectiveStudyMinutes(
  subjects: { units: { timeSpent?: number; timeEntries?: { date: string; minutes: number }[]; subTopics: { completed: boolean; completedDate?: string; timeSpent: number; timeEntries?: { date: string; minutes: number }[] }[] }[] }[],
  dailyLogs: { date: string; hoursStudied: number; sessions?: any[] }[],
  dateFrom?: string,
  dateTo?: string,
  dbSessions?: { date: string; minutes: number; type: string; description?: string }[],
): number {
  // Exactly the sum of the per-day totals (same engine as getEffectiveDayMinutes), plus undated legacy time
  let total = 0;
  getDayIndex(subjects as any, dailyLogs, dbSessions as any).forEach(a => {
    if ((!dateFrom || a.date >= dateFrom) && (!dateTo || a.date <= dateTo)) total += a.total;
  });
  // Undated legacy time belongs to the all-time view only — a dated window must equal the sum of its day cards
  return total + (!dateFrom && !dateTo ? undatedStudyMinutes(subjects as any) : 0);
}


/**
 * Text colour for a user/subject colour on a card or tint: the colour mixed toward the theme's text colour,
 * so it stays readable on light AND dark themes (a plain bright green/yellow is under 3:1 on parchment).
 * Use for TEXT only — bars, dots and rings keep the pure colour.
 */
export function readableInk(color: string | undefined | null): string {
  if (!color) return 'hsl(var(--foreground))';
  return `color-mix(in srgb, ${color} 62%, hsl(var(--foreground)))`;
}

/**
 * Find the last active unit for a subject based on saved preference,
 * latest study activity date, or the first incomplete unit.
 */
export function getLastActiveUnit(subj: import('../types').Subject | undefined): import('../types').Unit | undefined {
  if (!subj || !subj.units || subj.units.length === 0) return undefined;
  try {
    const saved = localStorage.getItem('last-active-unit-' + subj.id);
    if (saved) {
      const found = subj.units.find(u => u.id === saved);
      if (found) return found;
    }
  } catch {}
  // Find unit with most recent activity (completedDate or timeEntries)
  let latestUnit: import('../types').Unit | undefined;
  let latestDate = '';
  for (const u of subj.units) {
    for (const t of u.subTopics) {
      if (t.completedDate && t.completedDate > latestDate) {
        latestDate = t.completedDate;
        latestUnit = u;
      }
      if (t.timeEntries) {
        for (const te of t.timeEntries) {
          if (te.date && te.date > latestDate) {
            latestDate = te.date;
            latestUnit = u;
          }
        }
      }
      // revising a unit counts as activity there too
      forEachRevisionEntry(t, e => { if (e.date > latestDate) { latestDate = e.date; latestUnit = u; } });
    }
  }
  if (latestUnit) return latestUnit;
  // Otherwise first incomplete unit
  const incomp = subj.units.find(u => u.subTopics.some(t => !t.completed));
  return incomp || subj.units[0];
}


/**
 * Total study minutes of ONE subject — the single formula behind every per-subject time figure
 * (Subject Intelligence rows, Subject Report, analytics chips): merged sessions + whatever topic/unit time
 * is not already covered by those sessions. Pass the two maps from getMerged*SessionMinutesBySubject.
 */
export function getSubjectStudyMinutes(
  subject: { id: string; units: { timeSpent?: number; subTopics: { timeSpent?: number }[] }[] },
  allSessMins: Map<string, number>,
  overlapSessMins: Map<string, number>,
): number {
  let topicUnit = 0;
  subject.units.forEach(u => { topicUnit += u.timeSpent || 0; u.subTopics.forEach(t => { topicUnit += (t.timeSpent || 0) + revisionMinutes(t as any); }); });
  return (allSessMins.get(subject.id) || 0) + Math.max(0, topicUnit - (overlapSessMins.get(subject.id) || 0));
}

/** Study minutes + topics completed on ONE date, from the same engine as every other screen (for chart readouts). */
export function getDayStudyStats(subjects: any[], dailyLogs: any[], date: string, dbSessions?: any[]) {
  let topics = 0;
  subjects.forEach(s => s.units.forEach((u: any) => u.subTopics.forEach((t: any) => { topics += completionsOn(t, date); })));
  return { mins: Math.round(getEffectiveDayMinutes(subjects, dailyLogs, date, dbSessions)), topics };
}


export interface SubjectMinutes { total: number; topic: number; revision: number; session: number }

/**
 * All-time study minutes per subject, from the SAME engine as every day and period view (topic + unit +
 * revision + non-duplicate sessions, plus older undated time). Every "time per subject" on every screen
 * reads this, so one subject can never show two different numbers.
 */
export function getSubjectMinutesMap(
  subjects: { id: string; units: { id?: string; timeSpent?: number; timeEntries?: { date: string; minutes: number }[]; subTopics: any[] }[] }[],
  dailyLogs: { date: string; hoursStudied?: number; sessions?: any[] }[] | undefined,
  dbSessions: { date: string; minutes: number; type?: string; topicId?: string; subjectId?: string; description?: string }[] | undefined,
): Map<string, SubjectMinutes> {
  const out = new Map<string, SubjectMinutes>();
  const get = (id: string) => { let v = out.get(id); if (!v) { v = { total: 0, topic: 0, revision: 0, session: 0 }; out.set(id, v); } return v; };
  getDayIndex(subjects as any, dailyLogs as any, dbSessions as any, true).forEach(day => day.slices.forEach(sl => {
    const sid = normalizeSubjectId(sl.subjectId);
    if (!sid) return;
    const v = get(sid);
    v.total += sl.minutes;
    if (sl.kind === 'session') v.session += sl.minutes;
    else if (sl.kind === 'revision') v.revision += sl.minutes;
    else v.topic += sl.minutes;
  }));
  for (const s of subjects) {
    const u = undatedStudyMinutes([s] as any);
    if (u > 0) { const v = get(s.id); v.total += u; v.topic += u; }
  }
  return out;
}
