import { describe, expect, it } from 'vitest';
import { SEED_RECIPES } from '../../data/seedRecipes';
import {
  doesIngredientMatchQuery,
  matchRecipesByIngredients,
} from '../ingredientMatcher';
import {
  groupIngredients,
  parseIngredientLine,
  parseJsonLdRecipe,
  parseRawRecipeText,
  scaleAmount,
} from '../recipeParser';
import {
  createExportJson,
  createRecipeShareUrl,
  decodeSharedRecipeFromHash,
  formatRecipeAsShareText,
  mergeRecipes,
} from '../shareCodec';
import {
  sanitizeRecipe,
  sanitizeSafeHttpUrl,
  sanitizeSafeImageUrl,
} from '../security';
import { isValidPhotoBox, normalizePhotoBox } from '../coverCropper';
// @ts-expect-error ESM helper without d.ts
import { isPrivateOrReservedIp, isSafePublicUrlSyntax } from '../../../server/recipeExtractor.mjs';

describe('recipeParser', () => {
  it('parses German ingredient lines with units and notes', () => {
    const ing = parseIngredientLine('400 g Cherrytomaten (halbiert)');
    expect(ing.amount).toBe('400');
    expect(ing.unit).toBe('g');
    expect(ing.name).toBe('Cherrytomaten');
    expect(ing.note).toBe('halbiert');

    const frac = parseIngredientLine('1½ TL Zimt');
    expect(frac.amount).toBe('1,5');
    expect(frac.unit).toBe('TL');
    expect(frac.name).toBe('Zimt');
  });

  it('scales quantities accurately for portion recalculation', () => {
    expect(scaleAmount('400', 0.5)).toBe('200');
    expect(scaleAmount('1,5', 2)).toBe('3');
    expect(scaleAmount('1/2', 3)).toBe('1,5');
    expect(scaleAmount('2-3', 2)).toBe('4–6');
  });

  it('parses raw pasted or OCR recipe text into unified draft with cluster & mode', () => {
    const raw = `Schnelle Schoko-Muffins
Für 12 Portionen · Backzeit: 22 Min.

Zutaten:
250 g Weizenmehl
120 g Zucker
2 Stück Eier
100 ml Milch
80 g Butter
2 TL Backpulver

Zubereitung:
1. Ofen auf 180 °C vorheizen.
2. Alle Zutaten kurz zu einem glatten Teig verrühren und 22 Minuten backen.`;

    const draft = parseRawRecipeText(raw, 'screenshot');
    expect(draft.title).toBe('Schnelle Schoko-Muffins');
    expect(draft.mode).toBe('backen');
    expect(draft.cluster).toBe('Backen & Kuchen');
    expect(draft.servings).toBe(12);
    expect(draft.ingredients.length).toBe(6);
    expect(draft.steps.length).toBe(2);
  });

  it('extracts Schema.org JSON-LD recipe objects cleanly', () => {
    const draft = parseJsonLdRecipe(
      {
        '@type': 'Recipe',
        name: 'Klassische Spaghetti Carbonara',
        recipeYield: '4 Portionen',
        prepTime: 'PT10M',
        cookTime: 'PT15M',
        recipeIngredient: ['400 g Spaghetti', '4 Stück Eier', '100 g Parmesan'],
        recipeInstructions: [
          { '@type': 'HowToStep', text: 'Spaghetti in Salzwasser kochen.' },
          { '@type': 'HowToStep', text: 'Eier mit Parmesan verquirlen und unterheben.' },
        ],
      },
      'https://example.org/carbonara'
    );

    expect(draft.title).toBe('Klassische Spaghetti Carbonara');
    expect(draft.cluster).toBe('Pasta & Reis');
    expect(draft.mode).toBe('kochen');
    expect(draft.prepMinutes).toBe(10);
    expect(draft.cookMinutes).toBe(15);
    expect(draft.ingredients).toHaveLength(3);
    expect(draft.steps).toHaveLength(2);
    expect(draft.sourceLabel).toBe('example.org');
  });
});

