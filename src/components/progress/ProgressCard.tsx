import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Flame, Share2, TrendingDown, TrendingUp, Trophy, Target, Sparkles, CalendarDays, ChevronRight, BarChart3, Activity } from 'lucide-react';
import { toast } from 'sonner';
import type { DailyLog, DbStudySession, StudyGoals, Subject } from '../../types';
import { PERIODS, buildReport, deltaLabel, fmtMinutes, verdict, type PeriodId } from '../../lib/progressReport';
import { Input } from '@project/components/ui/input';
import { getLocalDateStr, formatStudyTime, getEffectiveDayMinutes } from '../../lib/utils';
import { useCountUp } from '../../hooks/useCountUp';
import { completionsOn } from '../../lib/topicActivity';

interface Props {
  subjects: Subject[];
  dailyLogs: DailyLog[];
  studyGoals: StudyGoals;
  dbSessions?: DbStudySession[];
  onOpenCalendar?: (date?: string) => void;
}

const KEY = 'rj-progress-period-v1';

function load(): { period: PeriodId; from: string; to: string } {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (p && PERIODS.some(x => x.id === p.period)) return { period: p.period, from: p.from ?? '', to: p.to ?? '' };
  } catch { /* ignore */ }
  return { period: 'today', from: '', to: '' };
}

function Ring({ pct, size = 112 }: { pct: number; size?: number }) {
  const stroke = 9, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={stroke} />
      <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#fff" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.min(1, pct / 100)) }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} />
    </svg>
  );
}

