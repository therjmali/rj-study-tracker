import { Check, Shuffle } from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_SKIN_DEFS, setAppSkin, skinVars, useAppSkin,
  setSkinAutoRotate, useSkinAutoRotate, type AppSkinDef,
} from '../../lib/appSkins';
import { InfoNote } from './SettingsControls';

function SkinTile({ def, active, onPick }: { def: AppSkinDef; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={`${def.name} skin. ${def.desc}`}
      data-qskin={def.id === 'classic' ? undefined : def.id}
      style={skinVars(def.id) as React.CSSProperties}
      onClick={onPick}
      className={`qs-tile ${active ? 'is-active' : ''} ${def.serif ? 'qs-serif' : ''}`}
    >
      <span className="qs-mini" aria-hidden="true">
        <span className="qs-mini-bar" />
        <span className="qs-mini-line" />
        <span className="qs-mini-line is-short" />
        <span className="qs-mini-opt" />
        <span className="qs-mini-opt is-sel" />
      </span>
      <span className="qs-tile-name"><span aria-hidden="true">{def.emoji}</span> {def.name}</span>
      <span className="qs-tile-desc">{def.desc}</span>
      {active && <span className="qs-tile-check" aria-hidden="true"><Check className="h-3 w-3" strokeWidth={3.5} /></span>}
    </button>
  );
}

/** App-wide skin selector + "auto-change on every open" switch for RJ Study Tracker. */
export default function AppSkinPicker() {
  const skin = useAppSkin();
  const autoRotate = useSkinAutoRotate();

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="App skin" className="qs-grid">
        {APP_SKIN_DEFS.map(def => (
          <SkinTile
            key={def.id}
            def={def}
            active={skin === def.id}
            onPick={() => {
              setAppSkin(def.id);
              toast.success(`${def.emoji} ${def.name} skin applied`);
            }}
          />
        ))}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/25 bg-card/45 px-3.5 py-2.5">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
            <Shuffle className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-foreground leading-snug">Auto-change skin on open</p>
            <p className="text-[11px] text-muted-foreground leading-snug">Pick a fresh skin automatically each time the app launches (follows Light/Dark mode)</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoRotate}
          aria-label="Auto-change skin on every open"
          onClick={() => {
            const next = !autoRotate;
            setSkinAutoRotate(next);
            toast.success(next ? 'Auto skin rotation turned ON' : 'Auto skin rotation turned OFF');
          }}
          className={`relative w-11 h-6 rounded-full flex-shrink-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${autoRotate ? 'bg-[#34c759]' : 'bg-foreground/15'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${autoRotate ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
      </div>

      <InfoNote emoji="🎨">
        Applies across the entire app, Syllabus, Topic windows, and Revision sessions — automatically switching between bright and OLED Dark tones with your Display Mode.
      </InfoNote>
    </div>
  );
}
