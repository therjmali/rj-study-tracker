/**
 * Deterministic context digest generator for AI Portal (Smart Digest .md, Compact .md, Full .json).
 * Pure ES module (no DOM, no React). Receives pre-computed UI-authoritative metrics so calculations
 * like streak, unified minutes, unit progress, and revision stats are NEVER duplicated here.
 */
import { buildContextFileName, formatLocalDate } from './portalLogic.mjs';
import { redactValue, scrubText } from './redactionLogic.mjs';

export const SMART_MAX_BYTES = 60 * 1024;
export const COMPACT_MAX_BYTES = 15 * 1024;
export const REVISION_KEYS = ['R1', 'R2', 'R3', 'R4'];

const encoder = new TextEncoder();

export function utf8Bytes(str) {
  return encoder.encode(String(str ?? '')).byteLength;
}

export function estimateTokens(str) {
  return Math.ceil(String(str ?? '').length / 4);
}

/** Format minutes consistently as "45m" / "1h 05m". */
function fmtMins(mins) {
  const r = Math.max(0, Math.round(Number(mins) || 0));
  if (r < 60) return `${r}m`;
  const h = Math.floor(r / 60);
  const m = r % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Local timestamp with explicit timezone and UTC offset. */
export function formatLocalTimestamp(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const date = formatLocalDate(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const offMin = -d.getTimezoneOffset();
  const sign = offMin >= 0 ? '+' : '-';
  const abs = Math.abs(offMin);
  const off = `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch { /* ignore */ }
  return tz ? `${date} ${hh}:${mm}:${ss} ${tz} (${off})` : `${date} ${hh}:${mm}:${ss} (${off})`;
}

/** Safe UTF-8 byte truncation that never splits code points and preserves a truncation marker. */
export function truncateToBytes(text, maxBytes, suffix = '\n…+more truncated to fit size cap') {
  const s = String(text ?? '');
  if (utf8Bytes(s) <= maxBytes) return { text: s, truncated: false };
  const suffixBytes = utf8Bytes(suffix);
  const budget = Math.max(0, maxBytes - suffixBytes);
  if (budget <= 0) {
    return { text: suffix.slice(0, maxBytes), truncated: true };
  }
  const lines = s.split('\n');
  const kept = [];
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    const piece = (i === 0 ? '' : '\n') + lines[i];
    const b = utf8Bytes(piece);
    if (used + b > budget) {
      const remaining = lines.length - i;
      const lineSuffix = `\n…+${remaining} more lines`;
      if (used + utf8Bytes(lineSuffix) <= maxBytes) {
        return { text: kept.join('\n') + lineSuffix, truncated: true };
      }
      break;
    }
    kept.push(lines[i]);
    used += b;
  }
  // Fallback if a single line is longer than budget: binary-search by code point slice.
  const chars = Array.from(kept.length ? kept.join('\n') : s);
  let lo = 0;
  let hi = chars.length;
  let best = '';
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = chars.slice(0, mid).join('');
    if (utf8Bytes(candidate) <= budget) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { text: best + suffix, truncated: true };
}

const DIFF_RANK = { Hard: 3, Medium: 2, Easy: 1 };
const NORCET_RANK = { High: 3, Med: 2, Low: 1 };

function safePct(done, total) {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

function daysBetweenLocal(targetDateStr, now) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(targetDateStr ?? ''));
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function collectPendingPriorities(subjects) {
  const list = [];
  subjects.forEach((s, si) => {
    const sLabel = s.shortName || s.name || `Subject ${si + 1}`;
    (s.units || []).forEach((u, ui) => {
      const uLabel = u.name || `Unit ${ui + 1}`;
      (u.subTopics || []).forEach((t, ti) => {
        if (t.completed) return;
        const weak = Boolean(t.important || t.difficulty === 'Hard' || t.norcetRelevance === 'High');
        list.push({
          subject: sLabel,
          unit: uLabel,
          name: String(t.name || '').trim() || 'Untitled topic',
          difficulty: t.difficulty || 'Medium',
          important: Boolean(t.important),
          norcet: t.norcetRelevance || '',
          weak,
          si, ui, ti,
        });
      });
    });
  });
  list.sort((a, b) =>
    (b.weak ? 1 : 0) - (a.weak ? 1 : 0)
    || (b.important ? 1 : 0) - (a.important ? 1 : 0)
    || (NORCET_RANK[b.norcet] || 0) - (NORCET_RANK[a.norcet] || 0)
    || (DIFF_RANK[b.difficulty] || 0) - (DIFF_RANK[a.difficulty] || 0)
    || a.si - b.si
    || a.ui - b.ui
    || a.name.localeCompare(b.name),
  );
  return list;
}

function summarizeRevisions(subjects) {
  const totals = { R1: 0, R2: 0, R3: 0, R4: 0 };
  let completedTopics = 0;
  const perSubject = [];
  for (const s of subjects) {
    let sDone = 0;
    const sr = { R1: 0, R2: 0, R3: 0, R4: 0 };
    for (const u of (s.units || [])) {
      for (const t of (u.subTopics || [])) {
        if (!t.completed) continue;
        completedTopics++;
        sDone++;
        for (const k of REVISION_KEYS) {
          if (t.revisions?.[k]?.status === 'complete') {
            totals[k]++;
            sr[k]++;
          }
        }
      }
    }
    perSubject.push({ name: s.shortName || s.name || 'Subject', completed: sDone, ...sr });
  }
  return { completedTopics, totals, perSubject };
}

function sanitizeTopicForJson(t, opts) {
  const out = {
    id: t.id,
    name: t.name,
    completed: Boolean(t.completed),
    status: t.status || (t.completed ? 'complete' : 'incomplete'),
    completedDate: t.completedDate || null,
    completedTime: t.completedTime || null,
    difficulty: t.difficulty,
    important: Boolean(t.important),
    norcetRelevance: t.norcetRelevance || null,
    tags: Array.isArray(t.tags) ? t.tags : [],
    srsLevel: t.srsLevel || 0,
    srsDueDate: t.srsDueDate || null,
    lastReviewedDate: t.lastReviewedDate || null,
    revisions: t.revisions || undefined,
    mcqs: Array.isArray(t.mcqs) ? t.mcqs : [],
    module: t.module || undefined,
    subModule: t.subModule || undefined,
    category: t.category || undefined,
    rank: t.rank || undefined,
  };
  if (opts.includeTimeLogs) {
    out.timeSpentMinutes = Number(t.timeSpent) || 0;
    out.timeEntries = Array.isArray(t.timeEntries) ? t.timeEntries : [];
  }
  if (opts.includeNotes) {
    out.notes = typeof t.notes === 'string' ? t.notes : '';
    out.notesArr = Array.isArray(t.notesArr) ? t.notesArr : [];
  }
  return out;
}

/**
 * Build a deterministic, redacted context digest.
 *
 * input: {
 *   tier: 'smart' | 'compact' | 'full',
 *   now?: Date,
 *   appVersion?: string,
 *   userName?: string,
 *   subjects: Subject[],
 *   dailyLogs?: DailyLog[],
 *   dbSessions?: DbStudySession[],
 *   exams?: ExamConfig[],
 *   settings?: { studyGoals?, trackingMode?, studentMode?, pomodoroSettings? },
 *   metrics: {
 *     streak: number,
 *     totalMinutes: number,
 *     todayMinutes: number,
 *     todayTopicsDone: number,
 *     xp?: number,
 *     level?: { level: number, title: string },
 *     dayMinutes30?: Array<{ date: string, minutes: number, topicsCompleted: number, mood?: string }>,
 *     mcq?: { total: number, correct: number },
 *     unitProgress?: (done: number, total: number) => { percentage: number, status: string },
 *     subjectRevisionStats?: Array<{ subjectName: string, completedTopics: number, rounds: Array<{ key: string, done: number, left: number, pct: number }> }>,
 *   },
 *   options: {
 *     includeName?: boolean,
 *     includeNotes?: boolean,
 *     includeMood?: boolean,
 *     includeTimeLogs?: boolean,
 *     includeDeadlines?: boolean,
 *   },
 *   extraSecrets?: string[],
 * }
 */
export function buildPortalContext(input) {
  const tier = input?.tier === 'compact' || input?.tier === 'full' ? input.tier : 'smart';
  const now = input?.now instanceof Date ? input.now : new Date();
  const appVersion = String(input?.appVersion || 'dev');
  const subjects = Array.isArray(input?.subjects) ? input.subjects : [];
  const dailyLogs = Array.isArray(input?.dailyLogs) ? input.dailyLogs : [];
  const dbSessions = Array.isArray(input?.dbSessions) ? input.dbSessions : [];
  const exams = Array.isArray(input?.exams) ? input.exams : [];
  const settings = input?.settings || {};
  const metrics = input?.metrics || {};
  const extraSecrets = Array.isArray(input?.extraSecrets) ? input.extraSecrets : [];
  const opts = {
    includeName: input?.options?.includeName !== false,
    includeNotes: Boolean(input?.options?.includeNotes),
    includeMood: input?.options?.includeMood !== false,
    includeTimeLogs: input?.options?.includeTimeLogs !== false,
    includeDeadlines: input?.options?.includeDeadlines !== false,
  };

  const todayStr = formatLocalDate(now);
  const generatedAt = formatLocalTimestamp(now);
  const fileName = buildContextFileName(tier, now);
  const unitProgressFn = typeof metrics.unitProgress === 'function'
    ? metrics.unitProgress
    : (done, total) => ({ percentage: safePct(done, total), status: total === 0 ? 'empty' : done === total ? 'complete' : done > 0 ? 'partial' : 'incomplete' });

  // Core syllabus counts
  let totalTopics = 0;
  let doneTopics = 0;
  let easyTotal = 0, easyDone = 0, medTotal = 0, medDone = 0, hardTotal = 0, hardDone = 0;
  let importantTotal = 0, importantDone = 0;
  let norcetHigh = 0, norcetHighDone = 0;
  let srsDue = 0;
  const srsDueTopics = [];
  const recentCompleted = [];

  const subjectSummaries = subjects.map((s, si) => {
    let sTotal = 0, sDone = 0, sMins = 0;
    const sLabel = s.shortName || s.name || `Subject ${si + 1}`;
    const units = (s.units || []).map((u, ui) => {
      let uTotal = 0, uDone = 0;
      for (const t of (u.subTopics || [])) {
        uTotal++; sTotal++; totalTopics++;
        if (t.completed) {
          uDone++; sDone++; doneTopics++;
          if (t.srsDueDate && t.srsDueDate <= todayStr) {
            srsDue++;
            srsDueTopics.push({ subject: sLabel, name: t.name || 'Topic', dueDate: t.srsDueDate });
          }
          if (t.completedDate) {
            recentCompleted.push({ subject: sLabel, name: t.name || 'Topic', date: t.completedDate });
          }
        }
        if (t.difficulty === 'Easy') { easyTotal++; if (t.completed) easyDone++; }
        else if (t.difficulty === 'Medium') { medTotal++; if (t.completed) medDone++; }
        else if (t.difficulty === 'Hard') { hardTotal++; if (t.completed) hardDone++; }
        if (t.important) { importantTotal++; if (t.completed) importantDone++; }
        if (t.norcetRelevance === 'High') { norcetHigh++; if (t.completed) norcetHighDone++; }
        sMins += Number(t.timeSpent) || 0;
      }
      const up = unitProgressFn(uDone, uTotal);
      return { name: u.name || `Unit ${ui + 1}`, done: uDone, total: uTotal, pct: up.percentage, status: up.status };
    });
    const up = unitProgressFn(sDone, sTotal);
    return {
      name: s.name || s.shortName || `Subject ${si + 1}`,
      shortName: s.shortName || s.name || `S${si + 1}`,
      done: sDone,
      total: sTotal,
      pct: up.percentage,
      mins: sMins,
      units,
    };
  });

  const overallPct = safePct(doneTopics, totalTopics);
  const streak = Math.max(0, Number(metrics.streak) || 0);
  const totalMinutes = Math.max(0, Math.round(Number(metrics.totalMinutes) || 0));
  const todayMinutes = Math.max(0, Math.round(Number(metrics.todayMinutes) || 0));
  const todayTopicsDone = Math.max(0, Math.round(Number(metrics.todayTopicsDone) || 0));
  const mcqTotal = Math.max(0, Math.round(Number(metrics.mcq?.total) || 0));
  const mcqCorrect = Math.max(0, Math.min(mcqTotal, Math.round(Number(metrics.mcq?.correct) || 0)));
  const mcqPct = mcqTotal > 0 ? Math.round((mcqCorrect / mcqTotal) * 1000) / 10 : null;

  const revSummary = summarizeRevisions(subjects);
  const pendingPriorities = collectPendingPriorities(subjects);
  const weakPriorities = pendingPriorities.filter(p => p.weak);

  const upcomingExams = opts.includeDeadlines
    ? exams
      .map(e => ({ label: String(e?.label || 'Exam'), date: String(e?.date || ''), daysLeft: daysBetweenLocal(e?.date, now) }))
      .filter(e => e.daysLeft !== null && e.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft || a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
    : [];

  srsDueTopics.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
  recentCompleted.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

  const day30 = Array.isArray(metrics.dayMinutes30) ? metrics.dayMinutes30 : [];
  const last7 = day30.slice(-7);
  const last7Mins = last7.reduce((a, d) => a + (Number(d.minutes) || 0), 0);
  const last7Topics = last7.reduce((a, d) => a + (Number(d.topicsCompleted) || 0), 0);
  const last7ActiveDays = last7.filter(d => (d.minutes || 0) > 0 || (d.topicsCompleted || 0) > 0).length;
  const last14 = day30.slice(-14);
  const last14Mins = last14.reduce((a, d) => a + (Number(d.minutes) || 0), 0);
  const last14Topics = last14.reduce((a, d) => a + (Number(d.topicsCompleted) || 0), 0);
  const last14ActiveDays = last14.filter(d => (d.minutes || 0) > 0 || (d.topicsCompleted || 0) > 0).length;
  const last30Mins = day30.reduce((a, d) => a + (Number(d.minutes) || 0), 0);
  const last30Topics = day30.reduce((a, d) => a + (Number(d.topicsCompleted) || 0), 0);
  const last30ActiveDays = day30.filter(d => (d.minutes || 0) > 0 || (d.topicsCompleted || 0) > 0).length;
  let bestDay = null;
  for (const d of day30) {
    const m = Number(d?.minutes) || 0;
    const tc = Number(d?.topicsCompleted) || 0;
    if ((m > 0 || tc > 0) && (!bestDay || m > bestDay.minutes || (m === bestDay.minutes && tc > bestDay.topicsCompleted))) {
      bestDay = { date: d.date, minutes: m, topicsCompleted: tc };
    }
  }

  const todayMood = opts.includeMood
    ? (dailyLogs.find(l => l?.date === todayStr)?.mood || day30.find(d => d?.date === todayStr)?.mood || null)
    : null;
  const recentMoods = opts.includeMood
    ? dailyLogs
      .filter(l => l?.mood && l?.date && l.date <= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14)
    : [];

  const includedSections = ['Overall progress', 'Per-subject completion'];
  if (tier !== 'compact') includedSections.push('Per-unit completion');
  includedSections.push('Pending & weak topics', 'Revision R1–R4', 'Streak');
  if (settings?.studyGoals) includedSections.push("Today's goals");
  if (opts.includeTimeLogs) includedSections.push(tier === 'compact' ? '7-day study time' : '7d & 30d study time');
  if (opts.includeDeadlines && upcomingExams.length > 0) includedSections.push('Deadlines');
  if (opts.includeMood && (todayMood || recentMoods.length > 0)) includedSections.push('Mood');
  if (opts.includeNotes) includedSections.push('Notes');
  if (opts.includeName && input?.userName) includedSections.push('Name');

  // ── Full JSON tier ──
  if (tier === 'full') {
    const rawDoc = {
      _format: 'rj-tracker-ai-context',
      _tier: 'full',
      _generatedAt: generatedAt,
      _localDate: todayStr,
      _appVersion: appVersion,
      _attachmentsExcluded: true,
      summary: {
        overallProgressPct: overallPct,
        completedTopics: doneTopics,
        totalTopics,
        remainingTopics: totalTopics - doneTopics,
        streakDays: streak,
        todayTopicsDone,
        ...(opts.includeTimeLogs ? { totalStudyMinutes: totalMinutes, todayStudyMinutes: todayMinutes, last7Minutes: last7Mins, last30Minutes: last30Mins } : {}),
        ...(metrics.level ? { level: metrics.level.level, levelTitle: metrics.level.title } : {}),
        ...(Number.isFinite(metrics.xp) ? { xp: metrics.xp } : {}),
        mcq: { total: mcqTotal, correct: mcqCorrect, accuracyPct: mcqPct },
        srsDueCount: srsDue,
        difficulty: {
          easy: { done: easyDone, total: easyTotal },
          medium: { done: medDone, total: medTotal },
          hard: { done: hardDone, total: hardTotal },
        },
        important: { done: importantDone, total: importantTotal },
        norcetHigh: { done: norcetHighDone, total: norcetHigh },
        revisions: revSummary,
      },
      student: opts.includeName && input?.userName ? { name: String(input.userName).trim() } : {},
      goals: settings?.studyGoals || null,
      settings: {
        trackingMode: settings?.trackingMode || 'topics',
        studentMode: settings?.studentMode || 'nursing',
        pomodoroSettings: settings?.pomodoroSettings || null,
      },
      deadlines: opts.includeDeadlines ? upcomingExams : [],
      mood: opts.includeMood ? { today: todayMood, recent14d: recentMoods.map(l => ({ date: l.date, mood: l.mood })) } : null,
      subjects: subjects.map(s => ({
        id: s.id,
        name: s.name,
        shortName: s.shortName,
        ...(opts.includeDeadlines ? { examDate: s.examDate || null } : {}),
        units: (s.units || []).map(u => ({
          id: u.id,
          name: u.name,
          ...(opts.includeTimeLogs ? { timeSpentMinutes: Number(u.timeSpent) || 0, timeEntries: Array.isArray(u.timeEntries) ? u.timeEntries : [] } : {}),
          subTopics: (u.subTopics || []).map(t => sanitizeTopicForJson(t, opts)),
        })),
      })),
      dailyLogs: (opts.includeTimeLogs || opts.includeMood)
        ? dailyLogs.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).map(l => ({
          date: l.date,
          ...(opts.includeTimeLogs ? { hoursStudied: l.hoursStudied, topicsCompleted: l.topicsCompleted, subjectFocus: l.subjectFocus || '' } : {}),
          ...(opts.includeMood && l.mood ? { mood: l.mood } : {}),
          ...(opts.includeNotes && l.notes ? { notes: l.notes } : {}),
        }))
        : [],
      studySessions: opts.includeTimeLogs
        ? dbSessions.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.startTime || '').localeCompare(String(b.startTime || ''))).map(ss => ({
          date: ss.date,
          minutes: ss.minutes,
          type: ss.type,
          subjectName: ss.subjectName,
          startTime: ss.startTime || null,
          endTime: ss.endTime || null,
          ...(opts.includeNotes && ss.note ? { note: ss.note } : {}),
        }))
        : [],
    };

    const redacted = redactValue(rawDoc, { extraSecrets });
    const content = JSON.stringify(redacted.value, null, 2);
    return {
      tier,
      fileName,
      mimeType: 'application/json',
      content,
      bytes: utf8Bytes(content),
      chars: content.length,
      estimatedTokens: estimateTokens(content),
      generatedAt,
      localDate: todayStr,
      appVersion,
      includedSections,
      redactedCount: redacted.redactedCount,
      strippedCategories: redacted.strippedCategories,
      truncated: false,
    };
  }

  // ── Markdown tiers: Smart Digest (<= 60 KB) & Compact (<= 15 KB) ──
  const maxBytes = tier === 'compact' ? COMPACT_MAX_BYTES : SMART_MAX_BYTES;
  const maxUnitsPerSubject = tier === 'compact' ? 0 : 12;
  const maxPriorityItems = tier === 'compact' ? 10 : 45;
  const maxNotes = tier === 'compact' ? 0 : 12;

  const buildMarkdown = (unitCap, prioCap, noteCap, showAllDays) => {
    const out = [];
    out.push(`# RJ Tracker Pro — ${tier === 'compact' ? 'Compact Study Digest' : 'Smart Study Digest'}`);
    out.push(`- Generated: ${generatedAt}`);
    out.push(`- App version: ${appVersion}`);
    if (opts.includeName && input?.userName && String(input.userName).trim()) {
      out.push(`- Student: ${String(input.userName).trim()}`);
    }
    if (metrics.level) {
      out.push(`- Level: ${metrics.level.level} (${metrics.level.title})${Number.isFinite(metrics.xp) ? ` · XP: ${metrics.xp}` : ''}`);
    }

    out.push('');
    out.push('## Overall Progress');
    out.push(`- Completion: **${overallPct}%** (${doneTopics}/${totalTopics} topics, ${totalTopics - doneTopics} remaining)`);
    out.push(`- Streak: **${streak} day${streak === 1 ? '' : 's'}**`);
    out.push(`- Today: ${todayTopicsDone} topic${todayTopicsDone === 1 ? '' : 's'} done${opts.includeTimeLogs ? ` · ${fmtMins(todayMinutes)} studied` : ''}`);
    if (opts.includeTimeLogs) {
      out.push(`- All-time study: ${fmtMins(totalMinutes)}`);
    }
    if (settings?.studyGoals) {
      const g = settings.studyGoals;
      out.push(`- Goals: Daily ${g.dailyTopics} topics / ${g.dailyHours}h · Weekly ${g.weeklyTopics} topics / ${g.weeklyHours}h · Monthly ${g.monthlyTopics} topics / ${g.monthlyHours}h`);
    }
    out.push(`- Difficulty: Easy ${easyDone}/${easyTotal} · Medium ${medDone}/${medTotal} · Hard ${hardDone}/${hardTotal}`);
    if (importantTotal > 0) out.push(`- Important topics: ${importantDone}/${importantTotal} (${safePct(importantDone, importantTotal)}%)`);
    if (norcetHigh > 0) out.push(`- NORCET High-relevance: ${norcetHighDone}/${norcetHigh} (${safePct(norcetHighDone, norcetHigh)}%)`);
    if (srsDue > 0) out.push(`- SRS due today: ${srsDue}`);
    out.push(mcqTotal > 0 ? `- MCQ log: ${mcqCorrect}/${mcqTotal} (${mcqPct}% accuracy)` : '- MCQ log: none yet');

    if (opts.includeDeadlines) {
      out.push('');
      out.push('## Deadlines');
      if (upcomingExams.length === 0) {
        out.push('- No upcoming exams set.');
      } else {
        const cap = tier === 'compact' ? 5 : 15;
        upcomingExams.slice(0, cap).forEach(e => {
          out.push(`- ${e.label}: ${e.date} (${e.daysLeft === 0 ? 'today' : `${e.daysLeft}d left`})`);
        });
        if (upcomingExams.length > cap) out.push(`…+${upcomingExams.length - cap} more deadlines`);
      }
    }

    if (opts.includeTimeLogs) {
      out.push('');
      out.push(tier === 'compact' ? '## Study Time (Last 7 Days)' : '## Study Time (Last 7 & 30 Days)');
      out.push(`- Last 7d: ${fmtMins(last7Mins)} (${Math.round(last7Mins / 7)}m/day avg) · ${last7Topics} topics · ${last7ActiveDays}/7 active days`);
      if (tier !== 'compact' && day30.length > 0) {
        out.push(`- Last 14d pace: ${fmtMins(last14Mins)} (${Math.round(last14Mins / Math.min(14, day30.length))}m/day) · ${(last14Topics / Math.min(14, day30.length)).toFixed(1)} topics/day · ${last14ActiveDays}/14 active days`);
        out.push(`- Last 30d: ${fmtMins(last30Mins)} (${Math.round(last30Mins / Math.max(1, day30.length))}m/day avg) · ${last30Topics} topics · ${last30ActiveDays}/${day30.length} active days`);
      }
      if (tier !== 'compact' && bestDay) {
        out.push(`- Best recent day: ${bestDay.date} (${fmtMins(bestDay.minutes)}, ${bestDay.topicsCompleted} topics)`);
      }
      if (showAllDays && last7.length > 0) {
        out.push('');
        out.push('| Date | Time | Topics |');
        out.push('| --- | ---: | ---: |');
        for (const d of last7) {
          out.push(`| ${d.date} | ${fmtMins(d.minutes)} | ${d.topicsCompleted || 0} |`);
        }
      }
    }

    if (opts.includeMood && (todayMood || recentMoods.length > 0)) {
      out.push('');
      out.push('## Mood');
      if (todayMood) out.push(`- Today: ${todayMood}`);
      if (recentMoods.length > 0) {
        const counts = new Map();
        for (const m of recentMoods) counts.set(m.mood, (counts.get(m.mood) || 0) + 1);
        const summary = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} (${v})`).join(', ');
        out.push(`- Recent (${recentMoods.length} logged days): ${summary}`);
      }
    }

    out.push('');
    out.push('## Revision Status (R1–R4)');
    if (revSummary.completedTopics === 0) {
      out.push('- No completed topics eligible for revision yet.');
    } else {
      const c = revSummary.completedTopics;
      out.push(`- Totals (${c} completed topics): R1 ${revSummary.totals.R1}/${c} (${safePct(revSummary.totals.R1, c)}%) · R2 ${revSummary.totals.R2}/${c} (${safePct(revSummary.totals.R2, c)}%) · R3 ${revSummary.totals.R3}/${c} (${safePct(revSummary.totals.R3, c)}%) · R4 ${revSummary.totals.R4}/${c} (${safePct(revSummary.totals.R4, c)}%)`);
      if (tier !== 'compact') {
        const revCap = 20;
        const activeSubs = revSummary.perSubject.filter(s => s.completed > 0);
        activeSubs.slice(0, revCap).forEach(s => {
          out.push(`- ${s.name}: R1 ${s.R1}/${s.completed}, R2 ${s.R2}/${s.completed}, R3 ${s.R3}/${s.completed}, R4 ${s.R4}/${s.completed}`);
        });
        if (activeSubs.length > revCap) out.push(`…+${activeSubs.length - revCap} more subjects`);
      }
      if (tier !== 'compact' && srsDueTopics.length > 0) {
        out.push(`- SRS review queue (due/overdue): ${srsDueTopics.slice(0, 8).map(t => `[${t.subject}] ${t.name} (${t.dueDate})`).join('; ')}${srsDueTopics.length > 8 ? ` …+${srsDueTopics.length - 8} more` : ''}`);
      }
      if (tier !== 'compact' && recentCompleted.length > 0) {
        out.push(`- Recently completed: ${recentCompleted.slice(0, 5).map(t => `[${t.subject}] ${t.name} (${t.date})`).join('; ')}`);
      }
    }

    out.push('');
    out.push('## Subjects' + (unitCap > 0 ? ' & Units' : ''));
    if (subjectSummaries.length === 0) {
      out.push('- No subjects added yet.');
    } else {
      const sSorted = tier === 'compact'
        ? [...subjectSummaries].sort((a, b) => a.pct - b.pct || a.shortName.localeCompare(b.shortName))
        : subjectSummaries;
      const subCap = tier === 'compact' ? 15 : 40;
      sSorted.slice(0, subCap).forEach(s => {
        const timeTag = opts.includeTimeLogs ? ` · ${fmtMins(s.mins)}` : '';
        out.push(`- **${s.shortName}** (${s.name}): ${s.pct}% (${s.done}/${s.total})${timeTag}`);
        if (unitCap > 0 && s.units.length > 0) {
          s.units.slice(0, unitCap).forEach(u => {
            out.push(`  - ${u.name}: ${u.pct}% (${u.done}/${u.total})`);
          });
          if (s.units.length > unitCap) out.push(`  - …+${s.units.length - unitCap} more units`);
        }
      });
      if (sSorted.length > subCap) out.push(`…+${sSorted.length - subCap} more subjects`);
    }

    out.push('');
    out.push('## Pending & Weak Priority Topics');
    const pool = weakPriorities.length > 0 ? weakPriorities : pendingPriorities;
    if (pool.length === 0) {
      out.push('- All topics completed.');
    } else {
      pool.slice(0, prioCap).forEach(p => {
        const tags = [p.difficulty, p.important ? 'Important' : '', p.norcet === 'High' ? 'NORCET-High' : ''].filter(Boolean).join(', ');
        out.push(`- [${p.subject} › ${p.unit}] ${p.name}${tags ? ` (${tags})` : ''}`);
      });
      if (pool.length > prioCap) out.push(`…+${pool.length - prioCap} more`);
    }

    if (opts.includeNotes && noteCap > 0) {
      const notes = [];
      let totalNotes = 0;
      for (const s of subjects) {
        const sLabel = s.shortName || s.name || 'Subject';
        for (const u of (s.units || [])) {
          for (const t of (u.subTopics || [])) {
            const txt = typeof t.notes === 'string' ? t.notes.replace(/\s+/g, ' ').trim() : '';
            if (txt.length > 0) {
              totalNotes++;
              if (notes.length < noteCap) {
                notes.push(`- [${sLabel} / ${t.name}]: ${txt.slice(0, 180)}${txt.length > 180 ? '…' : ''}`);
              }
            }
          }
        }
      }
      if (notes.length > 0) {
        out.push('');
        out.push('## Notes (User-Included)');
        out.push(...notes);
        if (totalNotes > notes.length) out.push(`…+${totalNotes - notes.length} more notes`);
      }
    }

    return out.join('\n');
  };

  // Progressive tightening so Smart Digest & Compact naturally omit tail items with exact `…+N more` markers.
  let rawMd = buildMarkdown(maxUnitsPerSubject, maxPriorityItems, maxNotes, tier !== 'compact');
  let truncated = false;
  if (utf8Bytes(rawMd) > maxBytes) {
    truncated = true;
    rawMd = buildMarkdown(tier === 'compact' ? 0 : 4, tier === 'compact' ? 6 : 20, tier === 'compact' ? 0 : 4, tier !== 'compact');
  }
  if (utf8Bytes(rawMd) > maxBytes) {
    rawMd = buildMarkdown(0, tier === 'compact' ? 4 : 10, 0, false);
  }

  // Always scrub secrets, emails, tokens, and base64 payloads from markdown text!
  const scrubbed = scrubText(rawMd, extraSecrets);
  const capped = truncateToBytes(scrubbed.text, maxBytes);

  return {
    tier,
    fileName,
    mimeType: 'text/markdown',
    content: capped.text,
    bytes: utf8Bytes(capped.text),
    chars: capped.text.length,
    estimatedTokens: estimateTokens(capped.text),
    generatedAt,
    localDate: todayStr,
    appVersion,
    includedSections,
    redactedCount: scrubbed.redactedCount,
    strippedCategories: scrubbed.strippedCategories,
    truncated: truncated || capped.truncated,
  };
}
