import StreakRulesSettings from './StreakRulesSettings';
import { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, ChevronDown, ChevronRight, ArrowLeft, CornerDownLeft } from 'lucide-react';
import { Input } from '@project/components/ui/input';
import type { Subject, DailyLog, User, AppState, UserSettings, HistoryEntry, ExamConfig, TrashItem, Reminder, DbStudySession } from '../../types';
import { getStats } from '../../lib/gamification';
import { normalizeText, tokenizeQuery, scoreTitle, fuzzyIncludesAll } from '../../lib/searchUtils';
import HighlightText from '../shared/HighlightText';
import { scrollAndHighlightMatches } from '../../lib/domHighlight';
import {
  SETTINGS_GROUPS,
  SETTINGS_CATEGORIES,
  type ItemId,
  type ItemMeta,
  type CategoryMeta,
} from '../../lib/settingsSearchCatalog';
export type { ItemId };
import GamificationPanel from '../GamificationPanel';
import ExamCountdown from '../ExamCountdown';
import ReminderManager from '../reminders/ReminderManager';
import OverviewTab from '../profile/OverviewTab';
import AiDevicePanel from '../platform/AiDevicePanel';
import AiPortalSettings from '../aiPortal/AiPortalSettings';
import UpdatePanel from '../platform/UpdatePanel';
import PerformanceSettings from './PerformanceSettings';
import AppIconPanel from '../platform/AppIconPanel';
import NotificationsPanel from '../platform/NotificationsPanel';
import AutoBackupPanel from '../platform/AutoBackupPanel';
import CloudSettingsPanel from '../cloud/CloudSettingsPanel';
import DataHub, { type DataHubTab } from '../data/DataHub';
import TextLayoutSettings from './TextLayoutSettings';
import ZoomSettings from './ZoomSettings';
import AppSkinPicker from './AppSkinPicker';
import {
  DisplayModeSettings, AccentColorSettings, StudentModeSettings, StudyGoalsSettings, SRSSettings,
  PomodoroSettingsPanel, HelpGuideSettings, KeyboardShortcutsSettings,
} from './SettingsSections';

/* ═══════════════════════════════════════════════════════════════════════
   SETTINGS HUB
   One searchable, categorised home for every preference in the app.

   Categories  →  Settings (sub-categories)  →  controls
   ═══════════════════════════════════════════════════════════════════════ */

export interface SettingsHubProps {
  user: User;
  onUpdateUser: (u: User) => void;
  subjects: Subject[];
  dailyLogs: DailyLog[];
  appState: AppState;
  settings: UserSettings;
  onUpdateSettings: (s: UserSettings) => void;
  onImport: (s: AppState) => void;
  onReset: () => void;
  onClearHistory: () => void;
  history: HistoryEntry[];
  exams: ExamConfig[];
  onUpdateExams: (e: ExamConfig[]) => void;
  onPomodoroComplete: (data: { minutes: number; subjectId?: string; unitId?: string; topicId?: string }) => void;
  trash: TrashItem[];
  onRestoreTrash: (id: string) => void;
  onDeleteTrash: (id: string) => void;
  onEmptyTrash: () => void;
  reminders?: Reminder[];
  onUpdateReminders?: (r: Reminder[]) => void;
  onOpenHelp?: () => void;
  dbSessions?: DbStudySession[];
  initialSection?: string;
  /** Opens the profile editor sheet (owned by ProfilePage). */
  onEditProfile?: () => void;
  /** When provided, the search box renders into this element (the sticky header) instead of inline. */
  searchSlot?: HTMLElement | null;
  /** Ask the hub to open a setting from outside (status chips / global search). Change `n` to re-trigger. */
  jump?: { id: string; query?: string; n: number } | null;
}

const GROUPS = SETTINGS_GROUPS;
const CATEGORIES: CategoryMeta[] = SETTINGS_CATEGORIES;

const LEGACY_SECTION: Record<string, { cat: string; item?: ItemId }> = {
  analytics: { cat: 'insights', item: 'analytics' },
  achievements: { cat: 'insights', item: 'achievements' },
  appearance: { cat: 'appearance' },
  preferences: { cat: 'study' },
  productivity: { cat: 'focus' },
  data: { cat: 'data' },
};

interface FlatItem extends ItemMeta { catId: string; catTitle: string; haystack: string; titleN: string }

