import { useSyncExternalStore } from 'react';
import {
  APP_SKIN_DEFS, DEFAULT_SKIN, VIBRANT_SKINS, isSkinId, normalizeSkin,
  pickNextVibrantSkin, skinDef, skinVars, type AppSkinDef, type AppSkinId, type SkinTone,
} from './appSkinsLogic.mjs';

export { APP_SKIN_DEFS, DEFAULT_SKIN, VIBRANT_SKINS, isSkinId, normalizeSkin, skinDef, skinVars };
export type { AppSkinDef, AppSkinId, SkinTone };

export const APP_SKIN_KEY = 'rj_app_skin_v1';
export const SKIN_AUTO_ROTATE_KEY = 'rj_skin_auto_rotate_v1';
export const SKIN_EVENT = 'rj:skin-changed';

const SKIN_VAR_KEYS = [
  '--qs-p-l', '--qs-f-l', '--qs-card-l', '--qs-ga-l', '--qs-gb-l',
  '--qs-p-d', '--qs-f-d', '--qs-card-d', '--qs-ga-d', '--qs-gb-d',
] as const;

let rotatedThisBoot = false;

export function getAppSkin(): AppSkinId {
  try { return normalizeSkin(localStorage.getItem(APP_SKIN_KEY)); } catch { return DEFAULT_SKIN; }
}

function isDocumentDark(): boolean {
  if (typeof document === 'undefined') return false;
  const cl = document.documentElement.classList;
  return cl.contains('amoled-mode') || cl.contains('glass-dark') || cl.contains('ancient-mode');
}

/** Apply active skin CSS tokens to <html> respecting the current Light or Dark canvas. */
export function applySkinToDocument(id: AppSkinId = getAppSkin(), dark: boolean = isDocumentDark()): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  const next = normalizeSkin(id);
  const def = skinDef(next);
  if (next === 'classic' || !def.light || !def.dark) {
    root.removeAttribute?.('data-qskin');
    root.classList?.remove?.('qs-serif');
    SKIN_VAR_KEYS.forEach(k => root.style?.removeProperty?.(k));
    return;
  }
  root.setAttribute?.('data-qskin', next);
  root.classList?.toggle?.('qs-serif', !!def.serif);
  const vars = skinVars(next);
  Object.entries(vars).forEach(([k, v]) => root.style?.setProperty?.(k, v));

  const tone = dark ? def.dark : def.light;
  root.style?.setProperty?.('--primary', tone.primary);
  root.style?.setProperty?.('--primary-foreground', tone.fg);
  root.style?.setProperty?.('--ring', tone.primary);
  root.style?.setProperty?.('--chart-1', tone.primary);
}

export function setAppSkin(id: AppSkinId): void {
  const next = normalizeSkin(id);
  try { localStorage.setItem(APP_SKIN_KEY, next); } catch { /* ignore */ }
  applySkinToDocument(next);
  try { window.dispatchEvent(new Event(SKIN_EVENT)); } catch { /* ignore */ }
}

export function getSkinAutoRotate(): boolean {
  try {
    const raw = localStorage.getItem(SKIN_AUTO_ROTATE_KEY);
    return raw === '1' || raw === 'true';
  } catch { return false; }
}

export function setSkinAutoRotate(on: boolean): void {
  try {
    if (on) localStorage.setItem(SKIN_AUTO_ROTATE_KEY, '1');
    else localStorage.removeItem(SKIN_AUTO_ROTATE_KEY);
  } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(SKIN_EVENT)); } catch { /* ignore */ }
}

/** Automatically rotate to a different vibrant skin once per cold launch when enabled. */
export function rotateSkinOnOpen(randomFn: () => number = Math.random, force = false): AppSkinId {
  const current = getAppSkin();
  if (!getSkinAutoRotate()) {
    applySkinToDocument(current);
    return current;
  }
  if (!force && rotatedThisBoot) {
    applySkinToDocument(current);
    return current;
  }
  rotatedThisBoot = true;
  const picked = pickNextVibrantSkin(current, randomFn);
  setAppSkin(picked);
  return picked;
}

function subscribe(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === APP_SKIN_KEY || e.key === SKIN_AUTO_ROTATE_KEY) {
      applySkinToDocument(getAppSkin());
      cb();
    }
  };
  window.addEventListener(SKIN_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(SKIN_EVENT, cb); window.removeEventListener('storage', onStorage); };
}

export function useAppSkin(): AppSkinId {
  return useSyncExternalStore(subscribe, getAppSkin, () => DEFAULT_SKIN);
}

export function useSkinAutoRotate(): boolean {
  return useSyncExternalStore(subscribe, getSkinAutoRotate, () => false);
}
