import { useState, useRef, useEffect, useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  Send,
  Bot,
  User,
  Trash2,
  Sparkles,
  Brain,
  Zap,
  KeyRound,
  WifiOff,
  X,
  ShieldCheck,
  Square,
  Search,
  Paperclip,
} from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Markdown } from '@project/components/markdown';
import { toast } from 'sonner';
import { studyChatVerified } from '@/platform/api';
import {
  PROVIDERS,
  getAiSettings,
  getLastAiRun,
  isAiConfigured,
  reportAiError,
  setAiThinking,
  setAiVerify,
  subscribeAiRun,
  subscribeAiSettings,
} from '@/platform/ai';
import type { ChatStage } from '@/platform/ai';
import {
  QUICK_PROMPTS,
  buildDigestFromAppState,
  formatDigestAge,
  formatDigestSize,
  getPortalAuthStatus,
  getPortalProvider,
  grantPortalConsent,
  isExternalProviderId,
  isNativePortalAvailable,
  setPortalProvider,
  usePortalConsent,
  usePortalSettings,
  type ExternalPortalId,
  type PortalAuthStatus,
  type PortalProviderId,
} from '@/platform/aiPortal';
import { useConnectivity } from '@/platform/connectivity';
import BottomSheet from './shared/BottomSheet';
import AiKeyManager from './platform/AiKeyManager';
import ProviderSwitcher from './aiPortal/ProviderSwitcher';
import ExternalProviderPanel from './aiPortal/ExternalProviderPanel';
import ContextPreviewSheet from './aiPortal/ContextPreviewSheet';
import ConsentSheet from './aiPortal/ConsentSheet';
import { collectTutorTelemetry } from '../lib/tutorTelemetry';
import { NA } from '../lib/tutorTelemetryLogic.mjs';
import type { Subject, DailyLog, UserSettings, ExamConfig, DbStudySession } from '../types';
import { getLocalDateStr } from '../lib/utils';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** The answer went through the second, independent checking pass. */
  verified?: boolean;
}

interface Props {
  subjects?: Subject[];
  dailyLogs?: DailyLog[];
  settings?: UserSettings;
  exams?: ExamConfig[];
  userName?: string;
  dbSessions?: DbStudySession[];
  /** Minimise: close the tutor and go back (shown as ❌ beside the key button). */
  onClose?: () => void;
  /** False while another app tab is visible so native WebViews hide without being destroyed. */
  isActive?: boolean;
  /** True when any global sheet/dialog sits above the AI Tutor so native WebViews yield cleanly. */
  occluded?: boolean;
}

const SUGGESTED_QUESTIONS = [
  'Am I on pace to finish my syllabus before the exam?',
  'What should I study next and for how long today?',
  'Explain the stages of labor and nursing management',
  'What are the types of schizophrenia and their symptoms?',
  'Describe Apgar scoring system with mnemonics',
  'What is the nursing management of pre-eclampsia?',
];

const TIER_LABELS = {
  smart: 'Smart Digest',
  compact: 'Compact',
  full: 'Full JSON',
} as const;

