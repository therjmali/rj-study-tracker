import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import {
  IconError, MAX_ICON_BYTES, loadBitmap, renderIcon, saveAppIcon, syncNativeIcon, useAppIcon,
  type CropState,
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [fileName, setFileName] = useState('');
  const [crop, setCrop] = useState<CropState>(START);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [nativeId, setNativeId] = useState<string | null>(() => getNativeLauncherIcon());
  const [applying, setApplying] = useState<string | null>(null);
  const canSwitch = canSwitchLauncherIcon();
  // Inside the APK the launcher itself is the source of truth; in a browser the saved in-app choice is.
  const selected = nativeId ?? current?.preset ?? DEFAULT_LAUNCHER_ICON;

  useEffect(() => () => bmp?.close?.(), [bmp]);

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
      setBmp(prev => { prev?.close?.(); return b; });
      setFileName(file.name);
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
      if (r === 'applied') toast.success(`${icon.label} icon applied — your launcher may take a few seconds to refresh`);
      else if (isNative) toast.success('Icon updated inside the app. Update RJ Tracker to also change the home-screen icon.');
      else toast.success('Icon updated in the app. An installed copy keeps the icon your phone gave it.');
    } finally {
      setApplying(null);
    }
  };

  const apply = async () => {
    if (!bmp) return;
    const canvas = renderIcon(bmp, crop, 512, 'square');
    const url = canvas.toDataURL('image/png');
    saveAppIcon(url, undefined, edgeColor(canvas)); // the launch screens take their colour from the picture's edge
    setBmp(null);
    setFileName('');
    // Stored once and shown everywhere the app draws its own icon. No shortcut is ever added.
    await syncNativeIcon(url);
    toast.success('Picture set as the in-app icon');
  };

  const sliders = useMemo(() => ([
    { key: 'zoom', label: 'Zoom', min: 1, max: 4, step: 0.01 },
    { key: 'x', label: 'Move left / right', min: -1, max: 1, step: 0.01 },
    { key: 'y', label: 'Move up / down', min: -1, max: 1, step: 0.01 },
  ] as const), []);

  const classic = LAUNCHER_ICONS.find(i => i.id === DEFAULT_LAUNCHER_ICON) ?? LAUNCHER_ICONS[0];
  const selectedDesign = LAUNCHER_ICONS.find(i => i.id === current?.preset);
  const heading = current ? (selectedDesign ? `${selectedDesign.label} icon` : 'Your own picture') : `${classic.label} icon`;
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
            {isNative
              ? 'Pick a design and the icon on your home screen changes with it — no reinstall. The same icon is used in the header, notifications and widgets.'
              : 'Pick a design or upload a picture for the header and browser tab. An installed copy keeps the icon your phone gave it.'}
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <p className={label}>{isNative ? 'Home-screen icon' : 'Icon designs'}</p>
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
        </div>
        {isNative && (
          <p className="text-[11px] text-muted-foreground leading-relaxed px-0.5">
            {canSwitch
              ? 'Your launcher may need a few seconds to refresh. If it removes RJ Tracker from the home screen after a change, add it again from the app drawer.'
              : 'This version of the app cannot change the home-screen icon. Install the latest update to get the icon gallery on your home screen.'}
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-border/20 pt-4">
        <p className={label}>Or use your own picture</p>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="hidden" onChange={e => void pick(e.target.files?.[0])} />

        {!bmp && (
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy} className="w-full h-11 rounded-xl font-bold gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} Upload a picture
          </Button>
        )}

        {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[12px] font-semibold text-destructive">{error}</p>}

        {bmp && (
          <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-4">
            <div className="flex items-center gap-4">
              <canvas ref={previewRef} width={160} height={160} className="w-28 h-28 rounded-[26px] border border-border/30 shadow-sm shrink-0 bg-white" aria-label="Icon preview" />
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-foreground truncate">{fileName}</p>
                <p className="text-[11px] text-muted-foreground leading-snug mt-1">Adjust until the important part sits in the middle — the corners are rounded by Android.</p>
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
              <Button variant="outline" onClick={() => { setBmp(null); setFileName(''); }} className="h-11 rounded-xl font-bold">Cancel</Button>
              <Button onClick={apply} className="flex-1 h-11 rounded-xl font-bold">Use inside the app</Button>
            </div>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground leading-relaxed px-0.5">
          {isNative
            ? 'Android only lets the home-screen icon be one of the designs above. Your picture is used inside the app: header, notifications, widgets and recent apps.'
            : 'Your picture is used for the header and the browser tab.'}
          {` JPG, PNG or WebP, up to ${MAX_ICON_BYTES / 1024 / 1024} MB.`}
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
