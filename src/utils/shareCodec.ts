import { Capacitor } from '@capacitor/core';
import type { Recipe } from '../types/recipe';
import { saveOrShareJsonFile } from './nativeFiles';
import { groupIngredients, scaleAmount } from './recipeParser';
import { sanitizeRecipe } from './security';

export interface CookbookExportPayload {
  app: 'kuechenbuch';
  version: 1;
  exportedAt: string;
  recipes: Recipe[];
}

const MAX_IMPORT_RECIPES = 1000;
const MAX_SHARE_HASH_LENGTH = 32_000;

export function createExportJson(recipes: Recipe[]): string {
  const payload: CookbookExportPayload = {
    app: 'kuechenbuch',
    version: 1,
    exportedAt: new Date().toISOString(),
    recipes,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportJson(rawJson: string): Recipe[] {
  const parsed = JSON.parse(rawJson) as unknown;
  let candidates: unknown[] = [];

  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.recipes)) {
      candidates = obj.recipes;
    } else {
      candidates = [obj];
    }
  }

  const sanitized = candidates
    .slice(0, MAX_IMPORT_RECIPES)
    .map((item) => sanitizeRecipe(item))
    .filter((r): r is Recipe => r !== null);

  if (sanitized.length === 0) {
    throw new Error('Ungültiges Kochbuch-Format. Bitte eine gültige Kochbuch-JSON-Datei wählen.');
  }

  return sanitized;
}

/**
 * Merges incoming recipes cleanly into existing list without losing local edits or comments.
 */
export function mergeRecipes(
  existing: Recipe[],
  incoming: Recipe[]
): { merged: Recipe[]; addedCount: number; updatedCount: number } {
  const byId = new Map<string, Recipe>();
  for (const r of existing) {
    byId.set(r.id, r);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const rawInc of incoming) {
    const inc = sanitizeRecipe(rawInc);
    if (!inc) continue;
    const current = byId.get(inc.id);
    if (!current) {
      byId.set(inc.id, inc);
      addedCount++;
    } else {
      const commentIds = new Set(current.comments.map((c) => c.id));
      const mergedComments = [...current.comments];
      for (const c of inc.comments || []) {
        if (!commentIds.has(c.id)) {
          mergedComments.push(c);
        }
      }
      const newer =
        new Date(inc.updatedAt || 0).getTime() > new Date(current.updatedAt || 0).getTime()
          ? inc
          : current;
      byId.set(inc.id, {
        ...newer,
        comments: mergedComments.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
      });
      updatedCount++;
    }
  }

  return {
    merged: Array.from(byId.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    ),
    addedCount,
    updatedCount,
  };
}

/**
 * Encodes a single recipe into a compact URL hash (#rezept=...) so anyone can share a recipe
 * via WhatsApp/Signal/SMS completely server-free!
 */
export function createRecipeShareUrl(
  recipe: Recipe,
  options?: { includeComments?: boolean }
): string {
  const includeComments = options?.includeComments ?? true;
  const compact: Recipe = {
    ...recipe,
    comments: includeComments ? recipe.comments : [],
    imageUrl: recipe.imageUrl?.startsWith('data:') ? undefined : recipe.imageUrl,
    originalScanUrl: undefined,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const isNative = Capacitor.isNativePlatform();
  const baseUrl =
    isNative || typeof window === 'undefined' || window.location.hostname === 'localhost'
      ? 'https://abrellfelix.github.io/kochbuch/'
      : `${window.location.origin}${window.location.pathname}`;
  return `${baseUrl}#rezept=${base64url}`;
}

export function decodeSharedRecipeFromHash(hash: string): Recipe | null {
  if (!hash.startsWith('#rezept=') || hash.length > MAX_SHARE_HASH_LENGTH) return null;
  try {
    let base64 = hash.slice('#rezept='.length).replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    return sanitizeRecipe(parsed);
  } catch {
    return null;
  }
}

/**
 * Formats a recipe as clean, readable plain text for WhatsApp, Signal, SMS, or E-Mail
 * (works even if the recipient does not use Kochbuch!).
 */
export function formatRecipeAsShareText(
  recipe: Recipe,
  options?: { servings?: number; includeComments?: boolean; includeImportLink?: boolean }
): string {
  const activeServings = options?.servings || recipe.servings || 4;
  const scaleFactor = recipe.servings > 0 ? activeServings / recipe.servings : 1;
  const totalMin = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);

  const lines: string[] = [];
  lines.push(`🍽️ ${recipe.title}`);
  if (recipe.subtitle) lines.push(recipe.subtitle);
  lines.push(
    `${recipe.cluster} · ${recipe.mode === 'backen' ? 'Backen' : 'Kochen'} · ${activeServings} Portionen${totalMin > 0 ? ` · ${totalMin} Min.` : ''}`
  );
  lines.push('');
  lines.push('Zutaten:');
  const validIngs = recipe.ingredients.filter((ing) => ing.name.trim().length > 0);
  const sections = groupIngredients(validIngs);
  sections.forEach((sec, secIdx) => {
    if (sec.group) {
      if (secIdx > 0) lines.push('');
      lines.push(`${sec.group}:`);
    }
    for (const ing of sec.items) {
      const qty = [scaleAmount(ing.amount, scaleFactor), ing.unit].filter(Boolean).join(' ');
      lines.push(`• ${qty ? `${qty} ` : ''}${ing.name}${ing.note ? ` (${ing.note})` : ''}`);
    }
  });

  lines.push('');
  lines.push('Zubereitung:');
  recipe.steps.forEach((step, idx) => {
    if (step.trim()) lines.push(`${idx + 1}. ${step}`);
  });

  if (options?.includeComments && recipe.comments.length > 0) {
    lines.push('');
    lines.push('Tipps & Notizen:');
    for (const c of recipe.comments) {
      lines.push(`- ${c.author}: ${c.text}`);
    }
  }

  if (options?.includeImportLink) {
    lines.push('');
    lines.push(`Direkt in Kochbuch öffnen:\n${createRecipeShareUrl(recipe, { includeComments: options.includeComments })}`);
  }

  return lines.join('\n');
}

export async function downloadRecipeAsJsonFile(
  recipe: Recipe,
  includeComments = true
): Promise<string> {
  const payload: Recipe = {
    ...recipe,
    comments: includeComments ? recipe.comments : [],
  };
  const json = createExportJson([payload]);
  const slug =
    recipe.title
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'rezept';
  const filename = `rezept-${slug}.json`;
  await saveOrShareJsonFile(filename, json, recipe.title);
  return filename;
}
