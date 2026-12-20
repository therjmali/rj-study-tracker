import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  Eye,
  LogOut,
  MoreHorizontal,
  Paperclip,
  RotateCw,
  Share2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@project/components/ui/dropdown-menu';
import { useConnectivity, recheckConnectivity } from '@/platform/connectivity';
import { useZoom } from '@/platform/zoom';
import {
  ATTACH_ARM_TTL_MS,
  QUICK_PROMPTS,
  armNativeFileAttach,
  cancelNativeFileAttach,
  copyToClipboard,
  formatDigestSize,
  getPortalAuthStatus,
  getPortalProvider,
  getStarterPrompt,
  hidePortalSurface,
  isNativePortalAvailable,
  isOfficialAppInstalled,
  openOfficialApp,
  openPortalExternal,
  reloadPortalSurface,
  shareDigestToProvider,
  showPortalSurface,
  signOutPortalProvider,
  subscribePortalEvents,
  type BuiltPortalContext,
  type ExternalPortalId,
  type PortalAuthStatus,
} from '@/platform/aiPortal';
import { ProviderGlyph } from './ProviderGlyph';

interface Props {
  providerId: ExternalPortalId;
  /** True when this provider is the selected engine, the AI Tutor tab is active, and consent is granted. */
  active: boolean;
  /** True when any React sheet/popover/dialog sits above the portal so native WebView must yield visually. */
  occluded: boolean;
  /** True when user hasn't consented yet on this device. */
  needsConsent: boolean;
  onRequestConsent: () => void;
  digest: BuiltPortalContext;
  onOpenPreview: () => void;
  onAuthStatusChange: (provider: ExternalPortalId, status: PortalAuthStatus) => void;
  onMenuOpenChange: (open: boolean) => void;
}

