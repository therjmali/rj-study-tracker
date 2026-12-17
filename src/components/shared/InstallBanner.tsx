import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, X, Smartphone } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { useIsPwaMode, useInstallPrompt } from '../../hooks/usePwa';

export default function InstallBanner({ suppressed = false }: { suppressed?: boolean }) {
  const isPwa = useIsPwaMode();
  const { canInstall, triggerInstall } = useInstallPrompt();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem('nursetrack-install-dismissed') === 'true'; } catch { return false; }
  });

  if (isPwa || dismissed || suppressed) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem('nursetrack-install-dismissed', 'true'); } catch {}
  };

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 80, opacity: 0 }}
        className="fixed bottom-[136px] left-3 right-3 sm:bottom-[86px] sm:left-6 sm:right-auto sm:w-80 z-40
          rounded-xl border border-border/30 bg-card/95 backdrop-blur-xl p-3.5 shadow-lg shadow-foreground/5"
      >
        <button type="button" onClick={dismiss} className="absolute top-1 right-1 w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted/50" aria-label="Dismiss install banner">
          <X className="w-4 h-4 text-muted-foreground" />
        </button>
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0 pr-5">
            <p className="text-xs font-bold text-foreground">Install RJ Tracker</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
              {isIOS
                ? 'Tap Share, then "Add to Home Screen"'
                : 'Install for offline access and a native experience'}
            </p>
            <div className="flex flex-wrap gap-2 mt-2">
              {canInstall && (
                <Button size="sm" onClick={triggerInstall} className="gap-1 text-xs min-h-[40px] px-3">
                  <Download className="w-3.5 h-3.5" /> Install
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={dismiss} className="text-xs min-h-[40px] px-3">
                Not now
              </Button>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
