import type { Ingredient, Recipe, ReverseMatchResult } from '../types/recipe';

const STOP_WORDS = new Set([
  'frisch',
  'frische',
  'frischer',
  'frisches',
  'bio',
  'klein',
  'kleine',
  'kleiner',
  'groß',
  'große',
  'großer',
  'mittelgroß',
  'mittelgroße',
  'reif',
  'reife',
  'reifer',
  'gehackt',
  'gehackte',
  'gewürfelt',
  'gewürfelte',
  'gerieben',
  'geriebener',
  'geriebene',
  'geschnitten',
  'gemahlen',
  'gemahlener',
  'geschmolzen',
  'geschmolzene',
  'kalt',
  'kalte',
  'warm',
  'warme',
  'zimmerwarm',
  'rot',
  'rote',
  'grün',
  'grüne',
  'gelb',
  'gelbe',
  'braun',
  'brauner',
  'weiß',
  'weiße',
  'schwarz',
  'schwarzer',
  'fein',
  'grob',
  'etwas',
  'und',
  'oder',
  'aus',
  'der',
  'die',
  'das',
  'dose',
  'mehligkochend',
  'festkochend',
  'edelsüß',
  'süß',
  'ungesalzen',
  'gesalzen',
  'fettarm',
]);

// Synonym groups: if user has any canonical term, it matches variants in recipes
const SYNONYM_GROUPS: string[][] = [
  ['ei', 'eier', 'eigelb', 'eiweiss', 'eiweiß', 'huehnerei', 'hühnerei'],
  ['tomate', 'tomaten', 'cherrytomate', 'cherrytomaten', 'kirschtomate', 'kirschtomaten', 'strauchtomate', 'dosentomate', 'dosentomaten', 'gehackte tomaten', 'passierte tomaten', 'rispentomate'],
  ['mehl', 'weizenmehl', 'dinkelmehl', 'vollkornmehl', 'pizzamehl'],
  ['kartoffel', 'kartoffeln', 'suesskartoffel', 'süßkartoffel', 'drillinge'],
  ['zwiebel', 'zwiebeln', 'schalotte', 'schalotten', 'fruehlingszwiebel', 'frühlingszwiebel', 'speisezwiebel'],
  ['knoblauch', 'knoblauchzehe', 'knoblauchzehen'],
  ['nudel', 'nudeln', 'pasta', 'spaghetti', 'rigatoni', 'penne', 'fusilli', 'tagliatelle', 'farfalle', 'makkaroni', 'bandnudeln'],
  ['kaese', 'käse', 'parmesan', 'mozzarella', 'burrata', 'feta', 'gouda', 'cheddar', 'emmentaler', 'bergkaese', 'bergkäse', 'frischkaese', 'frischkäse', 'ricotta'],
  ['sahne', 'schlagsahne', 'kochsahne', 'creme fraiche', 'crème fraîche', 'schmand', 'sauerrahm'],
  ['oel', 'öl', 'olivenoel', 'olivenöl', 'rapsoel', 'rapsöl', 'sonnenblumenoel', 'sonnenblumenöl', 'pflanzenoel', 'pflanzenöl'],
  ['zucker', 'brauner zucker', 'rohrzucker', 'puderzucker', 'vanillezucker', 'kristallzucker'],
  ['apfel', 'aepfel', 'äpfel'],
  ['banane', 'bananen'],
  ['paprika', 'paprikaschote', 'spitzpaprika'],
  ['spinat', 'babyspinat', 'blattspinat'],
  ['reis', 'basmatireis', 'jasminreis', 'risottoreis', 'vollkornreis', 'langkornreis'],
  ['brot', 'sauerteigbrot', 'toast', 'toastbrot', 'baguette', 'ciabatta', 'weissbrot', 'weißbrot'],
  ['schokolade', 'zartbitterschokolade', 'vollmilchschokolade', 'schokodrops', 'kuvertuere', 'kuvertüre'],
  ['nuss', 'nuesse', 'nüsse', 'walnuss', 'walnuesse', 'walnüsse', 'haselnuss', 'haselnuesse', 'mandeln', 'mandel'],
  ['milch', 'vollmilch', 'hafermilch', 'mandelmilch', 'pflanzenmilch'],
  ['lauch', 'porree'],
  ['bruehe', 'brühe', 'gemuesebruehe', 'gemüsebrühe', 'huehnerbruehe', 'hühnerbrühe'],
  ['zitrone', 'zitronensaft', 'zitronenabrieb'],
  ['limette', 'limettensaft'],
  ['kichererbse', 'kichererbsen'],
];

function foldGerman(str: string): string {
  return str
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/é|è|ê/g, 'e')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stemGermanToken(raw: string): string {
  let token = foldGerman(raw);
  if (token.length > 5 && token.endsWith('en')) {
    token = token.slice(0, -2);
  } else if (token.length > 4 && (token.endsWith('er') || token.endsWith('es'))) {
    token = token.slice(0, -2);
  } else if (token.length > 4 && (token.endsWith('e') || token.endsWith('n') || token.endsWith('s'))) {
    token = token.slice(0, -1);
  }
  return token;
}

export function normalizeIngredientTokens(name: string): string[] {
  const folded = foldGerman(name);
  const rawTokens = folded.split(/[\s-]+/).filter(Boolean);
  const meaningful = rawTokens.filter((t) => !STOP_WORDS.has(t) && t.length > 1);
  const base = meaningful.length > 0 ? meaningful : rawTokens;
  return base.map((t) => stemGermanToken(t));
}

