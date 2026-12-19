/**
 * Browser-side image compressor for shrinking oversized inline `data:image/*`
 * URLs stored inside synced sections (subject covers, folder covers, exam
 * banners, reminder photos, custom quotes, avatar/cover).
 *
 * Strictly skips topic attachments (already kept device-only), SVGs, GIFs,
 * and already-small thumbnails. Only replaces an image when the compressed
 * result is strictly smaller.
 */

export interface ImageOptimizeOptions {
  maxEdge?: number;
  quality?: number;
  targetBytes?: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image_decode_failed'));
    img.src = src;
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, quality: number): string {
  try {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) return webp;
  } catch { /* fallback to jpeg */ }
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressDataUrlImage(
  dataUrl: string,
  opts: ImageOptimizeOptions = {},
): Promise<string> {
  const maxEdge = opts.maxEdge ?? 1280;
  const quality = opts.quality ?? 0.78;
  const targetChars = Math.round((opts.targetBytes ?? 220_000) * 1.34);

  if (typeof document === 'undefined' || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(dataUrl)) {
    return dataUrl;
  }

  try {
    const img = await loadImage(dataUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return dataUrl;

    const passes: Array<{ edge: number; q: number }> = [
      { edge: maxEdge, q: quality },
      { edge: Math.min(maxEdge, 960), q: Math.min(quality, 0.70) },
      { edge: Math.min(maxEdge, 720), q: Math.min(quality, 0.62) },
    ];

    let best = dataUrl;
    for (const pass of passes) {
      const scale = Math.min(1, pass.edge / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const candidate = encodeCanvas(canvas, pass.q);
      if (candidate.length < best.length) best = candidate;
      if (best.length <= targetChars) break;
    }

    return best.length < dataUrl.length * 0.90 ? best : dataUrl;
  } catch {
    return dataUrl;
  }
}

export async function optimizeImageUrls(
  urls: string[],
  opts?: ImageOptimizeOptions,
): Promise<{ replacements: Map<string, string>; shrunkCount: number; savedBytes: number }> {
  const replacements = new Map<string, string>();
  let shrunkCount = 0;
  let savedBytes = 0;

  for (const url of urls) {
    const next = await compressDataUrlImage(url, opts);
    if (next !== url && next.length < url.length) {
      replacements.set(url, next);
      shrunkCount++;
      savedBytes += url.length - next.length;
    }
  }

  return { replacements, shrunkCount, savedBytes };
}
