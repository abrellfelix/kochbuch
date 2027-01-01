import type { Ingredient, RecipeDraft, RecipeMode, RecipeSourceType } from '../types/recipe';

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

const UNITS_PATTERN =
  /^(kg|g|mg|ml|cl|dl|l|liter|el|tl|esslöffel|teelöffel|prise|prisen|bund|bünde|stück|stk\.?|st\.?|scheibe|scheiben|zehe|zehen|dose|dosen|packung|pck\.?|pkt\.?|becher|tasse|tassen|glas|gläser|handvoll|zweig|zweige|stange|stangen|kugel|kugeln|blatt|blätter|msp\.?|messerspitze|tbsp|tsp|cup|cups|oz|lb|clove|cloves|can|cans|slice|slices)\b\.?/i;

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': '0,5',
  '¼': '0,25',
  '¾': '0,75',
  '⅓': '0,33',
  '⅔': '0,67',
  '⅛': '0,125',
};

export function normalizeUnicodeFractions(raw: string): string {
  let text = raw.trim();
  // e.g. "1½" -> "1,5"
  text = text.replace(/(\d+)\s*([½¼¾⅓⅔⅛])/g, (_, whole: string, frac: string) => {
    const num = Number(whole) + Number(UNICODE_FRACTIONS[frac].replace(',', '.'));
    return String(num).replace('.', ',');
  });
  for (const [symbol, val] of Object.entries(UNICODE_FRACTIONS)) {
    text = text.replaceAll(symbol, val);
  }
  return text;
}

export function parseIngredientLine(rawLine: string): Ingredient {
  let line = rawLine
    .replace(/^[\s•·▪◦\-–—*✓✔☐☑\d]+[.)]?\s*(?=\d|[a-zA-ZäöüÄÖÜß½¼¾⅓⅔])/u, (match) => {
      // Only strip leading bullet symbols, keep leading quantity numbers!
      return /^[\s•·▪◦\-–—*✓✔☐☑]+$/.test(match.trim()) ? '' : match;
    })
    .replace(/^[\s•·▪◦\-–—*✓✔☐☑]+/u, '')
    .trim();

  line = normalizeUnicodeFractions(line);

  let amount = '';
  let unit = '';
  let rest = line;

  // Match leading numeric quantity like "400", "1,5", "1.5", "1/2", "2-3", "ca. 200"
  const amountMatch = rest.match(/^(?:ca\.?\s*|etwa\s*)?(\d+(?:[.,/]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*(.*)$/i);
  if (amountMatch) {
    amount = amountMatch[1].replace(/\s+/g, '');
    rest = amountMatch[2].trim();
  }

  // Match unit (either glued like "400g" or separated like "400 g")
  if (!amount) {
    const glued = rest.match(/^(\d+(?:[.,]\d+)?)(kg|g|ml|l|el|tl)\b\s*(.*)$/i);
    if (glued) {
      amount = glued[1];
      unit = glued[2];
      rest = glued[3].trim();
    }
  }

  if (rest) {
    const unitMatch = rest.match(UNITS_PATTERN);
    if (unitMatch) {
      unit = normalizeUnit(unitMatch[1]);
      rest = rest.slice(unitMatch[0].length).trim();
    }
  }

  // Extract parenthetical or comma-separated preparation note
  let name = rest;
  let note: string | undefined;

  const parenMatch = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch && parenMatch[1].trim().length > 1) {
    name = parenMatch[1].trim();
    note = parenMatch[2].trim();
  } else {
    const commaIdx = name.indexOf(',');
    if (commaIdx > 1 && commaIdx < name.length - 1) {
      const left = name.slice(0, commaIdx).trim();
      const right = name.slice(commaIdx + 1).trim();
      if (right.length <= 45) {
        name = left;
        note = right;
      }
    }
  }

  // Clean leading "of " or "von "
  name = name.replace(/^(?:of|von)\s+/i, '').trim();

  if (!name) {
    name = line;
    amount = '';
    unit = '';
  }

  return {
    id: createId('ing'),
    amount,
    unit,
    name,
    ...(note ? { note } : {}),
  };
}

