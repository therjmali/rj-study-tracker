import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Pencil, Trash2, X, Check, ExternalLink, Copy, ClipboardPaste, Play, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@project/components/ui/input';
import { Button } from '@project/components/ui/button';
import { Textarea } from '@project/components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@project/components/ui/alert-dialog';
import type { ResourceCategory, ResourceLink } from '../../../types';
import {
  RESOURCE_CATEGORIES,
  RESOURCE_CATEGORY_META,
  autoDetectResourceCategory,
  normalizeResourceUrl,
  resolveResourceCategory,
  resourceHostOf,
  parseBatchResourceLines,
  reclassifyUnlockedResources,
} from '../../../lib/resourceCategories';
import ResourceCategoryIcon, { ResourceCategoryGlyph } from './ResourceCategoryIcon';

/* ─────────────────────────────────────────────────────────────────────────
   Resource manager — minimalist, auto-categorized study link shelf.
   • Categories: Video, Audio, PDF (Notes), Test, Other (text-only chips)
   • Left-end icon tile swaps Telegram's icon for a live category emblem
   • Auto-recognizes category live from title & URL (manual tap overrides)
   • Compact Done / Pending status toggle on every resource link
   ───────────────────────────────────────────────────────────────────────── */

function CategoryChips({
  value,
  locked,
  onSelect,
  showIcons = false,
}: {
  value: ResourceCategory;
  locked: boolean;
  onSelect: (cat: ResourceCategory) => void;
  showIcons?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Category</span>
        <span className="text-[10px] font-semibold text-primary/80">
          {locked ? 'Manual (tap active to auto)' : 'Auto from title'}
        </span>
      </div>
      <div role="radiogroup" aria-label="Resource category" className="flex flex-wrap gap-1.5">
        {RESOURCE_CATEGORIES.map(cat => {
          const active = value === cat;
          const meta = RESOURCE_CATEGORY_META[cat];
          return (
            <button
              key={cat}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(cat)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors active:scale-95 ${
                active
                  ? 'bg-primary/15 border-primary/35 text-primary shadow-sm'
                  : 'bg-card/60 border-border/20 text-muted-foreground hover:text-foreground hover:bg-muted/30'
              }`}
            >
              {showIcons && <ResourceCategoryGlyph category={cat} sizeClass="w-3.5 h-3.5 shrink-0" />}
              <span>{meta.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function ResourceManager({
  resources,
  onChange,
  onLaunchQuizTest,
}: {
  resources: ResourceLink[];
  onChange: (links: ResourceLink[]) => void;
  onLaunchQuizTest?: (r: ResourceLink) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchOverrides, setBatchOverrides] = useState<Record<string, ResourceCategory>>({});
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [manualCategory, setManualCategory] = useState<ResourceCategory | null>(null);
  const [error, setError] = useState('');

  const [editId, setEditId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editManualCat, setEditManualCat] = useState<ResourceCategory | null>(null);
  const [editError, setEditError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ResourceLink | null>(null);
  const [filterCat, setFilterCat] = useState<'all' | ResourceCategory>('all');

  const existing = useMemo(() => new Set(resources.map(r => r.url)), [resources]);

  const detectedAddCategory = useMemo(
    () => autoDetectResourceCategory(newTitle, newUrl),
    [newTitle, newUrl],
  );
  const activeAddCategory = manualCategory ?? detectedAddCategory;

  const detectedEditCategory = useMemo(
    () => autoDetectResourceCategory(editTitle, editUrl),
    [editTitle, editUrl],
  );
  const activeEditCategory = editManualCat ?? detectedEditCategory;

  const { counts, doneCount, availableCategories } = useMemo(() => {
    const map: Record<ResourceCategory, number> = { video: 0, audio: 0, pdf: 0, test: 0, other: 0 };
    let done = 0;
    for (const r of resources) {
      const cat = resolveResourceCategory(r);
      map[cat] += 1;
      if (r.status === 'done') done += 1;
    }
    const avail = RESOURCE_CATEGORIES.filter(c => map[c] > 0);
    return { counts: map, doneCount: done, availableCategories: avail };
  }, [resources]);

  const visibleResources = useMemo(() => {
    if (filterCat === 'all') return resources;
    return resources.filter(r => resolveResourceCategory(r) === filterCat);
  }, [resources, filterCat]);

  const closeAdd = () => {
    setAdding(false);
    setBatchMode(false);
    setBatchText('');
    setBatchOverrides({});
    setNewUrl('');
    setNewTitle('');
    setManualCategory(null);
    setError('');
  };

  const batchParsed = useMemo(() => {
    if (!batchMode || !batchText.trim()) return [];
    return parseBatchResourceLines(batchText, existing).map(item => ({
      ...item,
      category: batchOverrides[item.url] ?? item.category,
      locked: !!batchOverrides[item.url],
    }));
  }, [batchMode, batchText, existing, batchOverrides]);

  const batchValidCount = batchParsed.filter(i => !i.duplicate).length;

  const handleBatchAdd = () => {
    const fresh = batchParsed.filter(i => !i.duplicate);
    if (fresh.length === 0) {
      toast.info('No new valid links found to add');
      return;
    }
    const baseTs = Date.now();
    onChange([
      ...resources,
      ...fresh.map((item, idx) => ({
        id: `res-${baseTs}-${idx}`,
        url: item.url,
        title: item.title,
        type: item.category,
        ...(item.locked ? { categoryLocked: true } : {}),
        status: 'pending' as const,
      })),
    ]);
    navigator.vibrate?.(12);
    toast.success(`Added ${fresh.length} categorized link${fresh.length === 1 ? '' : 's'}`);
    closeAdd();
  };

  const reclassifyPreview = useMemo(() => reclassifyUnlockedResources(resources), [resources]);

  const handleReclassify = () => {
    if (reclassifyPreview.changed === 0) return;
    onChange(reclassifyPreview.next);
    toast.success(`Updated categories for ${reclassifyPreview.changed} link${reclassifyPreview.changed === 1 ? '' : 's'}`);
  };

  const handlePasteUrl = async () => {
    try {
      const txt = await navigator.clipboard?.readText();
      if (txt?.trim()) {
        setNewUrl(txt.trim());
        setError('');
      }
    } catch {
      toast.info('Paste link directly into the URL field');
    }
  };

  const addLink = () => {
    const url = normalizeResourceUrl(newUrl);
    if (!url) { setError('Enter a valid link, e.g. https://t.me/…'); return; }
    if (existing.has(url)) { setError('This link is already saved'); return; }
    const title = newTitle.trim() || resourceHostOf(url);
    const finalCat = manualCategory ?? autoDetectResourceCategory(title, url);
    onChange([
      ...resources,
      {
        id: `res-${Date.now()}`,
        url,
        title,
        type: finalCat,
        ...(manualCategory ? { categoryLocked: true } : {}),
        status: 'pending',
      },
    ]);
    navigator.vibrate?.(10);
    toast.success(`${RESOURCE_CATEGORY_META[finalCat].label} link added`);
    closeAdd();
  };

  const startEdit = (r: ResourceLink) => {
    setEditId(r.id);
    setEditUrl(r.url);
    setEditTitle(r.title);
    setEditManualCat(r.categoryLocked ? resolveResourceCategory(r) : null);
    setEditError('');
  };

  const saveEdit = () => {
    const url = normalizeResourceUrl(editUrl);
    if (!url) { setEditError('Enter a valid link'); return; }
    if (resources.some(r => r.id !== editId && r.url === url)) { setEditError('Another saved link already uses this URL'); return; }
    const title = editTitle.trim() || resourceHostOf(url);
    const finalCat = editManualCat ?? autoDetectResourceCategory(title, url);
    onChange(resources.map(r => (
      r.id === editId
        ? { ...r, url, title, type: finalCat, categoryLocked: !!editManualCat }
        : r
    )));
    toast.success(`${RESOURCE_CATEGORY_META[finalCat].label} link updated`);
    setEditId(null);
  };

  const toggleStatus = (r: ResourceLink) => {
    const next = r.status === 'done' ? 'pending' : 'done';
    onChange(resources.map(item => (item.id === r.id ? { ...item, status: next } : item)));
    navigator.vibrate?.(10);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    onChange(resources.filter(r => r.id !== deleteTarget.id));
    navigator.vibrate?.(15);
    toast.success('Link deleted');
    setDeleteTarget(null);
  };

  const copy = (url: string) =>
    navigator.clipboard?.writeText(url).then(() => toast.success('Link copied')).catch(() => toast.error('Copy failed'));

  const showFilterStrip = resources.length >= 2 && (availableCategories.length >= 2 || filterCat !== 'all');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-semibold text-muted-foreground">
          {resources.length === 0
            ? 'No links yet'
            : doneCount > 0
              ? `${resources.length} link${resources.length !== 1 ? 's' : ''} · ${doneCount}/${resources.length} done`
              : `${resources.length} saved link${resources.length !== 1 ? 's' : ''}`}
        </span>
        <div className="flex items-center gap-1.5">
          {reclassifyPreview.changed > 0 && (
            <button
              type="button"
              onClick={handleReclassify}
              title="Re-detect Video, Audio, PDF & Test categories from titles"
              className="h-8 px-2.5 rounded-full border border-accent/30 bg-accent/10 text-accent text-[10px] font-bold flex items-center gap-1 hover:bg-accent/15 active:scale-95 transition"
            >
              <Wand2 className="w-3 h-3" /> Re-scan ({reclassifyPreview.changed})
            </button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => (adding ? closeAdd() : setAdding(true))}
            aria-label={adding ? 'Close add link form' : 'Add a link'}
            aria-expanded={adding}
            className={`h-8 pl-2.5 pr-3 rounded-full border flex items-center gap-1 text-[11px] font-bold transition-colors ${
              adding ? 'bg-muted/40 border-border/30 text-foreground' : 'bg-primary/10 border-primary/25 text-primary'
            }`}
          >
            <Plus className={`w-3.5 h-3.5 transition-transform duration-200 ${adding ? 'rotate-45' : ''}`} /> {adding ? 'Close' : 'Add link'}
          </motion.button>
        </div>
      </div>

      {/* Minimalist text-only category filter strip */}
      {showFilterStrip && (
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide pb-0.5" role="tablist" aria-label="Filter resources by category">
          <button
            type="button"
            role="tab"
            aria-selected={filterCat === 'all'}
            onClick={() => setFilterCat('all')}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors shrink-0 ${
              filterCat === 'all'
                ? 'bg-primary/14 border-primary/30 text-primary'
                : 'bg-card/40 border-border/15 text-muted-foreground hover:text-foreground'
            }`}
          >
            All · {resources.length}
          </button>
          {availableCategories.map(cat => {
            const active = filterCat === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterCat(active ? 'all' : cat)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-primary/14 border-primary/30 text-primary'
                    : 'bg-card/40 border-border/15 text-muted-foreground hover:text-foreground'
                }`}
              >
                {RESOURCE_CATEGORY_META[cat].shortLabel} · {counts[cat]}
              </button>
            );
          })}
        </div>
      )}

      <AnimatePresence initial={false}>
        {adding && (
          <motion.div key="add" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-card/70 p-0.5 border border-border/20">
                <button
                  type="button"
                  onClick={() => setBatchMode(false)}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors ${!batchMode ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Single Link
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode(true)}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors ${batchMode ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Batch Import
                </button>
              </div>

              {batchMode ? (
                <>
                  <Textarea
                    value={batchText}
                    onChange={e => setBatchText(e.target.value)}
                    rows={4}
                    placeholder={'Paste multiple links (one per line):\nShock Lecture Video | https://t.me/...\nECG Cheat Sheet PDF - https://t.me/...\nOBG Grand Test 1 | https://t.me/...'}
                    className="text-xs bg-card border-border/25 rounded-xl font-mono"
                  />
                  {batchParsed.length > 0 && (
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                      {batchParsed.map((item, idx) => (
                        <div key={`${item.url}-${idx}`} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] ${item.duplicate ? 'opacity-50 border-border/15 bg-muted/20' : 'border-border/25 bg-card'}`}>
                          <ResourceCategoryIcon category={item.category} />
                          <span className="flex-1 min-w-0 truncate font-semibold text-foreground">{item.title}</span>
                          {item.duplicate ? (
                            <span className="text-[9px] font-bold text-amber-600 dark:text-amber-400 shrink-0">Duplicate</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const curIdx = RESOURCE_CATEGORIES.indexOf(item.category);
                                const nextCat = RESOURCE_CATEGORIES[(curIdx + 1) % RESOURCE_CATEGORIES.length];
                                setBatchOverrides(prev => ({ ...prev, [item.url]: nextCat }));
                              }}
                              title="Tap to cycle category"
                              className="px-2 py-0.5 rounded-md border border-primary/25 bg-primary/10 text-primary text-[10px] font-bold shrink-0"
                            >
                              {RESOURCE_CATEGORY_META[item.category].shortLabel}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={closeAdd} className="flex-1 h-9 text-xs rounded-xl">Cancel</Button>
                    <Button type="button" size="sm" onClick={handleBatchAdd} disabled={batchValidCount === 0} className="flex-1 h-9 text-xs rounded-xl font-bold gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add {batchValidCount || ''} Link{batchValidCount === 1 ? '' : 's'}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <Input
                      autoFocus
                      placeholder="Paste URL (Telegram, YouTube, PDF…)"
                      value={newUrl}
                      inputMode="url"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={e => { setNewUrl(e.target.value); setError(''); }}
                      onKeyDown={e => { if (e.key === 'Enter') addLink(); if (e.key === 'Escape') closeAdd(); }}
                      className="h-9 text-xs bg-card border-border/25 rounded-xl flex-1"
                    />
                    <button
                      type="button"
                      onClick={handlePasteUrl}
                      aria-label="Paste URL from clipboard"
                      title="Paste URL"
                      className="w-9 h-9 rounded-xl border border-border/25 bg-card flex items-center justify-center text-muted-foreground hover:text-primary active:scale-95 transition shrink-0"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <Input
                    placeholder="Title (auto-detects Video, Audio, PDF, Test)"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') addLink(); }}
                    className="h-9 text-xs bg-card border-border/25 rounded-xl"
                  />
                  <CategoryChips
                    value={activeAddCategory}
                    locked={manualCategory !== null}
                    showIcons
                    onSelect={cat => setManualCategory(prev => (prev === cat ? null : cat))}
                  />
                  {error && <p className="text-[10px] font-semibold text-destructive">{error}</p>}
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={closeAdd} className="flex-1 h-9 text-xs rounded-xl">Cancel</Button>
                    <Button type="button" size="sm" onClick={addLink} disabled={!newUrl.trim()} className="flex-1 h-9 text-xs rounded-xl font-bold gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add {RESOURCE_CATEGORY_META[activeAddCategory].shortLabel}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-1.5">
        {visibleResources.map(r => {
          const category = resolveResourceCategory(r);
          const meta = RESOURCE_CATEGORY_META[category];
          const isDone = r.status === 'done';
          const editing = editId === r.id;

          return (
            <div
              key={r.id}
              className={`rounded-xl border transition-colors ${
                editing
                  ? 'border-primary/30 bg-primary/5'
                  : isDone
                    ? 'border-secondary/25 bg-secondary/5'
                    : 'border-border/15 bg-muted/10'
              }`}
            >
              {editing ? (
                <div className="p-2.5 space-y-2" data-testid="resource-edit-form">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/15">
                    <div className="flex items-center gap-2 min-w-0">
                      <ResourceCategoryIcon category={activeEditCategory} done={isDone} />
                      <div className="min-w-0">
                        <p className="text-[11px] font-black text-foreground leading-tight">
                          {RESOURCE_CATEGORY_META[activeEditCategory].label}
                        </p>
                        <p className="text-[10px] font-medium text-muted-foreground leading-tight truncate">
                          {RESOURCE_CATEGORY_META[activeEditCategory].hint}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/25 shrink-0">
                      {editManualCat !== null ? 'Manual' : 'Auto'}
                    </span>
                  </div>
                  <Input
                    value={editTitle}
                    placeholder="Title"
                    onChange={e => setEditTitle(e.target.value)}
                    className="h-9 text-xs bg-card border-border/25 rounded-xl"
                  />
                  <Input
                    value={editUrl}
                    placeholder="URL"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={e => { setEditUrl(e.target.value); setEditError(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditId(null); }}
                    className="h-9 text-xs bg-card border-border/25 rounded-xl font-mono"
                  />
                  <CategoryChips
                    value={activeEditCategory}
                    locked={editManualCat !== null}
                    showIcons
                    onSelect={cat => setEditManualCat(prev => (prev === cat ? null : cat))}
                  />
                  {editError && <p className="text-[10px] font-semibold text-destructive">{editError}</p>}
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditId(null)} className="flex-1 h-8 text-xs rounded-xl gap-1">
                      <X className="w-3 h-3" /> Cancel
                    </Button>
                    <Button type="button" size="sm" onClick={saveEdit} className="flex-1 h-8 text-xs rounded-xl font-bold gap-1">
                      <Check className="w-3.5 h-3.5" /> Save
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 p-2">
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 flex-1 min-w-0 active:opacity-70">
                    <ResourceCategoryIcon category={category} done={isDone} />
                    <span className="flex-1 min-w-0">
                      <span
                        className={`block text-[12px] font-semibold leading-snug line-clamp-2 ${
                          isDone ? 'text-foreground/75' : 'text-foreground'
                        }`}
                        style={{ overflowWrap: 'anywhere' }}
                      >
                        {r.title}
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground mt-0.5 min-w-0">
                        <span className="font-bold text-foreground/75 shrink-0">{meta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{resourceHostOf(r.url)}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
                        {isDone && (
                          <span className="ml-0.5 px-1.5 py-px rounded bg-secondary/15 text-secondary font-bold text-[10px] leading-none shrink-0">
                            Done
                          </span>
                        )}
                      </span>
                    </span>
                  </a>
                  <div className="flex items-center gap-1 shrink-0">
                    {category === 'test' && onLaunchQuizTest && (
                      <button
                        type="button"
                        onClick={() => onLaunchQuizTest(r)}
                        aria-label={`Practice ${r.title} in Quiz Master Pro`}
                        title="Open in Quiz Master Pro"
                        className="w-7 h-7 rounded-lg border border-primary/25 bg-primary/10 text-primary flex items-center justify-center hover:bg-primary/20 active:scale-90 transition"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleStatus(r)}
                      aria-pressed={isDone}
                      aria-label={isDone ? `Mark ${r.title} pending` : `Mark ${r.title} done`}
                      title={isDone ? 'Done — tap to mark pending' : 'Mark done'}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center active:scale-90 transition ${
                        isDone
                          ? 'bg-secondary/15 border-secondary/35 text-secondary'
                          : 'bg-card/50 border-border/20 text-muted-foreground/60 hover:text-secondary hover:border-secondary/30'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={isDone ? 3 : 2} />
                    </button>
                    <button
                      type="button"
                      onClick={() => copy(r.url)}
                      aria-label={`Copy link ${r.title}`}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted/40 active:scale-90 transition"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(r)}
                      aria-label={`Edit link ${r.title}`}
                      className="w-7 h-7 rounded-lg bg-accent/10 border border-accent/15 flex items-center justify-center text-accent hover:bg-accent/20 active:scale-90 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      aria-label={`Delete link ${r.title}`}
                      className="w-7 h-7 rounded-lg bg-destructive/8 border border-destructive/15 flex items-center justify-center text-destructive hover:bg-destructive/15 active:scale-90 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {resources.length === 0 && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="w-full py-5 rounded-xl border-2 border-dashed border-border/30 text-[11px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors"
          >
            + Add your first link — Video, Audio, PDF (Notes), Test, Other
          </button>
        )}

        {resources.length > 0 && visibleResources.length === 0 && (
          <div className="py-4 text-center text-[11px] text-muted-foreground">
            No {RESOURCE_CATEGORY_META[filterCat as ResourceCategory]?.label} links yet.{' '}
            <button type="button" onClick={() => setFilterCat('all')} className="text-primary font-bold underline">
              Show all
            </button>
          </div>
        )}
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={o => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent className="">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this link?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.title}” ({deleteTarget ? resourceHostOf(deleteTarget.url) : ''}) will be removed from this topic. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
