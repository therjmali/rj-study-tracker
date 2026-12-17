import type { Subject } from '../types';

export interface LocalAttachmentSummary {
  count: number;
  totalBytes: number;
  topicsWithAttachments: number;
}

/** Count topic attachments stored on this device (they are excluded from cloud sync). */
export function summarizeLocalAttachments(subjects: Subject[]): LocalAttachmentSummary {
  let count = 0;
  let totalBytes = 0;
  let topicsWithAttachments = 0;

  for (const s of subjects || []) {
    for (const u of s.units || []) {
      for (const t of u.subTopics || []) {
        const atts = Array.isArray(t.attachments) ? t.attachments : [];
        if (atts.length > 0) {
          topicsWithAttachments++;
          count += atts.length;
          for (const a of atts) {
            totalBytes += typeof a?.size === 'number' && Number.isFinite(a.size) ? a.size : 0;
          }
        }
      }
    }
  }
  return { count, totalBytes, topicsWithAttachments };
}

export function formatAttachmentBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
