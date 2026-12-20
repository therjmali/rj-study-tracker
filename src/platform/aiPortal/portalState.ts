/**
 * AI Portal preferences & per-device consent store.
 *
 * • `rj-ai-portal-settings-v1` is a normal preference (backed up & cloud-synced in place via SYNC_SECTIONS).
 * • `rj-ai-portal-consent-v1` is strictly device-local (NEVER backed up, NEVER synced).
 */
import { useSyncExternalStore } from 'react';
import {
  DEFAULT_PORTAL_SETTINGS,
  PORTAL_CONSENT_KEY,
  PORTAL_SETTINGS_KEY,
  normalizePortalSettings,
  type ContextTier,
  type PortalProviderId,
  type PortalSettings,
} from './portalLogic.mjs';

export type { ContextTier, PortalProviderId, PortalSettings };
export { PORTAL_CONSENT_KEY, PORTAL_SETTINGS_KEY };

const SETTINGS_EVENT = 'rj:ai-portal-settings-changed';
const CONSENT_EVENT = 'rj:ai-portal-consent-changed';

export type ConsentMap = Partial<Record<PortalProviderId | string, number>>;

let settingsCache: PortalSettings | null = null;
let consentCache: ConsentMap | null = null;

function readSettingsFromStorage(): PortalSettings {
  try {
    const raw = localStorage.getItem(PORTAL_SETTINGS_KEY);
    return raw ? normalizePortalSettings(JSON.parse(raw)) : { ...DEFAULT_PORTAL_SETTINGS };
  } catch {
    return { ...DEFAULT_PORTAL_SETTINGS };
  }
}

function readConsentFromStorage(): ConsentMap {
  try {
    const raw = localStorage.getItem(PORTAL_CONSENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: ConsentMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) clean[k] = v;
    }
    return clean;
  } catch {
    return {};
  }
}

export function getPortalSettings(): PortalSettings {
  if (!settingsCache) settingsCache = readSettingsFromStorage();
  return settingsCache;
}

export function savePortalSettings(patch: Partial<PortalSettings>): PortalSettings {
  const next = normalizePortalSettings({ ...getPortalSettings(), ...patch });
  settingsCache = next;
  try { localStorage.setItem(PORTAL_SETTINGS_KEY, JSON.stringify(next)); } catch { /* keep in memory */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SETTINGS_EVENT));
  return next;
}

export function setPortalProvider(provider: PortalProviderId): PortalSettings {
  return savePortalSettings({ provider });
}

export function setPortalContextTier(contextTier: ContextTier): PortalSettings {
  return savePortalSettings({ contextTier });
}

export function subscribePortalSettings(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SETTINGS_EVENT, cb);
  return () => window.removeEventListener(SETTINGS_EVENT, cb);
}

export function usePortalSettings(): PortalSettings {
  return useSyncExternalStore(subscribePortalSettings, getPortalSettings, () => DEFAULT_PORTAL_SETTINGS);
}

/* ── Device-only consent (never backed up, never synced) ── */

export function getConsentMap(): ConsentMap {
  if (!consentCache) consentCache = readConsentFromStorage();
  return consentCache;
}

export function hasPortalConsent(provider: string): boolean {
  return Boolean(getConsentMap()[provider]);
}

export function grantPortalConsent(provider: string): void {
  const next = { ...getConsentMap(), [provider]: Date.now() };
  consentCache = next;
  try { localStorage.setItem(PORTAL_CONSENT_KEY, JSON.stringify(next)); } catch { /* keep in memory */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_EVENT));
}

export function resetPortalConsent(): void {
  consentCache = {};
  try { localStorage.removeItem(PORTAL_CONSENT_KEY); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_EVENT));
}

export function subscribePortalConsent(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CONSENT_EVENT, cb);
  return () => window.removeEventListener(CONSENT_EVENT, cb);
}

export function usePortalConsent(): ConsentMap {
  return useSyncExternalStore(subscribePortalConsent, getConsentMap, () => ({}));
}

/** Reload settings in place when cloud sync merges them without reloading the app. */
if (typeof window !== 'undefined') {
  const reloadFromStorage = () => {
    settingsCache = readSettingsFromStorage();
    window.dispatchEvent(new Event(SETTINGS_EVENT));
  };
  window.addEventListener('rj:rehydrated', ((e: CustomEvent<{ keys?: string[] }>) => {
    const keys = e?.detail?.keys;
    if (!Array.isArray(keys) || keys.includes(PORTAL_SETTINGS_KEY)) reloadFromStorage();
  }) as EventListener);
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === PORTAL_SETTINGS_KEY) reloadFromStorage();
    if (e.key === PORTAL_CONSENT_KEY) {
      consentCache = readConsentFromStorage();
      window.dispatchEvent(new Event(CONSENT_EVENT));
    }
  });
}
