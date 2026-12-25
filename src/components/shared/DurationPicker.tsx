import { useEffect, useRef, useState } from 'react';
import { Input } from '@project/components/ui/input';

/** Human-friendly automatic conversion: 30 → "30 min", 60 → "1 h", 70 → "1 h 10 min". */
export function formatAutoDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

/**
 * The ONE duration control: − / instant-live numeric input or big clock / +, with wrapping quick chips.
 * Used by Add Study Time, the topic & revision time card and the session editor, so manual time entry
 * looks and behaves identically everywhere without any extra "Set" step.
 */
const PRESETS = [15, 30, 45, 60, 90, 120];
const label = (m: number) => (m >= 60 ? `${m / 60}h` : `${m}m`);

export default function DurationPicker({ value, onChange, min = 0, max = 720, step = 15, className = '' }: {
  value: number;
  onChange: (minutes: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
}) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));

  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing]);

  const handleDraftChange = (rawText: string) => {
    const clean = rawText.replace(/[^0-9]/g, '');
    if (clean === '') {
      setDraft('');
      return;
    }
    const parsed = parseInt(clean, 10);
    const bounded = Math.min(max, parsed);
    setDraft(String(bounded));
    if (bounded >= Math.max(1, min)) {
      onChange(clamp(bounded));
    }
  };

  const finishTyping = () => {
    const parsed = parseInt(draft, 10);
    if (!isNaN(parsed) && parsed >= Math.max(1, min)) {
      onChange(clamp(parsed));
    }
    setTyping(false);
    setDraft('');
  };

  const stepBy = (delta: number) => {
    const current = typing && draft !== '' ? parseInt(draft, 10) || value : value;
    const next = clamp(current + delta);
    onChange(next);
    if (typing) setDraft(String(next));
  };

  const openCustom = () => {
    setTyping(true);
    setDraft(value > 0 ? String(value) : '');
  };

  const previewMinutes = typing
    ? (draft === '' ? 0 : Math.min(max, parseInt(draft, 10) || 0))
    : value;
  const h = Math.floor(value / 60), m = value % 60;

  return (
    <div className={className}>
      <div className="flex items-center justify-center gap-4">
        <button type="button" aria-label={`Minus ${step} minutes`}
          onPointerDown={e => { if (typing) e.preventDefault(); }}
          onClick={() => stepBy(-step)}
          className="w-11 h-11 rounded-2xl bg-card/60 border border-border/20 flex items-center justify-center text-lg font-bold text-muted-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/25 active:scale-90 transition-all shadow-sm">−</button>

        {typing ? (
          <div className="flex flex-col items-center justify-center min-w-[136px]">
            <div className="flex items-center gap-1.5">
              <Input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                aria-label="Duration in minutes"
                value={draft}
                placeholder="min"
                onChange={e => handleDraftChange(e.target.value)}
                onBlur={finishTyping}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') finishTyping(); }}
                className="h-12 w-24 text-center text-2xl font-black font-mono tabular-nums bg-card/70 border-primary/40 rounded-xl shadow-sm"
              />
              <span className="text-xs font-extrabold text-muted-foreground uppercase tracking-wide">min</span>
            </div>
            <span className="mt-1 text-[11px] font-bold font-mono tabular-nums text-primary">
              = {formatAutoDuration(previewMinutes)}
            </span>
          </div>
        ) : (
          <button type="button" onClick={openCustom} title="Tap to type exact minutes"
            className="flex flex-col items-center justify-center select-none min-w-[128px] px-3 py-1 rounded-xl hover:bg-card/50 active:scale-95 transition-all">
            <span className="flex items-baseline gap-0.5">
              <span className="font-display-digit text-4xl font-black text-foreground tracking-tight leading-none tabular-nums">{h}</span>
              <span className="text-sm font-bold text-muted-foreground/50 mr-1">h</span>
              <span className="font-display-digit text-4xl font-black text-foreground tracking-tight leading-none tabular-nums">{String(m).padStart(2, '0')}</span>
              <span className="text-sm font-bold text-muted-foreground/50">m</span>
            </span>
            <span className="text-[10px] font-bold text-muted-foreground/75 font-mono tabular-nums mt-0.5">
              {formatAutoDuration(value)}
            </span>
          </button>
        )}

        <button type="button" aria-label={`Plus ${step} minutes`}
          onPointerDown={e => { if (typing) e.preventDefault(); }}
          onClick={() => stepBy(step)}
          className="w-11 h-11 rounded-2xl bg-card/60 border border-border/20 flex items-center justify-center text-lg font-bold text-muted-foreground hover:bg-secondary/10 hover:text-secondary hover:border-secondary/25 active:scale-90 transition-all shadow-sm">+</button>
      </div>

      <div className="flex justify-center gap-1.5 mt-3 flex-wrap">
        {PRESETS.map(p => (
          <button key={p} type="button" onClick={() => { onChange(clamp(p)); setTyping(false); setDraft(''); }}
            className={`text-[10px] font-bold px-3 py-1.5 rounded-full border transition-all active:scale-95 ${value === p ? 'bg-primary/15 border-primary/30 text-primary shadow-[0_0_8px_hsl(var(--primary)/0.2)]' : 'bg-card/30 border-border/15 text-muted-foreground hover:border-primary/20'}`}>
            {label(p)}
          </button>
        ))}
        <button type="button" onClick={() => { if (typing) finishTyping(); else openCustom(); }}
          className={`text-[10px] font-bold px-3 py-1.5 rounded-full border transition-all active:scale-95 ${typing ? 'bg-chart-4/15 border-chart-4/30 text-chart-4' : 'bg-card/30 border-border/15 text-muted-foreground hover:border-chart-4/20'}`}>
          ✏️ Custom
        </button>
      </div>
    </div>
  );
}
