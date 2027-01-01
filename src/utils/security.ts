import type {
  CommentTag,
  Ingredient,
  Recipe,
  RecipeComment,
  RecipeDifficulty,
  RecipeMode,
  RecipeSourceType,
} from '../types/recipe';
import { createId } from './recipeParser';

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_LOCAL_ASSET_RE = /^(?:\.?\/(?:[a-zA-Z0-9_-]+\/)?)images\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|webp|gif)$/i;

/**
 * Strictly allows only http(s) URLs. Blocks javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeSafeHttpUrl(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Allows only safe raster image sources: http(s) URLs, local /images/* assets,
 * or raster data:image/(jpeg|png|webp|gif);base64 URLs. Explicitly blocks SVG data URLs (XSS risk).
 */
export function sanitizeSafeImageUrl(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (SAFE_LOCAL_ASSET_RE.test(trimmed)) return trimmed;
  if (trimmed.length <= 6_000_000 && SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed;
  return sanitizeSafeHttpUrl(trimmed);
}

function clampText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

const VALID_MODES = new Set<RecipeMode>(['kochen', 'backen']);
const VALID_DIFFICULTIES = new Set<RecipeDifficulty>(['einfach', 'mittel', 'anspruchsvoll']);
const VALID_SOURCES = new Set<RecipeSourceType>(['link', 'foto', 'screenshot', 'text', 'manuell']);
const VALID_COMMENT_TAGS = new Set<CommentTag>(['tipp', 'anpassung', 'fazit', 'notiz']);

/**
 * Normalizes and sanitizes any untrusted Recipe payload (from shared links, JSON imports, or Google Drive)
 * so malicious URLs, oversized strings, or malformed fields can never enter the app.
 */
export function sanitizeRecipe(raw: unknown): Recipe | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const title = clampText(obj.title, 140);
  if (!title) return null;

  const rawIngs = Array.isArray(obj.ingredients) ? obj.ingredients.slice(0, 120) : [];
  const ingredients: Ingredient[] = rawIngs
    .map((item): Ingredient | null => {
      if (!item || typeof item !== 'object') return null;
      const i = item as Record<string, unknown>;
      const name = clampText(i.name, 120);
      if (!name) return null;
      const note = clampText(i.note, 120);
      const group = clampText(i.group, 60);
      return {
        id: clampText(i.id, 60) || createId('ing'),
        amount: clampText(i.amount, 24),
        unit: clampText(i.unit, 24),
        name,
        ...(note ? { note } : {}),
        ...(group ? { group } : {}),
      };
    })
    .filter((i): i is Ingredient => i !== null);

  const rawSteps = Array.isArray(obj.steps) ? obj.steps.slice(0, 80) : [];
  const steps = rawSteps
    .map((s) => clampText(s, 1500))
    .filter((s) => s.length > 0);

  const rawComments = Array.isArray(obj.comments) ? obj.comments.slice(0, 200) : [];
  const comments: RecipeComment[] = rawComments
    .map((c): RecipeComment | null => {
      if (!c || typeof c !== 'object') return null;
      const co = c as Record<string, unknown>;
      const text = clampText(co.text, 2000);
      if (!text) return null;
      const tag = VALID_COMMENT_TAGS.has(co.tag as CommentTag)
        ? (co.tag as CommentTag)
        : 'notiz';
      return {
        id: clampText(co.id, 60) || createId('cmt'),
        author: clampText(co.author, 60) || 'Gast',
        text,
        tag,
        createdAt: clampText(co.createdAt, 40) || new Date().toISOString(),
      };
    })
    .filter((c): c is RecipeComment => c !== null);

  const rawTags = Array.isArray(obj.tags) ? obj.tags.slice(0, 20) : [];
  const tags = Array.from(
    new Set(rawTags.map((t) => clampText(t, 40)).filter(Boolean))
  );

  const now = new Date().toISOString();
  const mode = VALID_MODES.has(obj.mode as RecipeMode) ? (obj.mode as RecipeMode) : 'kochen';
  const difficulty = VALID_DIFFICULTIES.has(obj.difficulty as RecipeDifficulty)
    ? (obj.difficulty as RecipeDifficulty)
    : 'einfach';
  const sourceType = VALID_SOURCES.has(obj.sourceType as RecipeSourceType)
    ? (obj.sourceType as RecipeSourceType)
    : 'manuell';

  const servings = Math.max(1, Math.min(40, Number(obj.servings) || 4));
  const prepMinutes = Math.max(0, Math.min(1440, Number(obj.prepMinutes) || 0));
  const cookMinutes = Math.max(0, Math.min(1440, Number(obj.cookMinutes) || 0));

  return {
    id: clampText(obj.id, 80) || createId('rec'),
    title,
    subtitle: clampText(obj.subtitle, 220),
    mode,
    cluster: clampText(obj.cluster, 60) || 'Pfanne & Schnell',
    tags,
    servings,
    prepMinutes,
    cookMinutes,
    difficulty,
    imageUrl: sanitizeSafeImageUrl(obj.imageUrl),
    originalScanUrl: sanitizeSafeImageUrl(obj.originalScanUrl),
    sourceType,
    sourceUrl: sanitizeSafeHttpUrl(obj.sourceUrl),
    sourceLabel: clampText(obj.sourceLabel, 80) || 'Geteiltes Rezept',
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ id: createId('ing'), amount: '', unit: '', name: 'Zutaten ergänzen' }],
    steps: steps.length > 0 ? steps : ['Zubereitung ergänzen'],
    comments,
    isFavorite: Boolean(obj.isFavorite),
    createdAt: clampText(obj.createdAt, 40) || now,
    updatedAt: clampText(obj.updatedAt, 40) || now,
  };
}
