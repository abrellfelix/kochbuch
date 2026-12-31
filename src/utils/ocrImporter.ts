import type { RecipeDraft, UserSettings } from '../types/recipe';
import { extractRecipeWithPersonalAi, isAiConfigured } from './aiAssistant';
import { cropDataUrlByBox, detectFoodPhotoRegionHeuristic } from './coverCropper';
import { compressImageFile, parseRawRecipeText } from './recipeParser';

export interface OcrProgress {
  status: string;
  progress: number; // 0..100
}

export type CoverImageMode = 'auto' | 'full' | 'none';

/**
 * Extracts a unified RecipeDraft from a photo or screenshot.
 * Smart coverMode:
 *  - 'auto' (default): extracts ONLY an actual dish/cake photo found inside the screenshot
 *    (via Vision AI bounding box or local color-region heuristic). Pure-text screenshots
 *    receive no cover photo automatically (original scan stays accessible).
 *  - 'full': uses the full uploaded image as cover.
 *  - 'none': leaves cover empty (original scan stays accessible).
 */
export async function importRecipeFromImage(
  file: File,
  sourceType: 'foto' | 'screenshot',
  settings: UserSettings,
  coverMode: CoverImageMode = 'auto',
  onProgress?: (p: OcrProgress) => void
): Promise<{ draft: RecipeDraft; rawText: string }> {
  onProgress?.({ status: 'Bild wird optimiert…', progress: 10 });
  const compressedDataUrl = await compressImageFile(file, 1400, 0.84);

  if (isAiConfigured(settings)) {
    onProgress?.({
      status: 'Rezept & passendes Titelbild werden mit deiner KI erkannt…',
      progress: 48,
    });
    const draft = await extractRecipeWithPersonalAi({
      settings,
      imageDataUrl: compressedDataUrl,
      sourceType,
      coverMode,
      imageUrl: coverMode === 'full' ? compressedDataUrl : undefined,
      originalScanUrl: compressedDataUrl,
    });
    onProgress?.({ status: 'Fertig!', progress: 100 });
    return { draft, rawText: '' };
  }

  onProgress?.({ status: 'Lokale Texterkennung (OCR) wird geladen…', progress: 22 });
  const Tesseract = await import('tesseract.js');
  const result = await Tesseract.recognize(compressedDataUrl, 'deu+eng', {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.({
          status: 'Text im Bild wird erkannt…',
          progress: Math.min(90, Math.round(30 + m.progress * 60)),
        });
      }
    },
  });

  const rawText = (result.data.text || '').trim();
  onProgress?.({ status: 'Rezept & Foto-Ausschnitt werden geprüft…', progress: 94 });

  let coverImageUrl: string | undefined;
  if (coverMode === 'full') {
    coverImageUrl = compressedDataUrl;
  } else if (coverMode === 'auto') {
    try {
      const detectedBox = await detectFoodPhotoRegionHeuristic(compressedDataUrl);
      if (detectedBox) {
        const isFullFrame =
          detectedBox.x === 0 &&
          detectedBox.y === 0 &&
          detectedBox.w >= 990 &&
          detectedBox.h >= 990;
        coverImageUrl = isFullFrame
          ? compressedDataUrl
          : await cropDataUrlByBox(compressedDataUrl, detectedBox, 1000, 0.85);
      }
    } catch {
      coverImageUrl = undefined;
    }
  }

  const draft = parseRawRecipeText(rawText, sourceType, {
    imageUrl: coverImageUrl,
    originalScanUrl: compressedDataUrl,
    sourceLabel: sourceType === 'foto' ? 'Foto-Scan (OCR)' : 'Screenshot (OCR)',
  });

  onProgress?.({ status: 'Fertig!', progress: 100 });
  return { draft, rawText };
}
