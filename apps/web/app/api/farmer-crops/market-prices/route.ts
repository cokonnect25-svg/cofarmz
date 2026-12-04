import { NextResponse } from 'next/server';
import sql from '@/app/api/utils/sql';
import { FpoError, requireActor } from '@/lib/fpo-access';
import { commodityKey, getDistrictMarketPrices, type MarketQuote } from '@/lib/market-prices';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request);
    if (actor.role !== 'farmer') return reply({ error: 'Farmer access required' }, 403);

    const [location] = await sql`
      SELECT d.state, d.district FROM "user" u
      JOIN fpo_districts d ON d.id = u.district_id
      WHERE u.id = ${actor.id}
    `;
    if (!location?.state || !location?.district) return reply({ prices: {}, needsLocation: true });

    const crops = await sql`
      SELECT id, crop_name FROM crops WHERE user_id = ${actor.id}
      AND COALESCE(is_crop_waste, false) = false
      AND COALESCE(crop_type, 'grow') = 'grow'
    `;
    if (!crops.length) return reply({ prices: {} });

    const key = process.env.DATA_GOV_IN_API_KEY?.trim();
    if (!key) return reply({ error: 'Market prices are unavailable' }, 503);
    const records = await getDistrictMarketPrices(location.state.trim(), location.district.trim(), key);
    const prices: Record<string, MarketQuote> = {};

    // Pick the latest report. Use market and variety as stable tie breakers.
    const latestFirst = [...records].sort((a, b) => b.date.localeCompare(a.date) || a.market.localeCompare(b.market) ||
      a.variety.localeCompare(b.variety) || a.price - b.price);
    const byCommodity = new Map<string, MarketQuote>();
    for (const { commodity, ...quote } of latestFirst) {
      if (!byCommodity.has(commodity)) byCommodity.set(commodity, quote);
    }
    for (const crop of crops) {
      const quote = byCommodity.get(commodityKey(crop.crop_name));
      if (quote) prices[crop.id] = quote;
    }
    return reply({ prices });
  } catch (error) {
    if (error instanceof FpoError) return reply({ error: error.message }, error.status);
    // Upstream errors may include a URL containing the server's API key.
    console.error('Failed to load farmer market prices');
    return reply({ error: 'Market prices are unavailable' }, 503);
  }
}
