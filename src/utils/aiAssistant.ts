import type { ByokProvider, Recipe, RecipeDraft, UserSettings } from '../types/recipe';
import {
  cropDataUrlByBox,
  detectFoodPhotoRegionHeuristic,
  isValidPhotoBox,
  type NormalizedBox,
} from './coverCropper';
import { createId, groupIngredients, inferClusterAndMode } from './recipeParser';

export const DEFAULT_BYOK_MODELS: Record<Exclude<ByokProvider, 'none'>, string> = {
  gemini: 'gemini-3.5-flash-lite',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
};

export const RECOMMENDED_MODELS: Record<
  Exclude<ByokProvider, 'none'>,
  Array<{ id: string; label: string }>
> = {
  gemini: [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Kostenlos)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Kostenlos)' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
    { id: 'claude-sonnet-4-0', label: 'Claude Sonnet 4' },
  ],
};

export const PROVIDER_LABELS: Record<ByokProvider, string> = {
  none: 'Aus (nur lokales OCR)',
  gemini: 'Google Gemini (AI Studio)',
  openai: 'OpenAI (ChatGPT)',
  anthropic: 'Anthropic (Claude)',
};

export function isAiConfigured(settings: UserSettings): boolean {
  return settings.byokProvider !== 'none' && settings.byokApiKey.trim().length > 5;
}

function getEffectiveModel(settings: UserSettings): string {
  if (settings.byokProvider === 'none') return '';
  return settings.byokModel.trim() || DEFAULT_BYOK_MODELS[settings.byokProvider];
}

export async function fetchAvailableGeminiModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    return (data.models || [])
      .filter(
        (m) =>
          m.name?.startsWith('models/gemini-') &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          !m.name.includes('tts') &&
          !m.name.includes('embedding') &&
          !m.name.includes('live')
      )
      .map((m) => (m.name || '').replace(/^models\//, ''));
  } catch {
    return [];
  }
}

async function callPersonalAi(params: {
  provider: Exclude<ByokProvider, 'none'>;
  apiKey: string;
  model: string;
  prompt: string;
  imageDataUrl?: string;
  expectJson?: boolean;
}): Promise<string> {
  const { provider, apiKey, model, prompt, imageDataUrl, expectJson } = params;

  if (provider === 'openai') {
    const content: unknown[] = [{ type: 'text', text: prompt }];
    if (imageDataUrl) {
      content.push({ type: 'image_url', image_url: { url: imageDataUrl } });
    }
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: expectJson ? 0.15 : 0.5,
        ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`OpenAI-Fehler (${res.status}): ${errBody.slice(0, 140) || 'Bitte API-Schlüssel prüfen.'}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() || '';
  }

  if (provider === 'anthropic') {
    const content: unknown[] = [];
    if (imageDataUrl) {
      const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: match[1], data: match[2] },
        });
      }
    }
    content.push({ type: 'text', text: prompt });

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1800,
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Anthropic-Fehler (${res.status}): ${errBody.slice(0, 140) || 'Bitte API-Schlüssel prüfen.'}`);
    }
    const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    return data.content?.find((c) => c.type === 'text')?.text?.trim() || '';
  }

  // Gemini (Google AI Studio)
  const parts: unknown[] = [{ text: prompt }];
  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: expectJson ? 0.15 : 0.5,
          ...(expectJson ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    }
  );
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Gemini-Fehler (${res.status}): ${errBody.slice(0, 140) || 'Bitte API-Schlüssel prüfen.'}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

function parseJsonObjectLoose(raw: string): Record<string, unknown> {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = firstBrace !== -1 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  return JSON.parse(slice) as Record<string, unknown>;
}

/**
 * Verifies the user's personal API key directly against their chosen AI provider.
 */
