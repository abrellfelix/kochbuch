/**
 * Pure TypeScript HTML recipe extractor (Schema.org JSON-LD + OpenGraph + readable text)
 * used natively inside the Android APK via CapacitorHttp (no CORS, no external server required!).
 */

export interface ExtractedHtmlPayload {
  kind: 'jsonld' | 'text';
  data?: Record<string, unknown>;
  title?: string;
  imageUrl?: string;
  text?: string;
  sourceUrl: string;
}

function findRecipeInJsonLd(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  const typeVal = obj['@type'];
  const types = Array.isArray(typeVal) ? typeVal : typeVal ? [typeVal] : [];
  if (
    types.some((t) => {
      const s = String(t).toLowerCase();
      return s === 'recipe' || s.endsWith('/recipe');
    })
  ) {
    return obj;
  }
  if (Array.isArray(obj['@graph'])) {
    const found = findRecipeInJsonLd(obj['@graph']);
    if (found) return found;
  }
  if (obj.mainEntity) {
    const found = findRecipeInJsonLd(obj.mainEntity);
    if (found) return found;
  }
  return null;
}

export function extractRecipePayloadFromHtml(
  html: string,
  sourceUrl: string
): ExtractedHtmlPayload {
  const scriptRegex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    const rawJson = match[1].trim();
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      const recipeObj = findRecipeInJsonLd(parsed);
      if (recipeObj) {
        return { kind: 'jsonld', data: recipeObj, sourceUrl };
      }
    } catch {
      // Try next JSON-LD script block
    }
  }

  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
    '';
  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    undefined;

  const textBody = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<header[\s\S]*?<\/header>/gi, '\n')
    .replace(/<(?:p|div|li|h1|h2|h3|h4|br|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, 14000);

  return {
    kind: 'text',
    title: ogTitle.trim(),
    imageUrl: ogImage,
    text: ogTitle ? `${ogTitle.trim()}\n${textBody}` : textBody,
    sourceUrl,
  };
}
