/**
 * "Did I study on this day?" over the last N CALENDAR days — the one rule every screen shares.
 *
 * It is the streak's own rule (getActiveDates: topics done, revisions, timed topic/unit entries, sessions, logs), so
 * a day with only a manually added 30 minutes counts everywhere. The old consistency scores and the Profile calendar
 * took "the last 30 / 42 saved logs" instead of the last 30 / 42 days (a student with 5 logs in 3 months scored
 * 100%) and only looked at the raw log fields (timed entries were invisible).
 */
import { getActiveDates } from '../hooks/useStreak';
import { getLocalDateStr } from './utils';

type Args = Parameters<typeof getActiveDates>;

export interface DayFlag { date: string; active: boolean }

/** The last `n` calendar days ending today, oldest first. */
export function recentDays(subjects: Args[0], dailyLogs: Args[1], dbSessions: Args[3], n: number, today: string = getLocalDateStr()): DayFlag[] {
  const active = getActiveDates(subjects, dailyLogs, today, dbSessions);
  const [y, m, d] = today.split('-').map(Number);
  const out: DayFlag[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = getLocalDateStr(new Date(y, m - 1, d - i));
    out.push({ date, active: active.has(date) });
  }
  return out;
}

/** Share of the last `days` days (default 30) with any study, 0–100. */
export function consistencyPercent(subjects: Args[0], dailyLogs: Args[1], dbSessions: Args[3], days = 30, today?: string): number {
  const flags = recentDays(subjects, dailyLogs, dbSessions, days, today);
  return Math.round((flags.filter(f => f.active).length / days) * 100);
}