export async function testAiConnection(
  settings: UserSettings
): Promise<{ ok: boolean; message: string; suggestedModel?: string }> {
  if (!isAiConfigured(settings) || settings.byokProvider === 'none') {
    return {
      ok: false,
      message: 'Bitte zuerst einen Anbieter wählen und deinen API-Schlüssel eintragen.',
    };
  }
  const model = getEffectiveModel(settings);
  try {
    const reply = await callPersonalAi({
      provider: settings.byokProvider,
      apiKey: settings.byokApiKey.trim(),
      model,
      prompt: 'Antworte nur mit: OK',
    });
    return {
      ok: reply.length > 0,
      message: `Verbunden mit ${PROVIDER_LABELS[settings.byokProvider]} (${model})!`,
    };
  } catch (err) {
    if (settings.byokProvider === 'gemini') {
      const available = await fetchAvailableGeminiModels(settings.byokApiKey.trim());
      const preferred =
        available.find((m) => m.includes('3.5-flash-lite')) ||
        available.find((m) => m.includes('flash-lite')) ||
        available.find((m) => m.includes('flash')) ||
        available[0];
      if (preferred && preferred !== model) {
        return {
          ok: false,
          suggestedModel: preferred,
          message: `Modell „${model}“ wurde von deinem Schlüssel nicht akzeptiert. Empfohlenes verfügbares Modell für deinen Schlüssel: ${preferred}`,
        };
      }
    }
    throw err;
  }
}

/**
 * Extracts a structured German RecipeDraft from text or a photo/screenshot using the user's personal API key.
 */
export async function extractRecipeWithPersonalAi(params: {
  settings: UserSettings;
  text?: string;
  imageDataUrl?: string;
  sourceType: 'link' | 'foto' | 'screenshot' | 'text';
  coverMode?: 'auto' | 'full' | 'none';
  sourceUrl?: string;
  imageUrl?: string;
  originalScanUrl?: string;
}): Promise<RecipeDraft> {
  const { settings } = params;
  if (!isAiConfigured(settings) || settings.byokProvider === 'none') {
    throw new Error('Kein persönlicher KI-API-Schlüssel hinterlegt.');
  }

  const photoBoxInstructions = params.imageDataUrl
    ? `,
  "photoBox": {"x": 0, "y": 0, "w": 1000, "h": 500} oder null`
    : '';

  const photoBoxGuidance = params.imageDataUrl
    ? `\n\nWichtig für "photoBox": Prüfe genau, ob im Bild ein echtes, appetitliches Foto des fertigen Gerichts/Kuchens enthalten ist (NICHT nur Rezepttext, Überschriften oder App-Oberfläche). Wenn ein echtes Gericht-Foto sichtbar ist, gib in "photoBox" die engen normalisierten Koordinaten (0 bis 1000) genau dieses Foto-Rechtecks ohne umgebenden Text an (x=links, y=oben, w=Breite, h=Höhe). Falls das Bild reiner Rezepttext ohne Gericht-Foto ist, setze "photoBox" zwingend auf null.`
    : '';

  const prompt = `Extrahiere das Rezept als reines JSON-Objekt auf Deutsch mit genau diesem Schema (keine Erklärungen, nur JSON):
{
  "title": "Rezepttitel",
  "subtitle": "Kurze Beschreibung (max. 100 Zeichen)",
  "mode": "kochen" oder "backen",
  "servings": 4,
  "prepMinutes": 15,
  "cookMinutes": 25,
  "difficulty": "einfach" | "mittel" | "anspruchsvoll",
  "ingredients": [{"amount": "200", "unit": "g", "name": "Weizenmehl", "note": "", "group": ""}],
  "steps": ["Schritt 1...", "Schritt 2..."]${photoBoxInstructions}
}
Hinweis zu "group": Falls das Rezept die Zutaten in Zwischenkategorien/Abschnitte aufteilt (z. B. "Für den Teig", "Für die Füllung", "Für die Streusel", "Für die Soße", "Topping"), trage den Namen des Abschnitts in "group" ein. Gibt es keine Unterteilung, lasse "group" leer ("").${photoBoxGuidance}${params.text ? `\n\nRezepttext:\n${params.text.slice(0, 9000)}` : ''}`;

  const rawText = await callPersonalAi({
    provider: settings.byokProvider,
    apiKey: settings.byokApiKey.trim(),
    model: getEffectiveModel(settings),
    prompt,
    imageDataUrl: params.imageDataUrl,
    expectJson: true,
  });

  const parsed = parseJsonObjectLoose(rawText) as {
    title?: string;
    subtitle?: string;
    mode?: 'kochen' | 'backen';
    servings?: number;
    prepMinutes?: number;
    cookMinutes?: number;
    difficulty?: 'einfach' | 'mittel' | 'anspruchsvoll';
    ingredients?: Array<{ amount?: string; unit?: string; name?: string; note?: string; group?: string }>;
    steps?: string[];
    photoBox?: NormalizedBox | null;
  };

  let resolvedImageUrl = params.imageUrl;
  const coverMode = params.coverMode || 'auto';
  if (params.imageDataUrl && coverMode === 'auto') {
    if (isValidPhotoBox(parsed.photoBox)) {
      try {
        resolvedImageUrl = await cropDataUrlByBox(params.imageDataUrl, parsed.photoBox, 1000, 0.85);
      } catch {
        resolvedImageUrl = undefined;
      }
    } else if (parsed.photoBox === null) {
      // AI explicitly determined this is a text-only screenshot -> no ugly text cover
      resolvedImageUrl = undefined;
    } else {
      // AI omitted photoBox -> fall back to local food-photo region detector
      try {
        const heuristicBox = await detectFoodPhotoRegionHeuristic(params.imageDataUrl);
        resolvedImageUrl = heuristicBox
          ? await cropDataUrlByBox(params.imageDataUrl, heuristicBox, 1000, 0.85)
          : undefined;
      } catch {
        resolvedImageUrl = undefined;
      }
    }
  } else if (coverMode === 'none') {
    resolvedImageUrl = undefined;
  }

  return buildDraftFromAiJson(parsed, {
    sourceType: params.sourceType,
    sourceUrl: params.sourceUrl,
    imageUrl: resolvedImageUrl,
    originalScanUrl: params.originalScanUrl,
  });
}

