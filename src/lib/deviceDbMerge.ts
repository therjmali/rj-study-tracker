/**
 * Start-up overlay of the on-device database (IndexedDB mirror) onto what the app holds in localStorage.
 *
 * The app's own data (localStorage → synced to the cloud) is the AUTHORITY. The mirror is only a safety net:
 *   • it can fill in what this device lost (recovery)
 *   • it must NEVER overwrite a newer edit, bring back a record that was deleted, or replace a note / mood.
 * (The old overlay let the mirror win for the same session id and for notes — so edits that arrived from the cloud
 * or from another device were reverted every time the app opened, and deleted sessions came back.)
 */

/** Sessions: local list wins. The mirror is used only when this device has no sessions at all (lost data). */
export function mergeDbSessions<T extends { id: string }>(local: T[], mirror: T[]): T[] {
  if (local.length === 0) return mirror;
  return local;
}

const definedOnly = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Daily logs: per date the local log wins field by field; dates only the mirror has are added back. */
export function mergeDailyLogs<T extends { date: string }>(local: T[], mirror: T[]): T[] {
  const mirrorByDate = new Map(mirror.map(l => [l.date, l]));
  const out: T[] = local.map(l => {
    const m = mirrorByDate.get(l.date);
    // mood: strictly this device's — an absent mood means cleared (or never rated), the mirror must not bring one back
    return m ? ({ ...m, ...definedOnly(l), mood: (l as { mood?: unknown }).mood } as T) : l;
  });
  const have = new Set(local.map(l => l.date));
  for (const m of mirror) if (!have.has(m.date)) out.push(m);
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
