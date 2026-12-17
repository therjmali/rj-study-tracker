/** True when an image URL resolves locally under CSP img-src ('self', data:, blob:). */
export function isLocalImageSrc(url: string | undefined | null): boolean {
  if (!url) return true;
  const trimmed = String(url).trim();
  if (!trimmed) return true;
  if (/^(data:image\/|blob:|\/)/i.test(trimmed)) return true;
  return !/^https?:\/\//i.test(trimmed);
}
