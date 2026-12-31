import type { RecipeDraft, UserSettings } from '../types/recipe';
import { extractRecipeWithPersonalAi, isAiConfigured } from './aiAssistant';
import { parseJsonLdRecipe, parseRawRecipeText } from './recipeParser';

interface ServerImportResponse {
  kind: 'jsonld' | 'text';
  data?: Record<string, unknown>;
  title?: string;
  imageUrl?: string;
  text?: string;
  sourceUrl?: string;
  error?: string;
}

export async function importRecipeFromUrl(
  rawUrl: string,
  settings?: UserSettings
): Promise<RecipeDraft> {
  const normalizedUrl = rawUrl.trim().match(/^https?:\/\//i)
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  let serverPayload: ServerImportResponse | null = null;
  let lastError = '';

  try {
    const res = await fetch('/api/import-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: normalizedUrl }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as ServerImportResponse;
      if (res.ok) {
        serverPayload = json;
      } else {
        lastError = json.error || `HTTP ${res.status}`;
      }
    }
  } catch {
    // Pure static hosting without /api/import-url
  }

  if (serverPayload?.kind === 'jsonld' && serverPayload.data) {
    return parseJsonLdRecipe(serverPayload.data, serverPayload.sourceUrl || normalizedUrl);
  }

  if (serverPayload?.kind === 'text' && serverPayload.text) {
    if (settings && isAiConfigured(settings)) {
      try {
        return await extractRecipeWithPersonalAi({
          settings,
          text: serverPayload.text,
          sourceType: 'link',
          sourceUrl: normalizedUrl,
          imageUrl: serverPayload.imageUrl,
        });
      } catch {
        // Fallback to local parser if personal AI request fails
      }
    }

    let sourceLabel = 'Web-Link';
    try {
      sourceLabel = new URL(normalizedUrl).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }
    const draft = parseRawRecipeText(serverPayload.text, 'link', {
      sourceUrl: normalizedUrl,
      sourceLabel,
      imageUrl: serverPayload.imageUrl,
    });
    if (serverPayload.title && draft.title === 'Neues Rezept') {
      draft.title = serverPayload.title;
    }
    return draft;
  }

  throw new Error(
    lastError ||
      'Die Rezeptseite blockiert direkten Abruf oder es läuft kein Import-Proxy. Tipp: Kopiere den Text der Rezeptseite kurz in den Tab „Text / Frei“ – er wird dort sofort strukturiert!'
  );
}
