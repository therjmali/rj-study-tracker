import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, CheckCircle2, ChevronDown, ChevronRight, Clock, Flame, Maximize2, Pause, Play, Smartphone, Target, Timer, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useScrolling } from '@/hooks/useScrolling';
import { useTimerTick, type GlobalTimerState } from '@/hooks/useGlobalTimer';
import { useConnectivity } from '@/platform/connectivity';
import { getAiSettings, isAiConfigured, subscribeAiSettings } from '@/platform/ai';
import { formatStudyTime, getEffectiveDayMinutes, getLocalDateStr } from '@/lib/utils';
import { completionsOn } from '@/lib/topicActivity';
import type { DailyLog, DbStudySession, StudyGoals, Subject } from '@/types';

const HINT_KEY = 'rj-ai-fab-hint-v1';
const LONG_PRESS_MS = 420;

function fmt(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface Props {
  timer: GlobalTimerState;
  subjects: Subject[];
  dailyLogs: DailyLog[];
  dbSessions?: DbStudySession[];
  studyGoals: StudyGoals;
  streakDays?: number;
  suppressed?: boolean;
  onOpenAi: () => void;
  onOpenQuickComplete: () => void;
  onOpenPomodoro: () => void;
  onOpenWidgetManager?: () => void;
  onToggleTimer?: () => void;
}

/**
 * Unified Study Dock — merges the floating AI Tutor button and the Live Study Widget pill
 * into one compact bottom dock so nothing floats mid-screen over cards or lists.
 */
export default function StudyDock({
  timer,
  subjects,
  dailyLogs,
  dbSessions,
  studyGoals,
  streakDays = 0,
  suppressed = false,
  onOpenAi,
  onOpenQuickComplete,
  onOpenPomodoro,
  onOpenWidgetManager,
  onToggleTimer,
}: Props) {
  const scrolling = useScrolling();
  const [hubOpen, setHubOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [compact, setCompact] = useState<boolean>(() => {
    try { return localStorage.getItem('rj-dock-compact-v1') === 'true'; } catch { return false; }
  });
  const toggleCompact = useCallback(() => {
    setCompact(prev => {
      const next = !prev;
      try { localStorage.setItem('rj-dock-compact-v1', next ? 'true' : 'false'); } catch { /* ignore */ }
      if (next) { setHubOpen(false); setActionsOpen(false); }
      return next;
    });
  }, []);
  const { timeLeft, swTime } = useTimerTick();
  const conn = useConnectivity();
  const configured = useSyncExternalStore(subscribeAiSettings, () => isAiConfigured(getAiSettings()), () => false);
  const pressTimer = useRef<number | null>(null);
  const longFired = useRef(false);

  const clearPress = () => { if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; } };
  useEffect(() => clearPress, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('rj:hub-open', { detail: hubOpen || actionsOpen }));
    if (!hubOpen && !actionsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setHubOpen(false); setActionsOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hubOpen, actionsOpen]);

  useEffect(() => {
    if (suppressed) return;
    try { if (localStorage.getItem(HINT_KEY)) return; } catch { return; }
    const id = window.setTimeout(() => {
      try { localStorage.setItem(HINT_KEY, '1'); } catch { /* ignore */ }
      toast('Tip: long-press AI Tutor or tap + for Quick Complete & Focus Timer', { duration: 6000 });
    }, 9000);
    return () => window.clearTimeout(id);
  }, [suppressed]);

  const today = getLocalDateStr();
  const { todayTopicsDone, todayMinutes } = useMemo(() => {
    let topics = 0;
    subjects.forEach(s => s.units.forEach(u => u.subTopics.forEach(t => { topics += completionsOn(t, today); })));
    return { todayTopicsDone: topics, todayMinutes: getEffectiveDayMinutes(subjects, dailyLogs, today, dbSessions) };
  }, [subjects, dailyLogs, dbSessions, today]);

  const targetTopics = studyGoals?.dailyTopics || 5;
  const targetMinutes = Math.round((studyGoals?.dailyHours || 3) * 60);
  const topicPct = Math.min(100, Math.round((todayTopicsDone / targetTopics) * 100));
  const timePct = Math.min(100, Math.round((todayMinutes / targetMinutes) * 100));

  const isStopwatch = timer.appMode === 'stopwatch';
  const displayTimer = isStopwatch ? fmt(swTime) : fmt(timeLeft);

  const dot = !configured ? 'bg-red-500' : conn.status === 'online' ? 'bg-emerald-500' : 'bg-amber-500';
  const aiLabel = !configured ? 'AI Tutor — add a key to start' : conn.status === 'online' ? 'AI Tutor' : 'AI Tutor — offline';

  const onAiDown = useCallback(() => {
    longFired.current = false;
    clearPress();
    pressTimer.current = window.setTimeout(() => {
      longFired.current = true;
      try { navigator.vibrate?.(12); } catch { /* ignore */ }
      setHubOpen(false);
      setActionsOpen(true);
    }, LONG_PRESS_MS);
  }, []);

  const onAiClick = useCallback(() => {
    if (longFired.current) { longFired.current = false; return; }
    if (actionsOpen) { setActionsOpen(false); return; }
    onOpenAi();
  }, [actionsOpen, onOpenAi]);

  if (suppressed) return null;

  const anyOpen = hubOpen || actionsOpen;

  return (
    <>
      {anyOpen && (
        <div
          className="fixed inset-0 z-[44]"
          onPointerDown={() => { setHubOpen(false); setActionsOpen(false); }}
          aria-hidden="true"
        />
      )}

      <div
        className={`fixed bottom-[76px] right-2.5 sm:bottom-24 sm:right-6 z-[45] flex flex-col items-end gap-2 transition-[opacity,transform] duration-200 ${
          scrolling && !anyOpen ? 'opacity-25 translate-y-2 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
      >
        <AnimatePresence>
          {actionsOpen && (
            <motion.div
              key="quick-actions"
              initial={{ opacity: 0, scale: 0.9, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 12 }}
              transition={{ type: 'spring', stiffness: 450, damping: 28 }}
              className="flex flex-wrap items-center justify-center gap-2"
            >
              <button
                type="button"
                onClick={() => { setActionsOpen(false); onOpenQuickComplete(); }}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-secondary px-4 text-secondary-foreground shadow-lg text-xs font-bold active:scale-95 transition-transform"
                aria-label="Quick Complete"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Quick Complete</span>
              </button>
              <button
                type="button"
                onClick={() => { setActionsOpen(false); onOpenPomodoro(); }}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-accent px-4 text-accent-foreground shadow-lg text-xs font-bold active:scale-95 transition-transform"
                aria-label="Focus Timer"
              >
                <Timer className="h-4 w-4" />
                <span>{timer.active ? 'Timer running' : 'Focus Timer'}</span>
              </button>
            </motion.div>
          )}

          {hubOpen && (
            <motion.div
              key="study-widget-popover"
              initial={{ opacity: 0, scale: 0.9, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 14 }}
              transition={{ type: 'spring', damping: 26, stiffness: 320 }}
              className="w-[min(20rem,calc(100vw-1.5rem))] rounded-3xl border border-border/40 bg-card shadow-2xl overflow-hidden p-4 space-y-3"
              style={{
                background: 'radial-gradient(120% 120% at 100% 0%, hsl(var(--card) / 0.97), hsl(var(--card) / 0.92))',
                boxShadow: '0 20px 50px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.08)',
              }}
            >
              <div className="flex items-center justify-between pb-2 border-b border-border/15">
                <div className="flex items-center gap-1.5">
                  <span className="text-base" aria-hidden>⚡</span>
                  <span className="text-xs font-black text-foreground uppercase tracking-wider">Live Study Widget</span>
                </div>
                <button
                  type="button"
                  onClick={() => setHubOpen(false)}
                  className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
                  aria-label="Minimize live study widget"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-2xl border border-primary/25 bg-primary/10 p-3 flex items-center justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black uppercase tracking-wider text-primary truncate">
                    {timer.active ? '● Running Session' : timer.hasProgress ? '❚❚ Paused' : 'Focus Timer'}
                  </p>
                  <p className="text-2xl font-black font-mono text-foreground tracking-tight">{displayTimer}</p>
                  {timer.topicName && (
                    <p className="text-xs text-muted-foreground truncate">{timer.topicName}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {timer.active ? (
                    <button
                      type="button"
                      onClick={() => onToggleTimer?.()}
                      aria-label="Pause timer"
                      className="w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center active:scale-90 transition-transform shadow-md"
                    >
                      <Pause className="w-4 h-4" />
                    </button>
                  ) : timer.hasProgress ? (
                    <button
                      type="button"
                      onClick={() => onToggleTimer?.()}
                      aria-label="Resume timer"
                      className="w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center active:scale-90 transition-transform shadow-md"
                    >
                      <Play className="w-4 h-4 ml-0.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setHubOpen(false); onOpenPomodoro(); }}
                      aria-label="Open Focus Timer"
                      className="w-11 h-11 rounded-xl bg-primary/20 text-primary border border-primary/30 flex items-center justify-center active:scale-90 transition-transform"
                    >
                      <Clock className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl border border-border/20 bg-card/60 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                      <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Topics
                    </span>
                    <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-300">{topicPct}%</span>
                  </div>
                  <p className="text-base font-black font-mono text-foreground mt-0.5">{todayTopicsDone}<span className="text-xs text-muted-foreground font-semibold">/{targetTopics}</span></p>
                  <div className="w-full h-1.5 rounded-full bg-muted/30 mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${topicPct}%` }} />
                  </div>
                </div>

                <div className="rounded-2xl border border-border/20 bg-card/60 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-chart-4" /> Streak
                    </span>
                    <span className="text-xs font-mono font-black text-chart-4">{streakDays}d</span>
                  </div>
                  <p className="text-base font-black font-mono text-foreground mt-0.5">{formatStudyTime(todayMinutes)}</p>
                  <div className="w-full h-1.5 rounded-full bg-muted/30 mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-chart-4 transition-all duration-500" style={{ width: `${timePct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setHubOpen(false); onOpenPomodoro(); }}
                  className="flex-1 min-h-[44px] rounded-xl bg-primary/10 border border-primary/20 text-primary text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-primary/20 active:scale-95 transition-all"
                >
                  <Maximize2 className="w-3.5 h-3.5" /> Full Focus Timer
                </button>
                {onOpenWidgetManager && (
                  <button
                    type="button"
                    onClick={() => { setHubOpen(false); onOpenWidgetManager(); }}
                    className="min-h-[44px] px-3 rounded-xl bg-muted/40 border border-border/20 text-foreground text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-muted/60 active:scale-95 transition-all"
                    aria-label="Open Android Home Screen Widgets"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-primary" /> Widgets
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Single compact horizontal dock pill */}
        <div className="flex items-center gap-1 rounded-full border border-border/40 bg-card/95 backdrop-blur-xl p-1 shadow-xl">
          <button
            type="button"
            onClick={toggleCompact}
            aria-label={compact ? 'Expand study dock' : 'Tuck study dock to corner'}
            title={compact ? 'Expand study dock' : 'Tuck to corner'}
            className="flex w-7 h-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/30 active:scale-90 transition-all"
          >
            <ChevronRight className={`w-3.5 h-3.5 transition-transform duration-200 ${compact ? 'rotate-180' : ''}`} />
          </button>

          {!compact ? (
            <>
              <button
                type="button"
                onClick={() => { setActionsOpen(false); setHubOpen(v => !v); }}
                aria-expanded={hubOpen}
                aria-label={`Live study status: ${displayTimer}, ${todayTopicsDone} of ${targetTopics} topics`}
                className="flex min-h-[40px] items-center gap-2 rounded-full px-2.5 py-1.5 hover:bg-muted/30 active:scale-95 transition-all"
              >
                <span className={`w-2 h-2 rounded-full ${timer.active ? 'bg-emerald-500 animate-pulse' : 'bg-primary'}`} />
                <span className="text-xs font-black font-mono text-foreground">{displayTimer}</span>
                <span className="hidden min-[380px]:inline w-px h-3.5 bg-border/40" aria-hidden />
                <Target className="hidden min-[380px]:inline w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <span className="hidden min-[380px]:inline text-xs font-bold font-mono text-foreground">{todayTopicsDone}/{targetTopics}</span>
                {streakDays > 0 && (
                  <>
                    <span className="hidden sm:inline w-px h-3.5 bg-border/40" aria-hidden />
                    <span className="hidden sm:flex items-center gap-0.5 text-xs font-bold font-mono text-chart-4">
                      <Flame className="w-3.5 h-3.5" aria-hidden />
                      {streakDays}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => { setHubOpen(false); setActionsOpen(v => !v); }}
                aria-expanded={actionsOpen}
                aria-label="Quick actions"
                className="flex w-9 h-9 items-center justify-center rounded-full border border-border/30 bg-muted/30 text-foreground hover:bg-muted/50 active:scale-95 transition-all"
              >
                <Plus className={`w-4 h-4 transition-transform ${actionsOpen ? 'rotate-45' : ''}`} />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => { setActionsOpen(false); setHubOpen(v => !v); }}
              aria-expanded={hubOpen}
              aria-label={`Focus timer ${displayTimer}`}
              className="flex min-h-[36px] items-center gap-1.5 rounded-full px-2 hover:bg-muted/30 active:scale-95 transition-all"
            >
              <span className={`w-2 h-2 rounded-full ${timer.active ? 'bg-emerald-500 animate-pulse' : 'bg-primary'}`} />
              {timer.active && <span className="text-[11px] font-black font-mono text-foreground">{displayTimer}</span>}
            </button>
          )}

          <button
            type="button"
            onPointerDown={onAiDown}
            onPointerUp={clearPress}
            onPointerLeave={clearPress}
            onPointerCancel={clearPress}
            onContextMenu={e => e.preventDefault()}
            onClick={onAiClick}
            aria-label={aiLabel}
            title={aiLabel}
            className="relative flex min-h-[40px] items-center gap-1.5 rounded-full bg-primary px-3 text-primary-foreground text-xs font-bold shadow-md active:scale-95 transition-transform select-none touch-manipulation"
          >
            <Bot className="w-4 h-4" aria-hidden />
            {!compact && <span className="hidden min-[380px]:inline">AI</span>}
            <span className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-background ${dot}`} aria-hidden />
            {timer.active && <span className="absolute -left-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-background bg-amber-500" aria-hidden />}
          </button>
        </div>
      </div>
    </>
  );
}
