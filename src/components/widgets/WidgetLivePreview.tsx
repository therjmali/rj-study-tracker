import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Loader2, Moon, Sun, Image as ImageIcon } from 'lucide-react';
import {
  isNativeWidgetPreviewSupported,
  requestNativeWidgetPreview,
  type WidgetType,
} from '../../platform/widgetSync';
import {
  resolveWidgetThemePreview,
  type SubjectLogoChoice,
  type WidgetCustomizationConfig,
} from '../../lib/widgetConfig';
import { formatStudyTime } from '../../lib/utils';
import { isImageAvatar } from '../../lib/avatar';
import { useAppIcon } from '../../platform/appIcon';

/* ── sizes ─────────────────────────────────────────────────────────────────────────────────── */

export interface WidgetSizeOption { id: string; label: string; cols: number; rows: number }

export const WIDGET_SIZE_OPTIONS: Record<WidgetType, WidgetSizeOption[]> = {
  study: [
    { id: '4x1', label: '4×1', cols: 4, rows: 1 },
    { id: '4x2', label: '4×2', cols: 4, rows: 2 },
    { id: '4x3', label: '4×3', cols: 4, rows: 3 },
  ],
  subject: [
    { id: '4x1', label: '4×1', cols: 4, rows: 1 },
    { id: '4x2', label: '4×2', cols: 4, rows: 2 },
    { id: '4x3', label: '4×3', cols: 4, rows: 3 },
    { id: '4x4', label: '4×4', cols: 4, rows: 4 },
  ],
  exam: [
    { id: '4x1', label: '4×1', cols: 4, rows: 1 },
    { id: '4x2', label: '4×2', cols: 4, rows: 2 },
  ],
  focus: [
    { id: '2x1', label: '2×1', cols: 2, rows: 1 },
    { id: '2x2', label: '2×2', cols: 2, rows: 2 },
    { id: '3x2', label: '3×2', cols: 3, rows: 2 },
  ],
};

export const DEFAULT_WIDGET_SIZE: Record<WidgetType, string> = { study: '4x2', subject: '4x3', exam: '4x1', focus: '2x2' };

/** Approximate launcher grid: 4 columns across the screen, ~88dp per row (a 1-row widget is ~72dp tall). */
export function widgetDimsDp(opt: WidgetSizeOption): { wDp: number; hDp: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 392;
  const cell = Math.max(60, Math.min(96, (vw - 54) / 4));
  return { wDp: Math.round(opt.cols * cell), hDp: opt.rows === 1 ? 72 : Math.round(opt.rows * 88) };
}

/* ── data for the web fallback ─────────────────────────────────────────────────────────────── */

export interface FallbackSubject {
  id: string;
  name: string;
  color: string;
  pct: number;
  meta: string;
  emoji: string;
  image?: string;
}

export interface FallbackData {
  todayMinutes: number;
  totalMinutes: number;
  todayTopicsDone: number;
  targetTopics: number;
  streakDays: number;
  syllabusPercent: number;
  timerDisplay: string;
  userName: string;
  userAvatar: string;
  subjects: FallbackSubject[];
  examTitle: string;
  examDaysLeft: number;
  examPace: number;
  hasExam: boolean;
}

/* ── backdrop (what the widget "sits on") ──────────────────────────────────────────────────── */

type Backdrop = 'dark' | 'light' | 'scenic';
const BACKDROPS: Record<Backdrop, string> = {
  dark: 'linear-gradient(160deg,#0b1220,#1a2338)',
  light: 'linear-gradient(160deg,#e9eef8,#cfd9ec)',
  scenic: 'linear-gradient(150deg,#f6a6b8 0%,#f9c9a0 38%,#7fb2e5 78%,#5b6fd6 100%)',
};

interface Props {
  kind: WidgetType;
  config: WidgetCustomizationConfig;
  sizeOption: WidgetSizeOption;
  appTheme: 'light' | 'dark';
  data: FallbackData;
  /** Subjects chosen for the Subject widget (so the native preview matches the picker instantly). */
  subjectIds?: string[];
  subjectLogos?: Record<string, SubjectLogoChoice>;
  /** Bump to force a fresh native render (e.g. after data changed). */
  refreshKey?: number;
}

