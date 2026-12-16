import { isValidCropYieldDate } from './crop-yield-date';

export type MarketQuote = {
  market: string;
  district: string;
  variety: string;
  date: string;
  price: number;
  minPrice: number | null;
  maxPrice: number | null;
};

type MarketRecord = MarketQuote & { commodity: string };

const resource = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';
const marketCache = new Map<string, { expiresAt: number; records: Promise<MarketRecord[]> }>();
const rateLimitCooldowns = new Map<string, { expiresAt: number }>();
let sharedRateLimitCooldownExpiresAt = 0;
const successfulCacheTtlMs = 60 * 60 * 1000;
const defaultRateLimitCooldownMs = 60 * 1000;
const maxRateLimitCooldownMs = 15 * 60 * 1000;

const aliases = new Map([
  ['tomota', 'tomato'],
  ['corn', 'maize'],
  ['eggplant', 'brinjal'],
  ['okra', 'bhindi(ladies finger)'],
  ['chickpea', 'bengal gram(gram)(whole)'],
  ['paddy', 'paddy(common)'],
  ['paddy(dhan)(common)', 'paddy(common)'],
  ['soybean', 'soyabean'],
]);

export function commodityKey(name: string) {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*([()])\s*/g, '$1');
  return aliases.get(normalized) ?? normalized;
}

function numericValue(value: unknown) {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()))) {
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) return number;
  }
  return null;
}

function arrivalDate(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const date = `${match[3]}-${match[2]}-${match[1]}`;
  return isValidCropYieldDate(date) ? date : null;
}

async function loadMarketPrices(state: string, district: string | null, key: string, cacheKey: string): Promise<MarketRecord[]> {
  const records: MarketRecord[] = [];
  const limit = 500;
  const deadline = AbortSignal.timeout(60000);

  let offset = 0;
  for (let page = 0; page < 100; page++) {
    const url = new URL(resource);
    url.search = new URLSearchParams({
      'api-key': key,
      format: 'json',
      limit: String(limit),
      offset: String(offset),
      'filters[state]': state,
      ...(district ? { 'filters[district]': district } : {}),
    }).toString();
    const response = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) {
      if (response.status === 429) {
        const now = Date.now();
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'), now);
        const expiresAt = now + (retryAfter ?? defaultRateLimitCooldownMs);
        rateLimitCooldowns.set(cacheKey, {
          expiresAt,
        });
        sharedRateLimitCooldownExpiresAt = Math.max(sharedRateLimitCooldownExpiresAt, expiresAt);
      }
      if (response.status === 403 || response.status === 429) await logFeedRejection(response);
      throw new Error(`Mandi feed HTTP ${response.status}`);
    }
    const data = await response.json();
    const total = numericValue(data?.total);
    const pageOffset = numericValue(data?.offset);
    const count = numericValue(data?.count);
    if (data?.status !== 'ok' || !Array.isArray(data.records) ||
        total === null || !Number.isSafeInteger(total) ||
        pageOffset !== offset || count !== data.records.length) {
      throw new Error('Mandi feed returned an invalid response');
    }

    for (const row of data.records) {
      const date = arrivalDate(row?.arrival_date);
      const price = numericValue(row?.modal_price);
      if (!date || price === null || price <= 0 ||
          typeof row.commodity !== 'string' || !row.commodity.trim() ||
          typeof row.market !== 'string' || !row.market.trim() ||
          typeof row.state !== 'string' || row.state.trim().toLowerCase() !== state.toLowerCase() ||
          typeof row.district !== 'string' || !row.district.trim() ||
          (district && row.district.trim().toLowerCase() !== district.toLowerCase())) continue;

      const minPrice = numericValue(row.min_price);
      const maxPrice = numericValue(row.max_price);
      records.push({
        commodity: commodityKey(row.commodity),
        market: row.market.trim(),
        district: row.district.trim(),
        variety: typeof row.variety === 'string' ? row.variety.trim() : '',
        date,
        price,
        minPrice: minPrice && minPrice <= price ? minPrice : null,
        maxPrice: maxPrice !== null && maxPrice >= price ? maxPrice : null,
      });
    }

    offset += data.records.length;
    if (offset >= total) return records;
    if (!data.records.length) throw new Error('Mandi feed ended before all records were returned');
  }
  throw new Error('Mandi feed exceeded the page limit');
}



