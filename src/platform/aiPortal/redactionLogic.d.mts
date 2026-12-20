export interface ScrubResult {
  text: string;
  redactedCount: number;
  strippedCategories: string[];
}

export interface RedactResult<T> {
  value: T;
  redactedCount: number;
  strippedCategories: string[];
}

export function scrubText(text: string, extraSecrets?: string[]): ScrubResult;
export function redactValue<T>(input: T, opts?: { extraSecrets?: string[] }): RedactResult<T>;
export function containsSecretPattern(text: string, extraSecrets?: string[]): boolean;
