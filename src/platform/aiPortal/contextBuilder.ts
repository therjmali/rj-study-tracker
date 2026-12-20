/**
 * Single-source-of-truth context builder adapter.
 * Feeds the app's real UI calculations (streak rules, unified study minutes, unitProgress, XP/level, MCQ stats)
 * into the pure deterministic `buildPortalContext` formatter & redactor.
 */
import type { DailyLog, DbStudySession, ExamConfig, Subject, UserSettings } from '@/types';
import { APP_VERSION } from '@/types';
import { computeStreak, computeXP, getLevel } from '@/lib/gamification';
import { completionsOn } from '@/lib/topicActivity';
import { getUnitProgress } from '@/lib/unitProgress';
import { getEffectiveDayMinutes, getLocalDateStr, getUnifiedTotalMinutes } from '@/lib/utils';
import { getMcqStats } from '@/platform/mcqStats';
import { buildPortalContext, type BuiltPortalContext, type ContextDayPoint } from './contextLogic.mjs';
import type { PortalSettings } from './portalLogic.mjs';
import { getRuntimeSecrets } from './redaction';

export type { BuiltPortalContext };

export interface BuildDigestInput {
  subjects: Subject[];
  dailyLogs: DailyLog[];
  dbSessions?: DbStudySession[];
  exams?: ExamConfig[];
  settings?: UserSettings;
  userName?: string;
  portalSettings: PortalSettings;
  now?: Date;
}

export function buildDigestFromAppState(input: BuildDigestInput): BuiltPortalContext {
  const now = input.now ?? new Date();
  const subjects = input.subjects ?? [];
  const dailyLogs = input.dailyLogs ?? [];
  const dbSessions = input.dbSessions ?? [];
  const todayStr = getLocalDateStr(now);

  let totalTopics = 0;
  let doneTopics = 0;
  let todayTopicsDone = 0;
  for (const s of subjects) {
    for (const u of s.units) {
      for (const t of u.subTopics) {
        totalTopics++;
        if (t.completed) doneTopics++;
        todayTopicsDone += completionsOn(t, todayStr);
      }
    }
  }

  const syllabusPct = totalTopics > 0 ? Math.round((doneTopics / totalTopics) * 100) : 0;
  const totalMinutes = getUnifiedTotalMinutes(subjects, dbSessions, dailyLogs);
  const todayMinutes = getEffectiveDayMinutes(subjects, dailyLogs, todayStr, dbSessions);
  const streak = computeStreak(subjects, dailyLogs, dbSessions);
  const xp = computeXP(subjects, dailyLogs, dbSessions);
  const lvl = getLevel(xp, syllabusPct);
  const mcq = getMcqStats();

  // 30-day rolling local-date series using the single effective-minute calculation.
  const logByDate = new Map<string, DailyLog>();
  for (const l of dailyLogs) {
    if (l?.date) logByDate.set(l.date, l);
  }
  const dayMinutes30: ContextDayPoint[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = getLocalDateStr(d);
    let topicsOnDay = 0;
    for (const s of subjects) {
      for (const u of s.units) {
        for (const t of u.subTopics) topicsOnDay += completionsOn(t, key);
      }
    }
    const mins = getEffectiveDayMinutes(subjects, dailyLogs, key, dbSessions);
    const log = logByDate.get(key);
    dayMinutes30.push({
      date: key,
      minutes: mins,
      topicsCompleted: Math.max(topicsOnDay, Number(log?.topicsCompleted) || 0),
      mood: log?.mood,
    });
  }

  const ps = input.portalSettings;
  return buildPortalContext({
    tier: ps.contextTier,
    now,
    appVersion: APP_VERSION,
    userName: input.userName,
    subjects,
    dailyLogs,
    dbSessions,
    exams: input.exams ?? [],
    settings: input.settings ? {
      studyGoals: input.settings.studyGoals,
      trackingMode: input.settings.trackingMode,
      studentMode: input.settings.studentMode,
      pomodoroSettings: input.settings.pomodoroSettings,
    } : undefined,
    metrics: {
      streak,
      totalMinutes,
      todayMinutes,
      todayTopicsDone,
      xp,
      level: { level: lvl.level, title: lvl.title },
      dayMinutes30,
      mcq: { total: mcq.total, correct: mcq.correct },
      unitProgress: getUnitProgress,
    },
    options: {
      includeName: ps.includeName,
      includeNotes: ps.includeNotes,
      includeMood: ps.includeMood,
      includeTimeLogs: ps.includeTimeLogs,
      includeDeadlines: ps.includeDeadlines,
    },
    extraSecrets: getRuntimeSecrets(),
  });
}

export function formatDigestSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatDigestAge(updatedAtMs: number, nowMs: number = Date.now()): string {
  const sec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}
