/**
 * App-level cloud guardrails.
 *
 *  1. First contact with an account that already has data → ask before mixing.
 *  2. Data changed by another device → the sync engine has ALREADY swapped it into the running app (in place,
 *     no reload — the screen, open sheets and the session stay exactly as they are). All that is left to do
 *     here is a short, quiet confirmation.
 */
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, Cloud, Loader2, Smartphone, Sparkles } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { toast } from 'sonner';
import { resolveFirstSync, useSyncState } from '../../platform/cloud/syncEngine';

/** Sections that hold study progress (as opposed to look-and-feel settings) earn a visible confirmation. */
const STUDY_KEYS = new Set([
  'nursing-tracker-v6', 'nursing-dbsessions-v1', 'nursetrack-todos', 'nursetrack-calendar-notes', 'nursing-reminders-v1',
  'nursing-gamification-v2', 'nursing-store-v1', 'nursing-coins-v1', 'nursing-history-v1', 'nursing-trash-v1',
]);
const TOAST_GAP_MS = 20_000;
let lastToastAt = 0;

export default function CloudGate() {
  const sync = useSyncState();
  const [busy, setBusy] = useState<'merge' | 'cloud' | 'device' | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<number | null>(null);

  useEffect(() => {
    const onApplied = (event: Event) => {
      const detail = (event as CustomEvent<{ reason?: string; keys?: string[] }>).detail;
      if (detail?.reason === 'restore') return; // the Sync Center confirms restores itself
      const keys = detail?.keys ?? [];
      if (!keys.some(key => STUDY_KEYS.has(key))) return;   // look-and-feel settings change silently
      const now = Date.now();
      if (now - lastToastAt < TOAST_GAP_MS) return;          // never nag during a busy sync
      lastToastAt = now;
      toast.success('☁️ Updated from your other device', { id: 'cloud-applied', duration: 2500 });
    };
    window.addEventListener('rj:cloud-data-applied', onApplied);
    return () => window.removeEventListener('rj:cloud-data-applied', onApplied);
  }, []);

  const choose = async (choice: 'merge' | 'cloud' | 'device') => {
    setBusy(choice);
    try {
      const result = await resolveFirstSync(choice);
      if (result.ok) {
        toast.success(choice === 'merge' ? 'Merged — nothing was lost' : choice === 'cloud' ? 'Cloud copy downloaded' : 'This device uploaded');
      } else {
        toast.error(result.error || 'Sync did not finish. You can retry from Cloud sync.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <AnimatePresence>
        {sync.needsChoice && dismissedVersion !== sync.needsChoice.remoteVersion && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-foreground/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-6"
          >
            <motion.div
              initial={{ y: 30, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 20, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="w-full max-w-md rounded-3xl border border-border/25 bg-card shadow-2xl overflow-hidden"
            >
              <div className="p-5 pb-4">
                <div className="flex items-center gap-2.5 mb-3">
                  <span className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                    <Cloud className="w-5 h-5 text-primary" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">First sync</p>
                    <h2 className="font-heading text-lg text-foreground leading-tight">This account already has data</h2>
                  </div>
                </div>
                <p className="text-[12px] text-muted-foreground leading-relaxed">
                  The cloud holds <strong className="text-foreground">{sync.needsChoice.remoteSections} synced sections</strong> (version {sync.needsChoice.remoteVersion}),
                  and this device has <strong className="text-foreground">{sync.needsChoice.localSections}</strong>.
                  Merging keeps both — subjects, topics, sessions and notes are combined and you can review every conflict afterwards.
                </p>
              </div>

              <div className="px-4 pb-4 space-y-2">
                <button
                  onClick={() => choose('merge')}
                  disabled={busy !== null}
                  className="w-full flex items-center gap-3 rounded-2xl border-2 border-primary/40 bg-primary/8 px-4 py-3 text-left active:scale-[0.99] transition-transform disabled:opacity-60"
                >
                  <span className="w-9 h-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                    {busy === 'merge' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowLeftRight className="w-4 h-4" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 text-[13px] font-bold text-foreground">Merge both <Sparkles className="w-3 h-3 text-primary" /></span>
                    <span className="block text-[10.5px] text-muted-foreground mt-0.5">Recommended. Nothing is deleted; conflicts are listed.</span>
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => choose('cloud')}
                    disabled={busy !== null}
                    className="rounded-2xl border border-border/25 bg-card/40 px-3 py-2.5 text-left active:scale-[0.99] transition-transform disabled:opacity-60"
                  >
                    <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-foreground">
                      {busy === 'cloud' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5 text-primary" />} Use cloud
                    </span>
                    <span className="block text-[10px] text-muted-foreground mt-0.5">Replace this device with the server copy.</span>
                  </button>
                  <button
                    onClick={() => choose('device')}
                    disabled={busy !== null}
                    className="rounded-2xl border border-border/25 bg-card/40 px-3 py-2.5 text-left active:scale-[0.99] transition-transform disabled:opacity-60"
                  >
                    <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-foreground">
                      {busy === 'device' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Smartphone className="w-3.5 h-3.5 text-primary" />} Use device
                    </span>
                    <span className="block text-[10px] text-muted-foreground mt-0.5">Make this device the cloud copy.</span>
                  </button>
                </div>

                <Button variant="ghost" size="sm" onClick={() => { setBusy(null); setDismissedVersion(sync.needsChoice?.remoteVersion ?? null); }} className="w-full h-8 text-[10.5px] text-muted-foreground">
                  Decide later
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
