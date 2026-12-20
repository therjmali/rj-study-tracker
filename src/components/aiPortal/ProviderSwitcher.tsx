import { AlertTriangle, Check, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@project/components/ui/popover';
import {
  getPortalProvider,
  getPortalProviders,
  isNativePortalAvailable,
  portalHapticTick,
  type PortalAuthStatus,
  type PortalProviderId,
} from '@/platform/aiPortal';
import { ProviderGlyph } from './ProviderGlyph';

interface Props {
  active: PortalProviderId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: PortalProviderId) => void;
  apiConfigured: boolean;
  authStatuses: Record<string, PortalAuthStatus>;
}

function statusLine(id: string, apiConfigured: boolean, authStatuses: Record<string, PortalAuthStatus>): {
  text: string;
  tone: 'ready' | 'warn' | 'muted';
} {
  if (id === 'ai-in-app') {
    return apiConfigured
      ? { text: 'Key connected', tone: 'ready' }
      : { text: 'Key missing', tone: 'warn' };
  }
  if (!isNativePortalAvailable()) {
    return { text: 'Opens in browser / share', tone: 'muted' };
  }
  const st = authStatuses[id] ?? 'unknown';
  if (st === 'signed-in') return { text: 'Signed in', tone: 'ready' };
  if (st === 'signed-out') return { text: 'Not signed in', tone: 'warn' };
  return { text: 'Status unknown', tone: 'muted' };
}

export default function ProviderSwitcher({
  active,
  open,
  onOpenChange,
  onSelect,
  apiConfigured,
  authStatuses,
}: Props) {
  const providers = getPortalProviders();
  const current = getPortalProvider(active);
  const currentStatus = statusLine(current.id, apiConfigured, authStatuses);

  const handleSelect = (id: PortalProviderId) => {
    if (id !== active) portalHapticTick();
    onOpenChange(false);
    onSelect(id);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`AI engine: ${current.label} (${currentStatus.text}). Tap to switch`}
          className="flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-border/50 bg-card px-2.5 text-xs font-bold text-foreground shadow-sm transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${current.color}20`, color: current.color }}
          >
            <ProviderGlyph id={current.id} className="h-3.5 w-3.5" />
          </span>
          <span className="max-w-[5.25rem] truncate">{current.shortLabel}</span>
          {currentStatus.tone === 'ready' ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" title={currentStatus.text}>
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            </span>
          ) : currentStatus.tone === 'warn' ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400" title={currentStatus.text}>
              <AlertTriangle className="h-2.5 w-2.5" />
            </span>
          ) : null}
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        role="menu"
        aria-label="Choose AI engine"
        className="w-[min(18.5rem,calc(100vw-1.5rem))] rounded-3xl border border-border/40 bg-card p-2 text-foreground shadow-2xl"
      >
        <p className="px-3 pb-1.5 pt-1 text-[10px] font-black uppercase tracking-[0.16em] text-muted-foreground">
          AI Portal Engine
        </p>
        <div className="space-y-1">
          {providers.map((p) => {
            const selected = p.id === active;
            const st = statusLine(p.id, apiConfigured, authStatuses);
            return (
              <button
                key={p.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => handleSelect(p.id as PortalProviderId)}
                className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  selected ? 'bg-primary/10 border border-primary/25' : 'hover:bg-muted/50 border border-transparent'
                }`}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: `${p.color}20`, color: p.color }}
                >
                  <ProviderGlyph id={p.id} className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-extrabold text-foreground">{p.label}</span>
                  <span className={`block truncate text-[11px] font-semibold ${
                    st.tone === 'ready' ? 'text-emerald-600 dark:text-emerald-400'
                      : st.tone === 'warn' ? 'text-amber-600 dark:text-amber-400'
                        : 'text-muted-foreground'
                  }`}>
                    {st.text}
                  </span>
                </span>
                {selected && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