/**
 * Interactive AI Kitchen Assistant inside any recipe detail view.
 */
export async function askRecipeAiAssistant(
  recipe: Recipe,
  userPrompt: string,
  settings: UserSettings
): Promise<string> {
  if (!isAiConfigured(settings) || settings.byokProvider === 'none') {
    throw new Error('Bitte hinterlege zuerst unter „Teilen & Optionen“ deinen persönlichen KI-API-Schlüssel.');
  }

  const ingredientsList = groupIngredients(recipe.ingredients)
    .map((sec) => {
      const header = sec.group ? `[${sec.group}]\n` : '';
      const rows = sec.items
        .map((i) => `- ${[i.amount, i.unit, i.name].filter(Boolean).join(' ')}${i.note ? ` (${i.note})` : ''}`)
        .join('\n');
      return `${header}${rows}`;
    })
    .join('\n');
  const stepsList = recipe.steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n');

  const prompt = `Du bist ein hilfreicher, praxisnaher deutscher Küchenassistent in einer persönlichen Rezept-App.
Antworte kompakt, klar strukturiert und direkt umsetzbar auf Deutsch (ohne unnötige Floskeln).

Rezept: ${recipe.title} (${recipe.mode === 'backen' ? 'Backen' : 'Kochen'}, ${recipe.servings} Portionen)
Zutaten:
${ingredientsList}

Zubereitung:
${stepsList}

Anfrage des Nutzers: ${userPrompt}`;

  return callPersonalAi({
    provider: settings.byokProvider,
    apiKey: settings.byokApiKey.trim(),
    model: getEffectiveModel(settings),
    prompt,
    expectJson: false,
  });
}

/**
 * Generates a brand-new structured German recipe from available fridge ingredients in Resteküche!
 */
export async function generateRecipeFromIngredients(
  ingredients: string[],
  modeFilter: 'alle' | 'kochen' | 'backen',
  settings: UserSettings
): Promise<RecipeDraft> {
  if (!isAiConfigured(settings) || settings.byokProvider === 'none') {
    throw new Error('Bitte hinterlege zuerst unter „Teilen & Optionen“ deinen persönlichen KI-API-Schlüssel.');
  }

  const modeHint =
    modeFilter === 'backen'
      ? 'Es muss ein Backrezept (mode: "backen") sein.'
      : modeFilter === 'kochen'
        ? 'Es muss ein Kochrezept (mode: "kochen") sein.'
        : 'Wähle passend "kochen" oder "backen".';

  const pantryHint = settings.assumePantryStaples
    ? `Basis-Vorrat wie ${settings.pantryStaples.join(', ')} darf zusätzlich verwendet werden.`
    : 'Verwende möglichst nur die genannten Zutaten.';

  const prompt = `Erfinde ein realistisches, leckeres deutsches Rezept auf Basis dieser vorhandenen Zutaten: ${ingredients.join(', ')}.
${modeHint} ${pantryHint}

Antworte ausschließlich als reines JSON-Objekt mit diesem Schema:
{
  "title": "Appetitlicher deutscher Titel",
  "subtitle": "Kurze Beschreibung (max. 100 Zeichen)",
  "mode": "kochen" oder "backen",
  "servings": 2,
  "prepMinutes": 10,
  "cookMinutes": 20,
  "difficulty": "einfach",
  "ingredients": [{"amount": "2", "unit": "Stück", "name": "Eier", "note": "", "group": ""}],
  "steps": ["Schritt 1...", "Schritt 2..."]
}
Hinweis zu "group": Falls das Rezept sinnvoll aus getrennten Teilen besteht (z. B. "Für den Teig", "Für die Füllung", "Für die Soße", "Topping"), trage den Abschnittsnamen in "group" ein, sonst "".`;

  const rawText = await callPersonalAi({
    provider: settings.byokProvider,
    apiKey: settings.byokApiKey.trim(),
    model: getEffectiveModel(settings),
    prompt,
    expectJson: true,
  });

  const parsed = parseJsonObjectLoose(rawText) as {
    title?: string;
    subtitle?: string;
    mode?: 'kochen' | 'backen';
    servings?: number;
    prepMinutes?: number;
    cookMinutes?: number;
    difficulty?: 'einfach' | 'mittel' | 'anspruchsvoll';
    ingredients?: Array<{ amount?: string; unit?: string; name?: string; note?: string; group?: string }>;
    steps?: string[];
  };

  return buildDraftFromAiJson(parsed, {
    sourceType: 'text',
    sourceLabel: 'KI-Resteküche',
  });
}

