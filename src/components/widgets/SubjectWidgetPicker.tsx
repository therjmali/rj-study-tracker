import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronDown, ChevronUp, Plus, ArrowRight, BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import type { Subject } from '../../types';
import { formatStudyTime, getLastActiveUnit } from '../../lib/utils';
import { getLastActivity } from '../../lib/topicActivity';
import type { ActivityKind } from '../../lib/topicActivity';
import { isImageAvatar } from '../../lib/avatar';
import { stripLeadingEmoji, type WidgetCustomizationConfig, type WidgetThemeMeta } from '../../lib/widgetConfig';

export const WIDGET_MAX_SUBJECTS = 5;
const KIND_SYMBOL: Record<ActivityKind, string> = { completed: '✓', studied: '▶', revised: '↻' };

interface Row {
  subject: Subject;
  pct: number;
  done: number;
  total: number;
  unitId?: string;
  topicId?: string;
  lastLabel: string;
}

function buildRow(subject: Subject): Row {
  let done = 0, total = 0;
  subject.units.forEach(u => u.subTopics.forEach(t => { total++; if (t.completed) done++; }));
  const last = getLastActivity(subject);
  const unit = (last && subject.units.find(u => u.id === last.unitId)) || getLastActiveUnit(subject);
  return {
    subject, done, total,
    pct: total > 0 ? Math.round((done / total) * 100) : 0,
    unitId: unit?.id, topicId: last?.topicId,
    lastLabel: last ? `${KIND_SYMBOL[last.kind]} ${last.topicName}` : (unit ? unit.name.replace(/^Unit\s+\d+\s*:\s*/i, '') : 'Not started'),
  };
}

function SubjectLogoBadge({
  subject,
  shape,
}: {
  subject: Subject;
  shape: 'rounded' | 'circle';
}) {
  const isCircle = shape === 'circle' || subject.iconShape === 'circle';
  const radiusClass = isCircle ? 'rounded-full' : 'rounded-xl';
  const imgSrc = subject.image || (isImageAvatar(subject.icon) ? subject.icon : undefined);
  const emoji = !isImageAvatar(subject.icon) ? (subject.icon || '').trim() : '';
  const fallback = emoji || subject.shortName.slice(0, 2).toUpperCase();

  return (
    <div
      className={`w-9 h-9 ${radiusClass} flex items-center justify-center shrink-0 overflow-hidden border`}
      style={{
        backgroundColor: `${subject.color}28`,
        borderColor: `${subject.color}60`,
        color: subject.color,
      }}
    >
      {imgSrc ? (
        <img src={imgSrc} alt="" className="w-full h-full object-cover" />
      ) : (
        <span className={emoji ? 'text-base leading-none' : 'text-[11px] font-black leading-none'}>
          {fallback}
        </span>
      )}
    </div>
  );
}

/**
 * Subject widget tab: pick WHICH subjects the home-screen widget shows (up to 5, in order),
 * see a live themed preview with Subject Logos + Total Spend Time, and tap a row to resume.
 */
