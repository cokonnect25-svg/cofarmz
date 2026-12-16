const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const appRoot = path.join(__dirname, '..');
const key = 'server-only-test-key';

class FpoError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function load(file, imports = {}) {
  const source = fs.readFileSync(path.join(appRoot, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected import ${name}`);
    return imports[name];
  });
  return exports;
}

const banana = {
  state: 'Tamil Nadu', district: 'Thiruchirappalli', market: 'Thuraiyur RM',
  commodity: 'Banana', variety: 'Besrai', grade: 'Local', arrival_date: '12/12/2026',
  min_price: 4000, max_price: 5000, modal_price: 4500,
};
const paddy = {
  state: 'Telangana', district: 'Asifabad', market: 'Kagaznagar APMC',
  commodity: 'Paddy(Common)', variety: 'Paddy', grade: 'Grade Range-1', arrival_date: '12/12/2026',
  min_price: 3000, max_price: 3500, modal_price: 3264.71,
};

function page(offset, records, total = offset + records.length) {
  return Response.json({ status: 'ok', total, count: records.length, offset: String(offset), limit: '500', records });
}

function configureTestKey(t) {
  const originalKey = process.env.DATA_GOV_IN_API_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.DATA_GOV_IN_API_KEY;
    else process.env.DATA_GOV_IN_API_KEY = originalKey;
  });
  process.env.DATA_GOV_IN_API_KEY = key;
}

function setup() {
  const feed = load('lib/market-prices.ts', { './crop-yield-date': load('lib/crop-yield-date.ts') });
  const profile = {
    actor: { id: 'farmer-1', role: 'farmer' },
    location: { state: banana.state, district: banana.district },
    crops: [{ id: 17, crop_name: 'Banana' }],
  };
  const GET = load('app/api/farmer-crops/market-prices/route.ts', {
    'next/server': { NextResponse: Response },
    '@/app/api/utils/sql': async (parts, actorId) => {
      const query = parts.join('?');
      assert.equal(actorId, 'farmer-1');
      if (query.includes('fpo_districts')) return profile.location ? [profile.location] : [];
      assert.match(query, /WHERE user_id/);
      assert.match(query, /COALESCE\(is_crop_waste, false\) = false/);
      assert.match(query, /COALESCE\(crop_type, 'grow'\) = 'grow'/);
      return profile.crops;
    },
    '@/lib/fpo-access': {
      FpoError,
      requireActor: async () => {
        if (!profile.actor) throw new FpoError('Sign in required', 401);
        return profile.actor;
      },
    },
    '@/lib/market-prices': feed,
  }).GET;
  return { GET, profile, getMarketPrices: feed.getMarketPrices };
}

test('paginates the feed, validates dates and scope, and shares a successful cache entry', async t => {
  const { getMarketPrices } = setup();
  const offsets = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url.searchParams.get('api-key'), key);
    assert.equal(url.searchParams.get('filters[state]'), 'Tamil Nadu');
    assert.equal(url.searchParams.get('filters[district]'), banana.district);
    assert.equal(options.redirect, 'error');
    const offset = Number(url.searchParams.get('offset'));
    offsets.push(offset);
    return offset === 0
      ? page(0, [banana, paddy, null, { ...banana, arrival_date: '31/02/2026' }], 6)
      : page(4, [
        { ...banana, district: 'Salem' },
        { ...banana, arrival_date: '23/11/2026', min_price: '', max_price: '5000', modal_price: '4400' },
      ]);
  });
  const args = [banana.state, banana.district, key];
  const [first, concurrent] = await Promise.all([getMarketPrices(...args), getMarketPrices(...args)]);
  assert.strictEqual(concurrent, first);
  assert.strictEqual(await getMarketPrices(...args), first);
  assert.deepEqual(offsets, [0, 4]);
  assert.deepEqual(first.map(({ date, minPrice, maxPrice, price }) => [date, minPrice, maxPrice, price]), [
    ['2026-12-12', 4000, 5000, 4500],
    ['2026-11-23', null, 5000, 4400],
  ]);
});

test('uses the latest district quote and same-state fallback for an unmatched crop', async t => {
  const { GET, profile } = setup();
  configureTestKey(t);
  profile.location = { state: 'Telangana', district: 'Hyderabad' };
  profile.crops = [{ id: 17, crop_name: 'Tomota' }, { id: 18, crop_name: 'Paddy' }];
  const tomato = { ...paddy, district: 'Hyderabad', commodity: 'Tomato', variety: 'Local', modal_price: 3200 };
  const fetch = t.mock.method(global, 'fetch', async url => url.searchParams.has('filters[district]')
    ? page(0, [{ ...tomato, arrival_date: '23/11/2026', modal_price: 3500 }, tomato])
    : page(0, [{ ...tomato, district: 'Asifabad', arrival_date: '13/12/2026' }, paddy, banana]));

  const response = await GET(new Request('http://localhost/api/farmer-crops/market-prices'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const result = await response.text();
  assert.ok(!result.includes(key) && !result.includes(profile.actor.id));
  const { prices } = JSON.parse(result);
  assert.equal(prices[17].district, 'Hyderabad');
  assert.equal(prices[17].price, 3200);
  assert.equal(prices[18].district, 'Asifabad');
  assert.equal(prices[18].price, 3264.71);
  assert.equal(fetch.mock.callCount(), 2);

  profile.location = null;
  assert.deepEqual(await (await GET(new Request('http://localhost'))).json(), { prices: {}, needsLocation: true });
  profile.actor.role = 'buyer';
  assert.equal((await GET(new Request('http://localhost'))).status, 403);
  profile.actor = null;
  assert.equal((await GET(new Request('http://localhost'))).status, 401);
  assert.equal(fetch.mock.callCount(), 2);
});

test('rejects failed and incomplete responses, clears failures from cache, and keeps credentials out of logs', async t => {
  const { getMarketPrices } = setup();
  const warn = t.mock.method(console, 'warn', () => {});
  let attempt = 0;
  t.mock.method(global, 'fetch', async () => {
    attempt++;
    if (attempt === 1) return new Response(`Access denied ${key}`, { status: 403 });
    if (attempt === 2) return Response.json({ status: 'error', records: [] });
    if (attempt === 3) return page(0, [], 1);
    return page(0, [banana]);
  });
  const args = [banana.state, null, key];
  await assert.rejects(getMarketPrices(...args), /Mandi feed HTTP 403/);
  await assert.rejects(getMarketPrices(...args), /invalid response/);
  await assert.rejects(getMarketPrices(...args), /before all records/);
  assert.equal((await getMarketPrices(...args)).length, 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.ok(!JSON.stringify(warn.mock.calls[0].arguments).includes(key));
});

test('429 responses log safe diagnostics, share the pending request, and respect Retry-After cooldown', async t => {
  const { getMarketPrices } = setup();
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const warn = t.mock.method(console, 'warn', () => {});
  let attempts = 0;
  const fetch = t.mock.method(global, 'fetch', async () => {
    attempts++;
    if (attempts === 1) {
      return new Response(`quota exceeded ${key}`, {
        status: 429,
        headers: {
          'content-type': 'text/plain',
          'retry-after': '5',
          'x-ratelimit-remaining': '0',
          'cf-ray': 'safe-id',
        },
      });
    }
    return page(0, [banana]);
  });
  const args = [banana.state, banana.district, key];

  const first = getMarketPrices(...args);
  const concurrent = getMarketPrices(...args);
  assert.strictEqual(first, concurrent);
  await assert.rejects(first, /Mandi feed HTTP 429/);
  await assert.rejects(getMarketPrices(...args), /Mandi feed HTTP 429/);
  assert.equal(fetch.mock.callCount(), 1);

  const diagnostic = JSON.stringify(warn.mock.calls[0].arguments);
  assert.ok(!diagnostic.includes(key));
  assert.match(diagnostic, /"status":429/);
  assert.match(diagnostic, /"retryAfterPresent":true/);
  assert.match(diagnostic, /"retryAfterSeconds":5/);
  assert.match(diagnostic, /"x-ratelimit-remaining"/);
  assert.match(diagnostic, /"cloudflare":true/);
  assert.match(diagnostic, /"quotaOrRateLimit":true/);

  now += 5001;
  const recovered = await getMarketPrices(...args);
  assert.equal(recovered.length, 1);
  assert.deepEqual(
    [recovered[0].commodity, recovered[0].date, recovered[0].price],
    ['banana', '2026-12-12', 4500],
  );
  assert.equal(fetch.mock.callCount(), 2);
});

test('invalid Retry-After uses the default cooldown and failed responses are not cached as empty prices', async t => {
  const { getMarketPrices } = setup();
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'warn', () => {});
  let attempts = 0;
  const fetch = t.mock.method(global, 'fetch', async () => {
    attempts++;
    return attempts === 1
      ? new Response('rate limit', { status: 429, headers: { 'retry-after': 'later' } })
      : page(0, [banana]);
  });
  const args = [banana.state, null, key];

  await assert.rejects(getMarketPrices(...args), /Mandi feed HTTP 429/);
  await assert.rejects(getMarketPrices(...args), /Mandi feed HTTP 429/);
  assert.equal(fetch.mock.callCount(), 1);
  now += 59_999;
  await assert.rejects(getMarketPrices(...args), /Mandi feed HTTP 429/);
  assert.equal(fetch.mock.callCount(), 1);

  now += 2;
  const recovered = await getMarketPrices(...args);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].commodity, 'banana');
  assert.equal(fetch.mock.callCount(), 2);
});

test('district 429 blocks state fallback during shared cooldown and normal requests resume after expiry', async t => {
  configureTestKey(t);
  const { GET } = setup();
  const error = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  let attempts = 0;
  const fetch = t.mock.method(global, 'fetch', async () => {
    attempts++;
    return attempts === 1
      ? new Response('too many requests', { status: 429, headers: { 'retry-after': '5' } })
      : page(0, [banana]);
  });

  const response = await GET(new Request('http://localhost/api/farmer-crops/market-prices'));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { prices: {}, fallbackUnavailable: true });
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(!JSON.stringify(error.mock.calls).includes(key));

  now += 5001;
  const recovered = await GET(new Request('http://localhost/api/farmer-crops/market-prices'));
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).prices[17].price, 4500);
  assert.equal(fetch.mock.callCount(), 2);
});

test('keeps genuine district prices on state-feed failure and returns 503 when neither feed works', async t => {
  configureTestKey(t);
  const { GET, profile } = setup();
  t.mock.method(console, 'error', () => {});
  profile.crops.push({ id: 18, crop_name: 'Tomato' });
  t.mock.method(global, 'fetch', async url => url.searchParams.get('filters[district]') === banana.district
    ? page(0, [banana])
    : new Response(null, { status: 502 }));

  const partial = await GET(new Request('http://localhost'));
  assert.equal(partial.status, 200);
  const result = await partial.json();
  assert.equal(result.fallbackUnavailable, true);
  assert.equal(result.prices[17].price, 4500);
  assert.equal(result.prices[18], undefined);

  profile.location.district = 'Salem';
  const unavailable = await GET(new Request('http://localhost'));
  assert.equal(unavailable.status, 503);
  assert.deepEqual((await unavailable.json()).prices, {});
});
