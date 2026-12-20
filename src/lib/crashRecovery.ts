import { allEntries } from '../platform/storage';
import { listSnapshots, restoreSnapshot, type SnapshotMeta } from '../platform/snapshots';

const SECRET_KEYS = new Set(['rj-ai-settings-v1', 'rj-local-profile-v1', 'rj-ai-portal-consent-v1']);

/** Build a JSON recovery export from all currently readable entries (excluding AI keys). */
export function buildCrashExportData(): Record<string, unknown> {
  const raw: Record<string, string> = {};
  for (const [k, v] of allEntries()) {
    if (!SECRET_KEYS.has(k)) raw[k] = v;
  }
  let appState: unknown = null;
  try {
    const tracker = raw['nursing-tracker-v6'];
    if (tracker) appState = JSON.parse(tracker);
  } catch { /* keep raw entry */ }

  return {
    _exportedAt: new Date().toISOString(),
    _kind: 'rj-tracker-recovery-export',
    appState,
    raw,
  };
}

export function downloadCrashBackup(): number {
  const payload = buildCrashExportData();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toLocaleDateString('en-CA');
  a.href = url;
  a.download = `RJ-TRACKER-Recovery-${dateStr}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return Object.keys(payload.raw as Record<string, string>).length;
}

/** Prefer the newest snapshot from before today ("yesterday's copy"), or latest available if none older. */
export function pickRecoverySnapshot(snaps: SnapshotMeta[], today = new Date().toLocaleDateString('en-CA')): SnapshotMeta | null {
  if (!Array.isArray(snaps) || snaps.length === 0) return null;
  const sorted = [...snaps].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sorted.find(s => s.date < today) ?? sorted[0] ?? null;
}

export async function getYesterdaySnapshot(): Promise<SnapshotMeta | null> {
  try {
    const snaps = await listSnapshots();
    return pickRecoverySnapshot(snaps);
  } catch {
    return null;
  }
}

export async function restoreYesterdaySnapshot(): Promise<{ ok: boolean; snapshot?: SnapshotMeta; error?: string }> {
  try {
    const snaps = await listSnapshots();
    const target = pickRecoverySnapshot(snaps);
    if (!target) return { ok: false, error: 'No local safety snapshot was found on this device.' };
    const ok = await restoreSnapshot(target.id);
    if (!ok) return { ok: false, error: 'Could not read that snapshot.' };
    return { ok: true, snapshot: target };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Restore failed.' };
  }
}
