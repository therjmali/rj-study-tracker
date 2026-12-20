import type { ContextTier } from './portalLogic.mjs';

export interface ContextBuildOptions {
  includeName?: boolean;
  includeNotes?: boolean;
  includeMood?: boolean;
  includeTimeLogs?: boolean;
  includeDeadlines?: boolean;
}

export interface ContextDayPoint {
  date: string;
  minutes: number;
  topicsCompleted: number;
  mood?: string;
}

export interface BuiltPortalContext {
  tier: ContextTier;
  fileName: string;
  mimeType: 'text/markdown' | 'application/json';
  content: string;
  bytes: number;
  chars: number;
  estimatedTokens: number;
  generatedAt: string;
  localDate: string;
  appVersion: string;
  includedSections: string[];
  redactedCount: number;
  strippedCategories: string[];
  truncated: boolean;
}

export const SMART_MAX_BYTES: number;
export const COMPACT_MAX_BYTES: number;

export function utf8Bytes(str: string): number;
export function estimateTokens(str: string): number;
export function formatLocalTimestamp(now?: Date): string;
export function truncateToBytes(text: string, maxBytes: number, suffix?: string): { text: string; truncated: boolean };
export function buildPortalContext(input: {
  tier?: ContextTier;
  now?: Date;
  appVersion?: string;
  userName?: string;
  subjects: unknown[];
  dailyLogs?: unknown[];
  dbSessions?: unknown[];
  exams?: unknown[];
  settings?: Record<string, unknown>;
  metrics: {
    streak: number;
    totalMinutes: number;
    todayMinutes: number;
    todayTopicsDone: number;
    xp?: number;
    level?: { level: number; title: string };
    dayMinutes30?: ContextDayPoint[];
    mcq?: { total: number; correct: number };
    unitProgress?: (done: number, total: number) => { percentage: number; status: string };
  };
  options?: ContextBuildOptions;
  extraSecrets?: string[];
}): BuiltPortalContext;
