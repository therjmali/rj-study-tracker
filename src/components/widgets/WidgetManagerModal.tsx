import { useEffect, useMemo, useRef, useState } from 'react';
import SubjectWidgetPicker from './SubjectWidgetPicker';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone, Plus, Check, Clock, LayoutGrid, ChevronRight, HelpCircle,
  BookOpen, Calendar, Palette, RotateCcw, Image as ImageIcon, Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { requestPinWidget, isPinWidgetSupported, WidgetType } from '../../platform/widgetSync';
import { formatStudyTime, getSubjectMinutesMap } from '../../lib/utils';
import { isImageAvatar } from '../../lib/avatar';
import {
  DEFAULT_WIDGET_CONFIG,
  WIDGET_THEME_PRESETS,
  fileToWidgetBgDataUrl,
  resolveWidgetThemePreview,
  useWidgetConfig,
  type WidgetBgMode,
  type WidgetSizePreset,
} from '../../lib/widgetConfig';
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

const CUSTOM_COLOR_SWATCHES = ['#1B1F27', '#000000', '#FFFFFF', '#0E223D', '#0E2920', '#21163A', '#2B1618', '#FAF3E6'];
const ACCENT_SWATCHES = ['', '#38BDF8', '#34D399', '#A855F7', '#FB923C', '#EC4899', '#EAB308'];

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
  const [activeTab, setActiveTab] = useState<'study' | 'subject' | 'exam' | 'focus'>(initialTab ?? 'study');
  useEffect(() => { if (open) setActiveTab(initialTab ?? 'study'); }, [open, initialTab]);
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [showStudio, setShowStudio] = useState(true);
  const [pinnedWidgets, setPinnedWidgets] = useState<Record<string, boolean>>({});
  const [widgetConfig, updateWidgetConfig] = useWidgetConfig();
  const bgFileRef = useRef<HTMLInputElement>(null);

  const subjectMinutesMap = useMemo(() => {
    const rawMap = getSubjectMinutesMap(subjects, dailyLogs, dbSessions);
    const out = new Map<string, number>();
    rawMap.forEach((v, k) => out.set(k, Math.round(v.total)));
    return out;
  }, [subjects, dailyLogs, dbSessions]);

  if (!open) return null;

  const themePreview = resolveWidgetThemePreview(widgetConfig, appTheme);
  const today = new Date().toLocaleDateString('en-CA');
  const now = new Date(today).getTime();
  const upcomingExam = exams
    .map(x => ({ ...x, time: new Date(x.date).getTime() }))
    .filter(x => !isNaN(x.time) && x.time >= now)
    .sort((a, b) => a.time - b.time)[0] || exams[0];
  const examDaysLeft = upcomingExam ? Math.max(0, Math.ceil((new Date(upcomingExam.date).getTime() - now) / (1000 * 60 * 60 * 24))) : 0;
  const examTargetPace = examDaysLeft > 0 ? Math.max(1, Math.round(15 / examDaysLeft)) : 1;

  const handleAddWidget = (type: WidgetType) => {
    const supported = isPinWidgetSupported();
    if (supported) {
      const ok = requestPinWidget(type);
      if (ok) {
        setPinnedWidgets(prev => ({ ...prev, [type]: true }));
        const names: Record<WidgetType, string> = {
          study: 'Study Progress & Streak',
          subject: 'Subject Mastery & Total Time',
          exam: 'Exam Countdown & Pace',
          focus: 'Quick Focus Timer',
        };
        toast.success(`📌 ${names[type]} widget request sent to your home screen!`);
        return;
      }
    }
    setShowManualGuide(true);
    toast.info('To add widget: Long-press your home screen → Widgets → RJ Tracker Pro');
  };

  const handleBgUpload = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await fileToWidgetBgDataUrl(file);
      updateWidgetConfig({ bgMode: 'image', customBgImage: dataUrl });
      toast.success('Widget background image applied!');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load image');
    }
  };

  const topicPct = Math.min(100, Math.round((todayTopicsDone / (targetTopics || 5)) * 100));
  const useCustomBgImg = widgetConfig.bgMode === 'image' && !!widgetConfig.customBgImage;
  const cardBgStyle = {
    borderRadius: `${widgetConfig.cornerRadius}px`,
    border: widgetConfig.showBorder ? `1px solid ${themePreview.border}` : 'none',
    background: `linear-gradient(135deg, ${themePreview.bgStart}, ${themePreview.bgEnd})`,
    opacity: widgetConfig.bgOpacity / 100,
    boxShadow: '0 14px 30px rgba(0,0,0,0.32)',
  } as const;
  const pillStyle = {
    backgroundColor: themePreview.light ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)',
    border: `1px solid ${themePreview.light ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.12)'}`,
  } as const;

  const isCompact = widgetConfig.size === 'compact';
  const isLarge = widgetConfig.size === 'large';
  const padClass = isCompact ? 'p-3' : isLarge ? 'p-4 sm:p-5' : 'p-4';
  const heroTextSize = isCompact ? 'text-lg' : isLarge ? 'text-2xl' : 'text-xl';
  const goalTextSize = isCompact ? 'text-xs' : isLarge ? 'text-base' : 'text-sm';
  const isPhotoAvatar = widgetConfig.headerIdentity === 'avatar' && isImageAvatar(userAvatar);
  const avatarInitials = (userName || 'RJ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'RJ';
  const widgetTitle = widgetConfig.headerTitle.trim() || 'RJ TRACKER PRO';

  const AvatarBadge = ({ sizeCls = 'w-6 h-6' }: { sizeCls?: string }) => (
    <div
      className={`${sizeCls} rounded-full overflow-hidden shrink-0 flex items-center justify-center font-black text-[10px] border-2`}
      style={{
        borderColor: themePreview.primaryStat,
        background: isPhotoAvatar ? undefined : `linear-gradient(135deg, ${themePreview.primaryStat}, ${themePreview.goalStat})`,
        color: '#ffffff',
      }}
    >
      {widgetConfig.headerIdentity === 'app-logo' ? (
        <span className="text-[11px]">🎓</span>
      ) : isPhotoAvatar ? (
        <img src={userAvatar} alt="" className="w-full h-full object-cover" />
      ) : !isImageAvatar(userAvatar) && userAvatar ? (
        <span className="text-xs leading-none">{userAvatar}</span>
      ) : (
        <span>{avatarInitials}</span>
      )}
    </div>
  );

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
              <p className="text-xs text-muted-foreground font-medium">Custom themes, sizes, backgrounds, profile avatar &amp; total time</p>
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

        {/* 4 Widget Category Tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-muted/25 border border-border/15 text-[11px] font-bold">
          {([
            ['study', LayoutGrid, 'Main'],
            ['subject', BookOpen, 'Subject'],
            ['exam', Calendar, 'Exams'],
            ['focus', Clock, 'Focus'],
          ] as const).map(([key, Icon, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`py-2 px-1 rounded-xl transition-all flex flex-col items-center gap-1 ${
                activeTab === key ? 'bg-primary text-primary-foreground shadow-md font-black' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* Tab 1: Main Study Progress Widget */}
        {activeTab === 'study' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-primary" /> Daily Progress &amp; Streak (4×2)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground capitalize">
                {widgetConfig.size} · {themePreview.name}
              </span>
            </div>

            <div className={`relative overflow-hidden ${padClass}`} style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AvatarBadge />
                    <span className="text-[11px] font-black uppercase tracking-wider truncate" style={{ color: themePreview.titleText }}>
                      {widgetTitle}
                    </span>
                  </div>
                  {widgetConfig.showStreak && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0" style={{ ...pillStyle, color: themePreview.streakText }}>
                      🔥 {streakDays}d
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-0.5">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: themePreview.mutedText }}>TODAY&apos;S STUDY</p>
                    <p className={`${heroTextSize} font-black font-mono mt-0.5 leading-tight`} style={{ color: themePreview.primaryStat }}>
                      {formatStudyTime(todayMinutes)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: themePreview.mutedText }}>DAILY GOAL</p>
                    <p className={`${goalTextSize} font-black font-mono mt-0.5 leading-tight`} style={{ color: themePreview.goalStat }}>
                      {todayTopicsDone} / {targetTopics || 5} Topics
                    </p>
                  </div>
                </div>

                <div>
                  {widgetConfig.showProgressBar && (
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: themePreview.light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${topicPct}%`,
                          background: `linear-gradient(90deg, ${themePreview.primaryStat}, ${themePreview.goalStat})`,
                        }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[9px] mt-1.5 font-bold" style={{ color: themePreview.mutedText }}>
                    <span className="truncate">
                      {widgetConfig.showTotalTime ? `⏱ Total ${formatStudyTime(totalMinutes)} · ` : ''}{syllabusPercent}% Syllabus
                    </span>
                    {widgetConfig.showCtaFooter && (
                      <span className="shrink-0 ml-2" style={{ color: themePreview.ctaText }}>Tap to open ⚡</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <button
              onClick={() => handleAddWidget('study')}
              className="w-full h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
            >
              {pinnedWidgets['study'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['study'] ? 'Widget Requested — Tap to Request Again' : 'Pin Daily Progress Widget to Home Screen'}
            </button>
          </motion.div>
        )}

        {/* Tab 2: Subject Widget */}
        {activeTab === 'subject' && (
          <SubjectWidgetPicker
            subjects={subjects}
            selectedIds={widgetSubjectIds}
            onChange={ids => onWidgetSubjectsChange?.(ids)}
            onOpenUnit={onOpenUnit ? (sId, uId, tId) => { onClose(); onOpenUnit(sId, uId, tId); } : undefined}
            onPin={() => handleAddWidget('subject')}
            pinned={!!pinnedWidgets['subject']}
            highlightId={highlightSubjectId}
            subjectMinutesMap={subjectMinutesMap}
            totalMinutes={totalMinutes}
            widgetConfig={widgetConfig}
            themePreview={themePreview}
          />
        )}

        {/* Tab 3: Exam Countdown Widget */}
        {activeTab === 'exam' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-primary" /> Exam Countdown &amp; Pace (4×1)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Target Tracker</span>
            </div>

            <div className={`relative overflow-hidden ${padClass}`} style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AvatarBadge sizeCls="w-5 h-5" />
                    <span className="text-[10px] font-black uppercase tracking-wider truncate" style={{ color: themePreview.mutedText }}>EXAM COUNTDOWN</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ ...pillStyle, color: themePreview.mutedText }}>
                    {upcomingExam?.date || 'Target Date'}
                  </span>
                </div>

                <div className="flex items-center justify-between mt-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black truncate" style={{ color: themePreview.titleText }}>{upcomingExam?.label || 'Final Semester Exams'}</p>
                    <p className="text-[10px] font-bold mt-0.5" style={{ color: themePreview.primaryStat }}>
                      {examDaysLeft > 0 ? `⚡ Target: ${examTargetPace} topics / day` : '⚡ Exam Today!'}
                    </p>
                  </div>
                  <div className="px-3 py-1.5 rounded-2xl text-sm font-black shrink-0 ml-2 border" style={{ ...pillStyle, color: themePreview.streakText, borderColor: themePreview.ctaText }}>
                    {examDaysLeft > 0 ? `${examDaysLeft} Days` : 'TODAY!'}
                  </div>
                </div>

                {widgetConfig.showCtaFooter && (
                  <p className="text-[8.5px] mt-2 font-medium" style={{ color: themePreview.mutedText }}>Tap to view exam schedule &amp; target pace 🎯</p>
                )}
              </div>
            </div>

            <button
              onClick={() => handleAddWidget('exam')}
              className="w-full h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
            >
              {pinnedWidgets['exam'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['exam'] ? 'Widget Requested — Tap to Request Again' : 'Pin Exam Countdown Widget to Home Screen'}
            </button>
          </motion.div>
        )}

        {/* Tab 4: Focus Widget */}
        {activeTab === 'focus' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-chart-4" /> Quick Focus Timer (2×2)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Compact</span>
            </div>

            <div className="max-w-[210px] mx-auto relative overflow-hidden p-3.5 text-center space-y-2" style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span style={{ color: themePreview.ctaText }}>⚡ FOCUS</span>
                  {widgetConfig.showStreak && <span style={{ color: themePreview.streakText }}>🔥 {streakDays}d</span>}
                </div>
                <div>
                  <p className="text-2xl font-black font-mono tracking-tight" style={{ color: themePreview.titleText }}>{timerDisplay}</p>
                  <p className="text-[10px] font-medium" style={{ color: themePreview.mutedText }}>
                    {widgetConfig.showTotalTime && totalMinutes > 0 ? `⏱ Total ${formatStudyTime(totalMinutes)}` : 'Focus Ready'}
                  </p>
                </div>
                <div className="h-7 rounded-xl bg-[#B4452B] text-white text-[10px] font-bold flex items-center justify-center gap-1 shadow-sm">
                  ⏱️ Start Study
                </div>
              </div>
            </div>

            <button
              onClick={() => handleAddWidget('focus')}
              className="w-full h-10 rounded-2xl bg-primary/15 border border-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-2 hover:bg-primary/20 active:scale-[0.98] transition-all"
            >
              {pinnedWidgets['focus'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['focus'] ? 'Widget Requested — Tap to Request Again' : 'Pin Quick Focus Widget to Home Screen'}
            </button>
          </motion.div>
        )}

        {/* Widget Customization Studio */}
        <div className="pt-2 border-t border-border/15 space-y-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowStudio(v => !v)}
              className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-foreground"
            >
              <Palette className="w-4 h-4 text-primary" />
              Customize Theme, Size &amp; Background
              <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showStudio ? 'rotate-90' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => { updateWidgetConfig({ ...DEFAULT_WIDGET_CONFIG }); toast.success('Widget customization reset'); }}
              className="text-[10px] font-bold text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          {showStudio && (
            <div className="space-y-3 rounded-2xl bg-muted/15 border border-border/15 p-3">
              {/* Theme Swatches */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Theme Skin</p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {WIDGET_THEME_PRESETS.map(p => {
                    const active = widgetConfig.theme === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => updateWidgetConfig({ theme: p.id, bgMode: widgetConfig.bgMode === 'image' ? 'image' : 'theme' })}
                        className={`rounded-xl p-1.5 border text-left transition-all flex items-center gap-1.5 ${
                          active ? 'border-primary ring-1 ring-primary bg-primary/10' : 'border-border/20 bg-card/40 hover:bg-card/70'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                          style={{ background: `linear-gradient(135deg, ${p.bgStart}, ${p.bgEnd})` }}
                        />
                        <span className="text-[10px] font-bold text-foreground truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Size + Identity + Subject Logo Shape */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Text &amp; Padding Size</p>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted/30">
                    {(['compact', 'standard', 'large'] as WidgetSizePreset[]).map(sz => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updateWidgetConfig({ size: sz })}
                        className={`py-1 rounded-lg text-[10px] font-bold capitalize transition-all ${
                          widgetConfig.size === sz ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Main Widget Icon</p>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted/30">
                    <button
                      type="button"
                      onClick={() => updateWidgetConfig({ headerIdentity: 'avatar' })}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.headerIdentity === 'avatar' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Profile Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => updateWidgetConfig({ headerIdentity: 'app-logo' })}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.headerIdentity === 'app-logo' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      App Logo
                    </button>
                  </div>
                </div>
              </div>

              {/* Background Type */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Background Style</p>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-muted/30 mb-2">
                  {([
                    ['theme', 'Theme'],
                    ['custom-color', 'Solid'],
                    ['gradient', 'Gradient'],
                    ['image', 'Photo'],
                  ] as [WidgetBgMode, string][]).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        if (mode === 'image' && !widgetConfig.customBgImage) {
                          bgFileRef.current?.click();
                        } else {
                          updateWidgetConfig({ bgMode: mode });
                        }
                      }}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.bgMode === mode ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(widgetConfig.bgMode === 'custom-color' || widgetConfig.bgMode === 'gradient') && (
                  <div className="flex items-center flex-wrap gap-1.5">
                    {CUSTOM_COLOR_SWATCHES.map(hex => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateWidgetConfig({ customBgColor: hex })}
                        className={`w-6 h-6 rounded-full border ${widgetConfig.customBgColor.toUpperCase() === hex ? 'ring-2 ring-primary border-white' : 'border-border/40'}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Color ${hex}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={widgetConfig.customBgColor}
                      onChange={e => updateWidgetConfig({ customBgColor: e.target.value })}
                      className="w-7 h-6 rounded cursor-pointer border border-border/30 bg-transparent"
                      title="Custom start color"
                    />
                    {widgetConfig.bgMode === 'gradient' && (
                      <input
                        type="color"
                        value={widgetConfig.customGradientEnd}
                        onChange={e => updateWidgetConfig({ customGradientEnd: e.target.value })}
                        className="w-7 h-6 rounded cursor-pointer border border-border/30 bg-transparent"
                        title="Gradient end color"
                      />
                    )}
                  </div>
                )}

                <input
                  ref={bgFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleBgUpload(e.target.files?.[0])}
                />
                {widgetConfig.bgMode === 'image' && (
                  <div className="flex items-center gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => bgFileRef.current?.click()}
                      className="h-8 px-3 rounded-xl bg-primary/15 text-primary text-[10px] font-bold inline-flex items-center gap-1.5"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      {widgetConfig.customBgImage ? 'Change Photo' : 'Pick Wallpaper Photo'}
                    </button>
                    {widgetConfig.customBgImage && (
                      <button
                        type="button"
                        onClick={() => updateWidgetConfig({ customBgImage: '', bgMode: 'theme' })}
                        className="h-8 px-2.5 rounded-xl bg-destructive/15 text-destructive text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Opacity & Corner Radius */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground mb-1">
                    <span>Opacity</span><span>{widgetConfig.bgOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    value={widgetConfig.bgOpacity}
                    onChange={e => updateWidgetConfig({ bgOpacity: Number(e.target.value) })}
                    className="w-full accent-primary h-1.5"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground mb-1">
                    <span>Corners</span><span>{widgetConfig.cornerRadius}dp</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={32}
                    value={widgetConfig.cornerRadius}
                    onChange={e => updateWidgetConfig({ cornerRadius: Number(e.target.value) })}
                    className="w-full accent-primary h-1.5"
                  />
                </div>
              </div>

              {/* Accent & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Highlight Accent</p>
                  <div className="flex items-center gap-1.5">
                    {ACCENT_SWATCHES.map((hex, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => updateWidgetConfig({ accentColor: hex })}
                        className={`w-5 h-5 rounded-full border flex items-center justify-center text-[8px] font-bold ${
                          widgetConfig.accentColor === hex ? 'ring-2 ring-primary border-white' : 'border-border/40'
                        }`}
                        style={{ backgroundColor: hex || 'transparent' }}
                        title={hex || 'Theme default'}
                      >
                        {!hex && 'Auto'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Custom Header Label</p>
                  <input
                    type="text"
                    maxLength={24}
                    value={widgetConfig.headerTitle}
                    onChange={e => updateWidgetConfig({ headerTitle: e.target.value })}
                    placeholder="RJ TRACKER PRO"
                    className="w-full h-7 rounded-xl bg-background/60 border border-border/30 px-2.5 text-[11px] font-semibold text-foreground"
                  />
                </div>
              </div>

              {/* Element Toggles */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {([
                  ['showTotalTime', '⏱ Total Time'],
                  ['showStreak', '🔥 Streak'],
                  ['showProgressBar', 'Progress Bar'],
                  ['showCtaFooter', 'Tap Hint'],
                  ['showBorder', 'Border'],
                ] as const).map(([key, label]) => {
                  const active = Boolean(widgetConfig[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateWidgetConfig({ [key]: !active })}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all ${
                        active ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted/20 border-border/20 text-muted-foreground'
                      }`}
                    >
                      {active ? '✓ ' : ''}{label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => updateWidgetConfig({ subjectLogoShape: widgetConfig.subjectLogoShape === 'circle' ? 'rounded' : 'circle' })}
                  className="px-2.5 py-1 rounded-xl text-[10px] font-bold border bg-muted/20 border-border/20 text-foreground"
                >
                  Logo: {widgetConfig.subjectLogoShape === 'circle' ? 'Circle' : 'Rounded'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Manual launcher guide */}
        <div className="pt-1">
          <button
            onClick={() => setShowManualGuide(!showManualGuide)}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-muted/20 border border-border/15 text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <span className="flex items-center gap-1.5 font-bold">
              <HelpCircle className="w-4 h-4 text-primary" /> How to add widgets manually on Android
            </span>
            <ChevronRight className={`w-4 h-4 transition-transform ${showManualGuide ? 'rotate-90' : ''}`} />
          </button>

          <AnimatePresence>
            {showManualGuide && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden space-y-2 pt-2.5 px-2 text-xs text-muted-foreground font-medium"
              >
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">1</span>
                  <p>Long-press any empty area on your Android phone&apos;s home screen launcher.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">2</span>
                  <p>Tap <strong>Widgets</strong> and scroll down to select <strong>RJ Tracker Pro</strong>.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">3</span>
                  <p>Choose any of the 4 widgets (Daily Progress, Subject Mastery, Exam Countdown, Quick Focus) and drag it to your screen!</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
