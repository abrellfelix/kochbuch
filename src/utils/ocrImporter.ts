import type { RecipeDraft, UserSettings } from '../types/recipe';
import { extractRecipeWithPersonalAi, isAiConfigured } from './aiAssistant';
import { compressImageFile, parseRawRecipeText } from './recipeParser';

export interface OcrProgress {
  status: string;
  progress: number; // 0..100
}

/**
 * Extracts a unified RecipeDraft from a photo or screenshot directly on-device
 * using Tesseract.js OCR, or via the user's own personal AI API key (Gemini/OpenAI/Claude) if configured.
 */
export async function importRecipeFromImage(
  file: File,
  sourceType: 'foto' | 'screenshot',
  settings: UserSettings,
  useImageAsCover: boolean,
  onProgress?: (p: OcrProgress) => void
): Promise<{ draft: RecipeDraft; rawText: string }> {
  onProgress?.({ status: 'Bild wird optimiert…', progress: 10 });
  const compressedDataUrl = await compressImageFile(file, 1400, 0.84);

  if (isAiConfigured(settings)) {
    onProgress?.({
      status: 'Rezept wird direkt mit deinem persönlichen KI-Schlüssel ausgelesen…',
      progress: 48,
    });
    const draft = await extractRecipeWithPersonalAi({
      settings,
      imageDataUrl: compressedDataUrl,
      sourceType,
      imageUrl: useImageAsCover ? compressedDataUrl : undefined,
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
          progress: Math.min(95, Math.round(30 + m.progress * 65)),
        });
      }
    },
  });

  const rawText = (result.data.text || '').trim();
  onProgress?.({ status: 'Rezept wird strukturiert…', progress: 98 });

  const draft = parseRawRecipeText(rawText, sourceType, {
    imageUrl: useImageAsCover ? compressedDataUrl : undefined,
    originalScanUrl: compressedDataUrl,
    sourceLabel: sourceType === 'foto' ? 'Foto-Scan (OCR)' : 'Screenshot (OCR)',
  });

  onProgress?.({ status: 'Fertig!', progress: 100 });
  return { draft, rawText };
}