function MiniRing({ value, max, size = 46, color }: { value: number; max: number; size?: number; color: string }) {
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const stroke = 4.5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - pct);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted) / 0.25)" strokeWidth={stroke} />
      <motion.circle
        cx={size / 2} cy={size / 2} r={r}
        fill="none" stroke={color} strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={{ strokeDashoffset: circumference }}
        animate={{ strokeDashoffset: offset }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

function Delta({ now, before, unit }: { now: number; before: number; unit: string }) {
  const d = deltaLabel(now, before);
  if (d.up === null) return <span className="text-[10px] font-semibold text-muted-foreground">vs {unit}: {d.text}</span>;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${d.up ? 'text-emerald-600' : 'text-destructive'}`}>
      {d.up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}{d.text} <span className="font-semibold text-muted-foreground">vs {unit}</span>
    </span>
  );
}

/**
 * Merged Ultra-Premium Command Shelf: Progress Card + Today's Goals
 * Unifies the comprehensive progress breakdown, period filters, and live goal tracking into one cohesive shelf.
 */
export default function ProgressCard({ subjects, dailyLogs, studyGoals, dbSessions, onOpenCalendar }: Props) {
  const init = useRef(load()).current;
  const [period, setPeriod] = useState<PeriodId>(init.period);
  const [showGraph, setShowGraph] = useState<boolean>(() => {
    try { const g = localStorage.getItem('rj-progress-graph-v1'); return g === null ? true : g === '1'; } catch { return true; }
  });
  const [graphKind, setGraphKind] = useState<'bar' | 'line'>('bar');
  const [graphMetric, setGraphMetric] = useState<'minutes' | 'topics'>('minutes');
  const [activeBarIdx, setActiveBarIdx] = useState<number | null>(null);
  const today = getLocalDateStr();
  const [from, setFrom] = useState(init.from || '');
  const [to, setTo] = useState(init.to || today);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ period, from, to })); } catch { /* ignore */ } }, [period, from, to]);
  useEffect(() => { try { localStorage.setItem('rj-progress-graph-v1', showGraph ? '1' : '0'); } catch { /* ignore */ } }, [showGraph]);
  useEffect(() => { setActiveBarIdx(null); }, [period, from, to, graphMetric, graphKind]);

  const report = useMemo(
    () => buildReport({ subjects, dailyLogs, dbSessions, goals: studyGoals }, period, period === 'custom' ? { from: from || to, to: to || today } : undefined),
    [subjects, dailyLogs, dbSessions, studyGoals, period, from, to, today],
  );
  const v = verdict(report);
  const shownMinutes = useCountUp(report.minutes, 900, 0);
  const subjectTotal = report.subjects.reduce((a, s) => a + s.minutes, 0) || 1;
  const prevUnit = period === 'today' ? 'yesterday' : period === 'yesterday' ? 'day before' : 'previous';

  // Live Today's Goals Tracking
  const { todayTopicsDone, todayMinutes } = useMemo(() => {
    let topics = 0;
    subjects.forEach(s => s.units.forEach(u => u.subTopics.forEach(t => {
      topics += completionsOn(t, today);
    })));
    const mins = getEffectiveDayMinutes(subjects, dailyLogs, today, dbSessions);
    return { todayTopicsDone: topics, todayMinutes: mins };
  }, [subjects, dailyLogs, today, dbSessions]);

  const targetTopics = studyGoals.dailyTopics || 5;
  const targetMinutes = Math.round((studyGoals.dailyHours || 3) * 60);
  const topicPct = Math.min(100, Math.round((todayTopicsDone / targetTopics) * 100));
  const timePct = Math.min(100, Math.round((todayMinutes / targetMinutes) * 100));
  const animatedTopicPct = useCountUp(topicPct, 1000, 200);
  const animatedTimePct = useCountUp(timePct, 1000, 200);
  const allGoalsMet = todayTopicsDone >= targetTopics && todayMinutes >= targetMinutes;
  const [sharing, setSharing] = useState(false);

  const generateProgressCardJpg = async (): Promise<Blob | null> => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 700;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Background Gradient
    const grad = ctx.createLinearGradient(0, 0, 1200, 700);
    grad.addColorStop(0, '#1c1612');
    grad.addColorStop(0.5, '#2e1913');
    grad.addColorStop(1, '#120f0e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 700);

    // Decorative glow
    const radial = ctx.createRadialGradient(900, 150, 20, 900, 150, 450);
    radial.addColorStop(0, 'rgba(180, 69, 43, 0.45)');
    radial.addColorStop(1, 'rgba(180, 69, 43, 0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, 1200, 700);

    // Outer border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 4;
    ctx.strokeRect(30, 30, 1140, 640);

    // Header Brand
    ctx.fillStyle = '#cf5a3c';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('RJ TRACKER PRO ✦ STUDY COMMAND CENTER', 70, 90);

    // Title & Subtitle
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 48px system-ui, sans-serif';
    ctx.fillText(report.title || 'Study Progress Report', 70, 155);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '500 24px system-ui, sans-serif';
    ctx.fillText(report.subtitle || 'Personal Performance & Mastery', 70, 195);

    // Left Section - Circular Progress
    const centerX = 230;
    const centerY = 390;
    const radius = 120;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 20;
    ctx.stroke();

    // Progress Arc
    const score = Math.max(0, Math.min(100, report.score || 0));
    const startAngle = -0.5 * Math.PI;
    const endAngle = startAngle + (score / 100) * 2 * Math.PI;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, startAngle, endAngle);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 20;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Center Score Text
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 64px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${score}%`, centerX, centerY + 18);
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.fillText('OF GOAL', centerX, centerY + 50);

    // Center Stats
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 68px monospace';
    ctx.fillText(fmtMinutes(report.minutes), 420, 340);

    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(`studied · ${report.topics} topic${report.topics === 1 ? '' : 's'} completed`, 420, 390);

    // Right Tiles
    const tileX = 810;
    // Tile 1: Streak
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(tileX, 250, 320, 100);
    ctx.fillStyle = '#fb923c';
    ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.fillText(`🔥 ${report.streak || 1} Days`, tileX + 25, 305);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillText('ACTIVE STUDY STREAK', tileX + 25, 335);

    // Tile 2: Today Goals
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(tileX, 375, 320, 100);
    ctx.fillStyle = allGoalsMet ? '#34d399' : '#38bdf8';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(allGoalsMet ? '⭐ All Goals Met!' : `🎯 ${todayTopicsDone}/${targetTopics} Topics`, tileX + 25, 430);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillText(`TIME: ${formatStudyTime(todayMinutes)} / ${formatStudyTime(targetMinutes)}`, tileX + 25, 460);

    // Bottom Footer
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.font = '500 18px system-ui, sans-serif';
    ctx.fillText('Generated with RJ Tracker Pro — Private Offline Nursing & Exam Study Tracker', 70, 620);

    return new Promise(resolve => {
      canvas.toBlob(blob => resolve(blob), 'image/jpeg', 0.95);
    });
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    toast.loading('Generating progress card JPG…', { id: 'share-img' });
    try {
      const blob = await generateProgressCardJpg();
      const text = [
        `📊 ${report.title} · ${report.subtitle}`,
        `⏱ ${fmtMinutes(report.minutes)} studied · ✅ ${report.topics} topics · 🎯 ${report.score}% of goal`,
        allGoalsMet ? '🏆 Daily Goals Crushed!' : `🎯 Today: ${todayTopicsDone}/${targetTopics} topics · ${formatStudyTime(todayMinutes)}/${formatStudyTime(targetMinutes)}`,
        report.streak ? `🔥 ${report.streak}-day streak` : '',
      ].filter(Boolean).join('\n');

      if (blob) {
        const filename = `RJ-Study-Progress-${today}.jpg`;
        const isNativePlatform = typeof (window as any).Capacitor !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.();
        if (isNativePlatform) {
          const { saveAndShare } = await import('../../platform/native');
          await saveAndShare(filename, blob);
          toast.success('✨ Progress card JPG shared!', { id: 'share-img' });
          return;
        }

        const file = new File([blob], filename, { type: 'image/jpeg' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'My Study Progress', text });
          toast.success('Shared successfully!', { id: 'share-img' });
          return;
        }

        // Web download fallback
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('📷 Progress card JPG saved to Downloads!', { id: 'share-img' });
      } else {
        if (navigator.share) await navigator.share({ text });
        else { await navigator.clipboard.writeText(text); toast.success('Summary copied to clipboard', { id: 'share-img' }); }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        toast.error('Could not export progress image', { id: 'share-img' });
      } else {
        toast.dismiss('share-img');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <section id="progress-card" aria-label="Progress and Goals shelf" className="rounded-3xl overflow-hidden border border-border/20 shadow-lg shadow-primary/10 scroll-mt-20">
      {/* ── Hero ── */}
      <div className="relative text-primary-foreground p-4 sm:p-5" style={{ background: 'linear-gradient(135deg, color-mix(in srgb, hsl(var(--primary)) 62%, #000) 0%, color-mix(in srgb, hsl(var(--primary)) 52%, #000) 55%, color-mix(in srgb, hsl(var(--secondary)) 58%, #000) 130%)' }}>
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(120% 90% at 100% 0%, rgba(255,255,255,0.22), transparent 55%)' }} />
        <div className="relative flex items-center justify-between gap-2 mb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-80 flex items-center gap-1.5">
              <span>Progress &amp; Goals Shelf</span>
              {allGoalsMet && <span className="bg-amber-400/30 text-amber-200 text-[10px] px-1.5 py-0.5 rounded-full font-bold">Goals Met ⭐</span>}
            </p>
            <p className="text-[15px] font-extrabold leading-tight truncate">{report.title}</p>
            <p className="text-[11px] opacity-85 truncate">{report.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowGraph(v => !v)}
            aria-pressed={showGraph}
            aria-label="Toggle range graph"
            className={`h-9 px-3 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 active:scale-90 transition-all shrink-0 ${
              showGraph ? 'bg-white text-[#1d1d1f] shadow-md' : 'bg-white/20 text-primary-foreground hover:bg-white/30'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>
          <button onClick={share} disabled={sharing} aria-label="Share progress card image" className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center active:scale-90 transition-all shrink-0 disabled:opacity-50"><Share2 className="w-4 h-4" /></button>
        </div>

        {/* period chips */}
        <div role="tablist" aria-label="Period" className="relative flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1 mb-3">
          {PERIODS.map(p => {
            const on = p.id === period;
            return (
              <button key={p.id} role="tab" aria-selected={on} onClick={() => setPeriod(p.id)}
                className={`shrink-0 px-3 h-8 rounded-full text-[11px] font-bold transition-all active:scale-95 ${on ? 'bg-white text-[#1d1d1f] shadow-md' : 'bg-white/15 text-primary-foreground hover:bg-white/25'}`}>
                {p.label}
              </button>
            );
          })}
        </div>

        {period === 'custom' && (
          <div className="relative flex items-center gap-2 mb-3">
            <Input type="date" aria-label="From date" value={from || report.from} max={to || today} onChange={e => setFrom(e.target.value)}
              className="flex-1 min-w-0 h-9 rounded-xl bg-white/90 text-[#1d1d1f] text-[12px] font-semibold px-2.5 border-0 font-mono" />
            <span className="text-[11px] font-bold opacity-80">to</span>
            <Input type="date" aria-label="To date" value={to} min={from || undefined} max={today} onChange={e => setTo(e.target.value)}
              className="flex-1 min-w-0 h-9 rounded-xl bg-white/90 text-[#1d1d1f] text-[12px] font-semibold px-2.5 border-0 font-mono" />
          </div>
        )}

        <div className="relative flex items-center gap-4">
          <div className="relative shrink-0">
            <Ring pct={report.score} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[26px] font-black font-mono leading-none">{report.score}<span className="text-[13px]">%</span></span>
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-85 mt-0.5">of goal</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenCalendar?.(today)}
            className="min-w-0 flex-1 text-left cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open Today's Study Time below Calendar in Stats"
          >
            <p className="text-[34px] sm:text-[38px] font-black font-mono leading-none tabular-nums">{fmtMinutes(shownMinutes)}</p>
            <p className="text-[11px] font-semibold opacity-90 mt-1">studied · {report.topics} topic{report.topics === 1 ? '' : 's'} completed</p>
            <p className="text-[11px] opacity-90 mt-1.5 leading-snug">{v.emoji} {v.line}</p>
          </button>
        </div>
      </div>

      {/* ── Body ── */}
      <div className="bg-card p-4 space-y-4">
        {/* ═══ MERGED SECTION: TODAY'S GOALS COMMAND STRIP ═══ */}
        <button
          type="button"
          onClick={() => onOpenCalendar?.(today)}
          className="w-full text-left rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/5 via-accent/5 to-secondary/5 p-3.5 relative overflow-hidden hover:border-primary/40 active:scale-[0.99] transition-all cursor-pointer"
          aria-label="Open Today's progress in Calendar"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                <Target className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-[11px] font-black text-foreground uppercase tracking-wider leading-none truncate">Today's Goals Status</h4>
                <p className="text-[10px] text-muted-foreground font-medium mt-0.5 truncate">Tap to view daily log in Calendar</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {allGoalsMet ? (
                <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  <span>Met</span>
                </span>
              ) : (
                <span className="text-[10px] font-bold text-muted-foreground hidden sm:inline">
                  {todayTopicsDone >= targetTopics ? '✅ Topics Met' : `${targetTopics - todayTopicsDone} left`}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 border border-primary/25 px-2 py-0.5 text-[10px] font-extrabold text-primary">
                <CalendarDays className="w-3 h-3" /> Calendar <ChevronRight className="w-3 h-3" />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            {/* Topic target ring */}
            <div className="flex items-center gap-2.5 bg-background/50 rounded-xl p-2 border border-border/15">
              <div className="relative">
                <MiniRing value={todayTopicsDone} max={targetTopics} color="hsl(var(--primary))" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] font-black text-primary font-mono">{animatedTopicPct}%</span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-black text-foreground font-mono leading-none">
                  {todayTopicsDone}<span className="text-muted-foreground text-[10px]">/{targetTopics}</span>
                </p>
                <p className="text-[10px] text-muted-foreground font-semibold mt-0.5">Topics Target</p>
              </div>
            </div>

            {/* Time target ring */}
            <div className="flex items-center gap-2.5 bg-background/50 rounded-xl p-2 border border-border/15">
              <div className="relative">
                <MiniRing value={todayMinutes} max={targetMinutes} color="hsl(var(--secondary))" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] font-black text-secondary font-mono">{animatedTimePct}%</span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-black text-foreground font-mono leading-none truncate">
                  {formatStudyTime(todayMinutes)}<span className="text-muted-foreground text-[10px]">/{formatStudyTime(targetMinutes)}</span>
                </p>
                <p className="text-[10px] text-muted-foreground font-semibold mt-0.5">Study Hours Target</p>
              </div>
            </div>
          </div>
        </button>

        {/* ═══ PERIOD STATS GRID ═══ */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { k: 'Study time', v: fmtMinutes(report.minutes), sub: report.goalMinutes ? `goal ${fmtMinutes(report.goalMinutes)}` : '', d: report.prev ? { n: report.minutes, b: report.prev.minutes } : null },
            { k: 'Topics', v: String(report.topics), sub: report.goalTopics ? `goal ${report.goalTopics}` : '', d: report.prev ? { n: report.topics, b: report.prev.topics } : null },
            { k: 'Active days', v: `${report.activeDays}/${report.days}`, sub: report.avgPerActiveDay ? `${fmtMinutes(report.avgPerActiveDay)} avg` : '', d: null },
          ].map(t => (
            <div key={t.k} className="rounded-2xl border border-border/20 bg-muted/20 px-2.5 py-2.5 text-center">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">{t.k}</p>
              <p className="text-[17px] font-black font-mono text-foreground leading-tight mt-0.5">{t.v}</p>
              <p className="text-[10px] text-muted-foreground min-h-[12px]">{t.sub}</p>
              {t.d && <div className="mt-0.5"><Delta now={t.d.n} before={t.d.b} unit={prevUnit} /></div>}
            </div>
          ))}
        </div>

        {/* Interactive Graph Option (works for Today, Yesterday, 1 week, 30 days & Custom ranges) */}
        {showGraph && (() => {
          const seriesPts = report.days > 1
            ? report.series
            : report.subjects.length > 0
              ? report.subjects.slice(0, 7).map(s => ({ label: s.name.slice(0, 6), minutes: s.minutes, topics: s.topics, from: report.from, to: report.to }))
              : report.series;
          const valOf = (p: { minutes: number; topics: number }) => graphMetric === 'minutes' ? p.minutes : p.topics;
          const maxVal = Math.max(1, ...seriesPts.map(valOf));
          const activePt = activeBarIdx !== null && seriesPts[activeBarIdx] ? seriesPts[activeBarIdx] : null;
          const nPts = seriesPts.length;
          const svgW = 300;
          const svgH = 92;
          const lineCoords = seriesPts.map((p, i) => {
            const x = nPts <= 1 ? svgW / 2 : (i / (nPts - 1)) * (svgW - 16) + 8;
            const y = svgH - 12 - ((valOf(p) / maxVal) * (svgH - 22));
            return { x, y, p, i };
          });
          const polyPath = lineCoords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
          const areaPath = lineCoords.length > 0
            ? `${polyPath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${svgH - 8} L ${lineCoords[0].x.toFixed(1)} ${svgH - 8} Z`
            : '';

          return (
            <div className="rounded-2xl border border-border/20 bg-muted/15 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">
                    {report.days > 1
                      ? `${graphMetric === 'minutes' ? 'Study time' : 'Topics'} per ${report.series.length < report.days ? 'period' : 'day'}`
                      : report.subjects.length > 0
                        ? `Subject ${graphMetric === 'minutes' ? 'study time' : 'topics'} breakdown`
                        : `${report.title} breakdown`}
                  </p>
                  {activePt ? (
                    <p className="text-[11px] font-bold text-primary mt-0.5">
                      {activePt.label}: {fmtMinutes(activePt.minutes)} · {activePt.topics} topic{activePt.topics === 1 ? '' : 's'}
                    </p>
                  ) : report.best ? (
                    <p className="text-[10px] font-semibold text-muted-foreground inline-flex items-center gap-1 mt-0.5">
                      <Trophy className="w-3 h-3 text-chart-4" /> Best {fmtMinutes(report.best.minutes)}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-1">
                  <div className="inline-flex rounded-xl bg-muted/40 p-0.5 border border-border/20 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setGraphMetric('minutes')}
                      className={`px-2 py-1 rounded-lg transition-all ${graphMetric === 'minutes' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
                    >
                      Time
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphMetric('topics')}
                      className={`px-2 py-1 rounded-lg transition-all ${graphMetric === 'topics' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
                    >
                      Topics
                    </button>
                  </div>
                  <div className="inline-flex rounded-xl bg-muted/40 p-0.5 border border-border/20 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setGraphKind('bar')}
                      aria-label="Bar chart view"
                      className={`p-1 rounded-lg transition-all ${graphKind === 'bar' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphKind('line')}
                      aria-label="Trend line chart view"
                      className={`p-1 rounded-lg transition-all ${graphKind === 'line' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
                    >
                      <Activity className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {graphKind === 'bar' ? (
                <>
                  <div className="flex items-end gap-[4px] h-24 pt-1" role="img" aria-label="Progress bar graph">
                    {seriesPts.map((p, i) => {
                      const val = valOf(p);
                      const isSel = activeBarIdx === i;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setActiveBarIdx(isSel ? null : i)}
                          className="flex-1 min-w-0 flex flex-col items-center justify-end h-full focus:outline-none"
                          title={`${p.label}: ${fmtMinutes(p.minutes)} · ${p.topics} topics`}
                        >
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(val > 0 ? 8 : 3, (val / maxVal) * 100)}%` }}
                            transition={{ duration: 0.45, delay: Math.min(i * 0.015, 0.35), ease: [0.22, 1, 0.36, 1] }}
                            className={`w-full rounded-t-md transition-all ${
                              val > 0
                                ? isSel
                                  ? 'bg-primary ring-2 ring-primary/40'
                                  : 'bg-gradient-to-t from-primary to-primary/60'
                                : 'bg-muted/50'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-[4px]">
                    {seriesPts.map((p, i) => (
                      <span key={i} className={`flex-1 min-w-0 text-center text-[10px] font-semibold truncate ${activeBarIdx === i ? 'text-primary font-black' : 'text-muted-foreground'}`}>
                        {seriesPts.length > 16 && i % 3 ? '' : p.label}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-24 overflow-visible" role="img" aria-label="Progress trend graph">
                    <defs>
                      <linearGradient id="rj-progress-area-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    {areaPath && <path d={areaPath} fill="url(#rj-progress-area-grad)" />}
                    {polyPath && <path d={polyPath} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                    {lineCoords.map(c => (
                      <g key={c.i} onClick={() => setActiveBarIdx(activeBarIdx === c.i ? null : c.i)} className="cursor-pointer">
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={activeBarIdx === c.i ? 5 : 3.2}
                          fill={activeBarIdx === c.i ? 'hsl(var(--primary))' : 'hsl(var(--card))'}
                          stroke="hsl(var(--primary))"
                          strokeWidth="2"
                        />
                      </g>
                    ))}
                  </svg>
                  <div className="flex gap-[4px]">
                    {seriesPts.map((p, i) => (
                      <span key={i} className={`flex-1 min-w-0 text-center text-[10px] font-semibold truncate ${activeBarIdx === i ? 'text-primary font-black' : 'text-muted-foreground'}`}>
                        {seriesPts.length > 16 && i % 3 ? '' : p.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* subjects */}
        {report.subjects.length > 0 && (
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground mb-1.5">Where your time went</p>
            <div className="flex h-2.5 rounded-full overflow-hidden bg-muted/40">
              {report.subjects.filter(s => s.minutes > 0).map(s => (
                <motion.div key={s.id} initial={{ width: 0 }} animate={{ width: `${(s.minutes / subjectTotal) * 100}%` }} transition={{ duration: 0.7 }} style={{ backgroundColor: s.color }} title={s.name} />
              ))}
            </div>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              {report.subjects.slice(0, 6).map(s => (
                <li key={s.id} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="font-semibold text-foreground truncate">{s.name}</span>
                  <span className="ml-auto font-mono font-bold text-muted-foreground shrink-0">{fmtMinutes(s.minutes)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-between rounded-2xl bg-muted/20 border border-border/20 px-3 py-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-foreground"><Flame className="w-4 h-4 text-orange-500" /> {report.streak}-day streak</span>
          <span className="text-[11px] text-muted-foreground font-medium">{report.sessions} session{report.sessions === 1 ? '' : 's'} logged</span>
        </div>
      </div>
    </section>
  );
}
