import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { RecipeDraft, UserSettings } from '../types/recipe';
import { extractRecipeWithPersonalAi, isAiConfigured } from './aiAssistant';
import { extractRecipePayloadFromHtml } from './htmlRecipeExtractor';
import { parseJsonLdRecipe, parseRawRecipeText } from './recipeParser';
import { sanitizeSafeHttpUrl } from './security';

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
  const candidate = rawUrl.trim().match(/^https?:\/\//i)
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  const normalizedUrl = sanitizeSafeHttpUrl(candidate);
  if (!normalizedUrl) {
    throw new Error('Bitte gib eine gültige öffentliche http(s)-Rezept-URL an.');
  }

  let serverPayload: ServerImportResponse | null = null;
  let lastError = '';

  // 1. Inside native Android APK: use CapacitorHttp directly (bypasses CORS, zero server needed!)
  if (Capacitor.isNativePlatform()) {
    try {
      const response = await CapacitorHttp.get({
        url: normalizedUrl,
        connectTimeout: 10000,
        readTimeout: 12000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
        },
      });
      if (response.status >= 200 && response.status < 400 && typeof response.data === 'string') {
        serverPayload = extractRecipePayloadFromHtml(
          response.data.slice(0, 2_000_000),
          response.url || normalizedUrl
        );
      } else {
        lastError = `Die Rezeptseite antwortete mit Status ${response.status}.`;
      }
    } catch (err) {
      lastError =
        err instanceof Error
          ? `Link konnte direkt nicht geladen werden (${err.message}).`
          : 'Link konnte direkt nicht geladen werden.';
    }
  } else {
    // 2. Web mode: try local/self-hosted /api/import-url proxy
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
      // Static web hosting without /api/import-url
    }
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
      'Die Rezeptseite blockiert direkten Abruf. Tipp: Kopiere den Text der Rezeptseite kurz in den Tab „Text / Frei“ – er wird dort sofort strukturiert!'
  );
}
