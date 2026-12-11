import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone, Plus, Check, Clock, LayoutGrid, ChevronRight, HelpCircle, BookOpen, Calendar,
  RefreshCw, ArrowRight, Activity, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  requestPinWidget,
  isPinWidgetSupported,
  onWidgetPinned,
  getNativeWidgetStatus,
  refreshNativeWidgets,
  type WidgetType,
  type NativeWidgetStatus,
} from '../../platform/widgetSync';
import { formatStudyTime, getSubjectMinutesMap } from '../../lib/utils';
import { isImageAvatar } from '../../lib/avatar';
import { stripLeadingEmoji, useWidgetStore, type WidgetKind } from '../../lib/widgetConfig';
import SubjectWidgetPicker, { buildSubjectRow } from './SubjectWidgetPicker';
import WidgetLivePreview, {
  DEFAULT_WIDGET_SIZE,
  WIDGET_SIZE_OPTIONS,
  type FallbackData,
  type FallbackSubject,
} from './WidgetLivePreview';
import WidgetCustomizer from './WidgetCustomizer';
import type { Subject, ExamConfig, DailyLog, DbStudySession } from '../../types';

interface Props {
  open: boolean;
  onClose: () => void;
  todayMinutes: number;
  totalMinutes?: number;
  todayTopicsDone: number;
  targetTopics: number;
  streakDays: number;
  syllabusPercent: number;
  timerDisplay?: string;
  subjects?: Subject[];
  dailyLogs?: DailyLog[];
  dbSessions?: DbStudySession[];
  exams?: ExamConfig[];
  onOpenUnit?: (subjectId: string, unitId?: string, topicId?: string) => void;
  widgetSubjectIds?: string[];
  onWidgetSubjectsChange?: (ids: string[]) => void;
  initialTab?: 'study' | 'subject' | 'exam' | 'focus';
  highlightSubjectId?: string;
  userName?: string;
  userAvatar?: string;
  appTheme?: 'light' | 'dark';
}

const TABS: readonly (readonly [WidgetKind, typeof LayoutGrid, string, string])[] = [
  ['study', LayoutGrid, 'Main', 'Daily Progress & Streak'],
  ['subject', BookOpen, 'Subject', 'Subject Mastery & Total Time'],
  ['exam', Calendar, 'Exams', 'Exam Countdown & Pace'],
  ['focus', Clock, 'Focus', 'Quick Focus Timer'],
];

const KIND_NAME: Record<WidgetKind, string> = { study: 'Main', subject: 'Subject', exam: 'Exam', focus: 'Focus' };
type PinState = 'idle' | 'requested' | 'added';

