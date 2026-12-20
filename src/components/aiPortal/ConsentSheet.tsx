import { useState } from 'react';
import { ShieldAlert, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@project/components/ui/dialog';
import { Button } from '@project/components/ui/button';
import { formatDigestSize, type AiPortalProvider, type BuiltPortalContext } from '@/platform/aiPortal';

interface Props {
  open: boolean;
  provider: AiPortalProvider;
  digest: BuiltPortalContext;
  onCancel: () => void;
  onAgree: () => void;
}

export default function ConsentSheet({ open, provider, digest, onCancel, onAgree }: Props) {
  const [showPreview, setShowPreview] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onCancel(); }}>
      <DialogContent className="max-w-md rounded-3xl border-border/40 bg-card p-5 text-foreground shadow-2xl">
        <DialogHeader className="text-left space-y-1.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/12 text-primary mb-1">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <DialogTitle className="text-base font-black">
            Connect to {provider.label}?
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            You are opening a third-party service (<b>{provider.label}</b>). Your sign-in happens directly on their site — RJ Tracker Pro never sees, stores, or syncs your password, tokens, or cookies.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="rounded-2xl border border-border/35 bg-background/60 p-3 space-y-1.5">
            <p className="font-bold text-foreground">When you attach or share your study data:</p>
            <p className="text-muted-foreground leading-relaxed">
              Your {digest.tier === 'compact' ? 'Compact Digest' : digest.tier === 'full' ? 'Full JSON' : 'Smart Digest'} ({formatDigestSize(digest.bytes)}, ~{digest.estimatedTokens.toLocaleString()} tokens) is sent to <b>{provider.label}</b> under their privacy policy.
            </p>
            <div className="flex items-start gap-1.5 pt-1 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span className="text-[11px] font-semibold">
                Always stripped: passwords, auth tokens, Supabase keys, AI API keys, email, device IDs, and attachments.
              </span>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            This consent is stored on <b>this device only</b> (never backed up or synced). You can reset it anytime in Settings → AI Tutor.
          </p>

          <button
            type="button"
            onClick={() => setShowPreview(v => !v)}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-border/40 bg-background/50 px-3 text-xs font-bold text-foreground hover:border-primary/40"
          >
            {showPreview ? <><EyeOff className="h-3.5 w-3.5" /> Hide preview</> : <><Eye className="h-3.5 w-3.5" /> Preview my data ({digest.fileName})</>}
          </button>

          {showPreview && (
            <pre className="max-h-40 overflow-auto rounded-2xl border border-border/35 bg-background/80 p-3 font-mono text-[10px] leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
              {digest.content.slice(0, 6000)}{digest.content.length > 6000 ? '\n…' : ''}
            </pre>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Button variant="outline" onClick={onCancel} className="min-h-[44px] flex-1 rounded-2xl font-bold">
              Cancel
            </Button>
            <Button onClick={onAgree} className="min-h-[44px] flex-1 rounded-2xl font-bold">
              Agree &amp; continue
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