describe('ingredientMatcher (Rückwärtssuche)', () => {
  it('matches German singular/plural & culinary variants without short-word false positives', () => {
    expect(doesIngredientMatchQuery('Cherrytomaten', 'Tomate')).toBe(true);
    expect(doesIngredientMatchQuery('Weizenmehl', 'Mehl')).toBe(true);
    expect(doesIngredientMatchQuery('Eier', 'Ei')).toBe(true);
    expect(doesIngredientMatchQuery('Basmatireis', 'Ei')).toBe(false);
    expect(doesIngredientMatchQuery('Äpfel', 'Apfel')).toBe(true);
  });

  it('ranks 100% doable recipes at the top using pantry staples', () => {
    const have = ['Weizenmehl', 'Butter', 'Ei', 'Backpulver', 'Äpfel', 'Zimt', 'Zitronensaft'];
    const results = matchRecipesByIngredients(SEED_RECIPES, have, {
      assumePantryStaples: true,
      pantryStaples: ['Salz', 'Pfeffer', 'Zucker', 'Wasser', 'Olivenöl'],
      modeFilter: 'backen',
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].recipe.id).toBe('seed-apfel-streusel');
    expect(results[0].canMakeNow).toBe(true);
    expect(results[0].matchPercent).toBe(100);
    expect(results[0].missingIngredients).toHaveLength(0);
  });
});

describe('shareCodec', () => {
  it('merges imported cookbooks and preserves unique comments from both sides', () => {
    const original = SEED_RECIPES[0];
    const incoming = {
      ...original,
      comments: [
        {
          id: 'cmt-partner',
          author: 'Partner',
          tag: 'tipp' as const,
          text: 'Mit frischem Rucola ebenfalls super!',
          createdAt: '2026-12-29T12:00:00.000Z',
        },
      ],
    };

    const { merged, updatedCount } = mergeRecipes([original], [incoming]);
    expect(updatedCount).toBe(1);
    expect(merged[0].comments.some((c) => c.id === 'cmt-partner')).toBe(true);
    expect(merged[0].comments.some((c) => c.id === original.comments[0].id)).toBe(true);
  });

  it('encodes and decodes share links cleanly with optional comment privacy toggle', () => {
    const recipe = SEED_RECIPES[0];
    const urlWithoutComments = createRecipeShareUrl(recipe, { includeComments: false });
    const hash = urlWithoutComments.slice(urlWithoutComments.indexOf('#'));
    const decoded = decodeSharedRecipeFromHash(hash);

    expect(decoded).not.toBeNull();
    expect(decoded?.title).toBe(recipe.title);
    expect(decoded?.comments).toHaveLength(0);

    const text = formatRecipeAsShareText(recipe, { servings: 2, includeComments: false });
    expect(text).toContain(recipe.title);
    expect(text).toContain('2 Portionen');
    expect(text).toContain('200 g Rigatoni Pasta');
  });

  it('never leaks API keys in cookbook JSON exports', () => {
    const exported = createExportJson(SEED_RECIPES);
    expect(exported).not.toContain('byokApiKey');
    expect(exported).not.toContain('googleDriveClientId');
  });
});

