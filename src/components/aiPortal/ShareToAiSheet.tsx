import { useMemo, useState } from 'react';
import { Check, Copy, Download, Share2, ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Button } from '@project/components/ui/button';
import { toast } from 'sonner';
import {
  QUICK_PROMPTS,
  copyToClipboard,
  downloadDigestFile,
  formatDigestSize,
  getStarterPrompt,
  isOfficialAppInstalled,
  setPortalContextTier,
  shareDigestToProvider,
  type BuiltPortalContext,
  type ContextTier,
  type ShareTargetId,
} from '@/platform/aiPortal';
import { ProviderGlyph } from './ProviderGlyph';

interface Props {
  open: boolean;
  onClose: () => void;
  digest: BuiltPortalContext;
  tier: ContextTier;
}

const TIERS: { id: ContextTier; label: string; hint: string }[] = [
  { id: 'smart', label: 'Smart Digest', hint: '.md · ≤ 60 KB' },
  { id: 'compact', label: 'Compact', hint: '.md · ≤ 15 KB' },
  { id: 'full', label: 'Full JSON', hint: '.json · structured' },
];

export default function ShareToAiSheet({ open, onClose, digest, tier }: Props) {
  const [selectedPromptId, setSelectedPromptId] = useState<string>('default');
  const [sharingTarget, setSharingTarget] = useState<ShareTargetId | null>(null);

  const installed = useMemo(() => {
    if (!open) return { claude: false, gemini: false };
    return {
      claude: isOfficialAppInstalled('claude'),
      gemini: isOfficialAppInstalled('gemini'),
    };
  }, [open]);

  const activePrompt = useMemo(() => {
    if (selectedPromptId !== 'default') {
      const found = QUICK_PROMPTS.find(p => p.id === selectedPromptId);
      if (found) return found.prompt;
    }
    return getStarterPrompt(digest.tier, digest.fileName, digest.includedSections);
  }, [selectedPromptId, digest.tier, digest.fileName, digest.includedSections]);

  const handleShare = async (target: ShareTargetId, label: string) => {
    setSharingTarget(target);
    try {
      const res = await shareDigestToProvider(target, digest, activePrompt);
      if (res.ok) {
        if (res.mode === 'app') {
          toast.success(`Shared ${digest.fileName} + prompt to ${label}`);
        } else if (res.mode === 'chooser' || res.mode === 'web-share') {
          toast.success('Pick Claude, Gemini, or any AI app to attach your file');
        } else {
          toast.success(`Saved ${digest.fileName} & copied prompt + data — paste into ${label}`);
        }
        onClose();
      } else if (res.error !== 'cancelled') {
        toast.error(res.error || `Could not share to ${label}`);
      }
    } finally {
      setSharingTarget(null);
    }
  };

  const handleCopyPromptAndData = async () => {
    const payload = `${activePrompt}\n\n---\n\n${digest.content}`;
    const ok = await copyToClipboard(payload);
    if (ok) toast.success('Prompt + study data copied — paste in Claude or Gemini');
    else toast.error('Could not copy to clipboard');
  };

  const handleDownload = () => {
    try {
      downloadDigestFile(digest);
      toast.success(`Saved ${digest.fileName}`);
    } catch {
      toast.error('Could not save file');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg rounded-3xl border-border/40 bg-card p-5 text-foreground shadow-2xl">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="flex items-center gap-2 text-base font-black">
            <Share2 className="h-4 w-4 text-primary" />
            Share study data to Claude or Gemini
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Sends your study file + starter prompt straight to the official Claude or Gemini app. Secrets, tokens, API keys, emails &amp; attachments are stripped.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Format & size summary */}
          <div role="radiogroup" aria-label="Share file format" className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border/30 bg-muted/30 p-1">
            {TIERS.map(t => {
              const active = tier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPortalContextTier(t.id)}
                  className={`min-h-[44px] rounded-xl px-2 py-1.5 text-center transition-colors ${
                    active ? 'bg-card text-foreground shadow-sm border border-border/40' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="block text-[11px] font-black leading-tight">{t.label}</span>
                  <span className="block text-[10px] opacity-80 leading-tight mt-0.5">{t.hint}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-1.5 font-semibold truncate">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="truncate font-mono">{digest.fileName}</span>
            </span>
            <span className="shrink-0 font-bold">
              {formatDigestSize(digest.bytes)} · ~{digest.estimatedTokens.toLocaleString()} tok
            </span>
          </div>

          {/* Starter prompt selection */}
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Starter instruction included with file</p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedPromptId('default')}
                className={`min-h-[32px] rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  selectedPromptId === 'default'
                    ? 'border-primary/40 bg-primary/12 text-primary'
                    : 'border-border/40 bg-background/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {selectedPromptId === 'default' && <Check className="inline h-3 w-3 mr-1" />}
                Overview &amp; Top 3 Priorities
              </button>
              {QUICK_PROMPTS.map(qp => {
                const active = selectedPromptId === qp.id;
                return (
                  <button
                    key={qp.id}
                    type="button"
                    onClick={() => setSelectedPromptId(qp.id)}
                    className={`min-h-[32px] rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-primary/40 bg-primary/12 text-primary'
                        : 'border-border/40 bg-background/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {active && <Check className="inline h-3 w-3 mr-1" />}
                    {qp.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct share targets */}
          <div className="grid gap-2">
            <button
              type="button"
              disabled={sharingTarget !== null}
              onClick={() => void handleShare('claude', 'Claude')}
              className="flex min-h-[54px] w-full items-center gap-3 rounded-2xl border border-border/40 bg-background/70 px-3.5 py-2.5 text-left transition-colors hover:border-[#D97757]/50 hover:bg-[#D97757]/5 active:scale-[0.99]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#D97757]/15 text-[#D97757]">
                <ProviderGlyph id="claude" className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-bold text-foreground">
                  Share to Claude
                  {installed.claude && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400">
                      Installed
                    </span>
                  )}
                </span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  Opens Claude app directly with your {digest.tier === 'full' ? 'JSON' : 'Markdown'} study file attached
                </span>
              </span>
              <Share2 className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              disabled={sharingTarget !== null}
              onClick={() => void handleShare('gemini', 'Gemini')}
              className="flex min-h-[54px] w-full items-center gap-3 rounded-2xl border border-border/40 bg-background/70 px-3.5 py-2.5 text-left transition-colors hover:border-[#4285F4]/50 hover:bg-[#4285F4]/5 active:scale-[0.99]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#4285F4]/15 text-[#4285F4]">
                <ProviderGlyph id="gemini" className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-bold text-foreground">
                  Share to Gemini
                  {installed.gemini && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400">
                      Installed
                    </span>
                  )}
                </span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  Opens Gemini app directly with your study file &amp; prompt
                </span>
              </span>
              <Share2 className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>

            <Button
              variant="outline"
              disabled={sharingTarget !== null}
              onClick={() => void handleShare('system', 'AI app')}
              className="min-h-[46px] w-full justify-between rounded-2xl px-3.5 font-bold"
            >
              <span className="flex items-center gap-2 text-xs">
                <Share2 className="h-4 w-4 text-primary" />
                Share file via system chooser (ChatGPT, Notes, etc.)
              </span>
            </Button>
          </div>

          {/* Copy / Save fallbacks */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/20">
            <Button variant="outline" onClick={handleCopyPromptAndData} className="min-h-[42px] gap-1.5 rounded-2xl text-xs font-bold">
              <Copy className="h-3.5 w-3.5" /> Copy prompt + data
            </Button>
            <Button variant="outline" onClick={handleDownload} className="min-h-[42px] gap-1.5 rounded-2xl text-xs font-bold">
              <Download className="h-3.5 w-3.5" /> Save file
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