function normalizeUnit(u: string): string {
  const lower = u.toLowerCase().replace(/\.$/, '');
  const map: Record<string, string> = {
    el: 'EL',
    esslöffel: 'EL',
    tbsp: 'EL',
    tl: 'TL',
    teelöffel: 'TL',
    tsp: 'TL',
    stk: 'Stück',
    st: 'Stück',
    stück: 'Stück',
    pck: 'Pck.',
    pkt: 'Pck.',
    packung: 'Pck.',
    msp: 'Msp.',
    l: 'Liter',
    liter: 'Liter',
    g: 'g',
    kg: 'kg',
    ml: 'ml',
  };
  return map[lower] || u;
}

export function scaleAmount(amount: string, factor: number): string {
  if (!amount || factor === 1) return amount;
  const trimmed = normalizeUnicodeFractions(amount).trim();

  // Range like "2-3"
  if (/^\d+(?:[.,]\d+)?[-–]\d+(?:[.,]\d+)?$/.test(trimmed)) {
    const parts = trimmed.split(/[-–]/);
    return parts.map((p) => formatScaledNumber(parseNumber(p) * factor)).join('–');
  }

  // Fraction like "1/2"
  if (/^\d+\/\d+$/.test(trimmed)) {
    const [num, den] = trimmed.split('/').map(Number);
    if (den) return formatScaledNumber((num / den) * factor);
  }

  const parsed = parseNumber(trimmed);
  if (!Number.isNaN(parsed)) {
    return formatScaledNumber(parsed * factor);
  }
  return amount;
}

function parseNumber(val: string): number {
  return Number(val.replace(',', '.'));
}

function formatScaledNumber(n: number): string {
  if (n <= 0) return '0';
  const rounded = n >= 10 ? Math.round(n) : Math.round(n * 4) / 4;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded).replace('.', ',');
}

export function parseIsoDuration(iso?: string): number {
  if (!iso) return 0;
  const match = String(iso).match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!match) {
    const plainMin = String(iso).match(/(\d+)\s*(?:min|m\b)/i);
    return plainMin ? Number(plainMin[1]) : 0;
  }
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  return days * 1440 + hours * 60 + mins;
}

export function inferClusterAndMode(
  title: string,
  ingredientNames: string[],
  stepsText = '',
  hintCategory = ''
): { mode: RecipeMode; cluster: string; tags: string[] } {
  const haystack = `${title} ${ingredientNames.join(' ')} ${stepsText} ${hintCategory}`.toLowerCase();

  const bakingSignals = [
    'kuchen',
    'torte',
    'muffin',
    'plätzchen',
    'kekse',
    'cookie',
    'brownie',
    'streusel',
    'bananenbrot',
    'brot',
    'brötchen',
    'hefeteig',
    'mürbeteig',
    'biskuit',
    'backpulver',
    'vanillezucker',
    'tarte',
    'waffel',
    'zimtschnecke',
    'backen',
    'springform',
    'kastenform',
    'dessert',
    'cake',
    'bake',
  ];

  const bakingScore = bakingSignals.filter((s) => haystack.includes(s)).length;
  const mode: RecipeMode = bakingScore >= 2 || /\b(kuchen|torte|muffin|kekse|brownie|bananenbrot|tarte|cookies)\b/i.test(title)
    ? 'backen'
    : 'kochen';

  let cluster = 'Pfanne & Schnell';
  if (mode === 'backen') {
    cluster = 'Backen & Kuchen';
  } else if (/(pasta|nudeln|spaghetti|rigatoni|penne|lasagne|risotto|gnocchi|reis)/.test(haystack)) {
    cluster = 'Pasta & Reis';
  } else if (/(suppe|eintopf|ramen|brühe|chowder|chili|gulasch)/.test(haystack)) {
    cluster = 'Suppen & Eintöpfe';
  } else if (/(curry|tikka|thai|kokosmilch|masala|teriyaki|wok|bibimbap|tacos|enchilada)/.test(haystack)) {
    cluster = 'Curry & Weltküche';
  } else if (/(salat|bowl|quinoa|couscous|dressing)/.test(haystack)) {
    cluster = 'Salate & Bowls';
  } else if (/(auflauf|gratin|ofengemüse|blech|pizza|flammkuchen|quiche)/.test(haystack)) {
    cluster = 'Ofen & Aufläufe';
  } else if (/(frühstück|porridge|pancake|pfannkuchen|omelett|granola|smoothie|brunch)/.test(haystack)) {
    cluster = 'Frühstück & Brunch';
  } else if (/(dip|hummus|snack|aufstrich|pesto|guacamole|bruschetta)/.test(haystack)) {
    cluster = 'Snacks & Dips';
  }

  const tags: string[] = [];
  const meatOrFish = /(hähnchen|huhn|rind|schwein|hackfleisch|speck|schinken|salami|wurst|lachs|thunfisch|garnele|fisch|pute|kalb|lamm|bacon|chicken|beef|pork|salmon)/i;
  const dairyOrEgg = /(ei\b|eier|milch|sahne|butter|käse|parmesan|feta|mozzarella|burrata|joghurt|quark|frischkäse|honig|schmand|crème)/i;

  if (!meatOrFish.test(haystack)) {
    if (!dairyOrEgg.test(haystack)) {
      tags.push('Vegan', 'Vegetarisch');
    } else {
      tags.push('Vegetarisch');
    }
  }
  if (mode === 'backen' || /(zucker|schokolade|zimt|honig|vanille|kuchen|dessert)/.test(haystack)) {
    tags.push('Süß');
  } else {
    tags.push('Herzhaft');
  }

  return { mode, cluster, tags };
}

