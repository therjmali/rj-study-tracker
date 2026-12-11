import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronDown, ChevronUp, BookOpen, ImagePlus, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Subject } from '../../types';
import { formatStudyTime, getLastActiveUnit } from '../../lib/utils';
import { getLastActivity } from '../../lib/topicActivity';
import type { ActivityKind } from '../../lib/topicActivity';
import { isImageAvatar } from '../../lib/avatar';
import {
  fileToWidgetLogoDataUrl,
  stripLeadingEmoji,
  type SubjectLogoChoice,
  type SubjectLogoMode,
  type SubjectLogoShape,
} from '../../lib/widgetConfig';

export const WIDGET_MAX_SUBJECTS = 5;
const KIND_SYMBOL: Record<ActivityKind, string> = { completed: '✓', studied: '▶', revised: '↻' };
const QUICK_EMOJI = ['📘', '🩺', '💊', '🧬', '🫀', '🧠', '🔬', '📝', '🎯', '⭐', '🏥', '🦴'];

export interface SubjectRow {
  subject: Subject;
  pct: number;
  done: number;
  total: number;
  unitId?: string;
  topicId?: string;
  lastLabel: string;
}

export function buildSubjectRow(subject: Subject): SubjectRow {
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

function initialsOf(subject: Subject): string {
  const src = (subject.shortName || subject.name || '').replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!src) return 'S';
  const words = src.split(/\s+/);
  if (!subject.shortName && words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return src.replace(/\s+/g, '').slice(0, 2).toUpperCase();
}

/** What the widget will draw for this subject, given the student's logo choice. */
function SubjectLogoBadge({ subject, shape, choice }: { subject: Subject; shape: SubjectLogoShape; choice?: SubjectLogoChoice }) {
  const isCircle = shape === 'circle' || (shape === 'rounded' && subject.iconShape === 'circle');
  const radiusClass = isCircle ? 'rounded-full' : shape === 'square' ? 'rounded-md' : 'rounded-xl';
  const mode: SubjectLogoMode = choice?.mode ?? 'auto';
  const subjectImg = subject.image || (isImageAvatar(subject.icon) ? subject.icon : undefined);
  const subjectEmoji = !isImageAvatar(subject.icon) ? (subject.icon || '').trim() : '';

  let img: string | undefined;
  let glyph = '';
  if (mode === 'upload' && choice?.data) img = choice.data;
  else if (mode === 'emoji') glyph = (choice?.emoji || '').trim() || subjectEmoji || initialsOf(subject);
  else if (mode === 'initials') glyph = initialsOf(subject);
  else { img = subjectImg; glyph = subjectEmoji || initialsOf(subject); }
  const isEmoji = !!glyph && glyph.codePointAt(0)! > 0x2000;

  return (
    <div
      className={`w-9 h-9 ${radiusClass} flex items-center justify-center shrink-0 overflow-hidden border`}
      style={{ backgroundColor: `${subject.color}28`, borderColor: `${subject.color}60`, color: subject.color }}
    >
      {img ? <img src={img} alt="" className="w-full h-full object-cover" /> : <span className={isEmoji ? 'text-base leading-none' : 'text-[11px] font-black leading-none'}>{glyph}</span>}
    </div>
  );
}

/**
 * Subject widget tab: choose WHICH subjects the widget shows (up to 5, in order) and what logo each one uses —
 * its own logo, an emoji, initials, or a picture you upload just for the widget.
 */
export default function SubjectWidgetPicker({
  subjects,
  selectedIds,
  onChange,
  highlightId,
  subjectMinutesMap,
  logoChoices,
  onLogoChange,
  logoShape,
}: {
  subjects: Subject[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  highlightId?: string;
  subjectMinutesMap?: Map<string, number>;
  logoChoices: Record<string, SubjectLogoChoice>;
  onLogoChange: (subjectId: string, choice: SubjectLogoChoice | null) => void;
  logoShape: SubjectLogoShape;
}) {
  const rows = useMemo(() => new Map(subjects.map(s => [s.id, buildSubjectRow(s)])), [subjects]);
  const valid = selectedIds.filter(id => rows.has(id));
  const full = valid.length >= WIDGET_MAX_SUBJECTS;
  const [editingId, setEditingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const editing = editingId ? subjects.find(s => s.id === editingId) : undefined;
  const editingChoice = editing ? logoChoices[editing.id] : undefined;
  const editingMode: SubjectLogoMode = editingChoice?.mode ?? 'auto';
  const editingHasImage = !!editing && !!(editing.image || isImageAvatar(editing.icon));

  const setMode = (mode: SubjectLogoMode) => {
    if (!editing) return;
    if (mode === 'auto' || mode === 'subject') onLogoChange(editing.id, null);
    else if (mode === 'emoji') onLogoChange(editing.id, { mode, emoji: editingChoice?.emoji || '' });
    else if (mode === 'initials') onLogoChange(editing.id, { mode });
    else if (mode === 'upload') {
      if (editingChoice?.mode === 'upload' && editingChoice.data) return;
      fileRef.current?.click();
    }
  };

  const handleUpload = async (file?: File) => {
    if (!file || !editing) return;
    try {
      const data = await fileToWidgetLogoDataUrl(file);
      onLogoChange(editing.id, { mode: 'upload', data });
      toast.success('Widget logo uploaded');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load image');
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-primary" /> Choose subjects &amp; logos
        </span>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">
          {valid.length}/{WIDGET_MAX_SUBJECTS} · interactive
        </span>
      </div>

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => { void handleUpload(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
        {subjects.map(s => {
          const r = rows.get(s.id)!;
          const idx = valid.indexOf(s.id);
          const on = idx >= 0;
          const subjMins = subjectMinutesMap?.get(s.id) ?? 0;
          const choice = logoChoices[s.id];
          return (
            <div key={s.id} className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${on ? 'bg-primary/10 border-primary/30' : 'bg-card/30 border-border/15'} ${highlightId === s.id ? 'ring-2 ring-primary/60' : ''}`}>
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
                <SubjectLogoBadge subject={s} shape={logoShape} choice={choice} />
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] font-bold text-foreground truncate block">{stripLeadingEmoji(s.name, s.icon)}</span>
                  <span className="block text-[9px] text-muted-foreground truncate">
                    {r.pct}%{subjMins > 0 ? ` · ⏱ ${formatStudyTime(subjMins)}` : ''} · {r.lastLabel}
                  </span>
                </div>
              </button>
              <div className="flex items-center gap-0.5 shrink-0">
                {on && <span className="text-[9px] font-black text-primary mr-0.5">#{idx + 1}</span>}
                {on && (
                  <>
                    <button type="button" onClick={() => move(s.id, -1)} disabled={idx === 0} aria-label="Move up in the widget" className="w-6 h-6 rounded-lg bg-muted/30 flex items-center justify-center disabled:opacity-30"><ChevronUp className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => move(s.id, 1)} disabled={idx === valid.length - 1} aria-label="Move down in the widget" className="w-6 h-6 rounded-lg bg-muted/30 flex items-center justify-center disabled:opacity-30"><ChevronDown className="w-3.5 h-3.5" /></button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setEditingId(cur => (cur === s.id ? null : s.id))}
                  aria-label={`Change widget logo for ${s.name}`}
                  aria-pressed={editingId === s.id}
                  className={`w-6 h-6 rounded-lg flex items-center justify-center transition ${editingId === s.id || choice ? 'bg-primary text-primary-foreground' : 'bg-muted/30 text-muted-foreground'}`}
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {valid.length > 0 && (
        <button type="button" onClick={() => onChange([])} className="text-[10px] font-bold text-muted-foreground underline-offset-2 hover:underline">
          Clear selection
        </button>
      )}

      {editing && (
        <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <SubjectLogoBadge subject={editing} shape={logoShape} choice={editingChoice} />
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-black text-foreground truncate">Widget logo · {stripLeadingEmoji(editing.name, editing.icon)}</p>
              <p className="text-[9.5px] text-muted-foreground">Only changes the home-screen widget, not the app.</p>
            </div>
            <button type="button" onClick={() => setEditingId(null)} aria-label="Close logo editor" className="w-7 h-7 rounded-full bg-muted/40 flex items-center justify-center text-muted-foreground"><X className="w-3.5 h-3.5" /></button>
          </div>

          <div className="grid grid-cols-4 gap-1 p-0.5 rounded-xl bg-muted/25">
            {([['auto', 'Subject logo'], ['emoji', 'Emoji'], ['initials', 'Initials'], ['upload', 'Upload']] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={editingMode === m || (m === 'auto' && editingMode === 'subject')}
                className={`px-1 py-1.5 rounded-lg text-[10px] font-bold truncate transition ${editingMode === m || (m === 'auto' && editingMode === 'subject') ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {(editingMode === 'auto' || editingMode === 'subject') && (
            <p className="text-[10px] text-muted-foreground">
              {editingHasImage ? 'Uses this subject’s own logo image.' : 'This subject has no logo image, so the widget shows its emoji or initials — upload one to use a picture.'}
            </p>
          )}

          {editingMode === 'emoji' && (
            <div className="space-y-1.5">
              <input
                value={editingChoice?.emoji ?? ''}
                maxLength={4}
                onChange={e => onLogoChange(editing.id, { mode: 'emoji', emoji: e.target.value })}
                placeholder="Type or paste an emoji"
                className="w-full h-9 rounded-xl bg-background/60 border border-border/25 px-3 text-base text-center outline-none focus:border-primary/50"
              />
              <div className="flex flex-wrap gap-1">
                {QUICK_EMOJI.map(e => (
                  <button key={e} type="button" onClick={() => onLogoChange(editing.id, { mode: 'emoji', emoji: e })} className="w-8 h-8 rounded-lg bg-muted/30 hover:bg-muted/60 text-base transition">{e}</button>
                ))}
              </div>
            </div>
          )}

          {editingMode === 'upload' && (
            <div className="flex items-center gap-2">
              {editingChoice?.data && <img src={editingChoice.data} alt="" className="w-10 h-10 rounded-xl object-cover border border-border/30" />}
              <button type="button" onClick={() => fileRef.current?.click()} className="h-9 px-3 rounded-xl bg-primary text-primary-foreground text-[11px] font-bold flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> {editingChoice?.data ? 'Replace image' : 'Choose image'}
              </button>
              <button type="button" onClick={() => onLogoChange(editing.id, null)} className="h-9 px-3 rounded-xl bg-muted/40 text-[11px] font-bold text-muted-foreground">Remove</button>
            </div>
          )}
        </div>
      )}

      <p className="text-[10px] text-muted-foreground/70 leading-snug">
        Resize the widget taller on your home screen to show up to {WIDGET_MAX_SUBJECTS} subjects. Each Subject widget can also have its own subjects — long-press it → Reconfigure.
      </p>
    </motion.div>
  );
}