async function logFeedRejection(response: Response) {
  const contentType = response.headers.get('content-type') ?? '';
  const retryAfter = parseRetryAfter(
    response.headers.get('retry-after'),
    Date.now(),
  );

  const rateLimitHeaders = Array.from(response.headers.keys()).filter(name =>
    name === 'retry-after' ||
    /(^|-)rate-?limit(?:-|$)/.test(name) ||
    /(^|-)ratelimit(?:-|$)/.test(name),
  );

  const reader = response.body?.getReader();
  const sample = (await reader?.read().catch(() => undefined))?.value;
  void reader?.cancel().catch(() => {});

  const body = new TextDecoder()
    .decode(sample?.subarray(0, 4096))
    .toLowerCase();

  const titleMatch = body.match(/<title[^>]*>([^<]{1,160})<\/title>/i);

  console.warn('Mandi feed rejected request', {
    status: response.status,
    contentType: contentType.includes('json')
      ? 'json'
      : contentType.includes('html')
        ? 'html'
        : 'other',
    server: response.headers.get('server')?.slice(0, 100) ?? null,
    via: response.headers.get('via')?.slice(0, 160) ?? null,
    requestId:
      response.headers.get('x-request-id')?.slice(0, 120) ??
      response.headers.get('request-id')?.slice(0, 120) ??
      null,
    htmlTitle: titleMatch?.[1]?.replace(/\s+/g, ' ').slice(0, 160) ?? null,
    bodyFingerprint: await crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(body))
      .then(hash =>
        Array.from(new Uint8Array(hash))
          .map(byte => byte.toString(16).padStart(2, '0'))
          .join('')
          .slice(0, 24),
      ),
    retryAfterPresent: response.headers.has('retry-after'),
    ...(retryAfter === null ? {} : { retryAfterSeconds: retryAfter / 1000 }),
    rateLimitHeaders,
    cloudflare: response.headers.has('cf-ray'),
    akamai:
      response.headers.has('akamai-grn') ||
      body.includes('errors.edgesuite.net'),
    authenticationError:
      /invalid api.key|api.key.{0,40}(invalid|expired|missing)/.test(body),
    ipRestriction:
      /ip address.{0,60}(blocked|denied|not allowed|not authorized)/.test(body),
    quotaOrRateLimit:
      /rate.?limit|too many requests|quota|throttl/.test(body),
  });
}


function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value || value.length > 128) return null;

  let delayMs: number;
  if (/^\d+$/.test(value.trim())) {
    delayMs = Number(value.trim()) * 1000;
  } else {
    const retryAt = Date.parse(value);
    if (!Number.isFinite(retryAt) || retryAt <= now) return null;
    delayMs = retryAt - now;
  }

  if (!Number.isFinite(delayMs) || delayMs < 0) return null;
  return Math.min(maxRateLimitCooldownMs, Math.max(1000, delayMs));
}

function cleanExpiredEntries(now: number) {
  for (const [key, value] of marketCache) {
    if (value.expiresAt <= now) marketCache.delete(key);
  }
  for (const [key, value] of rateLimitCooldowns) {
    if (value.expiresAt <= now) rateLimitCooldowns.delete(key);
  }
  if (sharedRateLimitCooldownExpiresAt <= now) sharedRateLimitCooldownExpiresAt = 0;
}

export function getMarketPrices(state: string, district: string | null, key: string) {
  const cacheKey = JSON.stringify([state, district]);
  const now = Date.now();
  cleanExpiredEntries(now);
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.records;

  marketCache.delete(cacheKey);
  if (sharedRateLimitCooldownExpiresAt > now) return Promise.reject(new Error('Mandi feed HTTP 429'));

  const cooldown = rateLimitCooldowns.get(cacheKey);
  if (cooldown && cooldown.expiresAt > now) return Promise.reject(new Error('Mandi feed HTTP 429'));
  rateLimitCooldowns.delete(cacheKey);

  if (marketCache.size >= 256) {
    const oldest = marketCache.keys().next().value;
    if (oldest !== undefined) marketCache.delete(oldest);
  }
  if (rateLimitCooldowns.size >= 256) {
    const oldest = rateLimitCooldowns.keys().next().value;
    if (oldest !== undefined) rateLimitCooldowns.delete(oldest);
  }
  const records = loadMarketPrices(state, district, key, cacheKey).catch(error => {
    if (marketCache.get(cacheKey)?.records === records) marketCache.delete(cacheKey);
    throw error;
  });
  marketCache.set(cacheKey, { records, expiresAt: now + successfulCacheTtlMs });
  return records;
}