export interface IngredientSection {
  group: string;
  items: Ingredient[];
}

/**
 * Groups consecutive ingredients sharing the same trimmed `group` label while preserving order.
 */
export function groupIngredients(ingredients: Ingredient[]): IngredientSection[] {
  if (!ingredients || ingredients.length === 0) return [];
  const hasAnyGroup = ingredients.some((i) => (i.group || '').trim().length > 0);
  if (!hasAnyGroup) {
    return [{ group: '', items: ingredients }];
  }

  const sections: IngredientSection[] = [];
  for (const ing of ingredients) {
    const group = (ing.group || '').trim();
    const last = sections[sections.length - 1];
    if (last && last.group === group) {
      last.items.push(ing);
    } else {
      sections.push({ group, items: [ing] });
    }
  }
  return sections;
}

const EXCLUDED_SECTION_HEADER_RE =
  /^(zutaten|ingredients|du brauchst|einkaufsliste|zubereitung|anleitung|schritte|so geht|instructions|directions|method|preparation|hinweis|tipp|nährwerte|gesamtzeit|vorbereitung|backzeit|kochzeit|zeit|dauer|schwierigkeit|portionen)\b/i;

/**
 * Detects German/English ingredient subheadings such as "Für den Teig:", "Für die Füllung",
 * "Streusel:", "Zum Garnieren:" or markdown subheadings ("### Teig").
 */
