export type ShareTargetId = 'claude' | 'gemini' | 'system';
export type ContextTier = 'smart' | 'compact' | 'full';

export interface ShareTargetMeta {
  id: ShareTargetId;
  label: string;
  color: string;
  description: string;
  officialPackage: string | null;
}

export interface QuickPrompt {
  id: string;
  label: string;
  prompt: string;
}

export interface PortalSettings {
  version: number;
  contextTier: ContextTier;
  includeName: boolean;
  includeNotes: boolean;
  includeMood: boolean;
  includeTimeLogs: boolean;
  includeDeadlines: boolean;
}

export const PORTAL_SETTINGS_VERSION: number;
export const PORTAL_SETTINGS_KEY: string;
export const OFFICIAL_PACKAGES: Record<'claude' | 'gemini', string>;
export const SHARE_TARGETS: ShareTargetMeta[];
export const QUICK_PROMPTS: QuickPrompt[];
export const DEFAULT_PORTAL_SETTINGS: PortalSettings;

export function normalizePortalSettings(raw: unknown): PortalSettings;
export function getStarterPrompt(tier?: ContextTier, fileName?: string, includedSections?: string[]): string;
export function formatLocalDate(date?: Date): string;
export function buildContextFileName(tier?: ContextTier, date?: Date): string;