export default function ExternalProviderPanel({
  providerId,
  active,
  occluded,
  needsConsent,
  onRequestConsent,
  digest,
  onOpenPreview,
  onAuthStatusChange,
  onMenuOpenChange,
}: Props) {
  const provider = getPortalProvider(providerId);
  const conn = useConnectivity();
  const zoom = useZoom();
  const nativeSupported = isNativePortalAvailable();

  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authBlocked, setAuthBlocked] = useState(false);
  const [armedUntil, setArmedUntil] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [appInstalled, setAppInstalled] = useState(() => (nativeSupported ? isOfficialAppInstalled(providerId) : false));
  const [menuOpen, setMenuOpen] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const vpRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const retryTimerRef = useRef<number | null>(null);

  const isOffline = conn.status !== 'online';
  const showNativeNow = nativeSupported && active && !occluded && !needsConsent && !isOffline && loadState !== 'error';

  const setMenuOpenWrapped = useCallback((v: boolean) => {
    setMenuOpen(v);
    onMenuOpenChange(v);
  }, [onMenuOpenChange]);

  // Listen to native WebView events for this provider.
  useEffect(() => {
    if (!nativeSupported) return;
    setAppInstalled(isOfficialAppInstalled(providerId));
    const syncStatus = () => onAuthStatusChange(providerId, getPortalAuthStatus(providerId));
    syncStatus();
    return subscribePortalEvents((evt) => {
      if (evt.provider !== providerId) return;
      switch (evt.type) {
        case 'loading':
          setLoadState('loading');
          setErrorMsg(null);
          break;
        case 'progress':
          if (typeof evt.progress === 'number') setProgress(evt.progress);
          break;
        case 'loaded':
          setLoadState('loaded');
          setProgress(100);
          setErrorMsg(null);
          setRetryCount(0);
          if (evt.status) onAuthStatusChange(providerId, evt.status);
          break;
        case 'auth-status':
          if (evt.status) onAuthStatusChange(providerId, evt.status);
          break;
        case 'auth-blocked':
          setAuthBlocked(true);
          break;
        case 'attach-consumed':
          setArmedUntil(null);
          setSecondsLeft(0);
          toast.success(`Attached ${digest.fileName}`);
          break;
        case 'attach-expired':
          setArmedUntil(null);
          setSecondsLeft(0);
          toast.info('Attach window expired — tap "Attach my data" to try again.');
          break;
        case 'attach-cancelled':
          setArmedUntil(null);
          setSecondsLeft(0);
          break;
        case 'memory-evicted':
          setLoadState('idle');
          break;
        case 'session-cleared':
          setAuthBlocked(false);
          setLoadState('idle');
          onAuthStatusChange(providerId, 'signed-out');
          break;
        case 'error':
          setLoadState('error');
          setErrorMsg(evt.error || `Could not reach ${provider.label}.`);
          break;
      }
    });
  }, [nativeSupported, providerId, provider.label, digest.fileName, onAuthStatusChange]);

  // Countdown for armed one-shot attach window.
  useEffect(() => {
    if (!armedUntil) { setSecondsLeft(0); return; }
    const tick = () => {
      const left = Math.max(0, Math.ceil((armedUntil - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) setArmedUntil(null);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [armedUntil]);

  // Measure anchor ratios against a fixed-inset probe so CSS zoom, IME, safe areas, and rotation stay pixel-exact.
  const pushNativeBounds = useCallback(() => {
    if (!showNativeNow) return;
    const anchor = anchorRef.current;
    const vp = vpRef.current;
    if (!anchor || !vp) return;
    const a = anchor.getBoundingClientRect();
    const v = vp.getBoundingClientRect();
    if (v.width <= 0 || v.height <= 0 || a.width <= 0 || a.height <= 0) return;
    const ok = showPortalSurface(providerId, provider.url, {
      left: (a.left - v.left) / v.width,
      top: (a.top - v.top) / v.height,
      right: (a.right - v.left) / v.width,
      bottom: (a.bottom - v.top) / v.height,
    });
    if (!ok) {
      setLoadState('error');
      setErrorMsg('Embedded browser is unavailable on this device. Open in Chrome or share your data to the official app.');
    } else {
      setLoadState(prev => (prev === 'idle' ? 'loading' : prev));
    }
  }, [showNativeNow, providerId, provider.url]);

  useEffect(() => {
    if (!nativeSupported) return;
    if (!showNativeNow) {
      hidePortalSurface(providerId);
      return;
    }
    const raf = requestAnimationFrame(pushNativeBounds);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => pushNativeBounds()) : null;
    if (anchorRef.current && ro) ro.observe(anchorRef.current);
    const onResize = () => pushNativeBounds();
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('scroll', onResize);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('scroll', onResize);
    };
  }, [nativeSupported, showNativeNow, providerId, pushNativeBounds, zoom]);

  // Hide native surface cleanly when this panel deactivates or unmounts.
  useEffect(() => () => {
    if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    if (nativeSupported) {
      hidePortalSurface(providerId);
    }
  }, [nativeSupported, providerId]);

  const handleAttach = async () => {
    if (needsConsent) { onRequestConsent(); return; }
    try {
      if (nativeSupported && !isOffline) {
        const res = armNativeFileAttach(providerId, digest);
        if (res.ok) {
          setArmedUntil(res.expiresAt ?? (Date.now() + ATTACH_ARM_TTL_MS));
          toast.info(`Ready — tap ${provider.label}'s paperclip button within 60 s`);
          return;
        }
        toast.error(res.error || 'Could not prepare the study data file.');
        return;
      }
      const res = await shareDigestToProvider(providerId, digest);
      if (res.ok) {
        toast.success(
          res.mode === 'download'
            ? `Saved ${digest.fileName} and copied starter prompt`
            : `Shared ${digest.fileName}`,
        );
      } else if (res.error !== 'cancelled') {
        toast.error(res.error || 'Could not share your study data.');
      }
    } catch {
      toast.error('Could not generate your study data file.');
    }
  };

  const handleCancelArm = () => {
    cancelNativeFileAttach(providerId);
    setArmedUntil(null);
    setSecondsLeft(0);
  };

  const handleShareToApp = async () => {
    if (needsConsent) { onRequestConsent(); return; }
    const res = await shareDigestToProvider(providerId, digest);
    if (res.ok) {
      toast.success(
        res.mode === 'app'
          ? `Sent to ${provider.label} app`
          : res.mode === 'download'
            ? `Saved ${digest.fileName} & copied starter prompt`
            : `Shared ${digest.fileName}`,
      );
    } else if (res.error !== 'cancelled') {
      toast.error(res.error || 'Could not share your study data.');
    }
  };

  const handleCopyStarter = async () => {
    const ok = await copyToClipboard(getStarterPrompt(digest.tier, digest.fileName, digest.includedSections));
    if (ok) toast.success('Copied — paste in the chat');
    else toast.error('Could not copy prompt');
  };

  const handleQuickPrompt = async (promptText: string) => {
    const ok = await copyToClipboard(promptText);
    if (ok) toast.success('Copied — paste in the chat');
    else toast.error('Could not copy prompt');
  };

  const handleRetry = () => {
    setErrorMsg(null);
    setLoadState('loading');
    const delay = Math.min(8000, 600 * Math.pow(2, retryCount));
    setRetryCount(c => Math.min(c + 1, 5));
    void recheckConnectivity();
    if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    retryTimerRef.current = window.setTimeout(() => {
      if (nativeSupported) {
        reloadPortalSurface(providerId);
        pushNativeBounds();
      }
    }, retryCount === 0 ? 0 : delay);
  };

  const handleSignOut = () => {
    if (!confirmSignOut) {
      setConfirmSignOut(true);
      return;
    }
    setConfirmSignOut(false);
    setMenuOpenWrapped(false);
    const ok = signOutPortalProvider(providerId);
    if (ok) toast.success(`Signed out of ${provider.label} only — your RJ Tracker account is untouched.`);
    else toast.error(`Could not clear ${provider.label} session.`);
  };

  const handleOpenBrowser = (preferChrome: boolean) => {
    const ok = openPortalExternal(provider.url, preferChrome);
    if (!ok) toast.error('Could not open browser.');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {/* Invisible fixed viewport probe for zoom-safe native WebView coordinate ratios */}
      <div ref={vpRef} className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true" />

      {/* Slim control bar */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleAttach()}
          className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl border px-3 text-xs font-bold transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
            armedUntil
              ? 'border-primary bg-primary text-primary-foreground shadow-sm'
              : 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
          }`}
          aria-label={armedUntil ? `Ready to attach — tap site paperclip (${secondsLeft} seconds left)` : `Attach my study data to ${provider.label}`}
        >
          <Paperclip className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {armedUntil ? `Tap attach · ${secondsLeft}s` : `Attach my data · ${formatDigestSize(digest.bytes)}`}
          </span>
        </button>

        {nativeSupported && (
          <button
            type="button"
            onClick={handleRetry}
            aria-label={`Reload ${provider.label}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border/45 bg-card text-foreground transition-transform active:scale-95 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <RotateCw className={`h-4 w-4 ${loadState === 'loading' ? 'animate-spin motion-reduce:animate-none' : ''}`} />
          </button>
        )}

        <DropdownMenu open={menuOpen} onOpenChange={(o) => { setConfirmSignOut(false); setMenuOpenWrapped(o); }}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`More options for ${provider.label}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border/45 bg-card text-foreground transition-transform active:scale-95 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 rounded-2xl border-border/40 bg-card p-1.5 shadow-2xl">
            <DropdownMenuItem onSelect={() => { void handleCopyStarter(); }} className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold">
              <Copy className="h-4 w-4 text-muted-foreground" /> Copy starter prompt
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { void handleShareToApp(); }} className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold">
              <Share2 className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 truncate">Share to {provider.label} app</span>
              {appInstalled && <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Installed</span>}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onOpenPreview} className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold">
              <Eye className="h-4 w-4 text-muted-foreground" /> Preview my study data
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => handleOpenBrowser(true)} className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold">
              <ExternalLink className="h-4 w-4 text-muted-foreground" /> Open in browser
            </DropdownMenuItem>
            {nativeSupported && appInstalled && (
              <DropdownMenuItem onSelect={() => { if (!openOfficialApp(providerId)) toast.error(`Could not open ${provider.label} app.`); }} className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold">
                <Smartphone className="h-4 w-4 text-muted-foreground" /> Open official app
              </DropdownMenuItem>
            )}
            {nativeSupported && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(e) => {
                    if (!confirmSignOut) e.preventDefault();
                    handleSignOut();
                  }}
                  className="min-h-[44px] rounded-xl gap-2.5 text-xs font-semibold text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{confirmSignOut ? `Tap again to clear ${provider.label}` : `Sign out of ${provider.label}`}</span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Quick-prompt chips (copy + toast on external sites) */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]" aria-label="Quick prompts">
        {QUICK_PROMPTS.map(qp => (
          <button
            key={qp.id}
            type="button"
            onClick={() => void handleQuickPrompt(qp.prompt)}
            className="min-h-[36px] shrink-0 rounded-full border border-border/40 bg-card/80 px-3 py-1 text-[11px] font-semibold text-foreground/90 transition-colors hover:border-primary/40 hover:bg-primary/5 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {qp.label}
          </button>
        ))}
      </div>

      {/* Armed one-shot attach banner */}
      {armedUntil && (
        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-2xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground">
          <Paperclip className="h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-tight">Tap the site&apos;s attach button</p>
            <p className="text-[11px] text-muted-foreground truncate">Supplies {digest.fileName} once · {secondsLeft}s left</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void handleShareToApp()} className="h-8 rounded-xl text-[11px] font-bold shrink-0">
            Share
          </Button>
          <button
            type="button"
            onClick={handleCancelArm}
            aria-label="Cancel attach"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Embedded Google sign-in blocked / loop banner */}
      {authBlocked && (
        <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-foreground">Sign-in blocked in embedded view</p>
              <p className="text-[11px] text-muted-foreground leading-snug">
                Google sometimes rejects sign-in inside embedded browsers. Continue in Chrome or share your data directly to the {provider.label} app.
              </p>
            </div>
            <button type="button" onClick={() => setAuthBlocked(false)} aria-label="Dismiss notice" className="p-1 text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => handleOpenBrowser(true)} className="min-h-[40px] flex-1 gap-1.5 rounded-xl text-xs font-bold">
              <ExternalLink className="h-3.5 w-3.5" /> Open in Chrome
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleShareToApp()} className="min-h-[40px] flex-1 gap-1.5 rounded-xl text-xs font-bold">
              <Share2 className="h-3.5 w-3.5" /> Use {provider.shortLabel} app (share my data)
            </Button>
          </div>
        </div>
      )}

      {/* Portal viewport surface */}
      <div
        ref={anchorRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/40 bg-card/80"
      >
        {!nativeSupported ? (
          /* Web / PWA honest handoff flow (iframes are blocked by frame-ancestors) */
          <div className="flex flex-1 flex-col items-center justify-center p-5 text-center gap-4 overflow-y-auto">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-3xl shadow-sm"
              style={{ backgroundColor: `${provider.color}1F`, color: provider.color }}
            >
              <ProviderGlyph id={provider.id} className="h-8 w-8" />
            </div>
            <div className="space-y-1.5 max-w-sm">
              <h3 className="text-base font-black text-foreground">{provider.label} opens in a new tab on web</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {provider.label} blocks embedded iframes for security. On Android APK it runs right here inside the AI Tutor; in a browser, share or download your study digest and open {provider.label}.
              </p>
            </div>
            <div className="flex w-full max-w-sm flex-col gap-2">
              <Button
                onClick={() => {
                  if (needsConsent) { onRequestConsent(); return; }
                  handleOpenBrowser(true);
                }}
                className="min-h-[44px] w-full gap-2 rounded-2xl font-bold"
              >
                <ExternalLink className="h-4 w-4" /> Open {provider.label}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleShareToApp()}
                className="min-h-[44px] w-full gap-2 rounded-2xl font-bold"
              >
                <Share2 className="h-4 w-4" /> Share / download my data ({formatDigestSize(digest.bytes)})
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => void handleCopyStarter()} className="min-h-[44px] gap-1.5 rounded-2xl text-xs font-bold">
                  <Copy className="h-3.5 w-3.5" /> Copy prompt
                </Button>
                <Button variant="ghost" onClick={onOpenPreview} className="min-h-[44px] gap-1.5 rounded-2xl text-xs font-bold">
                  <Eye className="h-3.5 w-3.5" /> Preview data
                </Button>
              </div>
            </div>
          </div>
        ) : needsConsent ? (
          <div className="flex flex-1 flex-col items-center justify-center p-5 text-center gap-3">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-3xl"
              style={{ backgroundColor: `${provider.color}1F`, color: provider.color }}
            >
              <ProviderGlyph id={provider.id} className="h-7 w-7" />
            </div>
            <div className="max-w-xs space-y-1">
              <h3 className="text-sm font-black text-foreground">Review privacy before opening {provider.label}</h3>
              <p className="text-xs text-muted-foreground">Your credentials stay strictly on {provider.label}, and secrets are always stripped from shared digests.</p>
            </div>
            <Button onClick={onRequestConsent} className="min-h-[44px] rounded-2xl px-6 font-bold">
              Review &amp; open {provider.shortLabel}
            </Button>
          </div>
        ) : isOffline ? (
          <div className="flex flex-1 flex-col items-center justify-center p-5 text-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-3xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <WifiOff className="h-7 w-7" />
            </div>
            <div className="max-w-xs space-y-1">
              <h3 className="text-sm font-black text-foreground">You&apos;re offline</h3>
              <p className="text-xs text-muted-foreground">{provider.label} needs an internet connection. Your study data and offline preview stay available.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={handleRetry} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
                <RotateCw className="h-4 w-4" /> Retry
              </Button>
              <Button variant="outline" onClick={onOpenPreview} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
                <Eye className="h-4 w-4" /> Preview data
              </Button>
            </div>
          </div>
        ) : loadState === 'error' ? (
          <div className="flex flex-1 flex-col items-center justify-center p-5 text-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-3xl bg-destructive/12 text-destructive">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <div className="max-w-xs space-y-1">
              <h3 className="text-sm font-black text-foreground">Couldn&apos;t load {provider.label}</h3>
              <p className="text-xs text-muted-foreground">{errorMsg || 'Check your connection or open it in Chrome.'}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={handleRetry} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
                <RotateCw className="h-4 w-4" /> Retry
              </Button>
              <Button variant="outline" onClick={() => handleOpenBrowser(true)} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
                <ExternalLink className="h-4 w-4" /> Open in Chrome
              </Button>
              <Button variant="ghost" onClick={() => void handleShareToApp()} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
                <Share2 className="h-4 w-4" /> Share data
              </Button>
            </div>
          </div>
        ) : (
          /* Loading skeleton tinted with provider color — also sits gracefully behind popovers when occluded */
          <div className="relative flex flex-1 flex-col p-4 gap-3" aria-live="polite" aria-busy={loadState === 'loading'}>
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted/40">
              <div
                className="h-full rounded-full transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${Math.max(loadState === 'loaded' ? 100 : 12, progress)}%`, backgroundColor: provider.color }}
              />
            </div>
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${provider.color}20`, color: provider.color }}
              >
                <ProviderGlyph id={provider.id} className="h-4 w-4" />
              </span>
              <span className="text-xs font-bold text-muted-foreground">
                {occluded ? `${provider.label} stays open in the background…` : `Loading ${provider.label}…`}
              </span>
            </div>
            <div className="space-y-2.5 pt-2">
              <div className="h-10 w-3/4 rounded-2xl animate-pulse motion-reduce:animate-none" style={{ backgroundColor: `${provider.color}18` }} />
              <div className="h-16 w-full rounded-2xl animate-pulse motion-reduce:animate-none" style={{ backgroundColor: `${provider.color}12` }} />
              <div className="h-10 w-2/3 rounded-2xl animate-pulse motion-reduce:animate-none" style={{ backgroundColor: `${provider.color}14` }} />
            </div>
            <div className="mt-auto h-12 w-full rounded-2xl animate-pulse motion-reduce:animate-none" style={{ backgroundColor: `${provider.color}16` }} />
          </div>
        )}
      </div>
    </div>
  );
}
