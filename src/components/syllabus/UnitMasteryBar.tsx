import { memo } from 'react';
import { Check, RotateCw, Trophy } from 'lucide-react';
import type { RevisionKey } from '../../types';
import type { UnitMasteryStats } from '../../lib/unitStats';

interface Props {
  mastery: UnitMasteryStats;
  subjectColor?: string;
  variant?: 'hero' | 'compact';
  /** In hero mode, tapping an R1..R4 pill filters to topics needing that round. */
  activeRevisionFilter?: RevisionKey | null;
  onSelectRevisionFilter?: (key: RevisionKey | null) => void;
  /** Optional quick action when tapping "Revise R1" in hero mode with completed topics. */
  onQuickRevisionAction?: (round: RevisionKey) => void;
}

/**
 * Unified Dual-Track Progress & R1–R4 Revision Mastery Bar.
 * Uses GPU-friendly width transitions and semantic theme tokens for zero flicker across all themes.
 */
const UnitMasteryBar = memo(function UnitMasteryBar({
  mastery,
  subjectColor,
  variant = 'hero',
  activeRevisionFilter,
  onSelectRevisionFilter,
  onQuickRevisionAction,
}: Props) {
  const {
    total,
    completed,
    inProcess,
    remaining,
    completionPct,
    inProcessPct,
    rounds,
    anyRevisionStarted,
    completedRoundsCount,
    allRevisionsComplete,
    activeRound,
    activeRoundStat,
  } = mastery;

  const doneColor = completionPct >= 100
    ? 'hsl(var(--secondary))'
    : (subjectColor || 'hsl(var(--secondary))');

  if (variant === 'compact') {
    const showRevRow = completed > 0 || anyRevisionStarted;
    return (
      <div className="space-y-1.5">
        {/* Track 1: Divided First-Pass Study Progress */}
        <div
          className="relative h-[6px] w-full rounded-full overflow-hidden flex"
          style={{ background: 'hsl(var(--border) / 0.45)' }}
          role="img"
          aria-label={`${completed} complete, ${inProcess} in process, ${remaining} remaining out of ${total}`}
        >
          {completionPct > 0 && (
            <div
              className="h-full transition-[width] duration-500 ease-out"
              style={{ width: `${completionPct}%`, backgroundColor: doneColor }}
            />
          )}
          {inProcessPct > 0 && (
            <div
              className="h-full transition-[width] duration-500 ease-out"
              style={{ width: `${inProcessPct}%`, backgroundColor: 'hsl(var(--chart-4))' }}
            />
          )}
        </div>

        {/* Track 2: Unified Revision R1..R4 Divided Pipeline + Compact Percentages */}
        {showRevRow && (
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground/80 shrink-0">
              {allRevisionsComplete
                ? <Trophy className="w-2.5 h-2.5 text-secondary" />
                : <RotateCw className="w-2.5 h-2.5 opacity-70" />}
              {allRevisionsComplete ? 'R1–4' : activeRound}
            </span>
            <div className="grid grid-cols-4 gap-1 flex-1 min-w-0">
              {rounds.map((r) => (
                <div
                  key={r.key}
                  className="flex flex-col gap-0.5 min-w-0"
                  title={`${r.key}: ${r.done}/${total} (${r.pct}%)${r.inProcess > 0 ? ` · ${r.inProcess} ongoing` : ''}`}
                >
                  <div
                    className="h-[4px] w-full rounded-full overflow-hidden flex"
                    style={{ background: 'hsl(var(--border) / 0.35)' }}
                  >
                    {r.pct > 0 && (
                      <div
                        className="h-full rounded-full transition-[width] duration-500 ease-out"
                        style={{
                          width: `${r.pct}%`,
                          backgroundColor: r.isComplete ? 'hsl(var(--secondary))' : 'hsl(var(--primary))',
                        }}
                      />
                    )}
                    {r.inProcessPct > 0 && (
                      <div
                        className="h-full transition-[width] duration-500 ease-out"
                        style={{ width: `${r.inProcessPct}%`, backgroundColor: 'hsl(var(--chart-4))' }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
            <span
              className="text-[10px] font-mono font-bold tabular-nums shrink-0"
              style={{
                color: allRevisionsComplete
                  ? 'hsl(var(--secondary))'
                  : anyRevisionStarted
                    ? 'hsl(var(--primary))'
                    : 'hsl(var(--muted-foreground))',
              }}
            >
              {allRevisionsComplete
                ? '100%'
                : anyRevisionStarted
                  ? `${activeRoundStat.pct}%`
                  : '0%'}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Hero variant — inside UnitDetailView Hero Card
  const revHeadline = allRevisionsComplete
    ? 'R1–R4 MASTERED · 100%'
    : anyRevisionStarted
      ? `${activeRound} REVISION · ${activeRoundStat.pct}%`
      : completed > 0
        ? 'READY FOR R1 REVISION'
        : 'REVISION · 0%';

  return (
    <div
      className="mt-3.5 rounded-2xl p-3 border space-y-2.5"
      style={{
        background: 'hsl(var(--muted) / 0.14)',
        borderColor: 'hsl(var(--border) / 0.25)',
      }}
    >
      {/* Top Divided First-Pass Study Progress Header + Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="uppercase tracking-wider text-foreground/80 font-black">Study Progress</span>
            <span className="inline-flex items-center gap-1 text-secondary">
              <span className="w-1.5 h-1.5 rounded-full bg-secondary inline-block" />
              {completed} Done
            </span>
            {inProcess > 0 && (
              <span className="inline-flex items-center gap-1 text-chart-4">
                <span className="w-1.5 h-1.5 rounded-full bg-chart-4 inline-block" />
                {inProcess} Active
              </span>
            )}
            {remaining > 0 && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40 inline-block" />
                {remaining} Left
              </span>
            )}
          </div>
          <span className="font-mono font-black text-xs tabular-nums text-foreground shrink-0">{completionPct}%</span>
        </div>

        {/* Divided Track: Done | Active | Left */}
        <div
          className="h-2 w-full rounded-full overflow-hidden flex gap-[1.5px]"
          style={{ background: 'hsl(var(--border) / 0.35)' }}
          role="img"
          aria-label={`Study progress: ${completionPct}% complete, ${inProcessPct}% in process`}
        >
          {completionPct > 0 && (
            <div
              className="h-full rounded-l-full transition-[width] duration-500 ease-out"
              style={{
                width: `${completionPct}%`,
                background: 'hsl(var(--secondary))',
                borderRadius: inProcessPct === 0 && remaining === 0 ? '9999px' : undefined,
              }}
            />
          )}
          {inProcessPct > 0 && (
            <div
              className="h-full transition-[width] duration-500 ease-out"
              style={{
                width: `${inProcessPct}%`,
                background: 'hsl(var(--chart-4))',
              }}
            />
          )}
        </div>
      </div>

      {/* Revision Mastery R1..R4 Divided Strip */}
      <div className="pt-1 border-t border-border/15 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {allRevisionsComplete ? (
              <Trophy className="w-3.5 h-3.5 text-secondary shrink-0" />
            ) : (
              <RotateCw className="w-3 h-3 text-primary shrink-0" />
            )}
            <span className="text-[10px] font-black tracking-wider uppercase text-foreground/85 truncate">
              {revHeadline}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {completedRoundsCount > 0 && (
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-secondary/15 text-secondary">
                {completedRoundsCount}/4 Rounds
              </span>
            )}
            {onQuickRevisionAction && completed > 0 && !activeRoundStat.isComplete && (
              <button
                type="button"
                onClick={() => onQuickRevisionAction(activeRound)}
                className="text-[10px] font-black px-2 py-0.5 rounded-md bg-primary/12 text-primary border border-primary/25 hover:bg-primary/20 active:scale-95 transition-all"
              >
                Mark Remaining {activeRound}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {rounds.map((r) => {
            const isActiveFilter = activeRevisionFilter === r.key;
            const isCurrentFocus = !allRevisionsComplete && r.key === activeRound;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => onSelectRevisionFilter?.(isActiveFilter ? null : r.key)}
                aria-pressed={isActiveFilter}
                title={`${r.key}: ${r.done}/${total} revised (${r.pct}%) — Tap to filter topics needing ${r.key}`}
                className={`text-left rounded-xl px-2 py-1.5 border transition-all duration-150 active:scale-95 ${
                  isActiveFilter
                    ? 'border-primary ring-1 ring-primary/35 bg-primary/12'
                    : r.isComplete
                      ? 'border-secondary/35 bg-secondary/10 hover:bg-secondary/15'
                      : isCurrentFocus
                        ? 'border-primary/30 bg-card/70 hover:bg-card'
                        : 'border-border/20 bg-card/40 hover:bg-card/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[10px] font-black font-mono ${
                    r.isComplete ? 'text-secondary' : isActiveFilter || isCurrentFocus ? 'text-primary' : 'text-foreground/75'
                  }`}>
                    {r.key}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold tabular-nums text-foreground/80">
                    {r.isComplete ? <Check className="w-2.5 h-2.5 text-secondary" /> : `${r.pct}%`}
                  </span>
                </div>
                <div
                  className="mt-1 h-[3.5px] w-full rounded-full overflow-hidden flex"
                  style={{ background: 'hsl(var(--border) / 0.35)' }}
                >
                  {r.pct > 0 && (
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{
                        width: `${r.pct}%`,
                        background: r.isComplete ? 'hsl(var(--secondary))' : 'hsl(var(--primary))',
                      }}
                    />
                  )}
                  {r.inProcessPct > 0 && (
                    <div
                      className="h-full transition-[width] duration-500 ease-out"
                      style={{ width: `${r.inProcessPct}%`, background: 'hsl(var(--chart-4))' }}
                    />
                  )}
                </div>
                <div className="mt-0.5 text-[10px] font-mono text-muted-foreground/80 leading-none truncate">
                  {r.done}/{total}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export default UnitMasteryBar;
