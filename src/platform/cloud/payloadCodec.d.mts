export const CODEC_TAG: 'gzip-b64-v1';
export const CHUNK_MARKER: '.__c.';
export const TRACKER_KEY: 'nursing-tracker-v6';
export const SETTINGS_KEY: 'nursing-settings-v2';
export const DEVICE_ONLY_SETTINGS_FIELDS: ReadonlySet<string>;
export const KEY_REGEX: RegExp;

export interface ServerLimits {
  maxSectionBytes: number;
  maxAccountBytes: number;
  maxSections: number;
  supportsChunks: boolean;
}

export type SectionWireMode = 'plain' | 'gzip-inline' | 'gzip-chunked';

export interface EncodedSection {
  mode: SectionWireMode;
  manifest: unknown;
  chunks: Record<string, unknown>;
  rawEstBytes: number;
  wireBytes: number;
  savingsPct: number;
}

export interface SubjectSizeInfo {
  id: string;
  name: string;
  bytes: number;
  mediaBytes: number;
  topicCount: number;
}

export interface SectionSizeReport {
  key: string;
  rawBytes: number;
  wireCandidateBytes: number;
  estimatedCloudBytes: number;
  willCompress: boolean;
  limitBytes: number;
  pctOfLimit: number;
  inlineAttachmentBytes: number;
  inlineAttachmentCount: number;
  inlineImageBytes: number;
  inlineImageCount: number;
  otherDataUrlBytes: number;
  dailyLogsBytes: number;
  topSubjects: SubjectSizeInfo[];
}

export interface CloudSizeReport {
  items: SectionSizeReport[];
  totalRawBytes: number;
  totalWireCandidateBytes: number;
  totalEstimatedCloudBytes: number;
  totalInlineAttachmentBytes: number;
  totalInlineImageBytes: number;
  accountLimitBytes: number;
  sectionLimitBytes: number;
  maxSections: number;
  accountPct: number;
}

export const DEFAULT_SERVER_LIMITS: Readonly<ServerLimits>;
export const PLAIN_SAFE_RATIO: number;
export const UNCOMPRESS_HYSTERESIS_RATIO: number;
export const MAX_PLAIN_JSON_BYTES: number;
export const UNCOMPRESS_HYSTERESIS_BYTES: number;
export const SINGLE_GZIP_MAX_BYTES: number;
export const DEFAULT_CHUNK_TARGET_BYTES: number;

export function utf8Bytes(str: string): number;
export function cyrb53(str: string): string;
export function normalizeServerLimits(raw: unknown): ServerLimits;
export function estimateJsonbBytes(value: unknown): number;
export function bytesToBase64(bytes: Uint8Array): string;
export function base64ToBytes(b64: string): Uint8Array;
export function isChunkKey(key: string): boolean;
export function chunkKey(parentKey: string, index: number): string;
export function parentKeyOfChunk(key: string): string | null;
export function isCodecEnvelope(value: unknown): value is {
  __rjCodec: 'gzip-b64-v1';
  rawBytes?: number;
  gzBytes?: number;
  sha: string;
  data?: string;
  chunkCount?: number;
  chunks?: string[];
};
export function isChunkRow(value: unknown): value is {
  __rjChunk: 1;
  parent?: string;
  index?: number;
  data: string;
};
export function encodeSectionForUpload(
  key: string,
  value: unknown,
  opts?: {
    limits?: Partial<ServerLimits>;
    forceCompress?: boolean;
    wasCompressed?: boolean;
    chunkTargetBytes?: number;
  },
): EncodedSection;
export function decodeSectionEnvelope(
  key: string,
  value: unknown,
  fetchChunks?: (keys: string[]) => Promise<Record<string, unknown>>,
  opts?: {
    repairLegacyChecksum?: boolean;
    onChecksumMismatch?: (key: string) => void;
  },
): Promise<unknown>;
export function extractLocalAttachmentUrls(tracker: unknown): Map<string, string>;
export function extractLocalDeviceSettings(settings: unknown): Record<string, unknown> | null;
export function restoreLocalDeviceSettings<T>(settings: T, localPrefs: Record<string, unknown> | null): T;
export function toWireSection<T>(key: string, value: T): T;
export function restoreLocalAttachmentUrls<T>(tracker: T, urlMap: Map<string, string>): T;
export function collectOptimizableImageUrls(sections: Record<string, unknown>, minChars?: number): string[];
export function compactDataUrlMap<T>(sections: T, replacements: Map<string, string>): T;
export function analyzeSectionSize(key: string, value: unknown, limits?: Partial<ServerLimits>): SectionSizeReport;
export function analyzeAllSections(sections: Record<string, unknown>, limits?: Partial<ServerLimits>): CloudSizeReport;
export function formatSyncBytes(bytes: number): string;
export function humanRejectionMessage(
  key: string,
  reason: string,
  details?: { bytes?: number; limit?: number },
): string;
