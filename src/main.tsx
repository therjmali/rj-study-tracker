import { StrictMode, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { createRoot } from 'react-dom/client';
import { installHScroll } from './platform/hscroll';
import { ErrorBoundary } from 'react-error-boundary';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './fonts.css';
import './index.css';
import './liquid-glass.css';
import App from './App';
import PlatformHost from './components/platform/PlatformHost';
import PasswordResetHost from './components/auth/PasswordResetHost';
import {
  allowUnsafeEmptySession, bootStorage, getStorageReadFailure, retryBootStorage,
} from './platform/storage';
import { registerServiceWorker } from './platform/pwa';
import { applyAppIcon, syncNativeIconOnBoot } from './platform/appIcon';
import { installNativeActionDrain } from './platform/nativeActions';
import { installFocusLog } from './platform/focusLog';
import { installNativeBridge } from './platform/native';
import { scheduleDailySnapshot, type SnapshotMeta } from './platform/snapshots';
import { initializeCloudAuth, resolveAuthIfStuck, seedCloudAuthFromCache } from './platform/cloud/authStore';
import { captureRecoveryFromLocation } from './platform/cloud/passwordReset';
import { startConnectivity } from './platform/connectivity';
import { scheduleUpdateCheck } from './platform/updater';
import { initPerformance } from './platform/perf';
import { rotateSkinOnOpen } from './lib/appSkins';
import { applyThemeToDocument } from './lib/antigemThemeStore';
import { applyZoom, zoomPagePoint } from './platform/zoom';
import { downloadCrashBackup, getYesterdaySnapshot, restoreYesterdaySnapshot } from './lib/crashRecovery';

const queryClient = new QueryClient();

// A password-reset e-mail link opens the app with credentials in the address. Take them out of the URL before anything
// (router, history, screenshots) can see them; <PasswordResetHost /> then shows the reset screen.
captureRecoveryFromLocation();

function RuntimeErrorFallback({ error }: { error: Error }) {
  const [snap, setSnap] = useState<SnapshotMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void getYesterdaySnapshot().then(setSnap);
  }, []);

  const handleExport = () => {
    try {
      const count = downloadCrashBackup();
      setStatus(`Exported ${count} local entries.`);
    } catch {
      setStatus('Export failed.');
    }
  };

  const handleRestore = async () => {
    setBusy(true);
    setStatus(null);
    const res = await restoreYesterdaySnapshot();
    if (res.ok) {
      location.reload();
      return;
    }
    setBusy(false);
    setStatus(res.error || 'Could not restore snapshot.');
  };

  return (
    <div className="fixed inset-0 grid place-items-center bg-background p-4">
      <div className="w-full max-w-xl rounded-2xl border border-border border-t-4 border-t-red-600 bg-card p-5 text-card-foreground shadow-lg">
        <h3 className="mb-2 text-base font-bold">Something went wrong</h3>
        <p className="mb-3 text-xs text-muted-foreground leading-relaxed">
          Your data is safe on this device. Export a backup, restore a recent safety copy, or reload to try again.
        </p>
        <pre className="overflow-auto rounded-xl border-l-4 border-red-600 bg-red-50 dark:bg-red-950/40 p-3 font-mono text-xs text-red-900 dark:text-red-200 max-h-40">{error.message}</pre>
        {status && <p className="mt-2 text-xs font-semibold text-primary">{status}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Export my data
          </button>
          <button
            type="button"
            onClick={handleRestore}
            disabled={busy}
            className="min-h-[44px] rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            {busy ? 'Restoring…' : snap ? `Restore ${snap.date} copy` : "Restore yesterday's copy"}
          </button>
          <button
            type="button"
            onClick={() => location.reload()}
            className="min-h-[44px] rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

function StorageRecoveryScreen({
  initialError,
  onRecovered,
}: {
  initialError: string | null;
  onRecovered: () => void;
}) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmUnsafe, setConfirmUnsafe] = useState(false);

  const handleRetry = async () => {
    setBusy(true);
    setStatus(null);
    const ok = await retryBootStorage(10000);
    setBusy(false);
    if (ok) {
      onRecovered();
      return;
    }
    const next = getStorageReadFailure();
    setError(next.error);
    setStatus('Database still could not be read. Try restarting the app or device.');
  };

  const handleExport = () => {
    try {
      const count = downloadCrashBackup();
      setStatus(`Exported ${count} readable entries.`);
    } catch {
      setStatus('Export failed.');
    }
  };

  const handleRestore = async () => {
    setBusy(true);
    setStatus(null);
    const res = await restoreYesterdaySnapshot();
    if (res.ok) {
      location.reload();
      return;
    }
    setBusy(false);
    setStatus(res.error || 'No readable snapshot available.');
  };

  return (
    <div className="fixed inset-0 grid place-items-center bg-background p-4">
      <div className="w-full max-w-xl rounded-2xl border border-border border-t-4 border-t-amber-600 bg-card p-5 text-card-foreground shadow-xl space-y-4">
        <div>
          <h2 className="text-base font-bold text-foreground">Storage recovery mode</h2>
          <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
            The local study database failed to load at startup, so saving is paused to protect your existing data from being overwritten by an empty session.
          </p>
        </div>
        {error && (
          <pre className="overflow-auto rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs text-foreground max-h-28">{error}</pre>
        )}
        {status && <p className="text-xs font-semibold text-primary">{status}</p>}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRetry}
            disabled={busy}
            className="min-h-[44px] rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
          >
            {busy ? 'Retrying…' : 'Retry loading'}
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground"
          >
            Export readable data
          </button>
          <button
            type="button"
            onClick={handleRestore}
            disabled={busy}
            className="min-h-[44px] rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground disabled:opacity-50"
          >
            Restore yesterday&apos;s copy
          </button>
        </div>
        <div className="pt-2 border-t border-border/50">
          {!confirmUnsafe ? (
            <button
              type="button"
              onClick={() => setConfirmUnsafe(true)}
              className="min-h-[44px] text-xs font-semibold text-muted-foreground underline"
            >
              Open anyway without database (may start empty)
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-destructive font-semibold">Warning: saving will be re-enabled and may overwrite stored data.</span>
              <button
                type="button"
                onClick={() => { allowUnsafeEmptySession(); onRecovered(); }}
                className="min-h-[44px] rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-bold text-destructive"
              >
                Confirm &amp; continue
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function startBackgroundServices() {
  applyAppIcon();
  installHScroll(); // fade hint on every sideways-scrolling row
  syncNativeIconOnBoot();
  installFocusLog();
  installNativeBridge();
  installNativeActionDrain();
  registerServiceWorker();
  scheduleDailySnapshot();
  // Background work — never blocks the first paint.
  void initializeCloudAuth().catch(() => undefined);
  startConnectivity();
  initPerformance();
  scheduleUpdateCheck();
  window.setTimeout(resolveAuthIfStuck, 4000);
}

function RootShell() {
  const initialFailure = getStorageReadFailure();
  const [blocked, setBlocked] = useState(initialFailure.failed);

  if (blocked) {
    return (
      <StorageRecoveryScreen
        initialError={initialFailure.error}
        onRecovered={() => {
          applyZoom();
          rotateSkinOnOpen();
          applyThemeToDocument();
          seedCloudAuthFromCache();
          setBlocked(false);
          startBackgroundServices();
        }}
      />
    );
  }

  return (
    <ErrorBoundary fallbackRender={p => <RuntimeErrorFallback error={p.error} />}>
      <QueryClientProvider client={queryClient}>
        <MotionConfig transformPagePoint={zoomPagePoint}>
          <App />
          <PlatformHost />
          <PasswordResetHost />
        </MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

// Hydrate durable storage first so the app boots with all of the student's data, then paint immediately:
// the cached account is shown from local storage, and verifying it with the cloud happens AFTER first paint,
// so the app opens instantly online, offline or on a dead network.
bootStorage()
  .catch(() => undefined)
  .then(() => {
    if (!getStorageReadFailure().failed) {
      applyZoom();
      rotateSkinOnOpen(); // durable storage may have restored saved zoom & skin settings
      applyThemeToDocument();
      seedCloudAuthFromCache();
    }
  })
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <RootShell />
      </StrictMode>,
    );
    requestAnimationFrame(() => requestAnimationFrame(() => (window as unknown as { __rjHideSplash?: () => void }).__rjHideSplash?.()));
    if (!getStorageReadFailure().failed) {
      startBackgroundServices();
    }
  });
