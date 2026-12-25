import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Pin, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import {
  IconError, MAX_ICON_BYTES, canPinCustomShortcut, canPinPhotoWidget, clearSavedCustomPhoto, closeLoadedImage,
  getPhotoWidgetCount, loadBitmap, pinCustomShortcut, renderIcon, requestPinPhotoWidget, saveAppIcon,
  syncNativeIcon, useAppIcon, useSavedCustomPhoto, type CropState, type LoadedIconImage,
} from '@/platform/appIcon';
import { isNative } from '@/platform/native';
import {
  DEFAULT_LAUNCHER_ICON, LAUNCHER_ICONS, applyLauncherIcon, canSwitchLauncherIcon, getNativeLauncherIcon,
  type LauncherIcon,
} from '@/platform/launcherIcons';
import { edgeColor } from '@/platform/splashTheme';
import LauncherIconArt from './LauncherIconArt';

const START: CropState = { zoom: 1, x: 0, y: 0 };

export default function AppIconPanel() {
  const current = useAppIcon();
  const savedPhoto = useSavedCustomPhoto();
  const inputRef = useRef<HTMLInputElement>(null);
  const [bmp, setBmp] = useState<LoadedIconImage | null>(null);
  const [fileName, setFileName] = useState('');
  const [crop, setCrop] = useState<CropState>(START);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [nativeId, setNativeId] = useState<string | null>(() => getNativeLauncherIcon());
  const [applying, setApplying] = useState<string | null>(null);
  const canSwitch = canSwitchLauncherIcon();
  const canPinWidget = canPinPhotoWidget();
  const canPin = canPinCustomShortcut();
  const [photoWidgetCount, setPhotoWidgetCount] = useState<number>(() => getPhotoWidgetCount());

  useEffect(() => {
    const onPinned = () => setPhotoWidgetCount(getPhotoWidgetCount());
    window.addEventListener('rj:widget-pinned', onPinned);
    return () => window.removeEventListener('rj:widget-pinned', onPinned);
  }, []);

  const isCustomActive = Boolean(current && !current.preset);
  // If user uploaded or selected their own gallery picture, highlight it directly rather than a fallback preset.
  const selected = isCustomActive ? '__custom__' : (nativeId ?? current?.preset ?? DEFAULT_LAUNCHER_ICON);

  useEffect(() => () => closeLoadedImage(bmp), [bmp]);

  // Live preview on a 160px canvas with launcher-style rounded corners.
  useEffect(() => {
    if (!bmp || !previewRef.current) return;
    const c = renderIcon(bmp, crop, 160, 'rounded');
    const ctx = previewRef.current.getContext('2d');
    ctx?.clearRect(0, 0, 160, 160);
    ctx?.drawImage(c, 0, 0);
  }, [bmp, crop]);

  const pick = async (file?: File) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const b = await loadBitmap(file);
      setBmp(prev => { closeLoadedImage(prev); return b; });
      setFileName(file.name || 'Gallery image');
      setCrop(START);
    } catch (e) {
      setError(e instanceof IconError ? e.message : 'Could not open that image.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const choosePreset = async (icon: LauncherIcon) => {
    if (applying) return;
    const inAppAlready = icon.id === DEFAULT_LAUNCHER_ICON ? !current : current?.preset === icon.id;
    if (icon.id === selected && inAppAlready) return;
    setApplying(icon.id);
    try {
      const r = await applyLauncherIcon(icon);
      if (r === 'error') { toast.error('Could not change the icon. Nothing was changed.'); return; }
      setNativeId(getNativeLauncherIcon());
      if (r === 'applied') toast.success(`${icon.label} icon applied — header, notifications & launcher synced`);
      else if (isNative) toast.success('Icon updated across the app, notifications & widgets.');
      else toast.success('Icon updated across the app.');
    } finally {
      setApplying(null);
    }
  };

  const notifyHomePhotoFlow = (wasAlreadyPlaced: boolean) => {
    if (!isNative) return;
    if (wasAlreadyPlaced) {
      toast.success('Gallery photo updated live on your 1×1 Home Screen icon!');
      return;
    }
    if (canPinPhotoWidget() && requestPinPhotoWidget()) {
      toast.success('Confirm to place your badge-free 1×1 Photo Icon on Home screen');
      return;
    }
    toast.success('Gallery photo applied as your app icon');
  };

  const activateCustomPhoto = async (dataUrl: string, bg?: string) => {
    if (applying) return;
    setApplying('__custom__');
    try {
      const placed = getPhotoWidgetCount() > 0;
      saveAppIcon(dataUrl, undefined, bg);
      await syncNativeIcon(dataUrl, { isGallery: true, bg });
      setPhotoWidgetCount(getPhotoWidgetCount());
      notifyHomePhotoFlow(placed);
    } finally {
      setApplying(null);
    }
  };

  const apply = async () => {
    if (!bmp) return;
    const placed = getPhotoWidgetCount() > 0;
    const canvas = renderIcon(bmp, crop, 512, 'square');
    const url = canvas.toDataURL('image/png');
    const bg = edgeColor(canvas);
    saveAppIcon(url, undefined, bg); // the launch screens take their colour from the picture's edge
    closeLoadedImage(bmp);
    setBmp(null);
    setFileName('');
    await syncNativeIcon(url, { isGallery: true, bg });
    setPhotoWidgetCount(getPhotoWidgetCount());
    notifyHomePhotoFlow(placed);
  };

  const handlePinPhotoWidget = () => {
    if (requestPinPhotoWidget()) {
      toast.success('Confirm on your phone to add the 1×1 Photo App Icon to Home screen');
      return;
    }
    if (canPin && pinCustomShortcut('RJ Tracker') === 'pinned') {
      toast.success('Confirm on your phone to place your photo icon on the Home screen');
      return;
    }
    toast.error('Use your launcher widget picker ("RJ Study Tracker - Custom Photo App Icon") if auto-pin is blocked.');
  };

  const sliders = useMemo(() => ([
    { key: 'zoom', label: 'Zoom', min: 1, max: 4, step: 0.01 },
    { key: 'x', label: 'Move left / right', min: -1, max: 1, step: 0.01 },
    { key: 'y', label: 'Move up / down', min: -1, max: 1, step: 0.01 },
  ] as const), []);

  const classic = LAUNCHER_ICONS.find(i => i.id === DEFAULT_LAUNCHER_ICON) ?? LAUNCHER_ICONS[0];
  const selectedDesign = LAUNCHER_ICONS.find(i => i.id === current?.preset);
  const heading = isCustomActive
    ? 'Your gallery photo'
    : current
      ? (selectedDesign ? `${selectedDesign.label} icon` : 'Your gallery photo')
      : `${classic.label} icon`;
  const label = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80';

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border/20 bg-card/30 p-4 flex items-center gap-4">
        <div className="w-20 h-20 rounded-[22px] overflow-hidden border border-border/30 bg-primary shrink-0 shadow-sm">
          {current
            ? <img src={current.dataUrl} alt="Current app icon" className="w-full h-full object-cover" />
            : <LauncherIconArt icon={classic} className="w-full h-full block" />}
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-foreground">{heading}</p>
          <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
            {isCustomActive
              ? 'Shown in the app header, recent-apps card, widgets and timer notifications.'
              : isNative
                ? 'Pick any design or upload a gallery image — shown in the header, notifications, widgets and launcher.'
                : 'Pick a design or upload a gallery photo for the header and browser tab.'}
          </p>
        </div>
      </div>

      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={e => void pick(e.target.files?.[0])} />

      <div className="space-y-3">
        <p className={label}>{isNative ? 'App & home-screen icon' : 'Icon gallery'}</p>
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3.5">
          {LAUNCHER_ICONS.map(icon => {
            const on = icon.id === selected;
            const busyTile = applying === icon.id;
            return (
              <button
                key={icon.id} type="button" onClick={() => void choosePreset(icon)} disabled={!!applying}
                aria-pressed={on} aria-label={`${icon.label} icon`}
                className="group flex flex-col items-center gap-1.5 disabled:opacity-60"
              >
                <span className={`relative block w-full aspect-square rounded-[22px] overflow-hidden border transition-all ${on ? 'ring-2 ring-primary ring-offset-2 ring-offset-background border-transparent' : 'border-border/30 group-active:scale-95'}`}>
                  <LauncherIconArt icon={icon} className="w-full h-full block" />
                  {busyTile && <span className="absolute inset-0 flex items-center justify-center bg-black/35"><Loader2 className="w-5 h-5 animate-spin text-white" /></span>}
                  {on && !busyTile && (
                    <span className="absolute right-1 top-1 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow">
                      <Check className="w-3 h-3" strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span className={`text-[10px] font-bold leading-none truncate max-w-full ${on ? 'text-foreground' : 'text-muted-foreground'}`}>{icon.label}</span>
              </button>
            );
          })}

          {savedPhoto && (
            <button
              type="button"
              onClick={() => void activateCustomPhoto(savedPhoto.dataUrl, savedPhoto.bg)}
              disabled={!!applying}
              aria-pressed={isCustomActive}
              aria-label="My gallery photo icon"
              className="group flex flex-col items-center gap-1.5 disabled:opacity-60"
            >
              <span className={`relative block w-full aspect-square rounded-[22px] overflow-hidden border transition-all ${isCustomActive ? 'ring-2 ring-primary ring-offset-2 ring-offset-background border-transparent' : 'border-border/30 group-active:scale-95'}`}>
                <img src={savedPhoto.dataUrl} alt="Custom gallery icon" className="w-full h-full object-cover" />
                {applying === '__custom__' && <span className="absolute inset-0 flex items-center justify-center bg-black/35"><Loader2 className="w-5 h-5 animate-spin text-white" /></span>}
                {isCustomActive && applying !== '__custom__' && (
                  <span className="absolute right-1 top-1 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow">
                    <Check className="w-3 h-3" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className={`text-[10px] font-bold leading-none truncate max-w-full ${isCustomActive ? 'text-foreground' : 'text-muted-foreground'}`}>My Photo</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy || !!applying}
            aria-label="Upload custom icon from gallery"
            className="group flex flex-col items-center gap-1.5 disabled:opacity-60"
          >
            <span className="relative flex items-center justify-center w-full aspect-square rounded-[22px] border-2 border-dashed border-primary/35 bg-primary/5 group-hover:bg-primary/10 group-active:scale-95 transition-all text-primary">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
            </span>
            <span className="text-[10px] font-bold leading-none truncate max-w-full text-primary">
              {savedPhoto ? 'New Photo' : 'Gallery'}
            </span>
          </button>
        </div>

        {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[12px] font-semibold text-destructive">{error}</p>}

        {bmp && (
          <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-4">
            <div className="flex items-center gap-4">
              <canvas ref={previewRef} width={160} height={160} className="w-28 h-28 rounded-[26px] border border-border/30 shadow-sm shrink-0 bg-white" aria-label="Icon preview" />
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-foreground truncate">{fileName}</p>
                <p className="text-[11px] text-muted-foreground leading-snug mt-1">Adjust until centered — works across header, widgets and recent apps just like any preset icon.</p>
              </div>
            </div>
            {sliders.map(s => (
              <label key={s.key} className="block">
                <span className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80 mb-1">{s.label}</span>
                <input
                  type="range" min={s.min} max={s.max} step={s.step} value={crop[s.key]}
                  onChange={e => setCrop(c => ({ ...c, [s.key]: Number(e.target.value) }))}
                  className="w-full accent-[hsl(var(--primary))]"
                />
              </label>
            ))}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { closeLoadedImage(bmp); setBmp(null); setFileName(''); }} className="h-11 rounded-xl font-bold">Cancel</Button>
              <Button onClick={apply} className="flex-1 h-11 rounded-xl font-bold">Save &amp; Use Icon</Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {isNative && isCustomActive && (canPinWidget || canPin) && !bmp && (
            <Button variant="outline" size="sm" onClick={handlePinPhotoWidget} className="h-9 rounded-xl font-bold gap-1.5 text-xs border-primary/25 text-primary bg-primary/5">
              <Pin className="w-3.5 h-3.5" />
              {photoWidgetCount > 0 ? 'Add another 1×1 Photo Icon' : 'Add 1×1 Photo Icon to Home Screen'}
            </Button>
          )}
          {savedPhoto && !bmp && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (isCustomActive) void choosePreset(classic);
                clearSavedCustomPhoto();
                toast.success('Removed saved gallery icon');
              }}
              className="h-9 rounded-xl font-bold gap-1.5 text-xs text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove gallery photo
            </Button>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed px-0.5">
          {isNative
            ? (canSwitch
              ? (photoWidgetCount > 0
                ? '1×1 badge-free Photo Icon is active on your Home screen and updates automatically whenever you upload a new gallery photo or pick a style. (Long-press the old default Home-screen icon once and tap Remove if you only want this photo icon.)'
                : 'Built-in designs swap the App Drawer icon natively. Uploading a gallery photo prompts a badge-free 1×1 Photo Icon on your Home screen that auto-updates live on every new photo upload (long-press the old default Home-screen tile once and tap Remove).')
              : 'Install the latest APK update to switch home-screen icons and place the live 1×1 Photo App Icon.')
            : `Upload any JPG, PNG or WebP photo (up to ${MAX_ICON_BYTES / 1024 / 1024} MB) to use across the app.`}
        </p>
      </div>

      {(current || selected !== DEFAULT_LAUNCHER_ICON) && !bmp && (
        <Button variant="outline" onClick={() => void choosePreset(classic)} disabled={!!applying} className="w-full h-10 rounded-xl font-bold gap-2 text-muted-foreground">
          <RotateCcw className="w-4 h-4" /> Restore default icon
        </Button>
      )}
    </div>
  );
}
