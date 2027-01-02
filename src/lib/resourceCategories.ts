import type { ResourceCategory, ResourceLink } from '../types';

export const RESOURCE_CATEGORIES: readonly ResourceCategory[] = ['video', 'audio', 'pdf', 'test', 'other'] as const;

export interface ResourceCategoryMeta {
  id: ResourceCategory;
  label: string;
  shortLabel: string;
  hint: string;
  tileClass: string;
  badgeClass: string;
}

export const RESOURCE_CATEGORY_META: Record<ResourceCategory, ResourceCategoryMeta> = {
  video: {
    id: 'video',
    label: 'Video',
    shortLabel: 'Video',
    hint: 'Lectures, classes, clips',
    tileClass: 'bg-fuchsia-500/12 border-fuchsia-500/25',
    badgeClass: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300 border-fuchsia-500/25',
  },
  audio: {
    id: 'audio',
    label: 'Audio',
    shortLabel: 'Audio',
    hint: 'Voice notes, podcasts, audio recaps',
    tileClass: 'bg-sky-500/12 border-sky-500/25',
    badgeClass: 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/25',
  },
  pdf: {
    id: 'pdf',
    label: 'PDF (Notes)',
    shortLabel: 'PDF (Notes)',
    hint: 'PDFs, handwritten notes, slides',
    tileClass: 'bg-purple-500/12 border-purple-500/25',
    badgeClass: 'bg-purple-500/12 text-purple-600 dark:text-purple-300 border-purple-500/25',
  },
  test: {
    id: 'test',
    label: 'Test',
    shortLabel: 'Test',
    hint: 'Mock tests, quizzes, PYQs, MCQs',
    tileClass: 'bg-emerald-500/12 border-emerald-500/25',
    badgeClass: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25',
  },
  other: {
    id: 'other',
    label: 'Other',
    shortLabel: 'Other',
    hint: 'Books, articles, channels & links',
    tileClass: 'bg-amber-500/12 border-amber-500/25',
    badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  },
};

export function normalizeResourceUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function resourceHostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function normalizeStoredResourceType(rawType?: string): ResourceCategory | null {
  if (!rawType) return null;
  const t = rawType.toLowerCase();
  if (t === 'video' || t === 'youtube') return 'video';
  if (t === 'audio') return 'audio';
  if (t === 'pdf') return 'pdf';
  if (t === 'test') return 'test';
  if (t === 'other') return 'other';
  return null;
}

