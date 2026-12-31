import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Hardened zero-dependency recipe extractor from HTML pages (Schema.org JSON-LD + OpenGraph + text).
 * Protects against SSRF (DNS resolution checks, private IPv4/IPv6 ranges, manual redirect validation),
 * oversized payloads (DoS), and non-HTML content types.
 */

const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB max response size
const FETCH_TIMEOUT_MS = 10000;

export function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const cleaned = ip.trim().toLowerCase();

  // IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (cleaned.startsWith('::ffff:')) {
    const mappedV4 = cleaned.slice('::ffff:'.length);
    if (net.isIP(mappedV4) === 4) {
      return isPrivateOrReservedIp(mappedV4);
    }
  }

  const version = net.isIP(cleaned);
  if (version === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true;                         // 0.0.0.0/8
    if (a === 10) return true;                        // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true;                       // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true;          // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true;          // 192.168.0.0/16 (RFC1918)
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
    if (a >= 224) return true;                        // multicast & reserved
    return false;
  }

  if (version === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(cleaned)) return true;                            // link-local fe80::/10
    if (cleaned.startsWith('ff')) return true;                             // multicast
    return false;
  }

  return true;
}

export function isSafePublicUrlSyntax(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (net.isIP(host)) {
    return !isPrivateOrReservedIp(host);
  }
  return true;
}

async function assertUrlResolvesToPublicIp(rawUrl) {
  if (!isSafePublicUrlSyntax(rawUrl)) {
    throw new Error('Ungültige oder nicht-öffentliche URL blockiert.');
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private oder lokale IP-Adressen sind aus Sicherheitsgründen blockiert.');
    }
    return;
  }

  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Die Domain der Rezeptseite konnte nicht aufgelöst werden.');
  }

  if (!records || records.length === 0) {
    throw new Error('Keine gültige IP-Adresse für diese Domain gefunden.');
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Die Zieladresse verweist auf ein internes Netzwerk und wurde blockiert.');
    }
  }
}

function findRecipeInJsonLd(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const typeVal = node['@type'];
  const types = Array.isArray(typeVal) ? typeVal : typeVal ? [typeVal] : [];
  if (types.some((t) => String(t).toLowerCase() === 'recipe' || String(t).toLowerCase().endsWith('/recipe'))) {
    return node;
  }
  if (Array.isArray(node['@graph'])) {
    const found = findRecipeInJsonLd(node['@graph']);
    if (found) return found;
  }
  if (node.mainEntity) {
    const found = findRecipeInJsonLd(node.mainEntity);
    if (found) return found;
  }
  return null;
}

export function extractRecipePayloadFromHtml(html, sourceUrl) {
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    const rawJson = match[1].trim();
    try {
      const parsed = JSON.parse(rawJson);
      const recipeObj = findRecipeInJsonLd(parsed);
      if (recipeObj) {
        return { kind: 'jsonld', data: recipeObj, sourceUrl };
      }
    } catch {
      // Try next script tag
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

async function readTextWithLimit(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Die Webseite ist zu groß zum Auslesen (Limit: 2 MB).');
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export async function fetchAndExtractRecipeUrl(rawUrl) {
  let currentUrl = String(rawUrl || '').trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertUrlResolvesToPublicIp(currentUrl);

      const response = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('Ungültige Weiterleitung der Zielseite.');
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error('Zu viele Weiterleitungen beim Laden der Rezeptseite.');
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`Die Rezeptseite antwortete mit Status ${response.status}.`);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml') &&
        !contentType.includes('text/plain')
      ) {
        throw new Error('Der Link verweist nicht auf eine lesbare HTML-Rezeptseite.');
      }

      const html = await readTextWithLimit(response, MAX_HTML_BYTES);
      return extractRecipePayloadFromHtml(html, currentUrl);
    }

    throw new Error('Die Rezeptseite konnte nicht geladen werden.');
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Zeitüberschreitung beim Laden der Rezeptseite.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