/** Keys that never need to travel with a preview request (native already holds them). */
function overrideFor(kind: WidgetType, config: WidgetCustomizationConfig, logos?: Record<string, SubjectLogoChoice>): Record<string, unknown> {
  const { customBgImage, ...rest } = config;
  const cfg: Record<string, unknown> = { ...rest };
  if (config.bgMode === 'image' && customBgImage) cfg.customBgData = customBgImage;
  if (kind === 'subject' && logos) cfg.logos = logos;
  return cfg;
}

export default function WidgetLivePreview({ kind, config, sizeOption, appTheme, data, subjectIds, subjectLogos, refreshKey = 0 }: Props) {
  const native = useMemo(() => isNativeWidgetPreviewSupported(), []);
  const [backdrop, setBackdrop] = useState<Backdrop>('scenic');
  const [shot, setShot] = useState<{ url: string; w: number; h: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const { wDp, hDp } = widgetDimsDp(sizeOption);

  // Serialised request: any change in what the widget would look like triggers one debounced native render.
  const requestKey = useMemo(
    () => JSON.stringify([kind, wDp, hDp, overrideFor(kind, config, subjectLogos), subjectIds ?? null, refreshKey]),
    [kind, wDp, hDp, config, subjectLogos, subjectIds, refreshKey],
  );

  useEffect(() => {
    if (!native) return;
    const mine = ++seq.current;
    setLoading(true);
    const timer = setTimeout(() => {
      void requestNativeWidgetPreview({
        kind, wDp, hDp,
        cfg: overrideFor(kind, config, subjectLogos),
        ...(subjectIds ? { subjectIds } : {}),
      } as Parameters<typeof requestNativeWidgetPreview>[0]).then(res => {
        if (mine !== seq.current) return; // a newer request superseded this one
        setLoading(false);
        if (res.ok && res.dataUrl) {
          setShot({ url: res.dataUrl, w: res.w, h: res.h });
          setFailed(false);
        } else {
          setFailed(true);
        }
      });
    }, 110);
    return () => clearTimeout(timer);
    // requestKey captures every input
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native, requestKey]);

  const showFallback = !native || (failed && !shot);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1 p-0.5 rounded-xl bg-muted/30 border border-border/15">
          {([['scenic', ImageIcon], ['dark', Moon], ['light', Sun]] as const).map(([id, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setBackdrop(id)}
              aria-label={`Preview on ${id} background`}
              aria-pressed={backdrop === id}
              className={`w-7 h-6 rounded-lg flex items-center justify-center transition ${backdrop === id ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground'}`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
        <span className="text-[9.5px] font-bold text-muted-foreground flex items-center gap-1.5">
          {loading && <Loader2 className="w-3 h-3 animate-spin" />}
          {native ? (failed && shot ? 'Preview stale — retrying' : 'Live · real widget render') : 'Approximate preview (web)'} · {Math.round(wDp)}×{Math.round(hDp)}dp
        </span>
      </div>

      <div
        className="rounded-3xl p-3 flex items-center justify-center overflow-hidden"
        style={{ background: BACKDROPS[backdrop], minHeight: Math.min(hDp, 380) + 24 }}
      >
        {native && shot && !showFallback ? (
          <img
            src={shot.url}
            alt={`${kind} widget preview`}
            draggable={false}
            style={{ width: wDp, maxWidth: '100%', height: 'auto', display: 'block' }}
          />
        ) : showFallback ? (
          <HtmlFallback kind={kind} config={config} appTheme={appTheme} data={data} wDp={wDp} hDp={hDp} />
        ) : (
          <div style={{ width: wDp, maxWidth: '100%', height: hDp }} className="flex items-center justify-center text-white/70">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}
      </div>
    </div>
  );
}

/* ── web fallback (PWA / browser: widgets can only be added on Android anyway) ─────────────── */

function HtmlFallback({ kind, config, appTheme, data, wDp, hDp }: { kind: WidgetType; config: WidgetCustomizationConfig; appTheme: 'light' | 'dark'; data: FallbackData; wDp: number; hDp: number }) {
  const appIcon = useAppIcon();
  const t = resolveWidgetThemePreview(config, appTheme);
  const alpha = Math.round((config.bgOpacity / 100) * 255).toString(16).padStart(2, '0');
  const bg = `linear-gradient(${config.gradientDir === 'vertical' ? '180deg' : config.gradientDir === 'horizontal' ? '90deg' : '135deg'}, ${t.bgStart}${alpha}, ${t.bgEnd}${alpha})`;
  const photo = config.bgMode === 'image' && config.customBgImage;
  const scale = config.fontScale / 100 * (config.size === 'compact' ? 0.92 : config.size === 'large' ? 1.1 : 1);
  const pill = { backgroundColor: t.light ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)' };
  const tiny = hDp < 100;
  const title = (config.headerTitle || '').trim();
  const pct = Math.min(100, Math.round((data.todayTopicsDone / Math.max(1, data.targetTopics)) * 100));
  const avatarIsImg = isImageAvatar(data.userAvatar);

  let body: ReactNode;
  if (kind === 'study') {
    body = (
      <>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {config.headerIdentity !== 'none' && (
              <div className="w-6 h-6 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[11px]" style={{ background: `linear-gradient(135deg, ${t.primaryStat}, ${t.goalStat})`, color: '#fff' }}>
                {config.headerIdentity === 'app-logo'
                  ? (appIcon?.dataUrl ? <img src={appIcon.dataUrl} alt="" className="w-full h-full object-cover" /> : '🎓')
                  : avatarIsImg ? <img src={data.userAvatar} alt="" className="w-full h-full object-cover" /> : (data.userAvatar || '🎓')}
              </div>
            )}
            <span className="text-[11px] font-black uppercase tracking-wider truncate" style={{ color: t.titleText }}>{title || 'RJ TRACKER PRO'}</span>
          </div>
          {config.showStreak && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ ...pill, color: t.streakText }}>🔥 {data.streakDays}d</span>}
        </div>
        <div className="flex items-end justify-between mt-auto">
          <div>
            {!tiny && <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: t.mutedText }}>TODAY&apos;S STUDY</p>}
            <p className="text-xl font-black leading-tight" style={{ color: t.primaryStat }}>{formatStudyTime(data.todayMinutes)}</p>
          </div>
          <div className="text-right">
            {!tiny && <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: t.mutedText }}>DAILY GOAL</p>}
            <p className="text-sm font-black leading-tight" style={{ color: t.goalStat }}>{data.todayTopicsDone} / {data.targetTopics} Topics</p>
          </div>
        </div>
        {config.showProgressBar && !tiny && (
          <div className="h-1.5 rounded-full overflow-hidden mt-2" style={{ backgroundColor: t.light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${t.primaryStat}, ${t.goalStat})` }} />
          </div>
        )}
        {hDp >= 130 && (
          <div className="flex items-center justify-between text-[9px] mt-1.5 font-bold" style={{ color: t.mutedText }}>
            <span className="truncate">{config.showTotalTime ? `⏱ Total ${formatStudyTime(data.totalMinutes)} · ` : ''}{data.syllabusPercent}% Syllabus</span>
            {config.showCtaFooter && <span style={{ color: t.ctaText }}>Tap to open ⚡</span>}
          </div>
        )}
      </>
    );
  } else if (kind === 'subject') {
    const rows = Math.max(1, Math.min(config.maxRows || 5, Math.floor((hDp - (tiny ? 14 : 38)) / 49)));
    body = (
      <>
        {!tiny && (
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-black uppercase tracking-[0.14em]" style={{ color: t.mutedText }}>{title || 'SUBJECT MASTERY'}</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ ...pill, color: t.goalStat }}>{config.showTotalTime ? `⏱ ${formatStudyTime(data.totalMinutes)} · ` : ''}{data.subjects.length ? Math.round(data.subjects.reduce((a, s) => a + s.pct, 0) / data.subjects.length) : 0}% avg</span>
          </div>
        )}
        <div className="flex-1 flex flex-col justify-center gap-1">
          {data.subjects.slice(0, rows).map(s => (
            <div key={s.id} className="flex items-center gap-2 rounded-2xl px-2 py-1" style={pill}>
              {config.showLogos && (
                <div className={`w-8 h-8 shrink-0 overflow-hidden flex items-center justify-center border ${config.subjectLogoShape === 'circle' ? 'rounded-full' : config.subjectLogoShape === 'square' ? 'rounded-sm' : 'rounded-xl'}`} style={{ borderColor: `${s.color}80`, backgroundColor: `${s.color}28`, color: s.color }}>
                  {s.image ? <img src={s.image} alt="" className="w-full h-full object-cover" /> : <span className="text-sm">{s.emoji}</span>}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2"><span className="text-[11.5px] font-bold truncate" style={{ color: t.titleText }}>{s.name}</span><span className="text-[11px] font-black" style={{ color: t.goalStat }}>{s.pct}%</span></div>
                <p className="text-[9px] truncate" style={{ color: t.mutedText }}>{s.meta}</p>
                {config.showProgressBar && <div className="h-1 rounded-full mt-0.5" style={{ backgroundColor: t.light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}><div className="h-full rounded-full" style={{ width: `${s.pct}%`, background: s.color }} /></div>}
              </div>
            </div>
          ))}
          {data.subjects.length === 0 && <p className="text-[11px] text-center" style={{ color: t.mutedText }}>No subjects yet</p>}
        </div>
      </>
    );
  } else if (kind === 'exam') {
    body = (
      <>
        {hDp >= 78 && <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: t.mutedText }}>EXAM COUNTDOWN</span>}
        <div className="flex items-center justify-between gap-2 mt-auto mb-auto">
          <div className="min-w-0">
            <p className="text-sm font-black truncate" style={{ color: t.titleText }}>{data.hasExam ? data.examTitle : 'No exam scheduled'}</p>
            {config.showPace && <p className="text-[10px]" style={{ color: t.mutedText }}>{data.hasExam ? `⚡ Target: ${data.examPace} topics / day` : 'Add an exam in the app'}</p>}
          </div>
          <span className="text-[13px] font-black px-2.5 py-1 rounded-full shrink-0" style={{ ...pill, color: t.ctaText }}>
            {!data.hasExam ? '—' : config.countdownStyle === 'weeks' && data.examDaysLeft >= 7 ? `${Math.floor(data.examDaysLeft / 7)}w${data.examDaysLeft % 7 ? ` ${data.examDaysLeft % 7}d` : ''}` : data.examDaysLeft > 1 ? `${data.examDaysLeft} Days` : data.examDaysLeft === 1 ? 'Tomorrow' : 'TODAY!'}
          </span>
        </div>
      </>
    );
  } else {
    body = (
      <>
        {hDp >= 104 && (
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: t.mutedText }}>{title || '⚡ FOCUS'}</span>
            {config.showStreak && <span className="text-[10px] font-bold" style={{ color: t.streakText }}>🔥 {data.streakDays}d</span>}
          </div>
        )}
        <div className="flex-1 flex flex-col items-center justify-center">
          <p className="text-2xl font-black" style={{ color: t.primaryStat }}>{formatStudyTime(data.todayMinutes)}</p>
          {hDp >= 84 && <p className="text-[10px]" style={{ color: t.mutedText }}>Today</p>}
        </div>
        {hDp >= 120 && <div className="rounded-xl text-center text-[11px] font-bold py-1.5 text-white" style={{ background: config.accentColor || '#E0764F' }}>{config.buttonLabel || '⏱️ Start Study'}</div>}
      </>
    );
  }

  return (
    <div
      className="relative overflow-hidden flex flex-col"
      style={{
        width: wDp, maxWidth: '100%', height: hDp, padding: tiny ? '7px 12px' : '12px 14px',
        borderRadius: config.cornerRadius, background: bg,
        border: config.showBorder ? `${config.borderWidth}px solid ${t.border}` : 'none',
        fontSize: `${scale}em`,
        fontFamily: 'Roboto, "Noto Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {photo && <img src={config.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover pointer-events-none" style={{ opacity: config.bgOpacity / 100 }} />}
      {photo && <div className="absolute inset-0 pointer-events-none" style={{ background: `rgba(0,0,0,${config.photoDim / 100})` }} />}
      <div className="relative z-10 flex flex-col h-full">{body}</div>
    </div>
  );
}
