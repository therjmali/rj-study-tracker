/**
 * Synced AI Tutor context & privacy preferences store (`rj-ai-portal-settings-v1`).
 */
import { useSyncExternalStore } from 'react';
import {
  DEFAULT_PORTAL_SETTINGS,
  PORTAL_SETTINGS_KEY,
  normalizePortalSettings,
  type ContextTier,
  type PortalSettings,
  type ShareTargetId,
} from './portalLogic.mjs';

export type { ContextTier, PortalSettings, ShareTargetId };
export { PORTAL_SETTINGS_KEY };

const SETTINGS_EVENT = 'rj:ai-portal-settings-changed';

let settingsCache: PortalSettings | null = null;

function readSettingsFromStorage(): PortalSettings {
  try {
    const raw = localStorage.getItem(PORTAL_SETTINGS_KEY);
    return raw ? normalizePortalSettings(JSON.parse(raw)) : { ...DEFAULT_PORTAL_SETTINGS };
  } catch {
    return { ...DEFAULT_PORTAL_SETTINGS };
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
  });
}
