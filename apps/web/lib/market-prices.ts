export type MarketQuote = {
  market: string;
  district: string;
  variety: string;
  date: string;
  price: number;
};

type MarketRecord = MarketQuote & { commodity: string };

const resource = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';
const districtCache = new Map<string, { expiresAt: number; records: Promise<MarketRecord[]> }>();

const aliases = new Map([
  ['tomota', 'tomato'],
  ['corn', 'maize'],
  ['eggplant', 'brinjal'],
  ['okra', 'bhindi(ladies finger)'],
  ['chickpea', 'bengal gram(gram)(whole)'],
  ['paddy', 'paddy(dhan)(common)'],
  ['soybean', 'soyabean'],
]);

export function commodityKey(name: string) {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return (aliases.get(normalized) ?? normalized).replace(/\s*([()])\s*/g, '$1');
}

async function loadMarketPrices(state: string, district: string | null, key: string): Promise<MarketRecord[]> {
  const records: MarketRecord[] = [];
  const limit = 500;
  const signal = AbortSignal.timeout(12000);

  let offset = 0;
  for (let page = 0; page < 20; page++) {
    const url = new URL(resource);
    url.search = new URLSearchParams({
      'api-key': key,
      format: 'json',
      limit: String(limit),
      offset: String(offset),
      'filters[state]': state,
      ...(district ? { 'filters[district]': district } : {}),
    }).toString();
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) {
      if (response.status === 403) await logFeedRejection(response);
      throw new Error(`Mandi feed HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!Array.isArray(data.records)) throw new Error('Mandi feed returned an invalid response');

    for (const row of data.records) {
      const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(row.arrival_date);
      const price = Number(row.modal_price);
      if (!match || !Number.isFinite(price) || price <= 0 ||
          typeof row.commodity !== 'string' || typeof row.market !== 'string' ||
          String(row.state).trim().toLowerCase() !== state.toLowerCase() ||
          typeof row.district !== 'string' || !row.district.trim() ||
          (district && row.district.trim().toLowerCase() !== district.toLowerCase())) continue;

      records.push({
        commodity: commodityKey(row.commodity),
        market: row.market,
        district: row.district.trim(),
        variety: typeof row.variety === 'string' ? row.variety : '',
        date: `${match[3]}-${match[2]}-${match[1]}`,
        price,
      });
    }

    offset += data.records.length;
    const total = Number(data.total);
    if (data.records.length === 0 || (Number.isFinite(total) ? offset >= total : data.records.length < limit)) {
      return records;
    }
  }
  throw new Error('Mandi feed exceeded the district page limit');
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
  const cached = districtCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.records;

  districtCache.delete(cacheKey);
  if (districtCache.size >= 256) {
    const oldest = districtCache.keys().next().value;
    if (oldest !== undefined) districtCache.delete(oldest);
  }
  const records = loadMarketPrices(state, district, key).catch(error => {
    if (districtCache.get(cacheKey)?.records === records) districtCache.delete(cacheKey);
    throw error;
  });
  districtCache.set(cacheKey, { records, expiresAt: now + 60 * 60 * 1000 });
  return records;
}