export default function SubjectWidgetPicker({
  subjects,
  selectedIds,
  onChange,
  onOpenUnit,
  onPin,
  pinned,
  highlightId,
  subjectMinutesMap,
  totalMinutes = 0,
  widgetConfig,
  themePreview,
}: {
  subjects: Subject[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  onOpenUnit?: (subjectId: string, unitId?: string, topicId?: string) => void;
  onPin: () => void;
  pinned: boolean;
  highlightId?: string;
  subjectMinutesMap?: Map<string, number>;
  totalMinutes?: number;
  widgetConfig?: WidgetCustomizationConfig;
  themePreview?: WidgetThemeMeta;
}) {
  const rows = useMemo(() => new Map(subjects.map(s => [s.id, buildRow(s)])), [subjects]);
  const valid = selectedIds.filter(id => rows.has(id));
  const chosen = valid.map(id => rows.get(id)!);
  const full = valid.length >= WIDGET_MAX_SUBJECTS;

  const toggle = (id: string) => {
    if (valid.includes(id)) onChange(valid.filter(x => x !== id));
    else if (full) toast.error(`A widget shows up to ${WIDGET_MAX_SUBJECTS} subjects — remove one first`);
    else onChange([...valid, id]);
  };

  const move = (id: string, dir: -1 | 1) => {
    const i = valid.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= valid.length) return;
    const next = valid.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const logoShape = widgetConfig?.subjectLogoShape ?? 'rounded';
  const showTotal = widgetConfig?.showTotalTime ?? true;
  const showBar = widgetConfig?.showProgressBar ?? true;
  const opacity = (widgetConfig?.bgOpacity ?? 96) / 100;
  const radius = widgetConfig?.cornerRadius ?? 24;
  const isLight = themePreview?.light ?? false;
  const titleColor = themePreview?.titleText ?? '#F1F5F9';
  const mutedColor = themePreview?.mutedText ?? '#94A3B8';
  const goalColor = themePreview?.goalStat ?? '#34D399';
  const ctaColor = themePreview?.ctaText ?? '#E0764F';
  const borderColor = themePreview?.border ?? '#334155';
  const useCustomBgImg = widgetConfig?.bgMode === 'image' && !!widgetConfig?.customBgImage;

  const avgPct = chosen.length ? Math.round(chosen.reduce((a, r) => a + r.pct, 0) / chosen.length) : 0;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-primary" /> Subject widget
        </span>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">
          {valid.length}/{WIDGET_MAX_SUBJECTS} · Interactive
        </span>
      </div>

      {/* Live themed preview matching Android SubjectWidgetProvider */}
      <div
        className="relative overflow-hidden shadow-xl p-3.5"
        style={{
          borderRadius: `${radius}px`,
          border: widgetConfig?.showBorder !== false ? `1px solid ${borderColor}` : 'none',
          background: useCustomBgImg
            ? `linear-gradient(135deg, ${themePreview?.bgStart ?? '#1B1F27'}c8, ${themePreview?.bgEnd ?? '#12161E'}d8)`
            : `linear-gradient(135deg, ${themePreview?.bgStart ?? '#1B1F27'}, ${themePreview?.bgEnd ?? '#12161E'})`,
          opacity,
        }}
      >
        {useCustomBgImg && (
          <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
        )}
        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[9.5px] font-black uppercase tracking-[0.14em]" style={{ color: mutedColor }}>
              SUBJECT MASTERY
            </span>
            <span
              className="text-[9.5px] font-bold px-2 py-0.5 rounded-full border shrink-0"
              style={{
                backgroundColor: isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)',
                borderColor: isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.12)',
                color: goalColor,
              }}
            >
              {chosen.length
                ? `${showTotal && totalMinutes > 0 ? `⏱ ${formatStudyTime(totalMinutes)} · ` : ''}${avgPct}% avg`
                : '—'}
            </span>
          </div>

          {chosen.length === 0 ? (
            <p className="text-[11px] py-3 text-center" style={{ color: mutedColor }}>
              No subjects chosen — the widget follows your last active subject.
              <br />
              <span className="opacity-75">Pick up to {WIDGET_MAX_SUBJECTS} below.</span>
            </p>
          ) : (
            <div className="space-y-1.5">
              {chosen.map(r => {
                const subjMins = subjectMinutesMap?.get(r.subject.id) ?? 0;
                const cleanName = stripLeadingEmoji(r.subject.name, r.subject.icon);
                return (
                  <button
                    key={r.subject.id}
                    type="button"
                    onClick={() => onOpenUnit?.(r.subject.id, r.unitId, r.topicId)}
                    className="w-full text-left rounded-2xl px-2.5 py-2 transition active:scale-[0.99] flex items-center gap-2.5"
                    style={{
                      backgroundColor: isLight ? 'rgba(15,23,42,0.045)' : 'rgba(255,255,255,0.05)',
                    }}
                  >
                    <SubjectLogoBadge subject={r.subject} shape={logoShape} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-bold truncate" style={{ color: titleColor }}>
                          {cleanName}
                        </span>
                        <span className="text-[10.5px] font-black shrink-0" style={{ color: goalColor }}>
                          {r.pct}%
                        </span>
                      </div>
                      <p className="text-[9px] font-medium truncate mt-0.5" style={{ color: mutedColor }}>
                        {r.done}/{r.total}
                        {showTotal && subjMins > 0 ? ` · ⏱ ${formatStudyTime(subjMins)}` : ''}
                        {` · ${r.lastLabel}`}
                      </p>
                      {showBar && (
                        <div className="w-full h-1 rounded-full overflow-hidden mt-1" style={{ backgroundColor: isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${r.pct}%`,
                              background: `linear-gradient(90deg, ${r.subject.color}, ${goalColor})`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {widgetConfig?.showCtaFooter !== false && (
            <div className="flex items-center justify-between text-[9px] mt-2 font-semibold" style={{ color: mutedColor }}>
              <span>Tap a row → resume where you last worked</span>
              <span className="font-bold" style={{ color: ctaColor }}>⚡ Resume ›</span>
            </div>
          )}
        </div>
      </div>

      {/* Choose & order */}
      <div>
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1.5">Choose subjects</p>
        <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
          {subjects.map(s => {
            const r = rows.get(s.id)!;
            const idx = valid.indexOf(s.id);
            const on = idx >= 0;
            const subjMins = subjectMinutesMap?.get(s.id) ?? 0;
            return (
              <div key={s.id} className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${on ? 'bg-primary/10 border-primary/30' : 'bg-card/30 border-border/15'} ${highlightId === s.id ? 'ring-2 ring-primary/50' : ''}`}>
                <button
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-pressed={on}
                  aria-label={`${on ? 'Remove' : 'Add'} ${s.name} ${on ? 'from' : 'to'} the widget`}
                  className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition ${on ? 'bg-primary border-primary text-primary-foreground' : 'border-border/40 text-transparent'}`}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => toggle(s.id)} className="flex-1 min-w-0 text-left flex items-center gap-2">
                  <SubjectLogoBadge subject={s} shape={logoShape} />
                  <div className="min-w-0 flex-1">
                    <span className="text-[11px] font-bold text-foreground truncate block">{stripLeadingEmoji(s.name, s.icon)}</span>
                    <span className="block text-[9px] text-muted-foreground truncate">
                      {r.pct}%{subjMins > 0 ? ` · ⏱ ${formatStudyTime(subjMins)}` : ''} · {r.lastLabel}
                    </span>
                  </div>
                </button>
                {on && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span className="text-[9px] font-black text-primary mr-1">#{idx + 1}</span>
                    <button type="button" onClick={() => move(s.id, -1)} disabled={idx === 0} aria-label="Move up in the widget" className="w-6 h-6 rounded-lg bg-muted/30 flex items-center justify-center disabled:opacity-25"><ChevronUp className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => move(s.id, 1)} disabled={idx === valid.length - 1} aria-label="Move down in the widget" className="w-6 h-6 rounded-lg bg-muted/30 flex items-center justify-center disabled:opacity-25"><ChevronDown className="w-3.5 h-3.5" /></button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {valid.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="text-[10px] font-bold text-muted-foreground mt-1.5 underline-offset-2 hover:underline">
            Clear selection
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onPin}
          className="flex-1 h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
        >
          {pinned ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {pinned ? 'Widget Requested — Tap to Request Again' : 'Pin Subject Widget to Home Screen'}
        </button>
        {chosen[0] && onOpenUnit && (
          <button
            type="button"
            onClick={() => onOpenUnit(chosen[0].subject.id, chosen[0].unitId, chosen[0].topicId)}
            className="h-10 px-3 rounded-2xl bg-muted/40 hover:bg-muted/60 text-foreground text-xs font-bold flex items-center gap-1 transition-all"
            title="Open where you last worked in the first subject"
          >
            <span>Launch</span><ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <p className="text-[10px] text-muted-foreground/70 leading-snug">
        Subject logos replace short-name text badges automatically. Resize taller on your home screen to show up to 5 subjects.
      </p>
    </motion.div>
  );
}
