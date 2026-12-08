import { StrictMode } from 'react';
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
import { bootStorage } from './platform/storage';
import { registerServiceWorker } from './platform/pwa';
import { applyAppIcon, syncNativeIconOnBoot } from './platform/appIcon';
import { installNativeActionDrain } from './platform/nativeActions';
import { installFocusLog } from './platform/focusLog';
import { installNativeBridge } from './platform/native';
import { scheduleDailySnapshot } from './platform/snapshots';
import { initializeCloudAuth, resolveAuthIfStuck, seedCloudAuthFromCache } from './platform/cloud/authStore';
import { captureRecoveryFromLocation } from './platform/cloud/passwordReset';
import { startConnectivity } from './platform/connectivity';
import { scheduleUpdateCheck } from './platform/updater';
import { initPerformance } from './platform/perf';
import { rotateSkinOnOpen } from './lib/appSkins';
import { applyZoom, zoomPagePoint } from './platform/zoom';

const queryClient = new QueryClient();

// A password-reset e-mail link opens the app with credentials in the address. Take them out of the URL before anything
// (router, history, screenshots) can see them; <PasswordResetHost /> then shows the reset screen.
captureRecoveryFromLocation();

function RuntimeErrorFallback({ error }: { error: Error }) {
  return (
    <div className="fixed inset-0 grid place-items-center p-4">
      <div className="w-full max-w-xl rounded border-t-4 border-t-red-500 bg-white p-4 shadow-lg">
        <h3 className="mb-2 font-medium">Something went wrong</h3>
        <p className="mb-4 text-sm text-gray-600">
          Your data is safe on this device. Reload to try again.
        </p>
        <pre className="overflow-auto rounded border-l-4 border-red-500 bg-red-50 p-4 font-mono text-sm text-red-900">{error.message}</pre>
        <button
          type="button"
          onClick={() => location.reload()}
          className="mt-4 rounded border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100"
        >
          Reload
        </button>
      </div>
    </div>
  );
}

// Hydrate durable storage first so the app boots with all of the student's data, then paint immediately:
// the cached account is shown from local storage, and verifying it with the cloud happens AFTER first paint,
// so the app opens instantly online, offline or on a dead network.
bootStorage()
  .catch(() => undefined)
  .then(() => { applyZoom(); rotateSkinOnOpen(); }) // durable storage may have restored saved zoom & skin settings
  .then(() => { seedCloudAuthFromCache(); })
  .finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary fallbackRender={p => <RuntimeErrorFallback error={p.error} />}>
        <QueryClientProvider client={queryClient}>
          <MotionConfig transformPagePoint={zoomPagePoint}>
            <App />
            <PlatformHost />
            <PasswordResetHost />
          </MotionConfig>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(() => (window as unknown as { __rjHideSplash?: () => void }).__rjHideSplash?.()));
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
});