function buildDraftFromAiJson(
  parsed: {
    title?: string;
    subtitle?: string;
    mode?: 'kochen' | 'backen';
    servings?: number;
    prepMinutes?: number;
    cookMinutes?: number;
    difficulty?: 'einfach' | 'mittel' | 'anspruchsvoll';
    ingredients?: Array<{ amount?: string; unit?: string; name?: string; note?: string; group?: string }>;
    steps?: string[];
  },
  meta: {
    sourceType: 'link' | 'foto' | 'screenshot' | 'text';
    sourceUrl?: string;
    sourceLabel?: string;
    imageUrl?: string;
    originalScanUrl?: string;
  }
): RecipeDraft {
  const ingredients = (parsed.ingredients || [])
    .filter((i) => i?.name?.trim())
    .map((i) => ({
      id: createId('ing'),
      amount: String(i.amount || ''),
      unit: String(i.unit || ''),
      name: String(i.name || '').trim(),
      ...(i.note ? { note: String(i.note).trim() } : {}),
      ...(i.group && String(i.group).trim() ? { group: String(i.group).trim() } : {}),
    }));

  const steps = (parsed.steps || []).map((s) => String(s).trim()).filter(Boolean);
  const title = parsed.title?.trim() || 'KI-Rezept';
  const inferred = inferClusterAndMode(
    title,
    ingredients.map((i) => i.name),
    steps.join(' ')
  );

  let sourceLabel = meta.sourceLabel;
  if (!sourceLabel) {
    if (meta.sourceUrl) {
      try {
        sourceLabel = new URL(meta.sourceUrl).hostname.replace(/^www\./, '');
      } catch {
        sourceLabel = 'Web-Link (KI)';
      }
    } else if (meta.sourceType === 'foto') {
      sourceLabel = 'Foto-Scan (KI)';
    } else if (meta.sourceType === 'screenshot') {
      sourceLabel = 'Screenshot (KI)';
    } else {
      sourceLabel = 'KI-Import';
    }
  }

  return {
    title,
    subtitle: parsed.subtitle || '',
    mode: parsed.mode === 'backen' || parsed.mode === 'kochen' ? parsed.mode : inferred.mode,
    cluster: inferred.cluster,
    tags: inferred.tags,
    servings: Number(parsed.servings) > 0 ? Number(parsed.servings) : 4,
    prepMinutes: Number(parsed.prepMinutes) >= 0 ? Number(parsed.prepMinutes) : 15,
    cookMinutes: Number(parsed.cookMinutes) >= 0 ? Number(parsed.cookMinutes) : 20,
    difficulty:
      parsed.difficulty === 'mittel' || parsed.difficulty === 'anspruchsvoll'
        ? parsed.difficulty
        : 'einfach',
    imageUrl: meta.imageUrl,
    originalScanUrl: meta.originalScanUrl,
    sourceType: meta.sourceType,
    sourceUrl: meta.sourceUrl,
    sourceLabel,
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ id: createId('ing'), amount: '', unit: '', name: '' }],
    steps: steps.length > 0 ? steps : [''],
    isFavorite: false,
  };
}
