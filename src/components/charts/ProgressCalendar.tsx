import { useMemo, useState, useEffect, useRef, Fragment } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRehydrated } from '../../hooks/useRehydrated';
import { ChevronLeft, ChevronRight, Trophy, Timer, CheckCheck, CalendarCheck, X, CalendarRange, CalendarDays, Settings2, Eye, EyeOff, Link2, Unlink2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import GlowCard from '../shared/GlowCard';
import AnimatedStreakNumber from '../shared/AnimatedStreakNumber';
import ExamPosterCard, { computeExamPosterData } from '../shared/ExamPosterCard';
import CalendarAnalysis from './CalendarAnalysis';
import DayByDayTimeline from '../dashboard/DayByDayTimeline';
import DayDetailPanel from './DayDetailPanel';
import type { CalendarTopicInfo } from './DayDetailPanel';
import type { Subject, SubTopic, DailyLog, DbStudySession, ExamConfig, RevisionKey } from '../../types';
import { diffCalendarDays, formatCalendarRoundedHours, formatDate, formatStudyTime, getEffectiveDayMinutes, getLocalDateStr, readableInk } from '../../lib/utils';
import { useStreak } from '../../hooks/useStreak';
import { useExcludedSubjects } from '../../hooks/useExcludedSubjects';
import type { TodoItem } from '../../hooks/useTodos';
import { revisionCompletions, forEachRevisionEntry, revisionRoundMinutesOn } from '../../lib/topicActivity';

interface Props {
  subjects: Subject[];
  dailyLogs?: DailyLog[];
  onUpdateMood?: (date: string, mood: DailyLog['mood'] | undefined, notes: string) => void;
  onOpenTopicDetail?: (topic: SubTopic, subjectId: string, unitId: string) => void;
  externalRange?: { from: string; to: string } | null;
  onUpdateLogs?: (logs: DailyLog[]) => void;
  onNavigateToCalendar?: (date: string) => void;
  externalSubjectFilter?: string;
  todos?: TodoItem[];
  addTodo?: (todo: Omit<TodoItem, 'id' | 'createdAt' | 'completed'>) => void;
  toggleTodo?: (id: string) => void;
  deleteTodo?: (id: string) => void;
  updateTodo?: (id: string, changes: Partial<TodoItem>) => void;
  getTodosForDate?: (date: string) => TodoItem[];
  getPendingCountForDate?: (date: string) => number;
  onCreateSession?: (session: { date: string; minutes: number; description: string; type: 'Topic' | 'Unit' | 'Other'; subjectId?: string; subjectName?: string; startTime?: string; endTime?: string; note?: string }) => void;
  onUpdateSession?: (sessionId: string, changes: Record<string, any>) => void;
  onDeleteSession?: (sessionId: string) => void;
  onUpdateSubjects?: (subjects: Subject[]) => void;
  dbSessions?: DbStudySession[];
  exams?: ExamConfig[];
  onNavigate?: (tab: string, filter?: Record<string, string>) => void;
  focusTarget?: { nonce: number; date: string; scrollTo: 'calendar' | 'day-detail' } | null;
}

export default function ProgressCalendar({ subjects, dailyLogs, onUpdateMood, onOpenTopicDetail, externalRange, onUpdateLogs, onNavigateToCalendar, externalSubjectFilter, todos, addTodo, toggleTodo, deleteTodo, updateTodo, getTodosForDate: getTodosForDateProp, getPendingCountForDate: getPendingCountForDateProp, onCreateSession, onUpdateSession, onDeleteSession, onUpdateSubjects, dbSessions, exams, onNavigate, focusTarget }: Props) {
  const [monthOffset, setMonthOffset] = useState(0);
  const [calendarSync, setCalendarSync] = useState(() => {
    try { return localStorage.getItem('nursetrack-calendar-sync') === 'true'; } catch { return false; }
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(() => getLocalDateStr());
  const { excludedSubjects, toggleExclude, setAll: setExcludedSubjects } = useExcludedSubjects();
  const [showSubjectSettings, setShowSubjectSettings] = useState(false);

  const externalFilteredIds = useMemo(() => {
    if (!calendarSync || !externalSubjectFilter || externalSubjectFilter === 'all') return null;
    return new Set(externalSubjectFilter.split(','));
  }, [calendarSync, externalSubjectFilter]);

  const filteredSubjects = useMemo(() => {
    let result = subjects.filter(s => !excludedSubjects.has(s.id));
    if (externalFilteredIds) result = result.filter(s => externalFilteredIds.has(s.id));
    return result;
  }, [subjects, excludedSubjects, externalFilteredIds]);

  const includedCount = filteredSubjects.length;
  const totalSubjectCount = subjects.length;
  const hasExclusions = excludedSubjects.size > 0 || (externalFilteredIds !== null && externalFilteredIds.size < subjects.length);

  const getTodosForDate = getTodosForDateProp || (() => [] as TodoItem[]);
  const getPendingCountForDate = getPendingCountForDateProp || (() => 0);

  // Range selection
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const hasRange = !!(rangeFrom && rangeTo && rangeFrom <= rangeTo);
  const [rangeApplied, setRangeApplied] = useState(false);
  const [userOverride, setUserOverride] = useState(false);

  useEffect(() => {
    if (!calendarSync) return;
    if (userOverride) return;
    if (externalRange) {
      setRangeFrom(externalRange.from); setRangeTo(externalRange.to); setRangeApplied(true);
      const targetDate = new Date(externalRange.from + 'T12:00:00');
      const nowD = new Date();
      setMonthOffset((targetDate.getFullYear() - nowD.getFullYear()) * 12 + (targetDate.getMonth() - nowD.getMonth()));
    } else if (rangeApplied && !userOverride) {
      setRangeFrom(''); setRangeTo(''); setRangeApplied(false);
    }
  }, [calendarSync, externalRange]);

  useEffect(() => {
    if (!focusTarget?.nonce) return;
    const targetDate = focusTarget.date || getLocalDateStr();
    const t = new Date(targetDate + 'T12:00:00');
    const n = new Date();
    dirRef.current = 0;
    setMonthOffset((t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()));
    setRangeMode(false);
    setSelectedDate(targetDate);
    const id = setTimeout(() => {
      const elId = focusTarget.scrollTo === 'day-detail' ? 'rj-day-detail-panel' : 'rj-progress-calendar';
      const el = document.getElementById(elId) || document.getElementById('rj-progress-calendar');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => clearTimeout(id);
  }, [focusTarget]);

  const rangeDays = useMemo(() => {
    if (!hasRange) return 0;
    return Math.max(1, diffCalendarDays(rangeFrom, rangeTo) + 1);
  }, [rangeFrom, rangeTo, hasRange]);

  const now = new Date();
  const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const monthName = viewDate.toLocaleString('en-GB', { month: 'long', year: 'numeric' });

  const logMap = useMemo(() => {
    const m: Record<string, DailyLog> = {};
    dailyLogs?.forEach(l => { m[l.date] = l; });
    return m;
  }, [dailyLogs]);

  const dateMap = useMemo(() => {
    const map: Record<string, { done: number; subjects: Set<string>; topics: CalendarTopicInfo[] }> = {};
    const addEntry = (dateStr: string, s: Subject, u: Subject['units'][0], t: SubTopic, isCompletion: boolean, round?: RevisionKey, roundTime?: string) => {
      if (!map[dateStr]) map[dateStr] = { done: 0, subjects: new Set(), topics: [] };
      if (isCompletion) map[dateStr].done++;
      map[dateStr].subjects.add(s.shortName);
      const entryMins = round ? revisionRoundMinutesOn(t, round, dateStr) : (t.timeEntries?.filter(e => e.date === dateStr).reduce((a, e) => a + e.minutes, 0) || 0);
      const displayTime = entryMins > 0 ? entryMins : (isCompletion && !round ? (t.timeSpent || 0) : 0);
      map[dateStr].topics.push({
        subjectName: s.shortName, subjectColor: s.color, unitName: u.name, topicName: round ? `${t.name} · ${round}` : t.name,
        difficulty: t.difficulty, time: isCompletion ? (round ? roundTime : t.completedTime) : undefined, timeSpent: displayTime,
        topicId: t.id, subjectId: s.id, unitId: u.id, done: isCompletion, revision: round,
      });
    };
    filteredSubjects.forEach(s => {
      s.units.forEach(u => {
        u.subTopics.forEach(t => {
          const addedDates = new Set<string>();
          if (t.completed && t.completedDate) { addEntry(t.completedDate, s, u, t, true); addedDates.add(t.completedDate); }
          if (t.timeEntries) {
            t.timeEntries.forEach(entry => {
              if (entry.minutes > 0 && !addedDates.has(entry.date)) { addEntry(entry.date, s, u, t, false); addedDates.add(entry.date); }
            });
          }
          // Revision rounds count like topics: completions and study minutes appear on their dates
          const revDates = new Set<string>();
          revisionCompletions(t).forEach(c => { addEntry(c.date, s, u, t, true, c.round, c.time); revDates.add(`${c.round}|${c.date}`); });
          forEachRevisionEntry(t, (e, round) => {
            if (!revDates.has(`${round}|${e.date}`)) { addEntry(e.date, s, u, t, false, round); revDates.add(`${round}|${e.date}`); }
          });
        });
        if (u.timeEntries) {
          // one row per unit per day (all that day's entries), tap → the unit's time window
          const perDay = new Map<string, { mins: number; time?: string }>();
          u.timeEntries.forEach(entry => {
            if (!(entry.minutes > 0) || !entry.date) return;
            const cur = perDay.get(entry.date) || { mins: 0 };
            cur.mins += entry.minutes;
            if (entry.time && (!cur.time || entry.time < cur.time)) cur.time = entry.time;
            perDay.set(entry.date, cur);
          });
          perDay.forEach((v, dateStr) => {
            if (!map[dateStr]) map[dateStr] = { done: 0, subjects: new Set(), topics: [] };
            map[dateStr].subjects.add(s.shortName);
            map[dateStr].topics.push({
              subjectName: s.shortName, subjectColor: s.color, unitName: u.name, topicName: `📁 ${u.name} (Unit)`,
              difficulty: 'Medium', timeSpent: v.mins, time: v.time, subjectId: s.id, unitId: u.id, topicId: `unit-${u.id}`, isUnit: true,
            });
          });
        }
      });
    });
    return map;
  }, [filteredSubjects]);

  const [completeWeek, setCompleteWeek] = useState(() => {
    try { return localStorage.getItem('nursetrack-complete-week') !== 'false'; } catch { return true; }
  });

  // Cloud data merged onto this device while the app is open: pick up the calendar preferences in place.
  useRehydrated(['nursetrack-calendar-sync', 'nursetrack-complete-week'], () => {
    try {
      setCalendarSync(localStorage.getItem('nursetrack-calendar-sync') === 'true');
      setCompleteWeek(localStorage.getItem('nursetrack-complete-week') !== 'false');
    } catch { /* keep what is shown */ }
  });

  interface CalendarDay {
    day: number;
    month: number; // 0-indexed
    year: number;
    dateStr: string;
    isCurrentMonth: boolean;
  }

  const calendarDays = useMemo((): CalendarDay[] => {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startDay = new Date(year, month, 1).getDay();
    const mondayStartDay = (startDay + 6) % 7; // Mon=0, Sun=6

    const result: CalendarDay[] = [];

    if (completeWeek) {
      // Fill previous month days
      const prevMonth = month === 0 ? 11 : month - 1;
      const prevYear = month === 0 ? year - 1 : year;
      const daysInPrevMonth = new Date(prevYear, prevMonth + 1, 0).getDate();
      for (let i = mondayStartDay - 1; i >= 0; i--) {
        const d = daysInPrevMonth - i;
        result.push({ day: d, month: prevMonth, year: prevYear, dateStr: `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, isCurrentMonth: false });
      }
    } else {
      for (let i = 0; i < mondayStartDay; i++) {
        result.push({ day: 0, month, year, dateStr: '', isCurrentMonth: false });
      }
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      result.push({ day: i, month, year, dateStr: `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`, isCurrentMonth: true });
    }

    // Fill next month days to complete last week
    if (completeWeek) {
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;
      let nextDay = 1;
      while (result.length % 7 !== 0) {
        result.push({ day: nextDay, month: nextMonth, year: nextYear, dateStr: `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`, isCurrentMonth: false });
        nextDay++;
      }
    } else {
      while (result.length % 7 !== 0) {
        result.push({ day: 0, month, year, dateStr: '', isCurrentMonth: false });
      }
    }

    return result;
  }, [year, month, completeWeek]);

  const weeks = useMemo(() => {
    const w: CalendarDay[][] = [];
    for (let i = 0; i < calendarDays.length; i += 7) w.push(calendarDays.slice(i, i + 7));
    return w;
  }, [calendarDays]);

  // One pass: effective minutes for every visible day (cells, week rows and insights all reuse it)
  const dayMins = useMemo(() => {
    const m: Record<string, number> = {};
    calendarDays.forEach(cd => {
      if (cd.dateStr) m[cd.dateStr] = getEffectiveDayMinutes(filteredSubjects, dailyLogs || [], cd.dateStr, dbSessions);
    });
    return m;
  }, [calendarDays, filteredSubjects, dailyLogs, dbSessions]);

  const weekStats = useMemo(() => {
    return weeks.map(week => {
      let topics = 0, mins = 0;
      week.forEach(cd => {
        if (!cd.dateStr || !cd.isCurrentMonth) return;
        if (rangeApplied && hasRange && (cd.dateStr < rangeFrom || cd.dateStr > rangeTo)) return;
        topics += dateMap[cd.dateStr]?.done || 0;
        mins += dayMins[cd.dateStr] || 0;
      });
      return { topics, mins };
    });
  }, [weeks, dateMap, dayMins, rangeApplied, hasRange, rangeFrom, rangeTo]);

  const today = getLocalDateStr();
  const streakData = useStreak(subjects, dailyLogs || [], dbSessions);

  // Live clock for exam poster countdown
  const [nowMs, setNowMs] = useState(Date.now());

  // Build exam date map for highlighting
  const examDateMap = useMemo(() => {
    const map: Record<string, ExamConfig[]> = {};
    (exams || []).forEach(exam => {
      if (!exam.date) return;
      if (!map[exam.date]) map[exam.date] = [];
      map[exam.date].push(exam);
    });
    return map;
  }, [exams]);

  // Only tick (and re-render the calendar) while an exam poster is actually on screen
  const posterVisible = !!(selectedDate && examDateMap[selectedDate]);
  useEffect(() => {
    if (!posterVisible) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [posterVisible]);

  const monthStats = useMemo(() => {
    let totalDone = 0, totalMins = 0;
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const activeDatesSet = new Set<string>();
    Object.entries(dateMap).forEach(([date, data]) => {
      if (date.startsWith(monthPrefix)) {
        if (rangeApplied && hasRange && (date < rangeFrom || date > rangeTo)) return;
        totalDone += data.done;
        activeDatesSet.add(date);
      }
    });
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (rangeApplied && hasRange && (ds < rangeFrom || ds > rangeTo)) continue;
      const dayMins = getEffectiveDayMinutes(filteredSubjects, dailyLogs || [], ds, dbSessions);
      if (dayMins > 0) { totalMins += dayMins; activeDatesSet.add(ds); }
    }
    const last7Dates: string[] = [];
    for (let i = 0; i < 7; i++) { const d = new Date(Date.now() - i * 86400000); last7Dates.push(getLocalDateStr(d)); }
    const weeklyActive = last7Dates.filter(d => dateMap[d] || getEffectiveDayMinutes(filteredSubjects, dailyLogs || [], d, dbSessions) > 0).length;
    return { totalDone, activeDays: activeDatesSet.size, weeklyConsistency: Math.round((weeklyActive / 7) * 100), totalMins };
  }, [dateMap, year, month, rangeFrom, rangeTo, hasRange, rangeApplied, dailyLogs, filteredSubjects, dbSessions]);

  const rangeSummary = useMemo(() => {
    if (!rangeApplied || !hasRange) return null;
    let topicsDone = 0, totalMins = 0;
    const activeDatesSet = new Set<string>();
    Object.entries(dateMap).forEach(([date, data]) => {
      if (date >= rangeFrom && date <= rangeTo) { topicsDone += data.done; activeDatesSet.add(date); }
    });
    const fromD = new Date(rangeFrom + 'T12:00:00');
    const toD = new Date(rangeTo + 'T12:00:00');
    for (let d = new Date(fromD); d <= toD; d.setDate(d.getDate() + 1)) {
      const ds = getLocalDateStr(d);
      const dayMins = getEffectiveDayMinutes(filteredSubjects, dailyLogs || [], ds, dbSessions);
      if (dayMins > 0) { totalMins += dayMins; activeDatesSet.add(ds); }
    }
    return { topicsDone, totalMins, activeDays: activeDatesSet.size };
  }, [dateMap, dailyLogs, rangeFrom, rangeTo, hasRange, rangeApplied, filteredSubjects, dbSessions]);

  const getIntensity = (mins: number) => {
    if (mins <= 0) return 0;
    if (mins < 30) return 1;
    if (mins < 60) return 2;
    if (mins < 120) return 3;
    return 4;
  };

  const intensityColors = ['bg-muted/10', 'bg-primary/15', 'bg-primary/30', 'bg-primary/50', 'bg-primary/70'];
  const weekDays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  const handleDateClick = (cd: CalendarDay) => {
    if (!cd.dateStr) return;
    const dateStr = cd.dateStr;
    if (rangeMode) {
      if (!rangeFrom || (rangeFrom && rangeTo)) { setRangeFrom(dateStr); setRangeTo(''); }
      else { if (dateStr < rangeFrom) { setRangeTo(rangeFrom); setRangeFrom(dateStr); } else setRangeTo(dateStr); }
      setUserOverride(true);
      return;
    }
    // Navigate to adjacent month if tapped
    if (!cd.isCurrentMonth && completeWeek) {
      const targetDate = new Date(cd.year, cd.month, 1);
      const nowD = new Date();
      setMonthOffset((targetDate.getFullYear() - nowD.getFullYear()) * 12 + (targetDate.getMonth() - nowD.getMonth()));
      setSelectedDate(dateStr);
      return;
    }
    // Selecting a date always highlights & inspects it cleanly (closing is via the Day Detail close button)
    setSelectedDate(dateStr);
  };

  const dirRef = useRef(0);
  const goMonth = (delta: number) => { dirRef.current = delta; setMonthOffset(p => p + delta); navigator.vibrate?.(6); };
  const jumpToToday = () => { dirRef.current = monthOffset > 0 ? -1 : 1; setMonthOffset(0); };
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const st = touchRef.current; touchRef.current = null;
    if (!st) return;
    const dx = e.changedTouches[0].clientX - st.x, dy = e.changedTouches[0].clientY - st.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) goMonth(dx < 0 ? 1 : -1);
  };

  // Month insights
  const insights = useMemo(() => {
    let bestDate = '', bestMins = 0, activeDays = 0, elapsed = 0;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    calendarDays.forEach(cd => {
      if (!cd.dateStr || !cd.isCurrentMonth) return;
      const mins = dayMins[cd.dateStr] || 0;
      if (cd.dateStr <= today) elapsed++;
      if (mins > 0 || dateMap[cd.dateStr]) activeDays++;
      if (mins > bestMins) { bestMins = mins; bestDate = cd.dateStr; }
    });
    return { bestDate, bestMins, activeDays, daysInMonth, elapsed: Math.max(1, Math.min(elapsed, daysInMonth)) };
  }, [calendarDays, dayMins, dateMap, year, month, today]);

  const MOODS_MAP: Record<string, string> = { Sad: '😔', Tired: '😴', Okay: '😐', Happy: '😊', Motivated: '🔥', Neutral: '😐' };

  return (
    <div className="space-y-3">
      {/* Responsive container: stacked in portrait, 2-column split with large date boxes in landscape */}
      <div className="rj-cal-split">
      <div className="rj-cal-grid-pane min-w-0">
      {/* ════════════════════════════════════════
          CALENDAR CARD
         ════════════════════════════════════════ */}
      <GlowCard className="p-0 overflow-hidden" paper>
        {/* ── HEADER ── */}
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <span className="text-lg">📅</span>
              <div>
                <h3 className="text-sm font-bold text-foreground leading-tight">Progress Calendar</h3>
                <div className="flex items-center gap-2 mt-0.5">
                  {calendarSync && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/8 border border-primary/15 text-xs font-bold text-primary">
                      <Link2 className="w-3 h-3" /> Filter linked
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground font-medium">
                    {totalSubjectCount === 0
                      ? 'No subjects yet'
                      : includedCount === totalSubjectCount
                        ? `${totalSubjectCount} subject${totalSubjectCount === 1 ? '' : 's'}`
                        : `${includedCount}/${totalSubjectCount} subjects`}
                  </span>
                </div>
              </div>
            </div>
            <button onClick={() => setShowSubjectSettings(p => !p)} aria-label="Subject calendar settings" aria-expanded={showSubjectSettings}
              className={`relative w-11 h-11 flex items-center justify-center rounded-xl transition-all ${showSubjectSettings ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-muted/15'}`}>
              <Settings2 className="w-4 h-4" />
              {hasExclusions && (
                <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent text-accent-foreground text-[10px] font-black flex items-center justify-center border-2 border-background">
                  {includedCount}
                </span>
              )}
            </button>
          </div>

          {/* Month Nav */}
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => goMonth(-1)} aria-label="Previous month">
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <div className="flex items-center gap-2">
              <span className="font-display-digit text-[15px] font-bold text-foreground">{monthName}</span>
              {monthOffset !== 0 && (
                <Button variant="ghost" size="sm" onClick={jumpToToday} className="h-9 px-3 text-xs font-bold text-primary rounded-lg">
                  Today
                </Button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant={rangeMode ? 'default' : 'ghost'}
                size="icon"
                aria-label="Toggle date range selection"
                aria-pressed={rangeMode}
                className={`h-11 w-11 ${rangeApplied ? 'ring-1 ring-accent/40' : ''}`}
                onClick={() => { if (rangeMode) setRangeMode(false); else { setRangeMode(true); setSelectedDate(null); } }}>
                <CalendarRange className="w-4 h-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => goMonth(1)} aria-label="Next month">
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* ── STREAK ROW ── */}
        <div className="px-4 pb-3 flex items-center gap-2 overflow-x-auto scrollbar-hide">
          <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl whitespace-nowrap shrink-0 ${streakData.current >= 7 ? 'bg-chart-4/10 border border-chart-4/15' : 'bg-primary/8 border border-primary/12'}`}>
            <AnimatedStreakNumber value={streakData.current} size="sm" showFire={false} />
            <span className="text-xs font-bold text-primary">🔥</span>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-accent/10 border border-accent/20 whitespace-nowrap shrink-0">
            <span className="text-xs font-bold text-accent-ink">🏆 {streakData.best}d best</span>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-secondary/10 border border-secondary/20 whitespace-nowrap shrink-0 ml-auto">
            <span className="text-xs font-bold text-secondary">{monthStats.weeklyConsistency}% weekly</span>
          </div>
        </div>

        {/* ── SUBJECT SETTINGS ── */}
        <AnimatePresence>
          {showSubjectSettings && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <SubjectSettings
                subjects={subjects} excludedSubjects={excludedSubjects} toggleExclude={toggleExclude}
                setExcludedSubjects={setExcludedSubjects} calendarSync={calendarSync}
                setCalendarSync={(v) => { localStorage.setItem('nursetrack-calendar-sync', String(v)); setCalendarSync(v); }}
                externalRange={externalRange || null} externalSubjectFilter={externalSubjectFilter}
                setRangeFrom={setRangeFrom} setRangeTo={setRangeTo} setRangeApplied={setRangeApplied}
                setUserOverride={setUserOverride} setMonthOffset={setMonthOffset}
                includedCount={includedCount} totalSubjectCount={totalSubjectCount}
                completeWeek={completeWeek} setCompleteWeek={setCompleteWeek}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── RANGE MODE ── */}
        <AnimatePresence>
          {rangeMode && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <RangeModePanel
                rangeFrom={rangeFrom} rangeTo={rangeTo} hasRange={hasRange} rangeDays={rangeDays}
                setRangeFrom={setRangeFrom} setRangeTo={setRangeTo} setRangeApplied={setRangeApplied}
                setRangeMode={setRangeMode} setSelectedDate={setSelectedDate}
                setUserOverride={setUserOverride} setMonthOffset={setMonthOffset}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── RANGE SUMMARY PILL ── */}
        <AnimatePresence>
          {rangeApplied && hasRange && rangeSummary && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="mx-4 mb-3 flex items-center justify-center gap-3 px-3 py-2 rounded-xl bg-accent/10 border border-accent/20">
              <span className="text-xs font-bold text-accent-ink">✅ {rangeSummary.topicsDone}</span>
              <span className="w-px h-3 bg-accent/20" />
              <span className="text-xs font-bold text-primary font-mono">⏱ {formatStudyTime(rangeSummary.totalMins)}</span>
              <span className="w-px h-3 bg-accent/20" />
              <span className="text-xs font-bold text-secondary">🔥 {rangeSummary.activeDays}d</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── EMPTY STATE ── */}
        {filteredSubjects.length === 0 && (
          <div className="mx-4 mb-4 rounded-2xl border border-border/15 bg-card/20 p-6 text-center space-y-2">
            <EyeOff className="w-6 h-6 text-muted-foreground mx-auto" />
            <p className="text-sm font-bold text-foreground/75">No Subjects Visible</p>
            <button onClick={() => setExcludedSubjects(new Set())}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-full bg-primary/10 border border-primary/20 text-xs font-bold text-primary active:scale-95">
              <Eye className="w-3.5 h-3.5" /> Show All
            </button>
          </div>
        )}

        {/* ── WEEKDAY HEADERS ── */}
        <div className="grid grid-cols-7 gap-0.5 px-3 mb-1">
          {weekDays.map((d, i) => (
            <div key={i} className={`text-xs text-center font-black uppercase tracking-wider ${i >= 5 ? 'text-primary' : 'text-muted-foreground'}`}>{d}</div>
          ))}
        </div>

        {/* ── CALENDAR GRID ── */}
        <div className="px-3 pb-3 overflow-hidden touch-pan-y" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
         <motion.div key={monthOffset} className="space-y-1"
           initial={{ opacity: 0, x: dirRef.current * 36 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', damping: 30, stiffness: 380 }}>
          {weeks.map((week, wi) => (
            <Fragment key={wi}>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {week.map((cd, di) => {
                  if (!cd.dateStr) return <div key={`e-${wi}-${di}`} className="rj-cal-day" />;
                  const dateStr = cd.dateStr;
                  const isAdjacentMonth = !cd.isCurrentMonth;
                  const data = dateMap[dateStr];
                  const effectiveMins = dayMins[dateStr] || 0;
                  const intensity = isAdjacentMonth ? 0 : getIntensity(effectiveMins);
                  const adjIntensity = isAdjacentMonth ? getIntensity(effectiveMins) : 0;
                  const isToday = dateStr === today;
                  const isSelected = dateStr === selectedDate;
                  const dayMood = logMap[dateStr]?.mood;
                  const moodEmoji = dayMood ? MOODS_MAP[dayMood] : undefined;
                  const inDateRange = rangeApplied && hasRange && dateStr >= rangeFrom && dateStr <= rangeTo;
                  const inPendingRange = rangeMode && rangeFrom && rangeTo && dateStr >= rangeFrom && dateStr <= rangeTo;
                  const isRangeEdge = rangeMode && (dateStr === rangeFrom || dateStr === rangeTo);
                  const pendingTodos = getPendingCountForDate(dateStr);
                  const isExamDate = !!examDateMap[dateStr] && !isAdjacentMonth;
                  const examBg = isExamDate ? examDateMap[dateStr][0] : null;
                  const roundedDuration = effectiveMins > 0 ? formatCalendarRoundedHours(effectiveMins) : '';

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => handleDateClick(cd)}
                      aria-current={isSelected ? 'date' : undefined}
                      aria-pressed={isSelected}
                      data-selected={isSelected ? 'true' : undefined}
                      title={`${formatDate(dateStr)}${effectiveMins > 0 ? ` · ${formatStudyTime(effectiveMins)}` : ''}`}
                      className={`rj-cal-day relative rounded-xl sm:rounded-2xl flex flex-col items-center justify-between py-1.5 px-0.5 transition-all duration-200 cursor-pointer active:scale-95 overflow-hidden
                        ${isSelected && !isRangeEdge
                          ? 'bg-gradient-to-br from-primary via-primary to-primary/90 text-primary-foreground shadow-lg shadow-primary/25 ring-[3px] ring-primary/45 ring-offset-2 ring-offset-card scale-[1.03] z-20'
                          : isAdjacentMonth
                            ? (adjIntensity > 0 ? 'bg-primary/5 opacity-60' : 'bg-muted/5 opacity-55')
                            : (isExamDate ? '' : intensityColors[intensity])}
                        ${isToday && !isSelected && !isRangeEdge ? 'ring-2 ring-primary bg-primary/12 shadow-sm z-10' : ''}
                        ${inDateRange && !isSelected ? 'ring-1 ring-accent/25 bg-accent/8' : ''}
                        ${inPendingRange && !isRangeEdge ? 'bg-accent/15 ring-1 ring-accent/25' : ''}
                        ${isRangeEdge ? 'ring-2 ring-accent bg-accent/25 shadow-md z-20' : ''}
                        ${isExamDate && !isSelected ? 'ring-2 ring-destructive/35 shadow-sm' : ''}
                      `}
                    >
                      {/* Exam background image on date cell */}
                      {examBg?.backgroundImage && (
                        <>
                          <img src={examBg.backgroundImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none" />
                          <div className={`absolute inset-0 pointer-events-none ${isSelected ? 'bg-primary/70' : 'bg-background/40'}`} />
                        </>
                      )}
                      {examBg?.iconUrl && !examBg.backgroundImage && (
                        <>
                          <img src={examBg.iconUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none" />
                          <div className={`absolute inset-0 pointer-events-none ${isSelected ? 'bg-primary/70' : 'bg-background/50'}`} />
                        </>
                      )}

                      <div className="relative z-10 flex flex-col items-center">
                        <span className={`font-display-digit leading-none ${
                          isSelected
                            ? 'text-[17px] sm:text-[19px] font-black text-primary-foreground'
                            : isAdjacentMonth
                              ? 'text-xs sm:text-sm font-semibold text-foreground/25'
                              : isToday
                                ? 'text-[17px] sm:text-[19px] font-black text-primary'
                                : isExamDate
                                  ? 'text-[16px] sm:text-[18px] font-black text-foreground drop-shadow-sm'
                                  : intensity >= 3
                                    ? 'text-[16px] sm:text-[18px] font-black text-primary-foreground'
                                    : effectiveMins > 0
                                      ? 'text-[16px] sm:text-[18px] font-extrabold text-foreground'
                                      : 'text-[15px] sm:text-[17px] font-bold text-foreground/45'
                        }`}>{cd.day}</span>
                        {isToday && (
                          <span className={`text-[7px] font-black uppercase tracking-wider leading-none mt-0.5 px-1 py-[1px] rounded-sm ${
                            isSelected ? 'bg-primary-foreground/22 text-primary-foreground' : 'bg-primary/15 text-primary'
                          }`}>
                            Today
                          </span>
                        )}
                      </div>

                      {effectiveMins > 0 && (
                        <span className={`relative z-10 text-[10px] sm:text-[11px] font-extrabold font-mono leading-none mt-0.5 px-1.5 py-[2px] rounded-md ${
                          isSelected
                            ? 'bg-primary-foreground/20 text-primary-foreground'
                            : isAdjacentMonth
                              ? 'text-muted-foreground'
                              : intensity >= 3
                                ? 'bg-black/15 text-primary-foreground'
                                : 'text-secondary'
                        }`}>
                          {roundedDuration}
                        </span>
                      )}

                      <div className="relative z-10 flex items-center gap-[2px] flex-wrap justify-center max-w-[46px] mt-0.5">
                        {moodEmoji && effectiveMins > 0 && !isAdjacentMonth && (
                          <span className="text-[10px] leading-none">{moodEmoji}</span>
                        )}
                        {data && data.topics.length > 0 && (
                          <div className={`flex items-center gap-[2px] flex-wrap justify-center ${isAdjacentMonth ? 'opacity-40' : ''}`}>
                            {data.topics.slice(0, 5).map((t, i) => (
                              <div
                                key={i}
                                className={`w-[4px] h-[4px] rounded-full ${isSelected ? 'ring-1 ring-primary-foreground/60' : ''}`}
                                style={{ backgroundColor: isSelected ? '#ffffff' : t.subjectColor }}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {isSelected && (
                        <div className="relative z-10 w-4 h-[3px] rounded-full bg-primary-foreground/90 mt-0.5" />
                      )}

                      {/* Exam date highlight */}
                      {examDateMap[dateStr] && !isAdjacentMonth && (
                        <div className="absolute top-0.5 right-0.5 flex -space-x-1 z-10">
                          {examDateMap[dateStr].slice(0, 2).map(ex => (
                            <div key={ex.id} className="w-4 h-4 rounded-full border border-background shadow-sm overflow-hidden bg-primary/20 flex items-center justify-center">
                              {ex.iconUrl ? (
                                <img src={ex.iconUrl} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[10px] leading-none">{ex.emoji}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {pendingTodos > 0 && !isAdjacentMonth && (
                        <span className="absolute top-0.5 left-0.5 z-10 min-w-[14px] h-3.5 px-0.5 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center border border-background">
                          {pendingTodos}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Weekly summary */}
              {(weekStats[wi].topics > 0 || weekStats[wi].mins > 0) && (
                <div className="flex items-center gap-2 py-1 px-2 rounded-lg my-[1px]">
                  <span className={`text-xs font-mono font-black w-6 shrink-0 ${week.some(c => c.dateStr === today) ? 'text-primary' : 'text-muted-foreground'}`}>W{wi + 1}</span>
                  <div className="flex-1 h-1 rounded-full bg-muted/20 overflow-hidden">
                    <div className={`h-full rounded-full ${week.some(c => c.dateStr === today) ? 'bg-primary' : 'bg-primary/55'}`}
                      style={{ width: `${Math.min(100, (weekStats[wi].mins / Math.max(1, ...weekStats.map(w => w.mins))) * 100)}%` }} />
                  </div>
                  {weekStats[wi].topics > 0 && <span className="text-xs font-mono font-bold text-primary">{weekStats[wi].topics}t</span>}
                  {weekStats[wi].mins > 0 && <span className="text-xs font-mono font-bold text-secondary">{formatStudyTime(weekStats[wi].mins)}</span>}
                </div>
              )}
            </Fragment>
          ))}
         </motion.div>
        </div>

        {/* ── MONTH INSIGHTS ── */}
        <div className="px-3 pb-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <div className="rounded-xl border border-border/15 bg-card/35 px-2.5 py-2 min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.08em] text-muted-foreground flex items-center gap-1"><Timer className="w-3 h-3" />Study</p>
              <p className="text-sm font-black font-mono text-foreground leading-tight truncate mt-0.5">{formatStudyTime(monthStats.totalMins)}</p>
              <p className="text-xs font-semibold text-muted-foreground truncate">{insights.activeDays > 0 ? `~${formatStudyTime(Math.round(monthStats.totalMins / insights.activeDays))}/day` : 'this month'}</p>
            </div>
            <div className="rounded-xl border border-border/15 bg-card/35 px-2.5 py-2 min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.08em] text-muted-foreground flex items-center gap-1"><CheckCheck className="w-3 h-3" />Topics</p>
              <p className="text-sm font-black font-mono text-foreground leading-tight mt-0.5">{monthStats.totalDone}</p>
              <p className="text-xs font-semibold text-muted-foreground truncate">completed</p>
            </div>
            <div className="rounded-xl border border-border/15 bg-card/35 px-2.5 py-2 min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.08em] text-muted-foreground flex items-center gap-1"><CalendarCheck className="w-3 h-3" />Active</p>
              <p className="text-sm font-black font-mono text-foreground leading-tight mt-0.5">{insights.activeDays}<span className="text-xs text-muted-foreground font-semibold">/{monthOffset === 0 ? insights.elapsed : insights.daysInMonth}</span></p>
              <div className="h-1 rounded-full bg-muted/25 mt-1 overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all duration-700" style={{ width: `${Math.min(100, (insights.activeDays / (monthOffset === 0 ? insights.elapsed : insights.daysInMonth)) * 100)}%` }} />
              </div>
            </div>
            <button type="button" disabled={!insights.bestDate} onClick={() => insights.bestDate && setSelectedDate(insights.bestDate)}
              className="rounded-xl border border-chart-4/25 bg-chart-4/8 px-2.5 py-2 min-w-0 text-left active:scale-95 transition-transform disabled:opacity-60">
              <p className="text-xs font-black uppercase tracking-[0.08em] text-chart-4 flex items-center gap-1"><Trophy className="w-3 h-3" />Best day</p>
              <p className="text-sm font-black font-mono text-foreground leading-tight truncate mt-0.5">{insights.bestMins > 0 ? formatStudyTime(insights.bestMins) : '—'}</p>
              <p className="text-xs font-semibold font-mono tabular-nums text-muted-foreground whitespace-nowrap">{insights.bestDate ? formatDate(insights.bestDate) : 'no data'}</p>
            </button>
          </div>
        </div>

        {/* ── LEGEND ── */}
        <div className="px-4 pb-3 pt-1 border-t border-border/8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Less</span>
              {intensityColors.map((c, i) => <div key={i} className={`w-3 h-3 rounded ${c} border border-border/15`} />)}
              <span className="text-xs text-muted-foreground">More</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span>&lt;30m</span><span>·</span><span>1h</span><span>·</span><span>2h+</span>
            </div>
          </div>
        </div>

        {/* ── RANGE INDICATOR ── */}
        {rangeApplied && hasRange && (
          <div className="px-4 pb-3 flex items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/10 border border-accent/20 text-xs font-semibold text-accent-ink">
              <CalendarRange className="w-3.5 h-3.5" />
              {formatDate(rangeFrom)} — {formatDate(rangeTo)}
            </span>
            <button onClick={() => { setRangeFrom(''); setRangeTo(''); setRangeApplied(false); setUserOverride(false); }}
              className="flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-full text-xs font-bold text-destructive hover:bg-destructive/10 transition-colors">
              <X className="w-3.5 h-3.5" /> Clear
            </button>
          </div>
        )}
      </GlowCard>

      {/* ── RANGE ANALYSIS ── */}
      {rangeApplied && hasRange && (
        <CalendarAnalysis subjects={filteredSubjects} dailyLogs={dailyLogs} dbSessions={dbSessions} dateMap={dateMap as any}
          rangeFrom={rangeFrom} rangeTo={rangeTo} year={year} month={month} />
      )}
      </div>

      {/* ════════════════════════════════════════
          DAY DETAIL PANE (Right column in Landscape, below Calendar in Portrait)
         ════════════════════════════════════════ */}
      <div className="rj-cal-detail-pane min-w-0">
      {/* ── EXAM POSTER for selected date ── */}
      {selectedDate && examDateMap[selectedDate] && (
        <div className="mb-3 space-y-2">
          {examDateMap[selectedDate].map(exam => {
            const posterData = computeExamPosterData(exam, subjects, nowMs);
            return (
              <GlowCard key={exam.id} className="p-0 overflow-hidden" glow={posterData.isPast ? 'none' : posterData.days <= 7 ? 'red' : 'cyan'}>
                <ExamPosterCard
                  data={posterData}
                  compact
                  onManage={() => onNavigate?.('profile', { openExams: 'true' })}
                  onSubjectClick={(id) => onNavigate?.('syllabus', { subjectId: id })}
                />
              </GlowCard>
            );
          })}
        </div>
      )}

      {/* ════════════════════════════════════════
          DAY DETAIL PANEL (opens when date clicked)
         ════════════════════════════════════════ */}
      <div id="rj-day-detail-panel" className="scroll-mt-20">
      <AnimatePresence>
        {selectedDate && (
          <DayDetailPanel
            selectedDate={selectedDate}
            subjects={filteredSubjects}
            dailyLogs={dailyLogs || []}
            dateMap={dateMap}
            logMap={logMap}
            onClose={() => setSelectedDate(null)}
            onChangeDate={(d) => {
              const t = new Date(d + 'T12:00:00'), n = new Date();
              dirRef.current = 0;
              setMonthOffset((t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()));
              setSelectedDate(d);
            }}
            onUpdateMood={onUpdateMood}
            onUpdateLogs={onUpdateLogs}
            onOpenTopicDetail={onOpenTopicDetail}
            onNavigateToCalendar={onNavigateToCalendar}
            getTodosForDate={getTodosForDate}
            addTodo={addTodo}
            toggleTodo={toggleTodo}
            deleteTodo={deleteTodo}
            updateTodo={updateTodo}
            onCreateSession={onCreateSession}
            onUpdateSession={onUpdateSession}
            onDeleteSession={onDeleteSession}
            onUpdateSubjects={onUpdateSubjects}
            dbSessions={dbSessions}
          />
        )}
      </AnimatePresence>
      </div>
      </div>
      </div>

      {/* ── DAY-BY-DAY TIMELINE — sits below the day card (Today / To-do / Study time / Mood & Notes) ── */}
      <div className="mt-3">
        <DayByDayTimeline
          subjects={filteredSubjects} dailyLogs={dailyLogs || []} dbSessions={dbSessions}
          onOpenTopicDetail={onOpenTopicDetail}
          externalRange={rangeApplied && hasRange ? { from: rangeFrom, to: rangeTo } : { from: `${year}-${String(month + 1).padStart(2, '0')}-01`, to: `${year}-${String(month + 1).padStart(2, '0')}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, '0')}` }}
          getTodosForDate={getTodosForDate}
          getPendingCountForDate={getPendingCountForDate}
        />
      </div>
    </div>
  );
}

/* ── Subject Settings Panel ── */
function SubjectSettings({ subjects, excludedSubjects, toggleExclude, setExcludedSubjects, calendarSync, setCalendarSync, externalRange, externalSubjectFilter, setRangeFrom, setRangeTo, setRangeApplied, setUserOverride, setMonthOffset, includedCount, totalSubjectCount, completeWeek, setCompleteWeek }: any) {
  return (
    <div className="mx-4 mb-3 rounded-2xl overflow-hidden border border-border/15 shadow-md">
      <div className="px-3.5 py-2.5 bg-gradient-to-r from-accent/10 to-primary/5 border-b border-border/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings2 className="w-3.5 h-3.5 text-accent-ink" />
            <span className="text-xs font-bold text-foreground uppercase tracking-wider">Visibility · {includedCount}/{totalSubjectCount}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setExcludedSubjects(new Set())} className="text-xs font-bold px-2.5 py-1.5 min-h-[36px] rounded-full bg-secondary/10 text-secondary hover:bg-secondary/15 transition-colors">
              <Eye className="w-3 h-3 inline mr-0.5" /> All
            </button>
            <button onClick={() => setExcludedSubjects(new Set(subjects.map((s: any) => s.id)))} className="text-xs font-bold px-2.5 py-1.5 min-h-[36px] rounded-full bg-muted/20 text-muted-foreground hover:bg-muted/30 transition-colors">
              <EyeOff className="w-3 h-3 inline mr-0.5" /> None
            </button>
          </div>
        </div>
      </div>

      {/* Sync Toggle */}
      <div className="px-3.5 py-2.5 border-b border-border/8 bg-card/15">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {calendarSync ? <Link2 className="w-3.5 h-3.5 text-primary" /> : <Unlink2 className="w-3.5 h-3.5 text-muted-foreground" />}
            <div>
              <span className="text-xs font-bold text-foreground">Calendar Period Link</span>
              <span className="text-xs text-muted-foreground block">{calendarSync ? 'Linked to dashboard filters' : 'Independent month view'}</span>
            </div>
          </div>
          <motion.button whileTap={{ scale: 0.92 }} role="switch" aria-checked={calendarSync} aria-label="Toggle Calendar Period Link"
            onClick={() => {
              const newVal = !calendarSync;
              setCalendarSync(newVal);
              if (!newVal) setExcludedSubjects(new Set());
              else if (externalRange) {
                setRangeFrom(externalRange.from); setRangeTo(externalRange.to); setRangeApplied(true); setUserOverride(false);
                const t = new Date(externalRange.from + 'T12:00:00'); const n = new Date();
                setMonthOffset((t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()));
              }
            }}
            className={`w-11 h-6 rounded-full flex items-center px-0.5 transition-all ${calendarSync ? 'bg-primary/25 border border-primary/35' : 'bg-muted/25 border border-border/20'}`}>
            <motion.div animate={{ x: calendarSync ? 18 : 0 }} transition={{ type: 'spring', damping: 20, stiffness: 300 }}
              className={`w-4 h-4 rounded-full shadow-sm ${calendarSync ? 'bg-primary' : 'bg-muted-foreground/50'}`} />
          </motion.button>
        </div>
      </div>

      {/* Complete Week Toggle */}
      <div className="px-3.5 py-2.5 border-b border-border/8 bg-card/15">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-3.5 h-3.5 text-secondary" />
            <div>
              <span className="text-xs font-bold text-foreground">Complete Week</span>
              <span className="text-xs text-muted-foreground block">{completeWeek ? 'Full 7-day grid' : 'Current month only'}</span>
            </div>
          </div>
          <motion.button whileTap={{ scale: 0.92 }} role="switch" aria-checked={completeWeek} aria-label="Toggle Complete Week view"
            onClick={() => {
              const newVal = !completeWeek;
              localStorage.setItem('nursetrack-complete-week', String(newVal));
              setCompleteWeek(newVal);
            }}
            className={`w-11 h-6 rounded-full flex items-center px-0.5 transition-all ${completeWeek ? 'bg-secondary/25 border border-secondary/35' : 'bg-muted/25 border border-border/20'}`}>
            <motion.div animate={{ x: completeWeek ? 18 : 0 }} transition={{ type: 'spring', damping: 20, stiffness: 300 }}
              className={`w-4 h-4 rounded-full shadow-sm ${completeWeek ? 'bg-secondary' : 'bg-muted-foreground/50'}`} />
          </motion.button>
        </div>
      </div>

      <div className="bg-card/15 p-2 space-y-0.5 max-h-48 overflow-y-auto">
        {subjects.map((s: any) => {
          const isExcluded = excludedSubjects.has(s.id);
          const allT = s.units.flatMap((u: any) => u.subTopics);
          const done = allT.filter((t: any) => t.completed).length;
          return (
            <button key={s.id} onClick={() => toggleExclude(s.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-xl transition-all ${isExcluded ? 'opacity-50' : 'hover:bg-card/40'}`}>
              <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${isExcluded ? 'opacity-40' : 'shadow-[0_0_4px_currentColor]'}`}
                style={{ backgroundColor: s.color, color: readableInk(s.color) }} />
              <span className={`text-xs font-semibold flex-1 text-left truncate ${isExcluded ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{s.shortName}</span>
              <span className="text-xs font-mono text-muted-foreground">{done}/{allT.length}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Range Mode Panel ── */
function RangeModePanel({ rangeFrom, rangeTo, hasRange, rangeDays, setRangeFrom, setRangeTo, setRangeApplied, setRangeMode, setSelectedDate, setUserOverride, setMonthOffset }: any) {
  return (
    <div className="mx-4 mb-3 rounded-2xl overflow-hidden border border-accent/25 bg-accent/5 shadow-md">
      <div className="p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <CalendarRange className="w-3.5 h-3.5 text-accent-ink" />
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            {!rangeFrom ? 'Tap start date' : !rangeTo ? 'Tap end date' : 'Range selected'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[{ label: 'Last 7d', days: 7 }, { label: 'Last 15d', days: 15 }, { label: 'Last 30d', days: 30 }, { label: 'This Month', days: 0 }].map(p => (
            <Button key={p.label} variant="outline" size="sm" onClick={() => {
              const now = new Date();
              let from: Date, to: Date;
              if (p.days === 0) { from = new Date(now.getFullYear(), now.getMonth(), 1); to = now; }
              else { to = now; from = new Date(now); from.setDate(from.getDate() - p.days + 1); }
              setRangeFrom(getLocalDateStr(from)); setRangeTo(getLocalDateStr(to));
              setRangeApplied(true); setRangeMode(false); setSelectedDate(null); setUserOverride(true);
              const n = new Date();
              setMonthOffset((from.getFullYear() - n.getFullYear()) * 12 + (from.getMonth() - n.getMonth()));
            }} className="text-xs h-9 rounded-full font-semibold px-3">{p.label}</Button>
          ))}
        </div>
        {rangeFrom && <p className="text-xs font-semibold text-accent-ink text-center">{hasRange ? `${formatDate(rangeFrom)} — ${formatDate(rangeTo)}` : `Start: ${formatDate(rangeFrom)}`}</p>}
        {hasRange && (
          <div className="flex justify-center">
            <span className="text-xs font-bold text-primary bg-primary/8 px-3 py-1 rounded-full border border-primary/15">{rangeDays} day{rangeDays !== 1 ? 's' : ''}</span>
          </div>
        )}
        <div className="flex items-center gap-2 justify-center">
          <Button size="sm" disabled={!hasRange} onClick={() => {
            setRangeApplied(true); setRangeMode(false); setUserOverride(true);
            if (rangeFrom) {
              const t = new Date(rangeFrom + 'T12:00:00'); const n = new Date();
              setMonthOffset((t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()));
            }
          }} className="h-9 px-4 text-xs font-bold rounded-full">✓ Apply</Button>
          <Button size="sm" variant="ghost" onClick={() => { setRangeFrom(''); setRangeTo(''); setRangeApplied(false); setRangeMode(false); setUserOverride(false); }}
            className="h-9 px-3 text-xs font-bold rounded-full text-destructive hover:text-destructive">
            <X className="w-3 h-3 mr-0.5" /> Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
