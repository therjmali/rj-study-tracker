/**
 * Compatibility & bridge layer over AntiGem's unified theme system (`lib/antigemThemeStore.ts`).
 * Keeps legacy app-skin exports working cleanly while delegating state to the 44+ theme suite.
 */
import { useSyncExternalStore } from 'react';
import {
  APP_SKIN_DEFS,
  DEFAULT_SKIN,
  VIBRANT_SKINS,
  isSkinId,
  normalizeSkin,
  skinDef,
  skinVars,
  type AppSkinDef,
  type AppSkinId,
  type SkinTone,
} from './appSkinsLogic.mjs';
import {
  ANTIGEM_EVENT,
  getActiveTheme,
  getAntiGemState,
  rotateThemeOnOpen,
  selectTheme,
  setThemeAutoRotate,
} from './antigemThemeStore';

export { APP_SKIN_DEFS, DEFAULT_SKIN, VIBRANT_SKINS, isSkinId, normalizeSkin, skinDef, skinVars };
export type { AppSkinDef, AppSkinId, SkinTone };

export const APP_SKIN_KEY = 'rj_app_skin_v1';
export const SKIN_AUTO_ROTATE_KEY = 'rj_skin_auto_rotate_v1';
export const SKIN_EVENT = ANTIGEM_EVENT;

const LEGACY_MAP: Record<string, string> = {
  classic: 'antigem_light',
  aurora: 'aurora',
  royal: 'nebula',
  emerald: 'firefly_forest',
  sunset: 'sunset',
  ocean: 'deep_sea',
  mono: 'graphite',
};

export function getAppSkin(): AppSkinId {
  return getActiveTheme().id as AppSkinId;
}

export function applySkinToDocument(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.removeAttribute?.('data-qskin');
  document.documentElement.classList?.remove?.('qs-serif');
}

export function setAppSkin(id: AppSkinId | string): void {
  const mapped = LEGACY_MAP[String(id)] ?? String(id);
  selectTheme(mapped);
}

export function getSkinAutoRotate(): boolean {
  return getAntiGemState().autoRotate;
}

export function setSkinAutoRotate(on: boolean): void {
  setThemeAutoRotate(on);
}

export function rotateSkinOnOpen(randomFn: () => number = Math.random, force = false): AppSkinId {
  return rotateThemeOnOpen(randomFn, force) as AppSkinId;
}

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(ANTIGEM_EVENT, cb);
  return () => window.removeEventListener(ANTIGEM_EVENT, cb);
}

export function useAppSkin(): AppSkinId {
  return useSyncExternalStore(subscribe, getAppSkin, () => DEFAULT_SKIN);
}

export function useSkinAutoRotate(): boolean {
  return useSyncExternalStore(subscribe, getSkinAutoRotate, () => false);
}
