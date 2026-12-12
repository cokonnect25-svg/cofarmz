import { NextResponse } from 'next/server';
import sql from '@/app/api/utils/sql';
import { FpoError, requireActor } from '@/lib/fpo-access';
import { commodityKey, getMarketPrices, type MarketQuote } from '@/lib/market-prices';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: Request) {
  let stage = 'authenticate farmer';
  try {
    const actor = await requireActor(request);
    if (actor.role !== 'farmer') return reply({ error: 'Farmer access required' }, 403);

    stage = 'read farmer district';
    const [location] = await sql`
      SELECT d.state, d.district FROM "user" u
      JOIN fpo_districts d ON d.id = u.district_id
      WHERE u.id = ${actor.id}
    `;
    if (!location?.state || !location?.district) return reply({ prices: {}, needsLocation: true });

    stage = 'read farmer crops';
    const crops = await sql`
      SELECT id, crop_name FROM crops WHERE user_id = ${actor.id}
      AND COALESCE(is_crop_waste, false) = false
      AND COALESCE(crop_type, 'grow') = 'grow'
    `;
    if (!crops.length) return reply({ prices: {} });

    const key = process.env.DATA_GOV_IN_API_KEY?.trim();
    if (!key) {
      console.error('DATA_GOV_IN_API_KEY is missing from the server configuration');
      return reply({ error: 'Market prices are unavailable' }, 503);
    }

    const state = location.state.trim();
    let districtPrices = new Map<string, MarketQuote>();
    try {
      districtPrices = latestByCommodity(await getMarketPrices(state, location.district.trim(), key));
    } catch (error) {
      logFailure('load district feed', error);
    }
    const cropKeys = crops.map(crop => ({ id: crop.id, commodity: commodityKey(crop.crop_name) }));
    const prices: Record<string, MarketQuote> = {};
    let statePrices = new Map<string, MarketQuote>();
    let fallbackUnavailable = false;
    if (cropKeys.some(({ commodity }) => !districtPrices.has(commodity))) {
      try {
        statePrices = latestByCommodity(await getMarketPrices(state, null, key));
      } catch (error) {
        logFailure('load state feed', error);
        fallbackUnavailable = true;
      }
    }
    for (const { id, commodity } of cropKeys) {
      const quote = districtPrices.get(commodity) ?? statePrices.get(commodity);
      if (quote) prices[id] = quote;
    }
    return reply({ prices, fallbackUnavailable }, fallbackUnavailable && !Object.keys(prices).length ? 503 : 200);
  } catch (error) {
    if (error instanceof FpoError) return reply({ error: error.message }, error.status);
    logFailure(stage, error);
    return reply({ error: 'Market prices are unavailable' }, 503);
  }
}

function latestByCommodity(records: Awaited<ReturnType<typeof getMarketPrices>>) {
  const latestFirst = [...records].sort((a, b) => b.date.localeCompare(a.date) ||
    a.market.localeCompare(b.market) || a.district.localeCompare(b.district) ||
    a.variety.localeCompare(b.variety) || a.price - b.price);
  const prices = new Map<string, MarketQuote>();
  for (const { commodity, ...quote } of latestFirst) {
    if (!prices.has(commodity)) prices.set(commodity, quote);
  }
  return prices;
}

function logFailure(stage: string, error: unknown) {
  // Fetch and database errors may contain credentials or query values.
  const reason = error instanceof Error && /^Mandi feed HTTP \d{3}$/.test(error.message)
    ? error.message
    : error instanceof Error ? error.name : 'UnknownError';
  console.error('Failed to load farmer market prices', { stage, reason });
}