function getCanonicalGroupIds(text: string): number[] {
  const folded = foldGerman(text);
  const tokens = folded.split(/[\s-]+/).filter(Boolean);
  const groupIds: number[] = [];

  SYNONYM_GROUPS.forEach((group, idx) => {
    for (const term of group) {
      const fTerm = foldGerman(term);
      if (folded === fTerm || tokens.includes(fTerm)) {
        groupIds.push(idx);
        return;
      }
      // Also match compound German nouns ending in the synonym (e.g. "rigatoni" or "cherrytomaten")
      if (fTerm.length >= 4 && tokens.some((tok) => tok.endsWith(fTerm) || fTerm.endsWith(tok))) {
        groupIds.push(idx);
        return;
      }
    }
  });

  return groupIds;
}

export function doesIngredientMatchQuery(ingredientName: string, queryItem: string): boolean {
  const qFolded = foldGerman(queryItem);
  const iFolded = foldGerman(ingredientName);
  if (!qFolded || !iFolded) return false;

  // Direct substring match (guard short words like "ei" so "reis" / "fleisch" don't false-match!)
  if (qFolded.length >= 4 && (iFolded.includes(qFolded) || qFolded.includes(iFolded))) {
    return true;
  }

  // Exact word match for short ingredients (e.g., "ei", "öl")
  const iWords = iFolded.split(/[\s-]+/);
  const qWords = qFolded.split(/[\s-]+/);
  if (qWords.some((qw) => iWords.includes(qw))) {
    return true;
  }

  // Stemmed token match
  const iStems = normalizeIngredientTokens(ingredientName);
  const qStems = normalizeIngredientTokens(queryItem);
  if (qStems.length > 0 && qStems.every((qs) => iStems.some((is) => is === qs || (qs.length >= 4 && is.includes(qs))))) {
    return true;
  }

  // German culinary synonym group match
  const iGroups = getCanonicalGroupIds(ingredientName);
  const qGroups = getCanonicalGroupIds(queryItem);
  if (qGroups.some((g) => iGroups.includes(g))) {
    return true;
  }

  return false;
}

/**
 * Reverse ingredient search: given ingredients the user currently has,
 * ranks recipes by feasibility (100% doable first, then 1-2 missing, then highest match %).
 */
export function matchRecipesByIngredients(
  recipes: Recipe[],
  haveIngredients: string[],
  options?: {
    assumePantryStaples?: boolean;
    pantryStaples?: string[];
    modeFilter?: 'alle' | 'kochen' | 'backen';
  }
): ReverseMatchResult[] {
  const cleanedHave = haveIngredients.map((s) => s.trim()).filter(Boolean);
  const pantry = options?.assumePantryStaples ? options.pantryStaples || [] : [];
  const modeFilter = options?.modeFilter || 'alle';

  const filtered = recipes.filter((r) => modeFilter === 'alle' || r.mode === modeFilter);

  const results: ReverseMatchResult[] = filtered.map((recipe) => {
    const matchedIngredients: Ingredient[] = [];
    const pantryIngredients: Ingredient[] = [];
    const missingIngredients: Ingredient[] = [];

    for (const ing of recipe.ingredients) {
      if (!ing.name.trim()) continue;

      const matchedByUser = cleanedHave.some((h) => doesIngredientMatchQuery(ing.name, h));
      if (matchedByUser) {
        matchedIngredients.push(ing);
      } else if (pantry.some((p) => doesIngredientMatchQuery(ing.name, p))) {
        pantryIngredients.push(ing);
      } else {
        missingIngredients.push(ing);
      }
    }

    const relevantTotal = matchedIngredients.length + missingIngredients.length;
    const totalWithPantry = relevantTotal + pantryIngredients.length;

    let matchPercent = 0;
    if (cleanedHave.length > 0) {
      if (relevantTotal === 0 && totalWithPantry > 0) {
        matchPercent = 100;
      } else if (relevantTotal > 0) {
        matchPercent = Math.round((matchedIngredients.length / relevantTotal) * 100);
      }
    }

    const canMakeNow =
      cleanedHave.length > 0 &&
      matchedIngredients.length > 0 &&
      missingIngredients.length === 0;

    return {
      recipe,
      matchedIngredients,
      pantryIngredients,
      missingIngredients,
      matchPercent,
      canMakeNow,
    };
  });

  if (cleanedHave.length === 0) {
    return results;
  }

  return results
    .filter((res) => res.matchedIngredients.length > 0)
    .sort((a, b) => {
      if (a.canMakeNow !== b.canMakeNow) return a.canMakeNow ? -1 : 1;
      if (a.matchPercent !== b.matchPercent) return b.matchPercent - a.matchPercent;
      if (a.missingIngredients.length !== b.missingIngredients.length) {
        return a.missingIngredients.length - b.missingIngredients.length;
      }
      return b.matchedIngredients.length - a.matchedIngredients.length;
    });
}

/**
 * Extracts unique ingredient names across all recipes (sorted by frequency)
 * for smart autocomplete & one-tap fridge chips.
 */
export function getSuggestedIngredients(recipes: Recipe[], pantryStaples: string[] = []): string[] {
  const counts = new Map<string, { label: string; count: number }>();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      const clean = ing.name.trim();
      if (!clean) continue;
      if (pantryStaples.some((p) => foldGerman(p) === foldGerman(clean))) continue;
      const key = foldGerman(clean);
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { label: clean, count: 1 });
      }
    }
  }

  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'))
    .map((entry) => entry.label);
}