describe('security hardening', () => {
  it('blocks javascript:, data:image/svg+xml, and other unsafe URLs in recipes', () => {
    expect(sanitizeSafeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeSafeHttpUrl('https://example.de/rezept')).toBe('https://example.de/rezept');

    expect(sanitizeSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined();
    expect(sanitizeSafeImageUrl('/images/pasta_tomate.jpg')).toBe('/images/pasta_tomate.jpg');
    expect(sanitizeSafeImageUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe('data:image/jpeg;base64,/9j/4AAQ');

    const sanitized = sanitizeRecipe({
      title: 'Testrezept',
      sourceUrl: 'javascript:alert(document.cookie)',
      imageUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
      ingredients: [{ name: 'Mehl', amount: '100', unit: 'g' }],
      steps: ['Verrühren'],
    });
    expect(sanitized?.sourceUrl).toBeUndefined();
    expect(sanitized?.imageUrl).toBeUndefined();
  });

  it('blocks private, loopback, link-local, and IPv4-mapped IPv6 addresses against SSRF', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.20')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    expect(isSafePublicUrlSyntax('http://localhost:8080/secret')).toBe(false);
    expect(isSafePublicUrlSyntax('file:///etc/passwd')).toBe(false);
    expect(isSafePublicUrlSyntax('https://www.chefkoch.de/rezepte/123')).toBe(true);
  });

  it('validates and clamps detected dish photoBox coordinates cleanly', () => {
    expect(isValidPhotoBox(null)).toBe(false);
    expect(isValidPhotoBox({ x: 10, y: 10, w: 50, h: 40 })).toBe(false);
    expect(isValidPhotoBox({ x: 50, y: 80, w: 900, h: 420 })).toBe(true);

    const clamped = normalizePhotoBox({ x: 800, y: 700, w: 500, h: 600 });
    expect(clamped.x + clamped.w).toBeLessThanOrEqual(1000);
    expect(clamped.y + clamped.h).toBeLessThanOrEqual(1000);
  });
});

describe('ingredient subcategories (Zwischenkategorien)', () => {
  it('extracts ingredient group headers from raw recipe text', () => {
    const raw = `Omas Apfelstrudel
Für 6 Portionen

Zutaten:
Für den Teig:
250 g Weizenmehl
1 Ei

Für die Füllung
600 g Äpfel
50 g Zucker

Zubereitung:
1. Teig kneten und ruhen lassen.
2. Mit Äpfeln füllen und backen.`;

    const draft = parseRawRecipeText(raw, 'text');
    expect(draft.ingredients).toHaveLength(4);
    expect(draft.ingredients[0].group).toBe('Für den Teig');
    expect(draft.ingredients[1].group).toBe('Für den Teig');
    expect(draft.ingredients[2].group).toBe('Für die Füllung');
    expect(draft.ingredients[3].group).toBe('Für die Füllung');
  });

  it('extracts embedded group headers from Schema.org JSON-LD recipeIngredient', () => {
    const draft = parseJsonLdRecipe({
      '@type': 'Recipe',
      name: 'Streuselkuchen',
      recipeIngredient: [
        'Boden:',
        '200 g Mehl',
        '100 g Butter',
        'Für die Streusel:',
        '150 g Mehl',
        '80 g Zucker',
      ],
      recipeInstructions: ['Alles schichten und backen.'],
    });
    expect(draft.ingredients).toHaveLength(4);
    expect(draft.ingredients[0].group).toBe('Boden');
    expect(draft.ingredients[1].group).toBe('Boden');
    expect(draft.ingredients[2].group).toBe('Für die Streusel');
    expect(draft.ingredients[3].group).toBe('Für die Streusel');
  });

  it('groups consecutive ingredients while preserving order and handling ungrouped lists', () => {
    expect(groupIngredients([])).toEqual([]);
    const flat = groupIngredients([
      { id: '1', amount: '100', unit: 'g', name: 'Mehl' },
      { id: '2', amount: '50', unit: 'g', name: 'Zucker' },
    ]);
    expect(flat).toHaveLength(1);
    expect(flat[0].group).toBe('');
    expect(flat[0].items).toHaveLength(2);

    const grouped = groupIngredients([
      { id: '1', amount: '200', unit: 'g', name: 'Mehl', group: 'Für den Teig' },
      { id: '2', amount: '1', unit: 'Stück', name: 'Ei', group: 'Für den Teig' },
      { id: '3', amount: '300', unit: 'g', name: 'Quark', group: 'Für die Füllung' },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].group).toBe('Für den Teig');
    expect(grouped[0].items.map((i) => i.name)).toEqual(['Mehl', 'Ei']);
    expect(grouped[1].group).toBe('Für die Füllung');
    expect(grouped[1].items.map((i) => i.name)).toEqual(['Quark']);
  });

  it('preserves and clamps ingredient group names during sanitization', () => {
    const longGroup = 'K'.repeat(90);
    const sanitized = sanitizeRecipe({
      title: 'Käsekuchen',
      ingredients: [
        { name: 'Mehl', amount: '200', unit: 'g', group: 'Für den Teig' },
        { name: 'Quark', amount: '500', unit: 'g', group: longGroup },
      ],
      steps: ['Backen'],
    });
    expect(sanitized?.ingredients[0].group).toBe('Für den Teig');
    expect(sanitized?.ingredients[1].group).toHaveLength(60);
  });

  it('formats grouped ingredient headers cleanly in share text', () => {
    const text = formatRecipeAsShareText({
      ...SEED_RECIPES[0],
      title: 'Apfelkuchen',
      servings: 4,
      ingredients: [
        { id: '1', amount: '200', unit: 'g', name: 'Mehl', group: 'Für den Teig' },
        { id: '2', amount: '400', unit: 'g', name: 'Äpfel', group: 'Für die Füllung' },
      ],
    });
    expect(text).toContain('Für den Teig:\n• 200 g Mehl');
    expect(text).toContain('Für die Füllung:\n• 400 g Äpfel');
  });
});