export default function AIChat({
  subjects = [],
  dailyLogs = [],
  settings,
  exams,
  userName,
  dbSessions,
  onClose,
  isActive = true,
  occluded = false,
}: Props) {
  const portalSettings = usePortalSettings();
  const consentMap = usePortalConsent();
  const activeProvider = portalSettings.provider;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [externalMenuOpen, setExternalMenuOpen] = useState(false);
  const [consentTarget, setConsentTarget] = useState<ExternalPortalId | null>(null);
  const [attachForChat, setAttachForChat] = useState(true);
  const [stage, setStage] = useState<ChatStage | null>(null);
  const [visited, setVisited] = useState<Record<string, boolean>>(() => ({
    'ai-in-app': true,
    [portalSettings.provider]: true,
  }));
  const [authStatuses, setAuthStatuses] = useState<Record<string, PortalAuthStatus>>(() => {
    if (!isNativePortalAvailable()) return {} as Record<string, PortalAuthStatus>;
    return {
      claude: getPortalAuthStatus('claude'),
      gemini: getPortalAuthStatus('gemini'),
    };
  });
  const [nowMs, setNowMs] = useState(() => Date.now());

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const conn = useConnectivity();
  const ai = useSyncExternalStore(subscribeAiSettings, getAiSettings, getAiSettings);
  const run = useSyncExternalStore(subscribeAiRun, getLastAiRun, getLastAiRun);
  const configured = isAiConfigured(ai);
  const activeMeta = PROVIDERS[ai.provider];
  const shownProvider = run && configured ? PROVIDERS[run.provider] : activeMeta;

  // Ensure whichever engine is selected stays mounted once visited.
  useEffect(() => {
    setVisited(prev => (prev[activeProvider] ? prev : { ...prev, [activeProvider]: true }));
  }, [activeProvider]);

  // Update the "updated X ago" indicator calmly every 30 s while visible.
  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [isActive]);

  useEffect(() => {
    if (activeProvider === 'ai-in-app') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streamingText, activeProvider]);

  // Build initial digest synchronously so the first request & chip always have accurate redacted data;
  // subsequent store changes rebuild debounced (350 ms) and NEVER depend on `input` typing!
  const buildCurrentDigest = useCallback(() => (
    buildDigestFromAppState({
      subjects,
      dailyLogs,
      dbSessions,
      exams,
      settings,
      userName,
      portalSettings,
    })
  ), [subjects, dailyLogs, dbSessions, exams, settings, userName, portalSettings]);

  const [digestState, setDigestState] = useState(() => ({
    digest: buildCurrentDigest(),
    updatedAt: Date.now(),
  }));
  const firstDigestMount = useRef(true);
  useEffect(() => {
    if (firstDigestMount.current) {
      firstDigestMount.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setDigestState({ digest: buildCurrentDigest(), updatedAt: Date.now() });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [buildCurrentDigest]);

  const digest = digestState.digest;

  // The exact numbers the AI receives — shown so the student can see what its answers are grounded in.
  const telemetry = useMemo(
    () => collectTutorTelemetry(subjects, dailyLogs, exams, dbSessions),
    [subjects, dailyLogs, exams, dbSessions, messages.length], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const dynamicSuggestions = useMemo(() => {
    const personalized: string[] = [];
    subjects.forEach(s => s.units.forEach(u => u.subTopics.forEach(t => {
      if (!t.completed && t.difficulty === 'Hard' && (t.norcetRelevance === 'High' || t.important)) {
        personalized.push(`Explain "${t.name}" in ${s.shortName} with key points for NORCET`);
      }
    })));
    const subjectPcts = subjects.map(s => {
      let d = 0, t = 0;
      s.units.forEach(u => u.subTopics.forEach(tp => { t++; if (tp.completed) d++; }));
      return { name: s.shortName, pct: t > 0 ? d / t : 1 };
    }).sort((a, b) => a.pct - b.pct);
    if (subjectPcts.length > 0 && subjectPcts[0].pct < 0.8) {
      personalized.push(`What are the most important topics I should cover in ${subjectPcts[0].name}?`);
    }
    const todayStr = getLocalDateStr();
    let srsDue = 0;
    subjects.forEach(s => s.units.forEach(u => u.subTopics.forEach(t => {
      if (t.completed && t.srsDueDate && t.srsDueDate <= todayStr) srsDue++;
    })));
    if (srsDue > 0) {
      personalized.push(`I have ${srsDue} topics due for SRS review. Help me revise them.`);
    }
    return [...personalized.slice(0, 3), ...SUGGESTED_QUESTIONS].slice(0, 4);
  }, [subjects]);

  const handleAuthStatusChange = useCallback((provider: ExternalPortalId, status: PortalAuthStatus) => {
    setAuthStatuses(prev => (prev[provider] === status ? prev : { ...prev, [provider]: status }));
  }, []);

  const handleSwitchProvider = useCallback((next: PortalProviderId) => {
    setPortalProvider(next);
    setVisited(prev => (prev[next] ? prev : { ...prev, [next]: true }));
    if (isExternalProviderId(next) && !consentMap[next]) {
      setConsentTarget(next);
    }
  }, [consentMap]);

  const handleSend = useCallback(async (text?: string) => {
    const msg = text || input.trim();
    if (!msg || isStreaming) return;

    if (!isAiConfigured()) {
      toast.info('Add an AI key to start chatting.');
      setKeysOpen(true);
      return;
    }
    const userMsg: ChatMessage = { role: 'user', content: msg };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');
    setIsStreaming(true);
    setStreamingText('');
    setStage(null);
    const ctl = new AbortController();
    abortRef.current = ctl;
    const seen = new Set<ChatStage>();
    let fullText = '';

    try {
      const latestDigest = attachForChat ? buildCurrentDigest() : null;
      if (latestDigest) {
        setDigestState({ digest: latestDigest, updatedAt: Date.now() });
      }
      // "Think, then ask twice": silent reasoning + draft pass, then an independent verification pass that is streamed.
      // Auto-attaches the redacted study digest as `contextBlock` (cached ephemerally on Anthropic).
      const stream = studyChatVerified({
        messages: newMessages.map(m => ({ role: m.role, content: m.content })),
        contextBlock: latestDigest
          ? `[ATTACHED STUDY DATA — ${TIER_LABELS[latestDigest.tier]} (${latestDigest.fileName}), redacted and grounded in live app state]\n${latestDigest.content}`
          : undefined,
        telemetry: collectTutorTelemetry(subjects, dailyLogs, exams, dbSessions),
      }, {
        thinking: ai.thinking !== false,
        verify: ai.verify !== false,
        signal: ctl.signal,
        onStage: s => { seen.add(s); setStage(s); },
      });

      for await (const chunk of stream) {
        fullText += chunk;
        setStreamingText(fullText);
      }

      setMessages(prev => [...prev, { role: 'assistant', content: fullText, verified: seen.has('checking') && !seen.has('draft') }]);
      setStreamingText('');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (fullText.trim()) setMessages(prev => [...prev, { role: 'assistant', content: fullText.trim() }]);
        setStreamingText('');
      } else {
        reportAiError(err, toast, 'Failed to get response. Please try again.');
      }
    } finally {
      abortRef.current = null;
      setStage(null);
      setIsStreaming(false);
    }
  }, [input, messages, isStreaming, attachForChat, buildCurrentDigest, subjects, dailyLogs, exams, dbSessions, ai.thinking, ai.verify]);

  const stopGenerating = () => abortRef.current?.abort();

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const clearChat = () => {
    setMessages([]);
    setStreamingText('');
  };

  // Any open sheet, popover, or global dialog hides native WebViews temporarily so overlays are never occluded.
  const portalOccluded = occluded || switcherOpen || keysOpen || previewOpen || !!consentTarget || externalMenuOpen;
  const activeExternalMeta = consentTarget ? getPortalProvider(consentTarget) : null;

  return (
    <div className={`flex flex-col ${onClose ? 'h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-6rem)]' : 'h-[calc(100vh-10rem)] lg:h-[calc(100vh-6rem)]'}`}>
      {/* Header order: title (left) · dropdown · API-key button · ❌ minimise (right) */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/12">
            <Bot className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-black leading-tight">AI Tutor</h2>
            {activeProvider === 'ai-in-app' ? (
              <button
                type="button"
                onClick={() => setKeysOpen(true)}
                className="flex max-w-full items-center gap-1.5 text-[10px] font-semibold text-muted-foreground"
                aria-label="Open AI settings"
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${!configured ? 'bg-red-500' : conn.status === 'online' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span className="truncate">
                  {!configured
                    ? 'No API key — tap to set up'
                    : conn.status !== 'online'
                      ? 'Offline — AI needs internet'
                      : `${shownProvider.short}${run?.fellBackFrom ? ` (switched from ${PROVIDERS[run.fellBackFrom].short})` : ''} · analytical engine`}
                </span>
              </button>
            ) : (
              <p className="truncate text-[10px] font-semibold text-muted-foreground">
                {activeProvider === 'claude' ? 'claude.ai' : 'gemini.google.com'} · private session
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <ProviderSwitcher
            active={activeProvider}
            open={switcherOpen}
            onOpenChange={setSwitcherOpen}
            onSelect={handleSwitchProvider}
            apiConfigured={configured}
            authStatuses={authStatuses}
          />
          <button
            type="button"
            onClick={() => setKeysOpen(true)}
            aria-label="AI keys and providers"
            className={`relative flex h-11 w-11 items-center justify-center rounded-2xl border transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${configured ? 'border-border/40 bg-card text-foreground' : 'border-red-500/40 bg-red-500/10 text-red-500'}`}
          >
            <KeyRound className="h-[18px] w-[18px]" />
            {!configured && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse motion-reduce:animate-none rounded-full border-2 border-background bg-red-500" />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Tutor"
              title="Close"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border/40 bg-card text-muted-foreground transition-transform active:scale-95 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>
      </div>

      {/* Kept-alive provider surfaces */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* 1. AI in App surface (always mounted, preserved on switch) */}
        <div className={activeProvider === 'ai-in-app' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          {/* Live telemetry strip */}
          <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" aria-label="Data the AI uses">
            {[
              { k: 'unit', t: telemetry.currentUnit === NA ? 'Unit —' : telemetry.currentUnit },
              { k: 'pct', t: telemetry.completionRate === NA ? 'Syllabus —' : `${telemetry.completionRate}% done` },
              { k: 'exam', t: telemetry.daysRemaining === NA ? 'No exam set' : `${telemetry.daysRemaining} d to exam` },
              { k: 'pace', t: telemetry.derived.paceVerdict === NA ? 'Pace —' : telemetry.derived.paceVerdict.startsWith('BEHIND') ? 'Behind pace' : telemetry.derived.paceVerdict === 'ON_TRACK' ? 'On track' : telemetry.derived.paceVerdict.replace('_', ' ').toLowerCase() },
              { k: 'mcq', t: telemetry.totalMcqs === 0 ? 'MCQ log empty' : `MCQ ${telemetry.totalMcqs} · ${telemetry.accuracyRate}%` },
            ].map(c => (
              <span
                key={c.k}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold ${c.k === 'pace' && c.t === 'Behind pace' ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300' : 'border-border/40 bg-card/70 text-muted-foreground'}`}
              >
                {c.t}
              </span>
            ))}
          </div>

          {!configured && messages.length === 0 && (
            <button type="button" onClick={() => setKeysOpen(true)} className="mb-2 flex items-center gap-3 rounded-[22px] border border-primary/30 bg-primary/10 p-3 text-left active:scale-[0.99]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><KeyRound className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-black text-foreground">Connect an AI partner</span>
                <span className="block text-[11px] text-muted-foreground">Gemini, Groq, GPT, Claude or Cohere — most have a free tier. Your key stays on this phone.</span>
              </span>
            </button>
          )}
          {configured && conn.status !== 'online' && (
            <div className="mb-2 flex items-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <WifiOff className="h-3.5 w-3.5 shrink-0" /> You&apos;re offline. The AI needs internet — your notes and tracker still work.
            </div>
          )}

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto space-y-3 pb-2 min-h-0">
            {messages.length === 0 && !isStreaming && (
              <div className="flex flex-col items-center justify-center min-h-full text-center px-3 py-4">
                <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-3">
                  <Sparkles className="w-7 h-7 text-primary" />
                </div>
                <h3 className="text-lg font-bold mb-1">Ask NurseBot anything!</h3>
                <p className="text-xs text-muted-foreground mb-4 max-w-sm">
                  Get instant answers grounded in your real progress, weak topics, revisions, and exam timeline.
                </p>

                {/* Portal Quick-Prompt Chips (send directly in AI in App) */}
                <div className="flex flex-wrap justify-center gap-1.5 mb-4 max-w-lg" aria-label="Quick prompts">
                  {QUICK_PROMPTS.map(qp => (
                    <button
                      key={qp.id}
                      type="button"
                      onClick={() => void handleSend(qp.prompt)}
                      className="min-h-[36px] text-[11px] px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 transition-colors font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      {qp.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap justify-center gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => void handleSend('What should I study today based on my progress?')}
                    className="flex min-h-[36px] items-center gap-1.5 text-[11px] px-3 py-1.5 rounded-full bg-card border border-border/35 text-foreground hover:border-primary/35 font-semibold"
                  >
                    <Zap className="w-3 h-3 text-primary" /> What to study today?
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSend('Quiz me on a random hard topic from my pending list')}
                    className="flex min-h-[36px] items-center gap-1.5 text-[11px] px-3 py-1.5 rounded-full bg-card border border-border/35 text-foreground hover:border-primary/35 font-semibold"
                  >
                    <Brain className="w-3 h-3 text-accent" /> Quiz me!
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-lg">
                  {dynamicSuggestions.map((q, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void handleSend(q)}
                      className="text-left text-xs p-3 rounded-xl bg-card border border-border/30 hover:border-primary/30 hover:bg-primary/5 transition-colors"
                    >
                      <span className="text-primary mr-1">💡</span> {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => (
              <MessageBubble key={i} message={msg} />
            ))}

            {isStreaming && streamingText && (
              <MessageBubble message={{ role: 'assistant', content: streamingText }} isStreaming />
            )}

            {isStreaming && !streamingText && (
              <div className="flex items-start gap-2" role="status" aria-live="polite">
                <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 text-primary" />
                </div>
                <div className="bg-card border border-border/20 rounded-xl px-3.5 py-2.5 min-w-[11rem]">
                  {stage === 'thinking' || stage === 'checking' ? (
                    <>
                      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                        {stage === 'thinking' ? <Brain className="w-3.5 h-3.5 text-primary animate-pulse motion-reduce:animate-none" /> : <Search className="w-3.5 h-3.5 text-emerald-500 animate-pulse motion-reduce:animate-none" />}
                        {stage === 'thinking' ? 'Thinking it through…' : 'Double-checking the answer…'}
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{stage === 'thinking' ? 'Reading your question and checking the facts' : 'A second pass verifies every fact'}</p>
                      <div className="flex gap-1 mt-1.5" aria-hidden>
                        <span className={`h-1 flex-1 rounded-full ${stage === 'thinking' ? 'bg-primary/70 animate-pulse motion-reduce:animate-none' : 'bg-primary'}`} />
                        <span className={`h-1 flex-1 rounded-full ${stage === 'checking' ? 'bg-emerald-500/70 animate-pulse motion-reduce:animate-none' : 'bg-muted/50'}`} />
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-primary/60 animate-bounce motion-reduce:animate-none" style={{ animationDelay: '0ms' }} />
                      <span className="w-2 h-2 rounded-full bg-primary/60 animate-bounce motion-reduce:animate-none" style={{ animationDelay: '150ms' }} />
                      <span className="w-2 h-2 rounded-full bg-primary/60 animate-bounce motion-reduce:animate-none" style={{ animationDelay: '300ms' }} />
                    </div>
                  )}
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input Area */}
          <div className="border-t border-border/20 pt-2 mt-1 space-y-2">
            {/* Data chip above composer */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                aria-label="Preview and configure attached study data"
                className={`flex min-h-[36px] min-w-0 flex-1 items-center gap-1.5 rounded-full border px-3 py-1 text-left text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  attachForChat
                    ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                    : 'border-border/40 bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {attachForChat
                    ? `My study data · ${TIER_LABELS[digest.tier]} · ${formatDigestSize(digest.bytes)} · updated ${formatDigestAge(digestState.updatedAt, nowMs)}`
                    : 'Study data paused for this chat · Tap to enable'}
                </span>
              </button>
              {messages.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearChat}
                  aria-label="Clear chat"
                  className="h-9 shrink-0 gap-1 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </Button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                aria-pressed={ai.thinking !== false}
                onClick={() => setAiThinking(ai.thinking === false)}
                disabled={isStreaming}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors ${ai.thinking !== false ? 'border-primary/40 bg-primary/12 text-primary' : 'border-border/30 bg-card text-muted-foreground'}`}
              >
                <Brain className="h-3 w-3" /> Thinking {ai.thinking !== false ? 'on' : 'off'}
              </button>
              <button
                type="button"
                aria-pressed={ai.verify !== false}
                onClick={() => setAiVerify(ai.verify === false)}
                disabled={isStreaming}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors ${ai.verify !== false ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'border-border/30 bg-card text-muted-foreground'}`}
              >
                <ShieldCheck className="h-3 w-3" /> Double-check {ai.verify !== false ? 'on' : 'off'}
              </button>
              <span className="ml-auto text-[10px] font-semibold text-muted-foreground/75">{ai.verify !== false ? 'Slower · more accurate' : 'Fast answers'}</span>
            </div>

            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a nursing question..."
                rows={1}
                className="flex-1 resize-none bg-card border border-border/30 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 placeholder:text-muted-foreground/50 max-h-32"
                style={{ minHeight: 44 }}
              />
              {isStreaming ? (
                <Button onClick={stopGenerating} size="icon" variant="outline" aria-label="Stop" className="w-11 h-11 rounded-xl flex-shrink-0 border-destructive/40 text-destructive">
                  <Square className="w-4 h-4" fill="currentColor" />
                </Button>
              ) : (
                <Button onClick={() => void handleSend()} disabled={!input.trim()} size="icon" aria-label="Send" className="w-11 h-11 rounded-xl flex-shrink-0">
                  <Send className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Claude surface (lazy-mounted on first visit, kept alive after) */}
        {visited.claude && (
          <div className={activeProvider === 'claude' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <ExternalProviderPanel
              providerId="claude"
              active={isActive && activeProvider === 'claude'}
              occluded={portalOccluded}
              needsConsent={!consentMap.claude}
              onRequestConsent={() => setConsentTarget('claude')}
              digest={digest}
              onOpenPreview={() => setPreviewOpen(true)}
              onAuthStatusChange={handleAuthStatusChange}
              onMenuOpenChange={setExternalMenuOpen}
            />
          </div>
        )}

        {/* 3. Gemini surface (lazy-mounted on first visit, kept alive after) */}
        {visited.gemini && (
          <div className={activeProvider === 'gemini' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <ExternalProviderPanel
              providerId="gemini"
              active={isActive && activeProvider === 'gemini'}
              occluded={portalOccluded}
              needsConsent={!consentMap.gemini}
              onRequestConsent={() => setConsentTarget('gemini')}
              digest={digest}
              onOpenPreview={() => setPreviewOpen(true)}
              onAuthStatusChange={handleAuthStatusChange}
              onMenuOpenChange={setExternalMenuOpen}
            />
          </div>
        )}
      </div>

      {/* Modals / Sheets */}
      <BottomSheet open={keysOpen} onClose={() => setKeysOpen(false)} title="AI partners & keys" zIndex={300}>
        <div className="px-4 pb-6 pt-1"><AiKeyManager /></div>
      </BottomSheet>

      <ContextPreviewSheet
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        digest={digest}
        updatedAt={digestState.updatedAt}
        tier={portalSettings.contextTier}
        attachEnabled={activeProvider === 'ai-in-app' ? attachForChat : undefined}
        onToggleAttach={activeProvider === 'ai-in-app' ? setAttachForChat : undefined}
      />

      {consentTarget && activeExternalMeta && (
        <ConsentSheet
          open={true}
          provider={activeExternalMeta}
          digest={digest}
          onCancel={() => {
            setConsentTarget(null);
            if (activeProvider === consentTarget && !consentMap[consentTarget]) {
              setPortalProvider('ai-in-app');
            }
          }}
          onAgree={() => {
            grantPortalConsent(consentTarget);
            setConsentTarget(null);
          }}
        />
      )}
    </div>
  );
}

function MessageBubble({ message, isStreaming }: { message: ChatMessage; isStreaming?: boolean }) {
  const isUser = message.role === 'user';

  return (
    <div className={`flex items-start gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${isUser ? 'bg-primary text-primary-foreground' : 'bg-primary/10'}`}>
        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5 text-primary" />}
      </div>
      <div className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm ${isUser ? 'bg-primary text-primary-foreground' : 'bg-card border border-border/20'}`}>
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-ul:my-1 prose-li:my-0.5 prose-headings:my-2">
            <Markdown>{message.content}</Markdown>
          </div>
        )}
        {isStreaming && (
          <span className="inline-block w-1.5 h-4 bg-primary/60 animate-pulse motion-reduce:animate-none ml-0.5 rounded-sm" />
        )}
        {!isUser && message.verified && !isStreaming && (
          <p className="mt-1.5 flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400"><ShieldCheck className="h-3 w-3" /> Double-checked</p>
        )}
      </div>
    </div>
  );
}
