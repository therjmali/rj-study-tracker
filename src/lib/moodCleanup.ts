/**
 * Older versions invented the mood "Okay" for every day that had a log (and wrote it back as if the student had
 * chosen it). A chosen "Okay" looks exactly the same, so this is NEVER done silently: the Data Hub lists the
 * candidates and clears them only when the student confirms (with Undo).
 *
 * Candidate = mood "Okay" and no note written that day (a day with a note was clearly looked at by the student).
 */
export interface MoodLogLike { date: string; mood?: string; notes?: string }

export const isLikelyAutoMood = (l: MoodLogLike): boolean => l.mood === 'Okay' && !(l.notes || '').trim();

export function findLikelyAutoMoods<T extends MoodLogLike>(logs: T[]): T[] {
  return logs.filter(isLikelyAutoMood);
}

export function clearLikelyAutoMoods<T extends MoodLogLike>(logs: T[]): { logs: T[]; cleared: number } {
  let cleared = 0;
  const next = logs.map(l => { if (!isLikelyAutoMood(l)) return l; cleared++; const { mood: _m, ...rest } = l; return rest as T; });
  return { logs: cleared ? next : logs, cleared };
}
