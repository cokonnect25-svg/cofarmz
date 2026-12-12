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

async function loadMarketPrices(state: string, district: string | null, key: string): Promise<MarketRecord[]> {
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
      if (response.status === 403) await logFeedRejection(response);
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
  const reader = response.body?.getReader();
  const sample = (await reader?.read().catch(() => undefined))?.value;
  void reader?.cancel().catch(() => {});
  const message = new TextDecoder().decode(sample?.subarray(0, 4096)).toLowerCase();
  console.warn('Mandi feed rejected request', {
    status: response.status,
    contentType: contentType.includes('json') ? 'json' : contentType.includes('html') ? 'html' : 'other',
    cloudflare: response.headers.has('cf-ray'),
    akamai: response.headers.has('akamai-grn') || message.includes('errors.edgesuite.net'),
    authenticationError: /invalid api.key|api.key.{0,40}(invalid|expired|missing)/.test(message),
    ipRestriction: /ip address.{0,60}(blocked|denied|not allowed|not authorized)/.test(message),
    rateLimit: /rate limit|too many requests|quota exceeded/.test(message),
  });
}

export function getMarketPrices(state: string, district: string | null, key: string) {
  const cacheKey = JSON.stringify([state, district]);
  const now = Date.now();
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.records;

  marketCache.delete(cacheKey);
  if (marketCache.size >= 256) {
    const oldest = marketCache.keys().next().value;
    if (oldest !== undefined) marketCache.delete(oldest);
  }
  const records = loadMarketPrices(state, district, key).catch(error => {
    if (marketCache.get(cacheKey)?.records === records) marketCache.delete(cacheKey);
    throw error;
  });
  marketCache.set(cacheKey, { records, expiresAt: now + 60 * 60 * 1000 });
  return records;
}
