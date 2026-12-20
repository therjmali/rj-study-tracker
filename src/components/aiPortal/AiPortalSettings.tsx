import { ShieldCheck } from 'lucide-react';
import {
  savePortalSettings,
  setPortalContextTier,
  usePortalSettings,
  type ContextTier,
} from '@/platform/aiPortal';

const TIER_OPTIONS: { id: ContextTier; title: string; hint: string }[] = [
  { id: 'smart', title: 'Smart Digest', hint: 'Complete structured Markdown summary, ≤ 60 KB (recommended)' },
  { id: 'compact', title: 'Compact', hint: 'Headline metrics, pace & top priorities, ≤ 15 KB' },
  { id: 'full', title: 'Full data (JSON)', hint: 'Full syllabus JSON including logs & sessions (no attachments)' },
];

const PRIVACY_TOGGLES: {
  key: 'includeName' | 'includeNotes' | 'includeMood' | 'includeTimeLogs' | 'includeDeadlines';
  label: string;
  hint: string;
}[] = [
  { key: 'includeName', label: 'Include name', hint: 'Let the AI Tutor address you personally' },
  { key: 'includeNotes', label: 'Include notes text', hint: 'Include topic & study-log notes (secrets are always scrubbed)' },
  { key: 'includeMood', label: 'Include mood', hint: 'Share daily mood logs for empathetic pacing' },
  { key: 'includeTimeLogs', label: 'Include time logs', hint: 'Share 7-day, 14-day & 30-day study minutes and velocity' },
  { key: 'includeDeadlines', label: 'Include deadlines', hint: 'Share upcoming exam dates & countdowns' },
];

export default function AiPortalSettings() {
  const s = usePortalSettings();

  return (
    <div className="space-y-4">
      <p className="text-[11px] text-muted-foreground leading-relaxed">
        These settings control what study context is attached to the In-App AI Tutor and exported when you tap <strong className="text-foreground">Share to AI</strong> for Claude or Gemini apps.
      </p>

      <div className="space-y-2">
        <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Context detail level</p>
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
        <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">Included context sections</p>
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
          <b>Always stripped automatically:</b> passwords, auth/session tokens, Supabase keys, all AI API keys, email addresses, device identifiers, and file attachments.
        </span>
      </div>
    </div>
  );
}