export function detectIngredientSectionHeader(rawLine: string): string | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  // Markdown heading (## / ### / ####)
  const mdMatch = trimmed.match(/^#{2,4}\s+(.+?)\s*:?\s*$/);
  if (mdMatch) {
    const label = mdMatch[1].replace(/[:*]+$/g, '').trim();
    if (label.length >= 2 && label.length <= 45 && !EXCLUDED_SECTION_HEADER_RE.test(label)) {
      return label;
    }
    return null;
  }

  // Strip leading bullets (not numbers)
  const cleaned = trimmed.replace(/^[\s•·▪◦\-–—*]+/u, '').trim();
  if (!cleaned || /^\d/.test(cleaned)) return null;

  // Explicit "Für den/die/das/s ...", "Zum/Zur ..." headings (with or without trailing colon)
  if (/^(?:für\s+(?:den|die|das|einen|eine)|für['’]?s|zum|zur)\s+[A-ZÄÖÜa-zäöüß]/i.test(cleaned)) {
    // Reject servings lines like "Für 4 Personen" (already caught by /^\d/, extra safety for words)
    if (/\b(?:personen|portionen|servings)\b/i.test(cleaned)) return null;
    const label = cleaned.replace(/:\s*$/, '').trim();
    if (label.length >= 5 && label.length <= 50) {
      return label;
    }
  }

  // Short colon-ended label (e.g. "Teig:", "Füllung:", "Streusel:", "Soße:", "Topping:", "Außerdem:")
  if (/:\s*$/.test(cleaned)) {
    const label = cleaned.replace(/:\s*$/, '').trim();
    if (
      label.length >= 2 &&
      label.length <= 40 &&
      !EXCLUDED_SECTION_HEADER_RE.test(label) &&
      !/\b\d+\s*(?:g|kg|ml|l|el|tl|min|°c|grad)\b/i.test(label)
    ) {
      return label;
    }
  }

  return null;
}

/**
 * Parses unstructured German/English text (from OCR screenshots/photos or copy-paste)
 * into a unified RecipeDraft.
 */
export function parseRawRecipeText(
  rawText: string,
  sourceType: RecipeSourceType = 'text',
  options?: { sourceUrl?: string; sourceLabel?: string; imageUrl?: string; originalScanUrl?: string }
): RecipeDraft {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let title = 'Neues Rezept';
  let servings = 4;
  let prepMinutes = 15;
  let cookMinutes = 20;

  const ingredientHeaderRe = /^(zutaten|ingredients|du brauchst|einkaufsliste)\b/i;
  const stepHeaderRe = /^(zubereitung|anleitung|schritte|so geht|instructions|directions|method|preparation)\b/i;

  const rawIngredients: Array<{ line: string; group?: string }> = [];
  const rawSteps: string[] = [];

  let section: 'header' | 'ingredients' | 'steps' = 'header';
  let currentGroup = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check metadata in header/early lines
    const servingsMatch = line.match(/(?:für\s+)?(\d+)\s*(?:personen|portionen|port\.?|servings|stücke|stück)/i);
    if (servingsMatch && section === 'header') {
      const parsedServings = Number(servingsMatch[1]);
      if (parsedServings >= 1 && parsedServings <= 40) servings = parsedServings;
    }

    const timeMatch = line.match(/(?:gesamtzeit|zubereitung|zeit|dauer|backzeit|kochzeit)[:\s]*(\d+)\s*(?:min|minuten|m\b)/i);
    if (timeMatch) {
      const mins = Number(timeMatch[1]);
      if (/backzeit|kochzeit/i.test(line)) {
        cookMinutes = mins;
      } else {
        prepMinutes = Math.min(mins, 30);
        cookMinutes = Math.max(0, mins - prepMinutes);
      }
      if (line.length < 36) continue;
    }

    if (ingredientHeaderRe.test(line) && line.length < 55) {
      section = 'ingredients';
      continue;
    }
    if (stepHeaderRe.test(line) && line.length < 55) {
      section = 'steps';
      continue;
    }

    if (section === 'header') {
      // First clean non-metadata line becomes title
      if (title === 'Neues Rezept' && line.length >= 3 && line.length <= 100 && !/^https?:\/\//i.test(line)) {
        title = line.replace(/^#+\s*/, '');
        continue;
      }
      const detectedGroup = detectIngredientSectionHeader(line);
      if (detectedGroup) {
        section = 'ingredients';
        currentGroup = detectedGroup;
        continue;
      }
      // Heuristic transition to ingredients if line looks like an ingredient
      if (looksLikeIngredient(line)) {
        section = 'ingredients';
        rawIngredients.push({ line, ...(currentGroup ? { group: currentGroup } : {}) });
        continue;
      }
      // Heuristic transition to steps if long sentence or numbered step
      if (/^\d+[.)]\s+\S/.test(line) || line.length > 75) {
        section = 'steps';
        rawSteps.push(line.replace(/^\d+[.)]\s*/, ''));
        continue;
      }
    } else if (section === 'ingredients') {
      const detectedGroup = detectIngredientSectionHeader(line);
      if (detectedGroup) {
        currentGroup = detectedGroup;
        continue;
      }
      // Detect implicit jump to steps if a numbered sentence or long cooking instruction appears
      if (
        (/^\d+[.)]\s+[A-ZÄÖÜ]/.test(line) && line.length > 35) ||
        (line.length > 80 && !looksLikeIngredient(line))
      ) {
        section = 'steps';
        rawSteps.push(line.replace(/^\d+[.)]\s*/, ''));
      } else {
        rawIngredients.push({ line, ...(currentGroup ? { group: currentGroup } : {}) });
      }
    } else {
      rawSteps.push(line.replace(/^\d+[.)]\s*/, ''));
    }
  }

  // Fallback if OCR didn't have headers and everything landed in steps or header
  if (rawIngredients.length === 0 && rawSteps.length === 0 && lines.length > 1) {
    let fallbackGroup = '';
    for (const line of lines.slice(1)) {
      const detectedGroup = detectIngredientSectionHeader(line);
      if (detectedGroup) {
        fallbackGroup = detectedGroup;
        continue;
      }
      if (looksLikeIngredient(line)) {
        rawIngredients.push({ line, ...(fallbackGroup ? { group: fallbackGroup } : {}) });
      } else {
        rawSteps.push(line.replace(/^\d+[.)]\s*/, ''));
      }
    }
  }

  const ingredients = rawIngredients
    .filter((item) => item.line.length > 1)
    .map((item) => ({
      ...parseIngredientLine(item.line),
      ...(item.group ? { group: item.group } : {}),
    }));

  const steps = rawSteps.filter((s) => s.length > 2);

  const { mode, cluster, tags } = inferClusterAndMode(
    title,
    ingredients.map((i) => i.name),
    steps.join(' ')
  );

  if (prepMinutes + cookMinutes > 0 && prepMinutes + cookMinutes <= 30 && !tags.includes('Unter 30 Min.')) {
    tags.push('Unter 30 Min.');
  }

  return {
    title,
    subtitle: '',
    mode,
    cluster,
    tags,
    servings,
    prepMinutes,
    cookMinutes,
    difficulty: 'einfach',
    imageUrl: options?.imageUrl,
    originalScanUrl: options?.originalScanUrl,
    sourceType,
    sourceUrl: options?.sourceUrl,
    sourceLabel:
      options?.sourceLabel ||
      (sourceType === 'foto'
        ? 'Foto-Scan'
        : sourceType === 'screenshot'
          ? 'Screenshot-Import'
          : sourceType === 'link'
            ? 'Web-Link'
            : 'Text-Import'),
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ id: createId('ing'), amount: '', unit: '', name: '' }],
    steps: steps.length > 0 ? steps : [''],
    isFavorite: false,
  };
}

