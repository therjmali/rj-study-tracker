/**
 * Android Home Screen Widget Synchronization & Pinning Bridge.
 *
 * Keeps Android AppWidgets (Study Progress, Subject Mastery, Exam Countdown, Quick Focus)
 * updated with live stats, customization settings, profile photo, subject logos, and total
 * spend time, with payload deduplication for zero lag or flickering.
 */

import type { WidgetCustomizationConfig } from '../lib/widgetConfig';

export interface ActiveSubjectWidgetData {
  id: string;
  name: string;
  shortName: string;
  icon?: string;
  image?: string;
  logoImage?: string;
  iconShape?: 'square' | 'circle';
  color?: string;
  percent: number;
  completedTopics: number;
  totalTopics: number;
  totalMinutes?: number;
  activeUnitId?: string;
  activeUnitName?: string;
  activeUnitPercent?: number;
  /** Where the student last worked in this subject — a widget tap resumes exactly there. */
  lastTopicId?: string;
  lastTopicName?: string;
  lastKind?: 'completed' | 'studied' | 'revised';
  lastDate?: string;
}

export interface ExamWidgetData {
  title: string;
  date: string;
  daysRemaining: number;
  targetPace?: string;
}

export interface WidgetUserProfileData {
  name?: string;
  avatarEmoji?: string;
  avatarPhoto?: string;
}

export interface WidgetStats {
  todayMinutes: number;
  totalMinutes: number;
  todayTopics: number;
  targetTopics: number;
  streakDays: number;
  syllabusPercent: number;
  activeTimer: boolean;
  timerDisplay?: string;
  appTheme?: 'light' | 'dark';
  userProfile?: WidgetUserProfileData;
  widgetConfig?: WidgetCustomizationConfig & { customBgData?: string };
  activeSubject?: ActiveSubjectWidgetData;
  /** Every subject, so the Subject widget's picker can offer them. */
  subjects?: ActiveSubjectWidgetData[];
  /** Subjects the student picked for the Subject widget (in the app). Widgets without their own picker use this. */
  widgetSubjectIds?: string[];
  examTarget?: ExamWidgetData;
}

export type WidgetType = 'study' | 'focus' | 'subject' | 'exam';

interface NativeWidgetBridge {
  updateWidgetData?: (json: string) => void;
  isPinWidgetSupported?: () => boolean;
  requestPinWidget?: (widgetType: string) => boolean;
}

const getBridge = (): NativeWidgetBridge | undefined =>
  (window as unknown as { RJNative?: NativeWidgetBridge }).RJNative;

let lastSyncSignature = '';

/** Check if the Android launcher supports pinning widgets programmatically (Android 8.0+ / API 26+) */
export function isPinWidgetSupported(): boolean {
  try {
    const bridge = getBridge();
    return bridge?.isPinWidgetSupported ? Boolean(bridge.isPinWidgetSupported()) : false;
  } catch {
    return false;
  }
}

/** Request pinning a widget to the Android Home Screen */
export function requestPinWidget(widgetType: WidgetType): boolean {
  try {
    const bridge = getBridge();
    if (bridge?.requestPinWidget) {
      return Boolean(bridge.requestPinWidget(widgetType));
    }
  } catch {
    // best-effort
  }
  return false;
}

/** Sync latest stats to the Android Native AppWidgets */
export function updateNativeWidgets(stats: WidgetStats): void {
  try {
    const bridge = getBridge();
    if (!bridge?.updateWidgetData) return;
    const rawCore = JSON.stringify(stats);
    if (rawCore === lastSyncSignature) return;
    lastSyncSignature = rawCore;
    bridge.updateWidgetData(JSON.stringify({
      ...stats,
      updatedAt: Date.now(),
    }));
  } catch {
    // best-effort
  }
}
