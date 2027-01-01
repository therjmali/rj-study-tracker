import { motion } from 'framer-motion';
import { Check, SkipForward } from 'lucide-react';
import type { TopicStatus } from '../../types';

interface Props {
  status?: TopicStatus;
  completed?: boolean;
  /** 'dot' = tiny dot only, 'sm' = small pill, 'md' = medium pill */
  size?: 'dot' | 'sm' | 'md';
  showLabel?: boolean;
  className?: string;
}

const CONFIG: Record<string, {
  label: string;
  dotClass: string;
  pillBg: string;
  pillText: string;
  glowClass: string;
}> = {
  complete: {
    label: 'Done',
    dotClass: 'bg-secondary',
    pillBg: 'bg-secondary/14 border-secondary/35 rj-status-done-pill',
    pillText: 'text-secondary',
    glowClass: 'shadow-[0_0_10px_hsl(var(--secondary)/0.32)]',
  },
  in_process: {
    label: 'Active',
    dotClass: 'bg-chart-4',
    pillBg: 'bg-chart-4/14 border-chart-4/35',
    pillText: 'text-chart-4',
    glowClass: 'shadow-[0_0_10px_hsl(var(--chart-4)/0.28)]',
  },
  incomplete: {
    label: 'Pending',
    dotClass: 'bg-muted-foreground/35',
    pillBg: 'bg-muted/30 border-border/25',
    pillText: 'text-muted-foreground',
    glowClass: '',
  },
  skipped: {
    label: 'Skipped',
    dotClass: 'bg-destructive/65',
    pillBg: 'bg-destructive/10 border-destructive/25',
    pillText: 'text-destructive',
    glowClass: '',
  },
};

/** Live orbital progress ring SVG used by Studying / Active status states. */
export function LiveOrbitalGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
      <svg viewBox="0 0 18 18" className="w-full h-full animate-spin-slow">
        <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" />
        <path d="M9 2 A7 7 0 0 1 16 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className="absolute w-1.5 h-1.5 rounded-full bg-current animate-soft-pulse" />
    </span>
  );
}

/** Shared live status icon for Todo/Pending, Studying/In Progress, and Done/Complete controls. */
export function StatusOptionGlyph({ status, active = false, size = 'sm' }: { status: 'incomplete' | 'pending' | 'in_process' | 'complete'; active?: boolean; size?: 'sm' | 'md' }) {
  const box = size === 'md' ? 'w-6 h-6' : 'w-4 h-4';
  const check = size === 'md' ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5';
  const dot = size === 'md' ? 'w-2 h-2' : 'w-1.5 h-1.5';

  if (status === 'complete') {
    return (
      <span
        aria-hidden="true"
        className={`${box} rounded-full flex items-center justify-center transition-colors shrink-0 ${
          active ? 'bg-secondary text-secondary-foreground shadow-[0_0_10px_hsl(var(--secondary)/0.35)]' : 'border border-muted-foreground/35 text-muted-foreground/50'
        }`}
      >
        <Check className={check} strokeWidth={3.2} />
      </span>
    );
  }
  if (status === 'in_process') {
    return active ? (
      <LiveOrbitalGlyph className={`${box} text-chart-4`} />
    ) : (
      <span aria-hidden="true" className={`${box} rounded-full border-2 border-dashed border-muted-foreground/40 flex items-center justify-center shrink-0`}>
        <span className={`${dot} rounded-full bg-muted-foreground/40`} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${box} rounded-full border-2 flex items-center justify-center shrink-0 ${
        active ? 'border-foreground/65' : 'border-muted-foreground/35'
      }`}
    >
      <span className={`${dot} rounded-full ${active ? 'bg-foreground/75' : 'bg-transparent'}`} />
    </span>
  );
}

/**
 * Ultra-premium topic status indicator — live orbital progress, luminous done crest, or clean dot.
 */
export default function TopicStatusBadge({ status, completed, size = 'sm', showLabel = true, className = '' }: Props) {
  const effectiveStatus: string = status || (completed ? 'complete' : 'incomplete');
  const cfg = CONFIG[effectiveStatus] || CONFIG.incomplete;

  if (size === 'dot') {
    return (
      <span className={`relative inline-flex items-center justify-center w-2.5 h-2.5 shrink-0 ${className}`} title={cfg.label}>
        {effectiveStatus === 'in_process' && (
          <span className="absolute inset-0 rounded-full bg-chart-4/40 animate-ping" />
        )}
        <motion.span
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          className={`w-2 h-2 rounded-full ${cfg.dotClass} ${cfg.glowClass}`}
        />
      </span>
    );
  }

  const iconSize = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';
  const textSize = size === 'md' ? 'text-[11px]' : 'text-[10px]';
  const px = size === 'md' ? 'px-2.5 py-1' : 'px-2 py-0.5';

  return (
    <motion.span
      initial={{ scale: 0.88, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 25 }}
      className={`relative overflow-hidden inline-flex items-center gap-1.5 ${px} rounded-full border ${cfg.pillBg} ${cfg.glowClass} ${className}`}
    >
      {effectiveStatus === 'complete' && (
        <span className={`inline-flex items-center justify-center rounded-full bg-secondary text-secondary-foreground p-0.5 shrink-0`}>
          <Check className={size === 'md' ? 'w-2.5 h-2.5' : 'w-2 h-2'} strokeWidth={3.2} />
        </span>
      )}
      {effectiveStatus === 'in_process' && (
        <LiveOrbitalGlyph className={`${iconSize} ${cfg.pillText}`} />
      )}
      {effectiveStatus === 'incomplete' && (
        <span className="w-2 h-2 rounded-full border border-muted-foreground/55 shrink-0" />
      )}
      {effectiveStatus === 'skipped' && (
        <SkipForward className={`${iconSize} ${cfg.pillText}`} />
      )}
      {showLabel && (
        <span className={`${textSize} font-bold ${cfg.pillText} uppercase tracking-wider leading-none`}>
          {cfg.label}
        </span>
      )}
    </motion.span>
  );
}
