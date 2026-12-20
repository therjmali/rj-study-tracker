import { useState } from 'react';
import { LogOut, RotateCcw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import {
  getPortalProviders,
  isNativePortalAvailable,
  resetPortalConsent,
  savePortalSettings,
  setPortalContextTier,
  setPortalProvider,
  signOutPortalProvider,
  usePortalConsent,
  usePortalSettings,
  type ContextTier,
  type PortalProviderId,
} from '@/platform/aiPortal';
import { ProviderGlyph } from './ProviderGlyph';

const TIER_OPTIONS: { id: ContextTier; title: string; hint: string }[] = [
  { id: 'smart', title: 'Smart Digest', hint: 'Markdown summary, target ≤ 60 KB (recommended)' },
  { id: 'compact', title: 'Compact', hint: 'Headline numbers & top priorities, ≤ 15 KB' },
  { id: 'full', title: 'Full data (JSON)', hint: 'Complete structured study data (no attachments)' },
];

const PRIVACY_TOGGLES: {
  key: 'includeName' | 'includeNotes' | 'includeMood' | 'includeTimeLogs' | 'includeDeadlines';
  label: string;
  hint: string;
}[] = [
  { key: 'includeName', label: 'Include name', hint: 'Let the AI address you by your display name' },
  { key: 'includeNotes', label: 'Include notes text', hint: 'Include topic/session notes (off by default)' },
  { key: 'includeMood', label: 'Include mood', hint: 'Share daily mood logs for empathetic pacing' },
  { key: 'includeTimeLogs', label: 'Include time logs', hint: 'Share 7-day & 30-day study minutes' },
  { key: 'includeDeadlines', label: 'Include deadlines', hint: 'Share upcoming exam dates & countdowns' },
];

export default function AiPortalSettings({ section }: { section: 'engine' | 'context' | 'sessions' }) {
  const s = usePortalSettings();
  const consent = usePortalConsent();
  const [confirmOut, setConfirmOut] = useState<'claude' | 'gemini' | null>(null);
  const native = isNativePortalAvailable();

  if (section === 'engine') {
    return (
      <div className="space-y-2.5">
        <p className="text-[11px] text-muted-foreground">
          Choose which engine opens when you tap AI Tutor. Your last switch is remembered automatically and synced across devices.
        </p>
        <div role="radiogroup" aria-label="Default AI engine" className="grid gap-2">
          {getPortalProviders().map(p => {
            const active = s.provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setPortalProvider(p.id as PortalProviderId);
                  toast.success(`Default engine set to ${p.label}`);
                }}
                className={`flex min-h-[52px] items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                  active ? 'border-primary/50 bg-primary/10' : 'border-border/35 bg-card/50 hover:border-border/60'
                }`}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: `${p.color}20`, color: p.color }}
                >
                  <ProviderGlyph id={p.id} className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold text-foreground">{p.label}</span>
                  <span className="block text-[11px] text-muted-foreground truncate">{p.description}</span>
                </span>
                <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${active ? 'border-primary bg-primary' : 'border-muted-foreground/40'}`} />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (section === 'context') {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Context tier</p>
          <div role="radiogroup" aria-label="Context tier" className="grid gap-1.5">
            {TIER_OPTIONS.map(opt => {
              const active = s.contextTier === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPortalContextTier(opt.id)}
                  className={`flex min-h-[48px] items-center justify-between gap-3 rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                    active ? 'border-primary/50 bg-primary/10' : 'border-border/35 bg-card/50 hover:border-border/60'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-foreground">{opt.title}</span>
                    <span className="block text-[11px] text-muted-foreground">{opt.hint}</span>
                  </span>
                  <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${active ? 'border-primary bg-primary' : 'border-muted-foreground/40'}`} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Optional sections</p>
          {PRIVACY_TOGGLES.map(t => {
            const on = s[t.key];
            return (
              <button
                key={t.key}
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => savePortalSettings({ [t.key]: !on })}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-border/35 bg-card/50 px-3.5 py-2.5 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">{t.label}</span>
                  <span className="block text-[11px] text-muted-foreground">{t.hint}</span>
                </span>
                <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-primary' : 'bg-muted'}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <b>Always stripped:</b> passwords, auth/session tokens, Supabase keys, all AI API keys, email addresses, device identifiers, and file attachments.
          </span>
        </div>
      </div>
    );
  }

  const consentedCount = Object.keys(consent).length;
  const doSignOut = (id: 'claude' | 'gemini', label: string) => {
    if (confirmOut !== id) { setConfirmOut(id); return; }
    setConfirmOut(null);
    const ok = signOutPortalProvider(id);
    if (ok) toast.success(`Signed out of ${label} — your RJ Tracker account is untouched.`);
    else toast.error(`Could not clear ${label} session.`);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-border/35 bg-card/50 p-3.5 space-y-2.5">
        <div>
          <p className="text-xs font-bold text-foreground">Third-party consent (this device only)</p>
          <p className="text-[11px] text-muted-foreground">
            Consent flags are never backed up or synced. {consentedCount > 0 ? `${consentedCount} provider${consentedCount === 1 ? '' : 's'} currently approved.` : 'No third-party providers approved yet.'}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={consentedCount === 0}
          onClick={() => { resetPortalConsent(); toast.success('Consent reset on this device'); }}
          className="min-h-[44px] w-full gap-1.5 rounded-2xl text-xs font-bold"
        >
          <RotateCcw className="h-4 w-4" /> Reset consent
        </Button>
      </div>

      <div className="rounded-2xl border border-border/35 bg-card/50 p-3.5 space-y-2.5">
        <div>
          <p className="text-xs font-bold text-foreground">Embedded browser sessions</p>
          <p className="text-[11px] text-muted-foreground">
            {native
              ? 'Signs out only that provider inside RJ Tracker Pro. Your app account and other provider stay signed in.'
              : 'Available in the Android APK. On web, sign out directly in your browser tabs.'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {([['claude', 'Claude'], ['gemini', 'Gemini']] as const).map(([id, label]) => (
            <Button
              key={id}
              variant="outline"
              disabled={!native}
              onClick={() => doSignOut(id, label)}
              className="min-h-[44px] gap-1.5 rounded-2xl text-xs font-bold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="h-4 w-4" />
              {confirmOut === id ? `Tap again to clear ${label}` : `Sign out of ${label}`}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