function looksLikeIngredient(line: string): boolean {
  const normalized = normalizeUnicodeFractions(line);
  if (normalized.length > 90) return false;
  if (/^[•·▪◦\-–—*]\s+/.test(normalized) && normalized.length < 65) return true;
  if (/^(?:ca\.?\s*)?\d+(?:[.,/]\d+)?\s*(kg|g|ml|l|el|tl|stück|stk|zehen?|bund|prise|pck|becher|tasse|dose|scheiben?|stangen?|kugeln?)/i.test(normalized)) {
    return true;
  }
  if (/^(?:ca\.?\s*)?\d+(?:[.,/]\d+)?\s+[A-ZÄÖÜa-zäöüß]{2,}/.test(normalized) && !/^\d+[.)]\s+/.test(normalized) && normalized.length < 55) {
    return true;
  }
  if (/^(etwas|prise|nach geschmack)\s+/i.test(normalized)) return true;
  return false;
}

/**
 * Extracts a structured RecipeDraft from a Schema.org JSON-LD Recipe object.
 */
export function parseJsonLdRecipe(
  data: Record<string, unknown>,
  sourceUrl?: string
): RecipeDraft {
  const title = decodeHtmlEntities(String(data.name || 'Importiertes Rezept')).trim();
  const subtitle = data.description
    ? decodeHtmlEntities(String(data.description)).replace(/<[^>]+>/g, '').trim().slice(0, 140)
    : '';

  // Image handling (string, array, or ImageObject)
  let imageUrl: string | undefined;
  const img = data.image;
  if (typeof img === 'string') {
    imageUrl = img;
  } else if (Array.isArray(img) && img.length > 0) {
    const first = img[0];
    imageUrl = typeof first === 'string' ? first : (first as Record<string, unknown>)?.url as string | undefined;
  } else if (img && typeof img === 'object') {
    imageUrl = (img as Record<string, unknown>).url as string | undefined;
  }

  // Servings
  let servings = 4;
  const yieldVal = Array.isArray(data.recipeYield) ? data.recipeYield[0] : data.recipeYield;
  if (yieldVal) {
    const m = String(yieldVal).match(/(\d+)/);
    if (m) servings = Math.max(1, Math.min(40, Number(m[1])));
  }

  const prepMinutes = parseIsoDuration(data.prepTime as string | undefined);
  const cookMinutes =
    parseIsoDuration(data.cookTime as string | undefined) ||
    Math.max(0, parseIsoDuration(data.totalTime as string | undefined) - prepMinutes);

  // Ingredients (including embedded section headers like "Für die Füllung:")
  const rawIngs = Array.isArray(data.recipeIngredient)
    ? data.recipeIngredient
    : Array.isArray(data.ingredients)
      ? data.ingredients
      : [];
  const ingredients: Ingredient[] = [];
  let currentGroup = '';
  for (const item of rawIngs) {
    const decoded = decodeHtmlEntities(String(item)).trim();
    if (!decoded) continue;
    const detectedGroup = detectIngredientSectionHeader(decoded);
    if (detectedGroup) {
      currentGroup = detectedGroup;
      continue;
    }
    const parsedIng = parseIngredientLine(decoded);
    if (parsedIng.name.trim().length > 0) {
      ingredients.push({
        ...parsedIng,
        ...(currentGroup ? { group: currentGroup } : {}),
      });
    }
  }

  // Instructions
  const steps = extractInstructions(data.recipeInstructions);

  const hintCategory = [data.recipeCategory, data.recipeCuisine, data.keywords]
    .flat()
    .filter(Boolean)
    .join(' ');

  const { mode, cluster, tags } = inferClusterAndMode(
    title,
    ingredients.map((i) => i.name),
    steps.join(' '),
    hintCategory
  );

  const total = prepMinutes + cookMinutes;
  if (total > 0 && total <= 30 && !tags.includes('Unter 30 Min.')) {
    tags.push('Unter 30 Min.');
  }

  let sourceLabel = 'Web-Link';
  if (sourceUrl) {
    try {
      sourceLabel = new URL(sourceUrl).hostname.replace(/^www\./, '');
    } catch {
      sourceLabel = 'Web-Link';
    }
  }

  return {
    title,
    subtitle,
    mode,
    cluster,
    tags,
    servings,
    prepMinutes: prepMinutes || 15,
    cookMinutes: cookMinutes || 20,
    difficulty: 'einfach',
    imageUrl,
    sourceType: 'link',
    sourceUrl,
    sourceLabel,
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ id: createId('ing'), amount: '', unit: '', name: '' }],
    steps: steps.length > 0 ? steps : [''],
    isFavorite: false,
  };
}

function extractInstructions(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return decodeHtmlEntities(raw)
      .replace(/<[^>]+>/g, '\n')
      .split(/\n+/)
      .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
      .filter((s) => s.length > 2);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const clean = decodeHtmlEntities(item).replace(/<[^>]+>/g, '').trim();
        if (clean.length > 2) out.push(clean);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        if (Array.isArray(obj.itemListElement)) {
          out.push(...extractInstructions(obj.itemListElement));
        } else if (obj.text) {
          const clean = decodeHtmlEntities(String(obj.text)).replace(/<[^>]+>/g, '').trim();
          if (clean.length > 2) out.push(clean);
        } else if (obj.name) {
          const clean = decodeHtmlEntities(String(obj.name)).replace(/<[^>]+>/g, '').trim();
          if (clean.length > 2) out.push(clean);
        }
      }
    }
    return out;
  }
  return [];
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä')
    .replace(/&Ouml;/g, 'Ö')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&szlig;/g, 'ß')
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)));
}

/**
 * Compresses an uploaded photo or screenshot in the browser canvas
 * so IndexedDB stays fast and compact on mobile devices.
 */
export async function compressImageFile(file: File, maxDim = 1200, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Bild konnte nicht dekodiert werden.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
