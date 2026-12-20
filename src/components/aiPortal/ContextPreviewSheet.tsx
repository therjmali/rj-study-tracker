import { useEffect, useState } from 'react';
import { Copy, Download, Paperclip, ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@project/components/ui/dialog';
import { Button } from '@project/components/ui/button';
import { toast } from 'sonner';
import {
  copyToClipboard,
  downloadDigestFile,
  formatDigestAge,
  formatDigestSize,
  setPortalContextTier,
  type BuiltPortalContext,
  type ContextTier,
} from '@/platform/aiPortal';

interface Props {
  open: boolean;
  onClose: () => void;
  digest: BuiltPortalContext;
  updatedAt: number;
  tier: ContextTier;
  /** Shown only for AI in App: allows pausing data attachment for this chat. */
  attachEnabled?: boolean;
  onToggleAttach?: (enabled: boolean) => void;
  /** Optional primary action (e.g., Attach / Share inside Claude or Gemini). */
  onAttachAction?: () => void;
  attachActionLabel?: string;
}

const TIERS: { id: ContextTier; label: string; hint: string }[] = [
  { id: 'smart', label: 'Smart Digest', hint: '.md · ≤ 60 KB' },
  { id: 'compact', label: 'Compact', hint: '.md · ≤ 15 KB' },
  { id: 'full', label: 'Full data', hint: '.json · no files' },
];

export default function ContextPreviewSheet({
  open,
  onClose,
  digest,
  updatedAt,
  tier,
  attachEnabled,
  onToggleAttach,
  onAttachAction,
  attachActionLabel = 'Attach my data',
}: Props) {
  const [showFull, setShowFull] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) { setShowFull(false); return; }
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [open]);

  const previewLimit = 12_000;
  const isLong = digest.content.length > previewLimit;
  const previewText = showFull || !isLong ? digest.content : `${digest.content.slice(0, previewLimit)}\n\n… (${digest.content.length - previewLimit} more characters)`;

  const handleCopy = async () => {
    const ok = await copyToClipboard(digest.content);
    if (ok) toast.success('Study data copied to clipboard');
    else toast.error('Could not copy study data');
  };

  const handleDownload = () => {
    try {
      downloadDigestFile(digest);
      toast.success(`Saved ${digest.fileName}`);
    } catch {
      toast.error('Could not download the file');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg rounded-3xl border-border/40 bg-card p-5 text-foreground shadow-2xl">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="flex items-center gap-2 text-base font-black">
            <Paperclip className="h-4 w-4 text-primary" />
            My study data
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Built directly from your live study progress. Passwords, tokens, API keys, email, device IDs, and file attachments are always removed.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {typeof attachEnabled === 'boolean' && onToggleAttach && (
            <button
              type="button"
              role="switch"
              aria-checked={attachEnabled}
              onClick={() => onToggleAttach(!attachEnabled)}
              className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-2xl border border-border/40 bg-background/60 px-3.5 py-2.5 text-left transition-colors hover:border-primary/40"
            >
              <span className="min-w-0">
                <span className="block text-xs font-bold text-foreground">Attach to this chat</span>
                <span className="block text-[11px] text-muted-foreground">
                  {attachEnabled ? 'Automatically included with every message' : 'Paused for this chat only'}
                </span>
              </span>
              <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${attachEnabled ? 'bg-primary' : 'bg-muted'}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${attachEnabled ? 'left-[22px]' : 'left-0.5'}`} />
              </span>
            </button>
          )}

          {/* Tier selector */}
          <div role="radiogroup" aria-label="Context tier" className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border/30 bg-muted/30 p-1">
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

          {/* Metrics */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-border/30 bg-background/50 px-2.5 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Size</p>
              <p className="text-sm font-black font-mono text-foreground">{formatDigestSize(digest.bytes)}</p>
            </div>
            <div className="rounded-2xl border border-border/30 bg-background/50 px-2.5 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Est. tokens</p>
              <p className="text-sm font-black font-mono text-foreground">~{digest.estimatedTokens.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-border/30 bg-background/50 px-2.5 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Updated</p>
              <p className="text-[11px] font-bold text-foreground mt-0.5">{formatDigestAge(updatedAt, nowMs)}</p>
            </div>
          </div>

          {/* Redaction confirmation + included sections */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                Secrets &amp; attachments stripped
                {digest.redactedCount > 0 ? ` (${digest.redactedCount} item${digest.redactedCount === 1 ? '' : 's'} redacted)` : ''}
                {digest.truncated ? ' · trimmed to size cap' : ''}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {digest.includedSections.map(sec => (
                <span key={sec} className="rounded-full border border-border/35 bg-muted/40 px-2.5 py-0.5 text-[10px] font-semibold text-foreground/85">
                  {sec}
                </span>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span className="truncate font-mono normal-case">{digest.fileName}</span>
              {isLong && (
                <button
                  type="button"
                  onClick={() => setShowFull(v => !v)}
                  className="flex items-center gap-0.5 text-primary normal-case tracking-normal"
                >
                  {showFull ? <><ChevronUp className="h-3 w-3" /> Collapse</> : <><ChevronDown className="h-3 w-3" /> Show all</>}
                </button>
              )}
            </div>
            <pre className="max-h-52 overflow-auto rounded-2xl border border-border/35 bg-background/80 p-3 font-mono text-[10.5px] leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
              {previewText}
            </pre>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onAttachAction && (
              <Button onClick={() => { onClose(); onAttachAction(); }} className="min-h-[44px] flex-1 gap-1.5 rounded-2xl font-bold">
                <Paperclip className="h-4 w-4" />
                {attachActionLabel}
              </Button>
            )}
            <Button variant="outline" onClick={handleCopy} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
              <Copy className="h-4 w-4" /> Copy
            </Button>
            <Button variant="outline" onClick={handleDownload} className="min-h-[44px] gap-1.5 rounded-2xl font-bold">
              <Download className="h-4 w-4" /> Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
