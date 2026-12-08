import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Smile } from 'lucide-react';
import type { AppState } from '../../types';
import { clearLikelyAutoMoods, findLikelyAutoMoods } from '../../lib/moodCleanup';

/** Offers to clear the "Okay" moods that older versions filled in automatically. Nothing happens without a tap. */
export default function MoodCleanupCard({ appState, onImport }: { appState: AppState; onImport: (s: AppState) => void }) {
  const candidates = useMemo(() => findLikelyAutoMoods(appState.dailyLogs), [appState.dailyLogs]);
  const [confirming, setConfirming] = useState(false);
  if (candidates.length === 0) return null;

  const first = candidates[0].date, last = candidates[candidates.length - 1].date;
  const run = () => {
    const before = appState;
    const { logs, cleared } = clearLikelyAutoMoods(appState.dailyLogs);
    onImport({ ...appState, dailyLogs: logs, lastUpdated: new Date().toISOString() });
    setConfirming(false);
    toast.success(`Cleared ${cleared} automatic mood${cleared === 1 ? '' : 's'}`, { action: { label: 'Undo', onClick: () => onImport(before) }, duration: 8000 });
  };

  return (
    <div className="rounded-2xl border border-border/20 bg-card p-3.5 space-y-2.5" data-testid="mood-cleanup">
      <div className="flex items-center gap-2">
        <Smile className="w-4 h-4 text-primary" />
        <p className="text-[12px] font-bold text-foreground">Automatic “Okay” moods</p>
      </div>
      <p className="text-[10.5px] text-muted-foreground leading-relaxed">
        Older versions marked days you never rated as “Okay” ({candidates.length} day{candidates.length === 1 ? '' : 's'}, {first} → {last}, none with a note).
        If you did not choose them, clear them — moods you picked yourself on days with a note are kept.
      </p>
      {confirming ? (
        <div className="flex gap-2">
          <button onClick={run} className="flex-1 text-[11px] font-bold py-2 rounded-xl bg-primary text-primary-foreground">Yes, clear {candidates.length}</button>
          <button onClick={() => setConfirming(false)} className="px-3 text-[11px] font-bold py-2 rounded-xl bg-muted text-muted-foreground">Cancel</button>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} className="w-full text-[11px] font-bold py-2 rounded-xl bg-primary/10 text-primary">Clear automatic moods…</button>
      )}
    </div>
  );
}
