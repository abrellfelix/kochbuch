/**
 * Smart Cover Photo Detection & Cropping for recipe screenshots and cookbook photos.
 * - Crops a normalized bounding box (0..1000) returned by Vision AI or chosen manually by the user.
 * - Provides a fast client-side heuristic detector when running without an AI key so pure-text
 *   screenshots are NOT blindly used as recipe cover photos, while embedded cake/dish photos ARE cropped.
 */

export interface NormalizedBox {
  x: number; // 0..1000 (left)
  y: number; // 0..1000 (top)
  w: number; // 0..1000 (width)
  h: number; // 0..1000 (height)
}

export function isValidPhotoBox(raw: unknown): raw is NormalizedBox {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Record<string, unknown>;
  const x = Number(b.x);
  const y = Number(b.y);
  const w = Number(b.w);
  const h = Number(b.h);
  if ([x, y, w, h].some((n) => Number.isNaN(n))) return false;
  // Require a meaningful region (at least 16% wide and 12% tall)
  if (w < 160 || h < 120) return false;
  if (x < 0 || y < 0 || x >= 950 || y >= 950) return false;
  return true;
}

export function normalizePhotoBox(box: NormalizedBox): NormalizedBox {
  const x = Math.max(0, Math.min(900, Math.round(box.x)));
  const y = Math.max(0, Math.min(900, Math.round(box.y)));
  const w = Math.max(100, Math.min(1000 - x, Math.round(box.w)));
  const h = Math.max(100, Math.min(1000 - y, Math.round(box.h)));
  return { x, y, w, h };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
    img.src = dataUrl;
  });
}

/**
 * Crops a data URL image using normalized 0..1000 coordinates and compresses cleanly to JPEG.
 */
export async function cropDataUrlByBox(
  dataUrl: string,
  box: NormalizedBox,
  maxDim = 1000,
  quality = 0.85
): Promise<string> {
  const img = await loadImage(dataUrl);
  const norm = normalizePhotoBox(box);

  const sx = Math.round((norm.x / 1000) * img.naturalWidth);
  const sy = Math.round((norm.y / 1000) * img.naturalHeight);
  const sw = Math.max(1, Math.round((norm.w / 1000) * img.naturalWidth));
  const sh = Math.max(1, Math.round((norm.h / 1000) * img.naturalHeight));

  let dw = sw;
  let dh = sh;
  if (dw > maxDim || dh > maxDim) {
    const ratio = Math.min(maxDim / dw, maxDim / dh);
    dw = Math.round(dw * ratio);
    dh = Math.round(dh * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Pure client-side heuristic that distinguishes:
 *  - Pure-text screenshots (monochrome/low-saturation pages) -> returns null (no cover photo)
 *  - Screenshots containing a real food/cake photo -> returns normalized bounding box of the photo region
 *  - Full dish photos -> returns full-frame box
 */
export async function detectFoodPhotoRegionHeuristic(
  dataUrl: string
): Promise<NormalizedBox | null> {
  if (typeof document === 'undefined') return null;

  const img = await loadImage(dataUrl);
  const targetW = 160;
  const targetH = Math.max(60, Math.round((img.naturalHeight / img.naturalWidth) * targetW));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, targetW, targetH);
  const { data } = ctx.getImageData(0, 0, targetW, targetH);

  // Classify each pixel as "rich photo pixel" (meaningful color saturation & non-extreme brightness)
  // vs background/text pixel (white, black, monochrome gray).
  const isRichPixel = (r: number, g: number, b: number): boolean => {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const sat = max === 0 ? 0 : delta / max;
    const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    // Food photography has noticeable color warmth/saturation or textured midtones (not pure white/dark UI)
    return (sat > 0.15 && delta > 18 && lum > 0.08 && lum < 0.94);
  };

  // Compute row-wise richness ratio
  const rowRichRatio: number[] = new Array(targetH).fill(0);
  let totalRich = 0;

  for (let y = 0; y < targetH; y++) {
    let richCount = 0;
    for (let x = 0; x < targetW; x++) {
      const idx = (y * targetW + x) * 4;
      if (isRichPixel(data[idx], data[idx + 1], data[idx + 2])) {
        richCount++;
      }
    }
    rowRichRatio[y] = richCount / targetW;
    totalRich += richCount;
  }

  const overallRichRatio = totalRich / (targetW * targetH);

  // If almost the entire image is already a rich colorful photo (e.g. direct dish photo), use full image
  if (overallRichRatio >= 0.45) {
    return { x: 0, y: 0, w: 1000, h: 1000 };
  }

  // Smooth row ratios with a 5-row moving average to ignore thin UI bars / icons / colored buttons
  const smoothed = rowRichRatio.map((_, y) => {
    let sum = 0;
    let count = 0;
    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny >= 0 && ny < targetH) {
        sum += rowRichRatio[ny];
        count++;
      }
    }
    return sum / count;
  });

  // Find longest contiguous vertical band where smoothed richness >= 0.20
  let bestStart = -1;
  let bestEnd = -1;
  let currStart = -1;

  for (let y = 0; y < targetH; y++) {
    if (smoothed[y] >= 0.2) {
      if (currStart === -1) currStart = y;
    } else if (currStart !== -1) {
      if (y - currStart > bestEnd - bestStart) {
        bestStart = currStart;
        bestEnd = y;
      }
      currStart = -1;
    }
  }
  if (currStart !== -1 && targetH - currStart > bestEnd - bestStart) {
    bestStart = currStart;
    bestEnd = targetH;
  }

  const bandHeight = bestEnd - bestStart;
  // Require the detected photo band to be at least 16% of screenshot height
  if (bestStart === -1 || bandHeight < targetH * 0.16) {
    return null;
  }

  // Trim horizontal margins (e.g. white padding left/right around an embedded blog/Instagram photo)
  let leftX = 0;
  let rightX = targetW - 1;
  const colRichRatio = (x: number) => {
    let rich = 0;
    for (let y = bestStart; y < bestEnd; y++) {
      const idx = (y * targetW + x) * 4;
      if (isRichPixel(data[idx], data[idx + 1], data[idx + 2])) rich++;
    }
    return rich / bandHeight;
  };

  while (leftX < targetW - 1 && colRichRatio(leftX) < 0.15) leftX++;
  while (rightX > leftX && colRichRatio(rightX) < 0.15) rightX--;

  const boxW = ((rightX - leftX + 1) / targetW) * 1000;
  const boxH = (bandHeight / targetH) * 1000;

  if (boxW < 220 || boxH < 150) {
    return null;
  }

  return normalizePhotoBox({
    x: (leftX / targetW) * 1000,
    y: (bestStart / targetH) * 1000,
    w: boxW,
    h: boxH,
  });
}