function ago(ts?: number): string {
  if (!ts) return 'not updated yet';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export default function WidgetManagerModal({
  open,
  onClose,
  todayMinutes,
  totalMinutes = 0,
  todayTopicsDone,
  targetTopics,
  streakDays,
  syllabusPercent,
  timerDisplay = '25:00',
  subjects = [],
  dailyLogs,
  dbSessions,
  exams = [],
  onOpenUnit,
  widgetSubjectIds = [],
  onWidgetSubjectsChange,
  initialTab,
  highlightSubjectId,
  userName = 'Student',
  userAvatar = '',
  appTheme = 'dark',
}: Props) {
  const [activeTab, setActiveTab] = useState<WidgetKind>(initialTab ?? 'study');
  useEffect(() => { if (open) setActiveTab(initialTab ?? 'study'); }, [open, initialTab]);
  const [sizeByKind, setSizeByKind] = useState<Record<WidgetKind, string>>({ ...DEFAULT_WIDGET_SIZE });
  const [pin, setPin] = useState<Record<WidgetKind, PinState>>({ study: 'idle', subject: 'idle', exam: 'idle', focus: 'idle' });
  const [showGuide, setShowGuide] = useState(false);
  const [showHealth, setShowHealth] = useState(false);
  const [status, setStatus] = useState<NativeWidgetStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const { store, updateKind, applyStyleToAll, resetKind, setSubjectLogo } = useWidgetStore();

  const subjectMinutesMap = useMemo(() => {
    const rawMap = getSubjectMinutesMap(subjects, dailyLogs, dbSessions);
    const out = new Map<string, number>();
    rawMap.forEach((v, k) => out.set(k, Math.round(v.total)));
    return out;
  }, [subjects, dailyLogs, dbSessions]);

  const loadStatus = useCallback(() => setStatus(getNativeWidgetStatus()), []);

  // Real "added to home screen" confirmation from the launcher.
  useEffect(() => {
    if (!open) return undefined;
    return onWidgetPinned(kind => {
      if (kind) setPin(prev => ({ ...prev, [kind]: 'added' }));
      toast.success('✅ Widget added to your home screen');
      refreshNativeWidgets();
      setTimeout(() => { loadStatus(); setRefreshTick(t => t + 1); }, 900);
    });
  }, [open, loadStatus]);

  useEffect(() => { if (open) loadStatus(); }, [open, loadStatus, refreshTick]);

  // Android receives fresh numbers a moment after the app computes them — re-render the preview then.
  const subjectKey = widgetSubjectIds.join(',');
  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => setRefreshTick(x => x + 1), 900);
    return () => clearTimeout(t);
  }, [open, todayMinutes, totalMinutes, todayTopicsDone, targetTopics, streakDays, syllabusPercent, subjectKey, subjects.length, userAvatar]);

  const validSubjectIds = useMemo(() => widgetSubjectIds.filter(id => subjects.some(s => s.id === id)), [widgetSubjectIds, subjects]);

  const fallbackData: FallbackData = useMemo(() => {
    const today = new Date().toLocaleDateString('en-CA');
    const now = new Date(today).getTime();
    const upcoming = exams
      .map(x => ({ ...x, time: new Date(x.date).getTime() }))
      .filter(x => !isNaN(x.time) && x.time >= now)
      .sort((a, b) => a.time - b.time)[0];
    const pinned = store.kinds.exam.examId ? exams.find(e => e.id === store.kinds.exam.examId) : undefined;
    const exam = pinned || upcoming || exams[0];
    const daysLeft = exam ? Math.max(0, Math.ceil((new Date(exam.date).getTime() - now) / 86_400_000)) : 0;

    const list = (validSubjectIds.length ? validSubjectIds.map(id => subjects.find(s => s.id === id)!) : subjects.slice(0, 1)).filter(Boolean);
    const fbSubjects: FallbackSubject[] = list.map(s => {
      const r = buildSubjectRow(s);
      const mins = subjectMinutesMap.get(s.id) ?? 0;
      const emoji = !isImageAvatar(s.icon) && (s.icon || '').trim() ? (s.icon || '').trim() : s.shortName.slice(0, 2).toUpperCase();
      return {
        id: s.id,
        name: stripLeadingEmoji(s.name, s.icon),
        color: s.color,
        pct: r.pct,
        meta: `${r.done}/${r.total}${mins > 0 ? ` · ⏱ ${formatStudyTime(mins)}` : ''} · ${r.lastLabel}`,
        emoji,
        image: s.image || (isImageAvatar(s.icon) ? s.icon : undefined),
      };
    });

    return {
      todayMinutes,
      totalMinutes,
      todayTopicsDone,
      targetTopics: targetTopics || 5,
      streakDays,
      syllabusPercent,
      timerDisplay,
      userName,
      userAvatar,
      subjects: fbSubjects,
      examTitle: exam ? exam.label : '',
      examDaysLeft: daysLeft,
      examPace: daysLeft > 0 ? Math.max(1, Math.round(15 / daysLeft)) : 1,
      hasExam: !!exam,
    };
  }, [exams, store.kinds.exam.examId, validSubjectIds, subjects, subjectMinutesMap, todayMinutes, totalMinutes, todayTopicsDone, targetTopics, streakDays, syllabusPercent, timerDisplay, userName, userAvatar]);

  if (!open) return null;

  const kind = activeTab;
  const tabMeta = TABS.find(t => t[0] === kind)!;
  const TabIcon = tabMeta[1];
  const config = store.kinds[kind];
  const sizeOptions = WIDGET_SIZE_OPTIONS[kind];
  const sizeOption = sizeOptions.find(o => o.id === sizeByKind[kind]) ?? sizeOptions[0];

  const handleAddWidget = (type: WidgetType) => {
    if (isPinWidgetSupported()) {
      const ok = requestPinWidget(type);
      if (ok) {
        setPin(prev => ({ ...prev, [type]: 'requested' }));
        toast.info(`📌 ${TABS.find(t => t[0] === type)![3]} — confirm “Add” on your home screen`);
        return;
      }
    }
    setShowGuide(true);
    toast.info('To add a widget: long-press your home screen → Widgets → RJ Tracker Pro');
  };

  const handleRefreshAll = () => {
    setRefreshing(true);
    refreshNativeWidgets();
    setTimeout(() => {
      loadStatus();
      setRefreshTick(t => t + 1);
      setRefreshing(false);
      toast.success('Widgets refreshed');
    }, 1200);
  };

  const firstChosen = validSubjectIds.length ? subjects.find(s => s.id === validSubjectIds[0]) : undefined;
  const pinState = pin[kind];
  const pinLabel = pinState === 'idle' ? 'Add to home screen' : pinState === 'requested' ? 'Waiting for you to confirm… tap to ask again' : 'Added ✓ — add another';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div
        initial={{ opacity: 0, y: 40, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 40, scale: 0.95 }}
        className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-3xl border border-white/15 bg-card/95 backdrop-blur-2xl shadow-2xl p-5 sm:p-6 space-y-4"
        style={{
          background: 'radial-gradient(120% 120% at 50% 0%, hsl(var(--card) / 0.98), hsl(var(--card) / 0.92))',
          boxShadow: '0 25px 60px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/15">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shadow-sm">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight flex items-center gap-1.5">
                Android Widget Studio
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/20 text-primary uppercase">PRO</span>
              </h2>
              <p className="text-xs text-muted-foreground font-medium">What you see below is the real widget — exactly what lands on your home screen</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-muted/30 hover:bg-muted/50 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Widget tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-muted/25 border border-border/15 text-[11px] font-bold">
          {TABS.map(([key, Icon, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              aria-pressed={activeTab === key}
              className={`py-2 px-1 rounded-xl transition-all flex flex-col items-center gap-1 ${
                activeTab === key ? 'bg-primary text-primary-foreground shadow-md font-black' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        <motion.div key={kind} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5 min-w-0">
              <TabIcon className="w-3.5 h-3.5 text-primary shrink-0" /> <span className="truncate">{tabMeta[3]}</span>
            </span>
            <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Preview size">
              {sizeOptions.map(o => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSizeByKind(prev => ({ ...prev, [kind]: o.id }))}
                  aria-pressed={sizeOption.id === o.id}
                  className={`px-2 py-1 rounded-lg text-[10px] font-black transition ${sizeOption.id === o.id ? 'bg-primary text-primary-foreground' : 'bg-muted/30 text-muted-foreground'}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <WidgetLivePreview
            kind={kind}
            config={config}
            sizeOption={sizeOption}
            appTheme={appTheme}
            data={fallbackData}
            subjectIds={kind === 'subject' ? validSubjectIds : undefined}
            subjectLogos={kind === 'subject' ? store.subjectLogos : undefined}
            refreshKey={refreshTick}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleAddWidget(kind)}
              className="flex-1 h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md px-3"
            >
              {pinState === 'added' ? <Check className="w-4 h-4 shrink-0" /> : pinState === 'requested' ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <Plus className="w-4 h-4 shrink-0" />}
              <span className="truncate">{pinLabel}</span>
            </button>
            {kind === 'subject' && firstChosen && onOpenUnit && (
              <button
                type="button"
                onClick={() => { const r = buildSubjectRow(firstChosen); onClose(); onOpenUnit(firstChosen.id, r.unitId, r.topicId); }}
                className="h-10 px-3 rounded-2xl bg-muted/40 hover:bg-muted/60 text-foreground text-xs font-bold flex items-center gap-1 transition-all"
                title="Open where you last worked in the first subject"
              >
                <span>Launch</span><ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {kind === 'subject' && (
            <SubjectWidgetPicker
              subjects={subjects}
              selectedIds={widgetSubjectIds}
              onChange={ids => onWidgetSubjectsChange?.(ids)}
              highlightId={highlightSubjectId}
              subjectMinutesMap={subjectMinutesMap}
              logoChoices={store.subjectLogos}
              onLogoChange={setSubjectLogo}
              logoShape={config.subjectLogoShape}
            />
          )}

          <WidgetCustomizer
            kind={kind}
            config={config}
            onChange={patch => updateKind(kind, patch)}
            onApplyToAll={() => applyStyleToAll(kind)}
            onReset={() => resetKind(kind)}
            exams={exams}
          />
        </motion.div>

        {/* Widget health (Android only) */}
        {status && (
          <div className="rounded-2xl border border-border/15 bg-card/30 overflow-hidden">
            <button type="button" onClick={() => setShowHealth(s => !s)} aria-expanded={showHealth} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
              <Activity className="w-4 h-4 text-primary" />
              <span className="flex-1 min-w-0">
                <span className="block text-[11.5px] font-black text-foreground">Widget health</span>
                <span className="block text-[9.5px] text-muted-foreground">
                  {status.widgets.length === 0 ? 'No widgets on your home screen yet' : `${status.widgets.length} on your home screen · ${status.widgets.every(w => w.ok !== false) ? 'all healthy' : 'needs attention'}`}
                </span>
              </span>
              <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showHealth ? 'rotate-90' : ''}`} />
            </button>
            {showHealth && (
              <div className="px-3 pb-3 space-y-1.5">
                {status.widgets.map(w => {
                  const mode = w.mode || '';
                  const badge = mode === 'full' ? ['Perfect', 'bg-emerald-500/15 text-emerald-500'] : mode === 'lite' ? ['Light mode', 'bg-amber-500/15 text-amber-500'] : mode === 'safe' ? ['Safe mode', 'bg-red-500/15 text-red-500'] : mode === 'none' ? ['Failed', 'bg-red-500/15 text-red-500'] : ['Waiting', 'bg-muted/40 text-muted-foreground'];
                  return (
                    <div key={w.id} className="rounded-xl bg-muted/20 px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-foreground">{KIND_NAME[w.kind]} · {w.wDp}×{w.hDp}dp</span>
                        <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-full ${badge[1]}`}>{badge[0]}</span>
                      </div>
                      <p className="text-[9.5px] text-muted-foreground mt-0.5">Updated {ago(w.ts)}{w.err ? ` · ${w.err}` : ''}</p>
                    </div>
                  );
                })}
                <button type="button" onClick={handleRefreshAll} disabled={refreshing} className="w-full h-9 rounded-xl bg-muted/40 hover:bg-muted/60 text-[11px] font-bold text-foreground flex items-center justify-center gap-1.5 transition disabled:opacity-60">
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh all widgets now
                </button>
                <p className="text-[9.5px] text-muted-foreground">Widgets also refresh themselves after midnight, after an app update, and whenever you study.</p>
              </div>
            )}
          </div>
        )}

        {/* Manual launcher guide */}
        <div className="pt-1">
          <button
            onClick={() => setShowGuide(!showGuide)}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-muted/20 border border-border/15 text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <span className="flex items-center gap-1.5 font-bold">
              <HelpCircle className="w-4 h-4 text-primary" /> How to add widgets manually on Android
            </span>
            <ChevronRight className={`w-4 h-4 transition-transform ${showGuide ? 'rotate-90' : ''}`} />
          </button>

          <AnimatePresence>
            {showGuide && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden space-y-2 pt-2.5 px-2 text-xs text-muted-foreground font-medium"
              >
                {[
                  <>Long-press any empty area on your Android phone&apos;s home screen.</>,
                  <>Tap <strong>Widgets</strong> and scroll down to <strong>RJ Tracker Pro</strong>.</>,
                  <>Pick one of the 4 widgets (Daily Progress, Subject Mastery, Exam Countdown, Quick Focus) and drag it onto your screen. Pull its corners to resize — the layout adapts.</>,
                ].map((text, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                    <p>{text}</p>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
