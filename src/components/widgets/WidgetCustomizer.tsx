import { useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown, Palette, SlidersHorizontal, Image as ImageIcon, LayoutGrid, MousePointerClick,
  RotateCcw, Copy, Trash2, Upload, Type,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ExamConfig } from '../../types';
import {
  WIDGET_THEME_PRESETS,
  fileToWidgetBgDataUrl,
  type WidgetCustomizationConfig,
  type WidgetKind,
} from '../../lib/widgetConfig';

const CUSTOM_COLOR_SWATCHES = ['#1B1F27', '#000000', '#FFFFFF', '#0E223D', '#0E2920', '#21163A', '#2B1618', '#FAF3E6'];
const ACCENT_SWATCHES = ['', '#38BDF8', '#34D399', '#A855F7', '#FB923C', '#EC4899', '#EAB308', '#EF4444'];

/* ── tiny UI kit ───────────────────────────────────────────────────────────────────────────── */

function Group({ icon, title, hint, defaultOpen = false, children }: { icon: ReactNode; title: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-2xl border border-border/15 bg-card/30 overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
        <span className="text-primary">{icon}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[11.5px] font-black text-foreground">{title}</span>
          {hint && <span className="block text-[9.5px] text-muted-foreground truncate">{hint}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-3 pb-3 pt-0.5 space-y-3">{children}</div>}
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="text-[9.5px] font-black uppercase tracking-wider text-muted-foreground mb-1.5">{children}</p>;
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 p-0.5 rounded-xl bg-muted/25 border border-border/10">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={`flex-1 min-w-0 px-1.5 py-1.5 rounded-lg text-[10.5px] font-bold truncate transition ${value === v ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="w-full flex items-center gap-3 text-left">
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-bold text-foreground">{label}</span>
        {hint && <span className="block text-[9.5px] text-muted-foreground">{hint}</span>}
      </span>
      <span className={`relative w-9 h-5 rounded-full shrink-0 transition ${checked ? 'bg-primary' : 'bg-muted/60'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

function Range({ label, value, min, max, step = 1, suffix = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-bold text-foreground">{label}</span>
        <span className="text-[10px] font-black text-primary tabular-nums">{value}{suffix}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className="w-full accent-primary h-1.5" aria-label={label} />
    </div>
  );
}

function ColorPicker({ value, swatches, onChange, noneLabel }: { value: string; swatches: string[]; onChange: (hex: string) => void; noneLabel?: string }) {
  const safe = /^#[0-9a-f]{6}$/i.test(value) ? value : '#38BDF8';
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {swatches.map(c => (
        <button
          key={c || 'none'}
          type="button"
          onClick={() => onChange(c)}
          aria-label={c ? `Colour ${c}` : (noneLabel ?? 'Automatic')}
          aria-pressed={value === c}
          className={`h-7 rounded-full border-2 transition ${c ? 'w-7' : 'px-2 text-[9px] font-black text-muted-foreground'} ${value === c ? 'border-primary scale-110' : 'border-border/40'}`}
          style={c ? { backgroundColor: c } : undefined}
        >
          {c ? '' : (noneLabel ?? 'Auto')}
        </button>
      ))}
      <label className="relative w-7 h-7 rounded-full border-2 border-dashed border-border/50 overflow-hidden cursor-pointer" title="Custom colour" aria-label="Pick a custom colour">
        <span className="absolute inset-0" style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }} />
        <input type="color" value={safe} onChange={e => onChange(e.target.value.toUpperCase())} className="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
    </div>
  );
}

/* ── customizer ────────────────────────────────────────────────────────────────────────────── */

interface Props {
  kind: WidgetKind;
  config: WidgetCustomizationConfig;
  onChange: (patch: Partial<WidgetCustomizationConfig>) => void;
  onApplyToAll: () => void;
  onReset: () => void;
  exams: ExamConfig[];
}

export default function WidgetCustomizer({ kind, config, onChange, onApplyToAll, onReset, exams }: Props) {
  const bgFileRef = useRef<HTMLInputElement>(null);
  const hasBrand = kind === 'study' || kind === 'exam';
  const upcoming = exams
    .map(x => ({ ...x, time: new Date(x.date).getTime() }))
    .filter(x => !isNaN(x.time) && x.time >= new Date(new Date().toLocaleDateString('en-CA')).getTime())
    .sort((a, b) => a.time - b.time);

  const handleBgUpload = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await fileToWidgetBgDataUrl(file);
      onChange({ bgMode: 'image', customBgImage: dataUrl });
      toast.success('Background photo applied');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load image');
    }
  };

  const tapOptions: readonly (readonly [WidgetCustomizationConfig['tapAction'], string])[] =
    kind === 'focus'
      ? [['default', 'Timer'], ['stats-today', 'Today'], ['progress', 'Home']]
      : kind === 'exam'
        ? [['default', 'Exams'], ['stats-today', 'Today'], ['timer', 'Timer']]
        : [['default', 'Today'], ['progress', 'Home'], ['timer', 'Timer'], ['exam', 'Exams']];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-primary" /> Customize this widget
        </span>
      </div>

      {/* Theme */}
      <Group icon={<Palette className="w-4 h-4" />} title="Theme & colours" hint="Skin, text tone, accent" defaultOpen>
        <div>
          <Label>Theme skin</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {WIDGET_THEME_PRESETS.map(p => {
              const active = config.theme === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChange({ theme: p.id })}
                  aria-pressed={active}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl border text-[10.5px] font-bold transition ${active ? 'border-primary bg-primary/10 text-foreground' : 'border-border/20 bg-card/30 text-muted-foreground'}`}
                >
                  <span className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0" style={{ background: p.id === 'auto' ? 'linear-gradient(135deg,#1B1F27 50%,#FFFFFF 50%)' : `linear-gradient(135deg, ${p.bgStart}, ${p.bgEnd})` }} />
                  <span className="truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <Label>Text colour</Label>
          <Seg value={config.textTone} onChange={v => onChange({ textTone: v })} options={[['auto', 'Auto'], ['light', 'Light text'], ['dark', 'Dark text']]} />
          <p className="text-[9.5px] text-muted-foreground mt-1">Use Light/Dark text on photo or see-through backgrounds so everything stays readable.</p>
        </div>
        <div>
          <Label>Accent colour</Label>
          <ColorPicker value={config.accentColor} swatches={ACCENT_SWATCHES} onChange={c => onChange({ accentColor: c })} />
        </div>
      </Group>

      {/* Size & shape */}
      <Group icon={<SlidersHorizontal className="w-4 h-4" />} title="Size, shape & transparency" hint={`${config.size} · ${config.cornerRadius}dp corners · ${config.bgOpacity}% opaque`}>
        <div>
          <Label>Size preset</Label>
          <Seg value={config.size} onChange={v => onChange({ size: v })} options={[['compact', 'Compact'], ['standard', 'Standard'], ['large', 'Large']]} />
        </div>
        <Range label="Text size" value={config.fontScale} min={80} max={140} step={5} suffix="%" onChange={v => onChange({ fontScale: v })} />
        <Range label="Corner radius" value={config.cornerRadius} min={0} max={40} suffix="dp" onChange={v => onChange({ cornerRadius: v })} />
        <Range label="Background opacity" value={config.bgOpacity} min={0} max={100} step={5} suffix="%" onChange={v => onChange({ bgOpacity: v })} />
        <Switch label="Border" hint="Thin outline around the widget" checked={config.showBorder} onChange={v => onChange({ showBorder: v })} />
        {config.showBorder && <Range label="Border width" value={config.borderWidth} min={1} max={4} suffix="dp" onChange={v => onChange({ borderWidth: v })} />}
      </Group>

      {/* Background */}
      <Group icon={<ImageIcon className="w-4 h-4" />} title="Background" hint={config.bgMode === 'image' ? 'Photo' : config.bgMode === 'theme' ? 'Theme' : config.bgMode === 'gradient' ? 'Gradient' : 'Solid colour'}>
        <Seg value={config.bgMode} onChange={v => onChange({ bgMode: v })} options={[['theme', 'Theme'], ['custom-color', 'Solid'], ['gradient', 'Gradient'], ['image', 'Photo']]} />
        {(config.bgMode === 'custom-color' || config.bgMode === 'gradient') && (
          <div className="space-y-2">
            <div>
              <Label>{config.bgMode === 'gradient' ? 'Start colour' : 'Colour'}</Label>
              <ColorPicker value={config.customBgColor} swatches={CUSTOM_COLOR_SWATCHES} onChange={c => onChange({ customBgColor: c || '#1B1F27' })} />
            </div>
            {config.bgMode === 'gradient' && (
              <>
                <div>
                  <Label>End colour</Label>
                  <ColorPicker value={config.customGradientEnd} swatches={CUSTOM_COLOR_SWATCHES} onChange={c => onChange({ customGradientEnd: c || '#12161E' })} />
                </div>
                <div>
                  <Label>Direction</Label>
                  <Seg value={config.gradientDir} onChange={v => onChange({ gradientDir: v })} options={[['diagonal', 'Diagonal'], ['vertical', 'Top → bottom'], ['horizontal', 'Left → right']]} />
                </div>
              </>
            )}
          </div>
        )}
        {config.bgMode === 'theme' && (
          <div>
            <Label>Theme gradient direction</Label>
            <Seg value={config.gradientDir} onChange={v => onChange({ gradientDir: v })} options={[['diagonal', 'Diagonal'], ['vertical', 'Top → bottom'], ['horizontal', 'Left → right']]} />
          </div>
        )}
        {config.bgMode === 'image' && (
          <div className="space-y-2">
            <input ref={bgFileRef} type="file" accept="image/*" className="hidden" onChange={e => { void handleBgUpload(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => bgFileRef.current?.click()} className="h-9 px-3 rounded-xl bg-primary text-primary-foreground text-[11px] font-bold flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> {config.customBgImage ? 'Change photo' : 'Choose photo'}
              </button>
              {config.customBgImage && (
                <>
                  <img src={config.customBgImage} alt="" className="w-9 h-9 rounded-lg object-cover border border-border/30" />
                  <button type="button" onClick={() => onChange({ customBgImage: '', bgMode: 'theme' })} className="h-9 px-2.5 rounded-xl bg-muted/40 text-[11px] font-bold flex items-center gap-1 text-muted-foreground">
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </>
              )}
            </div>
            <Range label="Photo dimming" value={config.photoDim} min={0} max={85} step={5} suffix="%" onChange={v => onChange({ photoDim: v })} />
            <p className="text-[9.5px] text-muted-foreground">Tip: a little dimming keeps the text readable on bright photos.</p>
          </div>
        )}
      </Group>

      {/* Content */}
      <Group icon={<LayoutGrid className="w-4 h-4" />} title="Header & content" hint="What this widget shows">
        {hasBrand && (
          <div>
            <Label>Header icon</Label>
            <Seg value={config.headerIdentity} onChange={v => onChange({ headerIdentity: v })} options={[['avatar', 'Profile photo'], ['app-logo', 'App logo'], ['none', 'None']]} />
          </div>
        )}
        <div>
          <Label><Type className="inline w-3 h-3 mr-1" />Title text</Label>
          <input
            value={config.headerTitle}
            maxLength={28}
            onChange={e => onChange({ headerTitle: e.target.value })}
            placeholder={kind === 'study' ? 'RJ TRACKER PRO' : kind === 'subject' ? 'SUBJECT MASTERY' : kind === 'exam' ? 'EXAM COUNTDOWN' : '⚡ FOCUS'}
            className="w-full h-9 rounded-xl bg-muted/25 border border-border/20 px-3 text-[12px] font-semibold text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary/50"
          />
        </div>

        {kind === 'study' && (
          <>
            <Switch label="Streak chip" checked={config.showStreak} onChange={v => onChange({ showStreak: v })} />
            <Switch label="Progress bar" checked={config.showProgressBar} onChange={v => onChange({ showProgressBar: v })} />
            <Switch label="Total study time" hint="Shown in the footer on larger sizes" checked={config.showTotalTime} onChange={v => onChange({ showTotalTime: v })} />
            <Switch label="“Tap to open” hint" checked={config.showCtaFooter} onChange={v => onChange({ showCtaFooter: v })} />
          </>
        )}

        {kind === 'subject' && (
          <>
            <Switch label="Subject logos" hint="Logo, emoji or your own upload (set per subject below)" checked={config.showLogos} onChange={v => onChange({ showLogos: v })} />
            {config.showLogos && (
              <>
                <div>
                  <Label>Logo shape</Label>
                  <Seg value={config.subjectLogoShape} onChange={v => onChange({ subjectLogoShape: v })} options={[['rounded', 'Rounded'], ['circle', 'Circle'], ['square', 'Square']]} />
                </div>
                <div>
                  <Label>Logo size</Label>
                  <Seg value={config.logoSize} onChange={v => onChange({ logoSize: v })} options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} />
                </div>
              </>
            )}
            <div>
              <Label>Rows shown</Label>
              <Seg value={String(config.maxRows)} onChange={v => onChange({ maxRows: Number(v) })} options={[['0', 'Auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]} />
            </div>
            <div>
              <Label>Order</Label>
              <Seg value={config.sortMode} onChange={v => onChange({ sortMode: v })} options={[['manual', 'My order'], ['progress', 'Progress'], ['time', 'Time'], ['recent', 'Recent'], ['name', 'A–Z']]} />
            </div>
            <Switch label="Progress bars" checked={config.showProgressBar} onChange={v => onChange({ showProgressBar: v })} />
            <Switch label="Time per subject" checked={config.showSubjectTime} onChange={v => onChange({ showSubjectTime: v })} />
            <Switch label="Last topic worked on" checked={config.showLastActivity} onChange={v => onChange({ showLastActivity: v })} />
            <Switch label="Total time in header chip" checked={config.showTotalTime} onChange={v => onChange({ showTotalTime: v })} />
          </>
        )}

        {kind === 'exam' && (
          <>
            <div>
              <Label>Which exam</Label>
              <select
                value={config.examId}
                onChange={e => onChange({ examId: e.target.value })}
                className="w-full h-9 rounded-xl bg-muted/25 border border-border/20 px-2.5 text-[11.5px] font-semibold text-foreground outline-none focus:border-primary/50"
              >
                <option value="">Next upcoming exam (automatic)</option>
                {upcoming.map(x => <option key={x.id} value={x.id}>{x.emoji} {x.label} — {x.date}</option>)}
              </select>
            </div>
            <div>
              <Label>Countdown style</Label>
              <Seg value={config.countdownStyle} onChange={v => onChange({ countdownStyle: v })} options={[['days', '12 Days'], ['weeks', '1w 5d']]} />
            </div>
            <Switch label="Daily pace line" hint="“Target: 3 topics / day”" checked={config.showPace} onChange={v => onChange({ showPace: v })} />
            <Switch label="“Tap to open” hint" checked={config.showCtaFooter} onChange={v => onChange({ showCtaFooter: v })} />
          </>
        )}

        {kind === 'focus' && (
          <>
            <div>
              <Label>Button label</Label>
              <input
                value={config.buttonLabel}
                maxLength={24}
                onChange={e => onChange({ buttonLabel: e.target.value })}
                placeholder="⏱️ Start Study"
                className="w-full h-9 rounded-xl bg-muted/25 border border-border/20 px-3 text-[12px] font-semibold text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary/50"
              />
            </div>
            <Switch label="Streak chip" checked={config.showStreak} onChange={v => onChange({ showStreak: v })} />
            <Switch label="Total time in status line" checked={config.showTotalTime} onChange={v => onChange({ showTotalTime: v })} />
          </>
        )}
      </Group>

      {/* Tap action */}
      <Group icon={<MousePointerClick className="w-4 h-4" />} title="When I tap the widget" hint="Where the app opens">
        <Seg value={config.tapAction} onChange={v => onChange({ tapAction: v })} options={tapOptions} />
        {kind === 'subject' && <p className="text-[9.5px] text-muted-foreground">Tapping a subject row always resumes where you last worked in that subject.</p>}
      </Group>

      <div className="flex items-center gap-2 pt-1">
        <button type="button" onClick={() => { onApplyToAll(); toast.success('Style copied to all 4 widgets'); }} className="flex-1 h-9 rounded-xl bg-muted/40 hover:bg-muted/60 text-[11px] font-bold text-foreground flex items-center justify-center gap-1.5 transition">
          <Copy className="w-3.5 h-3.5" /> Use this style on all widgets
        </button>
        <button type="button" onClick={() => { onReset(); toast.success('Widget settings reset'); }} className="h-9 px-3 rounded-xl bg-muted/40 hover:bg-muted/60 text-[11px] font-bold text-muted-foreground flex items-center gap-1.5 transition">
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>
    </div>
  );
}