const SUGGESTIONS = ['App skin', 'Dark mode', 'Text size', 'Daily goal', 'Cloud sync', 'Backup', 'Reminder', 'Timer'];

export default function SettingsHub(props: SettingsHubProps) {
  const { subjects, dailyLogs, settings, onUpdateSettings, dbSessions, trash, reminders, onUpdateReminders, onOpenHelp, initialSection, onEditProfile, searchSlot, jump } = props;
  const rootRef = useRef<HTMLDivElement>(null);

  // Which sections are even available (some depend on optional callbacks)
  const categories = useMemo(() => CATEGORIES
    .map(c => ({ ...c, items: c.items.filter(i => !(i.id === 'reminders' && !onUpdateReminders) && !(i.id === 'help' && !onOpenHelp)) }))
    .filter(c => c.items.length > 0), [onUpdateReminders, onOpenHelp]);

  const flat = useMemo<FlatItem[]>(() => categories.flatMap(c => c.items.map(i => ({
    ...i, catId: c.id, catTitle: c.title,
    titleN: normalizeText(i.title),
    haystack: normalizeText(`${i.title} ${i.description} ${i.keywords.join(' ')} ${c.title} ${c.subtitle}`),
  }))), [categories]);

  const initial = initialSection ? LEGACY_SECTION[initialSection] : undefined;
  const [activeCat, setActiveCat] = useState<string | null>(initial?.cat ?? null);
  const [highlightedId, setHighlightedId] = useState<ItemId | null>(initial?.item ?? null);
  const [openItems, setOpenItems] = useState<Set<ItemId>>(() => {
    if (!initial) return new Set();
    if (initial.item) return new Set([initial.item]);
    const cat = CATEGORIES.find(c => c.id === initial.cat);
    return new Set(cat && cat.items.length <= 3 ? cat.items.map(i => i.id) : []);
  });

  /* ── search ── */
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [activeIdx, setActiveIdx] = useState(0);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const tokens = useMemo(() => tokenizeQuery(deferredQuery), [deferredQuery]);
  const searching = tokens.length > 0;

  const { results, fuzzy } = useMemo(() => {
    if (!tokens.length) return { results: [] as FlatItem[], fuzzy: false };
    let hits = flat
      .filter(it => tokens.every(t => it.haystack.includes(t)))
      .map(it => ({ it, score: scoreTitle(it.title, tokens) * 3 + (tokens.every(t => it.titleN.includes(t)) ? 200 : 0) + (it.keywords.some(k => tokens.some(t => normalizeText(k).startsWith(t))) ? 40 : 0) }));
    let isFuzzy = false;
    if (hits.length === 0 && tokens.some(t => t.length >= 4)) {
      hits = flat.filter(it => fuzzyIncludesAll(it.haystack, tokens)).map(it => ({ it, score: 1 }));
      isFuzzy = hits.length > 0;
    }
    hits.sort((a, b) => b.score - a.score);
    return { results: hits.map(h => h.it), fuzzy: isFuzzy };
  }, [tokens, flat]);

  useEffect(() => { setActiveIdx(0); }, [deferredQuery]);

  /* ── navigation ── */
  const [scrollTarget, setScrollTarget] = useState<{ id: ItemId; query: string; nonce: number } | null>(null);
  const [dataTab, setDataTab] = useState<{ tab: DataHubTab; n: number }>({ tab: 'download', n: 0 });
  const highlightTimerRef = useRef<number | null>(null);
  useEffect(() => () => { if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current); }, []);

  const enterCategory = useCallback((catId: string) => {
    const cat = categories.find(c => c.id === catId);
    setActiveCat(catId);
    setHighlightedId(null);
    if (cat) {
      setOpenItems(new Set(cat.items.length <= 3 ? cat.items.map(i => i.id) : [cat.items[0].id]));
    }
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [categories]);

  const leaveCategory = useCallback(() => {
    setActiveCat(null);
    setHighlightedId(null);
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);

  const toggleItem = useCallback((id: ItemId) => setOpenItems(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; }), []);

  const goTo = useCallback((it: { id: ItemId; catId: string }, explicitQuery?: string) => {
    const activeQ = (explicitQuery ?? query).trim();
    if (it.id === 'dataHub') {
      // Land on the tab that matches what was searched for ("trash", "restore", …)
      const q = normalizeText(activeQ);
      const tab: DataHubTab = /trash|bin|delet|recover|empty/.test(q) ? 'trash' : /restor|import|reset|clear|merge|upload|json|file/.test(q) ? 'restore' : 'download';
      setDataTab(d => ({ tab, n: d.n + 1 }));
    }
    setActiveCat(it.catId);
    setOpenItems(new Set([it.id]));
    setHighlightedId(it.id);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedId(prev => (prev === it.id ? null : prev)), 3000);
    setQuery('');
    inputRef.current?.blur();
    setScrollTarget({ id: it.id, query: activeQ, nonce: Date.now() });
  }, [query]);

  // After the category view & target have rendered, scroll it into view, pulse it, and highlight matched words
  useEffect(() => {
    if (!scrollTarget) return;
    const cancel = scrollAndHighlightMatches({
      targetSelector: `#setting-${scrollTarget.id}`,
      query: scrollTarget.query,
      expandClosedAccordions: true,
    });
    const t = window.setTimeout(() => setScrollTarget(null), 120);
    return () => { window.clearTimeout(t); cancel(); };
  }, [scrollTarget]);

  // Status chips (and Global Search) can open any setting sub-section directly with highlight
  useEffect(() => {
    if (!jump) return;
    const target = flat.find(i => i.id === jump.id);
    if (target) goTo(target, jump.query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n]);

  // Results render in the body while the (sticky) search box stays at the top: bring them into view
  useEffect(() => {
    if (searching) rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [searching]);

  // Deep-link on first mount
  useEffect(() => { if (initial?.item) setScrollTarget({ id: initial.item, query: '', nonce: 1 }); /* eslint-disable-next-line */ }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => Math.min(i + 1, Math.max(results.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { const r = results[activeIdx]; if (r) { e.preventDefault(); goTo(r); } }
    else if (e.key === 'Escape') { if (query) { e.preventDefault(); e.stopPropagation(); setQuery(''); } }
  };

  /* ── derived data for sections ── */
  const stats = useMemo(() => getStats(subjects, dailyLogs, dbSessions), [subjects, dailyLogs, dbSessions]);

  const renderItem = (id: ItemId) => {
    switch (id) {
      case 'analytics': return <OverviewTab subjects={subjects} dailyLogs={dailyLogs} stats={stats} dbSessions={dbSessions} />;
      case 'achievements': return <GamificationPanel subjects={subjects} dailyLogs={dailyLogs} onPomodoroComplete={props.onPomodoroComplete} pomodoroSettings={settings.pomodoroSettings} initialTab={initialSection === 'achievements' ? 'overview' : 'achievements'} dbSessions={dbSessions} />;
      case 'perfMode': return <PerformanceSettings />;
      case 'displayMode': return <DisplayModeSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'appSkin': return <AppSkinPicker />;
      case 'accent': return <AccentColorSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'textLayout': return <TextLayoutSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'zoom': return <ZoomSettings />;
      case 'studentMode': return <StudentModeSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'goals': return <StudyGoalsSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'exams': return <ExamCountdown subjects={subjects} exams={props.exams} onUpdateExams={props.onUpdateExams} />;
      case 'srs': return <SRSSettings settings={settings} onUpdate={onUpdateSettings} />;
      case 'streakRules': return <StreakRulesSettings />;
      case 'pomodoroTool': return <GamificationPanel subjects={subjects} dailyLogs={dailyLogs} onPomodoroComplete={props.onPomodoroComplete} pomodoroSettings={settings.pomodoroSettings} initialTab="pomodoro" />;
      case 'pomodoroPrefs': return <PomodoroSettingsPanel settings={settings} onUpdate={onUpdateSettings} />;
      case 'reminders': return onUpdateReminders ? <ReminderManager reminders={reminders || []} onUpdate={onUpdateReminders} /> : null;
      case 'aiDevice': return <AiDevicePanel />;
      case 'aiPortalContext': return <AiPortalSettings />;
      case 'appUpdate': return <UpdatePanel />;
      case 'appIcon': return <AppIconPanel />;
      case 'notifications': return <NotificationsPanel />;
      case 'autoBackup': return <AutoBackupPanel />;
      case 'cloudSync': return <CloudSettingsPanel />;
      case 'profile': return (
        <div className="space-y-3">
          <p className="text-[12px] text-muted-foreground">Update how you appear across all your devices, change your password, or log out — all in one place.</p>
          <button onClick={onEditProfile} className="w-full h-11 rounded-xl bg-primary text-primary-foreground text-sm font-bold active:scale-[0.99] transition-transform">Open profile editor</button>
        </div>
      );
      case 'dataHub': return (
        <DataHub appState={props.appState} subjects={subjects} settings={settings} history={props.history} trash={trash} user={props.user}
          onUpdateUser={props.onUpdateUser} onImport={props.onImport} onReset={props.onReset} onClearHistory={props.onClearHistory}
          onRestoreTrash={props.onRestoreTrash} onDeleteTrash={props.onDeleteTrash} onEmptyTrash={props.onEmptyTrash}
          initialTab={dataTab.n > 0 ? dataTab.tab : undefined} nonce={dataTab.n} />
      );
      case 'shortcuts': return <KeyboardShortcutsSettings />;
      case 'help': return onOpenHelp ? <HelpGuideSettings onOpenHelp={onOpenHelp} /> : null;
    }
  };

  const catBadge = (catId: string): string | undefined => (catId === 'data' && trash.length > 0 ? String(trash.length) : undefined);
  const staleDim = query !== deferredQuery;

  const searchInput = (
    <div className={`relative rounded-2xl border bg-card/40 transition-[border-color,box-shadow] duration-150 ${focused ? 'border-primary/50 shadow-[0_0_0_3px_hsl(var(--primary)/0.10)]' : 'border-border/25'}`}>
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
      <Input
        ref={inputRef} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        placeholder="Search all settings…"
        role="combobox" aria-expanded={searching} aria-controls="settings-results" aria-label="Search settings"
        autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
        className="h-11 pl-10 pr-10 border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 text-sm"
      />
      {query && (
        <button onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-muted/40 hover:bg-muted/70 flex items-center justify-center active:scale-90 transition-[transform,background-color]">
          <X className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="space-y-3" style={{ scrollMarginTop: 'calc(var(--settings-header-h, 56px) + 4px)' }}>
      {/* ── Search: sits right under the AI Tutor card and stays in reach (below the title bar) while scrolling ── */}
      <div>
        <div className="sticky z-20 -mx-4 px-4 py-2 bg-background/95 backdrop-blur-md" style={{ top: 'var(--settings-header-h, 56px)' }}>
          {searchSlot === undefined ? searchInput : searchSlot ? createPortal(searchInput, searchSlot) : null}
        </div>

        {!searching && (focused || !activeCat) && (
          <div className="flex gap-1.5 flex-wrap mt-1.5 animate-fade-in">
            {SUGGESTIONS.map(s => (
              <button key={s} onMouseDown={e => e.preventDefault()} onClick={() => { setQuery(s); inputRef.current?.focus(); }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-border/25 bg-card/30 text-muted-foreground hover:text-foreground hover:border-primary/40 hover:bg-primary/5 active:scale-95 transition-[transform,background-color,border-color,color] duration-150">
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Search results ── */}
      {searching ? (
        <div id="settings-results" role="listbox" className={`space-y-2 transition-opacity duration-100 ${staleDim ? 'opacity-60' : 'opacity-100'}`}>
          {results.length > 0 ? (
            <>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground/70 px-1">
                {results.length} setting{results.length !== 1 ? 's' : ''} found{fuzzy ? ' · closest matches' : ''}
              </p>
              {results.map((r, i) => {
                const active = i === activeIdx;
                return (
                  <button key={r.id} role="option" aria-selected={active} onClick={() => goTo(r)} onMouseEnter={() => setActiveIdx(i)}
                    className={`w-full flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-[background-color,border-color,transform] duration-100 active:scale-[0.99] ${
                      active ? 'border-primary/45 bg-primary/8' : 'border-border/20 bg-card/55 hover:bg-card/80'
                    }`}>
                    <span className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/15 flex items-center justify-center text-lg shrink-0">{r.icon}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13.5px] font-bold text-foreground truncate"><HighlightText text={r.title} query={deferredQuery} /></span>
                      <span className="block text-[10px] font-bold text-primary mt-0.5">{r.catTitle}</span>
                      <span className="block text-[11.5px] text-muted-foreground mt-0.5 line-clamp-2"><HighlightText text={r.description} query={deferredQuery} /></span>
                    </span>
                    {active ? <CornerDownLeft className="w-4 h-4 text-primary shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />}
                  </button>
                );
              })}
            </>
          ) : (
            !staleDim && (
              <div className="rounded-2xl border border-border/15 bg-card/20 p-8 text-center">
                <span className="text-3xl block mb-2">🔍</span>
                <p className="text-sm font-bold text-foreground">No settings match “{query.trim()}”</p>
                <p className="text-[11px] text-muted-foreground mt-1">Check the spelling, or try a broader word like “theme”, “goal” or “backup”.</p>
              </div>
            )
          )}
        </div>
      ) : activeCat ? (() => {
        const cat = categories.find(c => c.id === activeCat);
        if (!cat) return null;
        return (
          <div className="space-y-3 animate-fade-in">
            {/* ── Category Sub-View Back Header ── */}
            <div className="flex items-center gap-3 rounded-2xl border border-primary/20 bg-card/75 px-3.5 py-3 shadow-sm">
              <button
                type="button"
                onClick={leaveCategory}
                aria-label="Back to all settings categories"
                className="w-9 h-9 rounded-xl bg-background/80 border border-border/25 flex items-center justify-center text-foreground hover:bg-muted/30 active:scale-90 transition-all shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="w-10 h-10 rounded-xl bg-primary/12 border border-primary/20 flex items-center justify-center text-xl shrink-0">{cat.icon}</span>
              <div className="flex-1 min-w-0">
                <h2 className="text-[16px] font-black text-foreground tracking-tight truncate">{cat.title}</h2>
                <p className="text-[11px] text-muted-foreground line-clamp-1">{cat.subtitle}</p>
              </div>
            </div>

            {/* ── Settings items inside the active Category ── */}
            <div className="space-y-2.5">
              {cat.items.map(item => {
                const itemOpen = openItems.has(item.id);
                const isTarget = highlightedId === item.id;
                return (
                  <div
                    key={item.id}
                    id={`setting-${item.id}`}
                    style={{ scrollMarginTop: 'calc(var(--settings-header-h, 56px) + 76px)' }}
                    className={`rounded-2xl border overflow-hidden transition-all ${
                      isTarget
                        ? 'border-primary/60 bg-primary/[0.04] ring-2 ring-primary/30 shadow-md'
                        : 'border-border/20 bg-card/65 shadow-sm'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      aria-expanded={itemOpen}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/10 active:bg-muted/15 transition-colors"
                    >
                      <span className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/15 flex items-center justify-center text-base shrink-0">{item.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-bold text-foreground leading-snug">{item.title}</span>
                        <span className="block text-[11.5px] text-muted-foreground mt-0.5 line-clamp-2">{item.description}</span>
                      </span>
                      <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${itemOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {itemOpen && (
                      <div className="px-4 pb-4 pt-3 border-t border-border/15 animate-fade-in">
                        {renderItem(item.id)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })() : (
        /* ── Clean Single-Level Category List (Reference Layout) ── */
        <div className="space-y-4">
          {GROUPS.map(g => {
            const cats = categories.filter(c => c.group === g.id);
            if (!cats.length) return null;
            return (
              <div key={g.id} role="group" aria-label={g.label} className="space-y-2">
                <p className="flex items-center gap-2 px-1 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/70">
                  {g.label}<span className="h-px flex-1 bg-border/20" />
                </p>
                <div className="space-y-2">
                  {cats.map(cat => {
                    const badge = catBadge(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => enterCategory(cat.id)}
                        data-testid={`settings-cat-${cat.id}`}
                        className="w-full flex items-center gap-3.5 rounded-2xl border border-border/20 bg-card/75 hover:bg-card hover:border-primary/30 p-3.5 text-left transition-all active:scale-[0.99] shadow-sm"
                      >
                        <span className="w-11 h-11 rounded-xl bg-primary/12 border border-primary/18 flex items-center justify-center text-[22px] shrink-0">{cat.icon}</span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="text-[15px] font-extrabold tracking-tight text-foreground truncate">{cat.title}</span>
                            {badge && <span className="min-w-5 h-5 px-1.5 rounded-full bg-destructive text-[10px] text-destructive-foreground font-bold flex items-center justify-center">{badge}</span>}
                          </span>
                          <span className="block text-[12px] text-muted-foreground mt-0.5 line-clamp-2 leading-snug">{cat.subtitle}</span>
                        </span>
                        <ChevronRight className="w-4.5 h-4.5 text-muted-foreground/70 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <p className="text-center text-[10px] text-muted-foreground/60 pt-1">Changes save automatically</p>
        </div>
      )}
    </div>
  );
}

