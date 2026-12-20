export type PortalProviderId = 'ai-in-app' | 'claude' | 'gemini';
export type ContextTier = 'smart' | 'compact' | 'full';

export interface PortalProviderMeta {
  id: PortalProviderId | string;
  label: string;
  shortLabel: string;
  kind: 'api' | 'web';
  url: string;
  color: string;
  description: string;
  supportsWebView: boolean;
  supportsAutoAttach: boolean;
  officialPackage: string | null;
}

export interface QuickPrompt {
  id: string;
  label: string;
  prompt: string;
}

export interface PortalSettings {
  version: number;
  provider: PortalProviderId;
  contextTier: ContextTier;
  includeName: boolean;
  includeNotes: boolean;
  includeMood: boolean;
  includeTimeLogs: boolean;
  includeDeadlines: boolean;
}

export const PORTAL_SETTINGS_VERSION: number;
export const PORTAL_SETTINGS_KEY: string;
export const PORTAL_CONSENT_KEY: string;
export const ALLOWLIST_HOSTS: string[];
export const OFFICIAL_PACKAGES: Record<'claude' | 'gemini', string>;
export const PORTAL_PROVIDERS: PortalProviderMeta[];
export const PORTAL_PROVIDER_IDS: string[];
export const QUICK_PROMPTS: QuickPrompt[];
export const DEFAULT_PORTAL_SETTINGS: PortalSettings;

export function getPortalProvider(id: string, extraProviders?: PortalProviderMeta[]): PortalProviderMeta;
export function isExternalProviderId(id: string): id is 'claude' | 'gemini';
export function isUrlAllowed(rawUrl: string, extraHosts?: string[]): boolean;
export function normalizePortalSettings(raw: unknown): PortalSettings;
export function getStarterPrompt(tier?: ContextTier, fileName?: string, includedSections?: string[]): string;
export function formatLocalDate(date?: Date): string;
export function buildContextFileName(tier?: ContextTier, date?: Date): string;