const URL_AUDIO_RE = /\.(?:mp3|m4a|wav|ogg|aac|flac|opus)(?:$|[?#])|soundcloud\.com|open\.spotify\.com|podcasts\.apple\.com|anchor\.fm/i;
const URL_VIDEO_RE = /(?:youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|loom\.com)|\.(?:mp4|mkv|webm|mov|avi|m4v)(?:$|[?#])/i;
const URL_PDF_RE = /\.(?:pdf|docx?|pptx?|epub)(?:$|[?#])|scribd\.com|slideshare\.net/i;
const URL_TEST_RE = /forms\.gle|docs\.google\.com\/forms|quizizz\.com|kahoot\.it|testbook\.com/i;

const TITLE_PDF_STRONG_RE = /\b(?:pdf|pdfs|e-?books?|ebooks?|handwritten|cheat\s*sheets?|cheatsheets?|notes?|slides?|pptx?|docx?|handouts?|synopsis|dpp|dpps|mind\s*maps?|formula\s*sheets?|summary\s*sheets?|annotated|class\s*notes|short\s*notes|revision\s*notes)\b/i;
const TITLE_PDF_SUPPORT_RE = /\b(?:books?|modules?|guides?|manuals?|study\s*material|charts?|diagrams?|high\s*yield|key\s*points|summary)\b/i;

const TITLE_TEST_STRONG_RE = /\b(?:tests?|test\s*series|quizzes|quiz|mcqs?|pyqs?|mock\s*tests?|mocks?|grand\s*tests?|mini\s*tests?|q-?banks?|questions?|practice\s*sets?|model\s*papers?|sample\s*papers?|practice\s*papers?|assessments?|cbt|omr|answer\s*keys?|rankers?)\b|\b(?:gt|mt|test)[\s_.-]*\d+\b/i;
const TITLE_TEST_SUPPORT_RE = /\b(?:exams?|papers?|polls?|challenges?|practice|solutions?)\b/i;

const TITLE_AUDIO_STRONG_RE = /\b(?:audio|audios|podcasts?|voice\s*notes?|voice\s*msgs?|mp3|m4a|wav|audiobooks?|audio\s*lectures?|sound\s*clips?|oral\s*revision|recap\s*audio)\b|\bvn[\s_.-]*\d*\b/i;
const TITLE_AUDIO_SUPPORT_RE = /\b(?:listen|recordings?|sound|radio|voice)\b/i;

const TITLE_VIDEO_STRONG_RE = /\b(?:videos?|vid|lectures?|lecs?|classes|live\s*class(?:es)?|recorded|webinars?|one\s*shots?|oneshots?|marathons?|playlists?|reels?|clips?|episodes?|mp4|mkv|tutorials?|sessions?|watch)\b|\b(?:lec|ep|part|vid)[\s_.-]*\d+\b|\bclass[\s_.-]*\d+\b/i;
const TITLE_VIDEO_SUPPORT_RE = /\b(?:class|demo|explained|walkthrough)\b/i;

const URL_HINT_AUDIO_RE = /(?:^|[/ _.-])(audio|podcast|voice|mp3)(?:$|[/ _.-])/i;
const URL_HINT_VIDEO_RE = /(?:^|[/ _.-])(video|lecture|watch|stream)(?:$|[/ _.-])/i;
const URL_HINT_PDF_RE = /(?:^|[/ _.-])(pdf|notes|ebook|slides)(?:$|[/ _.-])/i;
const URL_HINT_TEST_RE = /(?:^|[/ _.-])(test|quiz|mcq|exam|mock)(?:$|[/ _.-])/i;

/**
 * Automatically categorize a study resource from its title and URL.
 * Weighted scoring ensures Telegram links (`t.me/...`) classify accurately by title
 * while avoiding false positives (e.g. "Testosterone" won't match "Test").
 */
export function autoDetectResourceCategory(title = '', url = ''): ResourceCategory {
  const cleanTitle = title.replace(/[_|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanUrl = url.trim();
  const pathUrl = cleanUrl.split('#')[0];

  const scores: Record<Exclude<ResourceCategory, 'other'>, number> = {
    video: 0,
    audio: 0,
    pdf: 0,
    test: 0,
  };

  // URL hard signals
  if (URL_AUDIO_RE.test(pathUrl)) scores.audio += 12;
  if (URL_VIDEO_RE.test(pathUrl)) scores.video += 12;
  if (URL_PDF_RE.test(pathUrl)) scores.pdf += 12;
  if (URL_TEST_RE.test(pathUrl)) scores.test += 12;

  // URL soft path hints
  if (URL_HINT_AUDIO_RE.test(pathUrl)) scores.audio += 4;
  if (URL_HINT_VIDEO_RE.test(pathUrl)) scores.video += 4;
  if (URL_HINT_PDF_RE.test(pathUrl)) scores.pdf += 4;
  if (URL_HINT_TEST_RE.test(pathUrl)) scores.test += 4;

  // Title signals (strongest driver for Telegram and Drive links)
  if (cleanTitle) {
    if (TITLE_PDF_STRONG_RE.test(cleanTitle)) scores.pdf += 11;
    else if (TITLE_PDF_SUPPORT_RE.test(cleanTitle)) scores.pdf += 5;
    if (/\bpdfs?\b/i.test(cleanTitle)) scores.pdf += 4;

    if (TITLE_TEST_STRONG_RE.test(cleanTitle)) scores.test += 12;
    else if (TITLE_TEST_SUPPORT_RE.test(cleanTitle)) scores.test += 5;

    if (TITLE_AUDIO_STRONG_RE.test(cleanTitle)) scores.audio += 12;
    else if (TITLE_AUDIO_SUPPORT_RE.test(cleanTitle)) scores.audio += 5;

    if (TITLE_VIDEO_STRONG_RE.test(cleanTitle)) scores.video += 9;
    else if (TITLE_VIDEO_SUPPORT_RE.test(cleanTitle)) scores.video += 4;
  }

  // Deterministic tie-breaking: test > pdf > audio > video > other
  const ordered: Array<Exclude<ResourceCategory, 'other'>> = ['test', 'pdf', 'audio', 'video'];
  let best: ResourceCategory = 'other';
  let bestScore = 0;
  for (const key of ordered) {
    if (scores[key] > bestScore) {
      bestScore = scores[key];
      best = key;
    }
  }
  return best;
}

/**
 * Resolve the effective category for a saved ResourceLink.
 * Respects manual overrides (`categoryLocked`), preserves explicit new categories,
 * and auto-upgrades legacy generic links (`article` / unlocked `other`) by title.
 */
export function resolveResourceCategory(
  resource: Pick<ResourceLink, 'title' | 'url' | 'type' | 'categoryLocked'>,
): ResourceCategory {
  const normalized = normalizeStoredResourceType(resource.type);
  if (resource.categoryLocked && normalized) return normalized;
  if (normalized === 'video' || normalized === 'audio' || normalized === 'test') return normalized;
  if (normalized === 'pdf') return 'pdf';
  return autoDetectResourceCategory(resource.title, resource.url);
}

export interface ParsedBatchResourceItem {
  url: string;
  title: string;
  category: ResourceCategory;
  duplicate: boolean;
}

const INLINE_URL_RE = /https?:\/\/[^\s<>"')]+|(?:t\.me|youtu\.be|youtube\.com|drive\.google\.com)\/[^\s<>"')]+/i;

/**
 * Parse multi-line resource pastes (`Title | URL`, `Title - URL`, Markdown `[Title](URL)`,
 * title-on-line-above URL, or bare URLs) into categorized links with duplicate detection.
 */
export function parseBatchResourceLines(
  rawText: string,
  existingUrls: ReadonlySet<string> = new Set(),
): ParsedBatchResourceItem[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const items: ParsedBatchResourceItem[] = [];
  const seenInBatch = new Set<string>();
  let pendingTitle = '';

  for (const line of lines) {
    // 1) Markdown [Title](URL)
    const md = line.match(/^\[([^\]]+)\]\(([^)\s]+)\)/);
    if (md) {
      const url = normalizeResourceUrl(md[2]);
      if (url) {
        const title = md[1].trim() || resourceHostOf(url);
        const dup = existingUrls.has(url) || seenInBatch.has(url);
        seenInBatch.add(url);
        items.push({ url, title, category: autoDetectResourceCategory(title, url), duplicate: dup });
        pendingTitle = '';
        continue;
      }
    }

    // 2) Line contains a URL (possibly preceded or separated by | / - / : )
    const urlMatch = line.match(INLINE_URL_RE);
    if (urlMatch) {
      const rawUrl = urlMatch[0];
      const url = normalizeResourceUrl(rawUrl);
      if (url) {
        const before = line
          .slice(0, urlMatch.index ?? 0)
          .replace(/[\s|–—:-]+$/g, '')
          .trim();
        const after = line
          .slice((urlMatch.index ?? 0) + rawUrl.length)
          .replace(/^[\s|–—:-]+/g, '')
          .trim();
        const extractedTitle = before || after || pendingTitle;
        const title = extractedTitle || resourceHostOf(url);
        const dup = existingUrls.has(url) || seenInBatch.has(url);
        seenInBatch.add(url);
        items.push({ url, title, category: autoDetectResourceCategory(title, url), duplicate: dup });
        pendingTitle = '';
        continue;
      }
    }

    // 3) No URL on this line: remember as title for next line's URL
    pendingTitle = line.replace(/^[-*•\d.)\s]+/, '').trim();
  }

  return items;
}

/**
 * Re-run title/URL classification on unlocked links and return updated list + change count.
 */
export function reclassifyUnlockedResources(links: ResourceLink[]): { next: ResourceLink[]; changed: number } {
  let changed = 0;
  const next = links.map(r => {
    if (r.categoryLocked) return r;
    const detected = autoDetectResourceCategory(r.title, r.url);
    if (r.type !== detected) {
      changed++;
      return { ...r, type: detected };
    }
    return r;
  });
  return { next, changed };
}
