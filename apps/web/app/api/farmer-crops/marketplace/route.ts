import sql from '@/app/api/utils/sql';
import { fpoError, FpoError, requireActor } from '@/lib/fpo-access';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
const MARKET_UNITS = new Set(['kg', 'tons', 'quintals', 'bags']);

async function ensureMarketplaceSchema() {
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_harvested BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_marketplace_listed BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_marketplace_sold BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_quantity NUMERIC(12, 2)`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_unit VARCHAR(20)`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_comment TEXT`.catch(() => {});
}

export async function GET(request: Request) {
  try {
    await ensureMarketplaceSchema();
    const search = new URL(request.url).searchParams.get('search')?.trim() || '';
    const crops = await sql`
      SELECT c.id, c.user_id, c.crop_name, c.image_url, c.grade,
             c.marketplace_quantity AS quantity, c.marketplace_unit AS unit,
             c.marketplace_comment AS comment, c.created_at,
             u.name AS seller_name, u.location AS seller_location, u.image AS seller_image
      FROM crops c
      JOIN "user" u ON u.id = c.user_id
      WHERE COALESCE(c.is_crop_waste, false) = false
        AND COALESCE(c.crop_type, 'grow') = 'grow'
        AND COALESCE(c.is_harvested, false) = true
        AND COALESCE(c.is_marketplace_listed, false) = true
        AND COALESCE(c.is_marketplace_sold, false) = false
        AND (${search} = '' OR c.crop_name ILIKE ${`%${search}%`}
          OR COALESCE(c.marketplace_comment, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.name, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.location, '') ILIKE ${`%${search}%`})
      ORDER BY c.created_at DESC
      LIMIT 200
    `;
    return NextResponse.json(crops, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Marketplace crops unavailable', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'Could not load crop listings' }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireActor(request);
    if (actor.role !== 'farmer') throw new FpoError('Only farmers can list harvested crops', 403);
    const body = await request.json();
    const cropId = Number(body.cropId);
    if (!Number.isSafeInteger(cropId) || cropId <= 0) throw new FpoError('A valid crop is required');

    await ensureMarketplaceSchema();
    const updated = await sql.begin(async tx => {
      const [crop] = await tx`
        SELECT id, user_id, COALESCE(is_harvested, false) AS is_harvested,
               COALESCE(is_marketplace_sold, false) AS is_marketplace_sold,
               COALESCE(is_marketplace_listed, false) AS is_marketplace_listed
        FROM crops WHERE id = ${cropId} FOR UPDATE
      `;
      if (!crop) throw new FpoError('Crop not found', 404);
      if (crop.user_id !== actor.id) throw new FpoError('You can only list your own crops', 403);

      const harvested = body.is_harvested === undefined ? crop.is_harvested : body.is_harvested;
      const sold = body.is_marketplace_sold === undefined ? crop.is_marketplace_sold : body.is_marketplace_sold;
      if (typeof harvested !== 'boolean' || typeof sold !== 'boolean') throw new FpoError('Harvest and sold status must be true or false');
      let listed = body.is_marketplace_listed === undefined ? crop.is_marketplace_listed : body.is_marketplace_listed;
      if (typeof listed !== 'boolean') throw new FpoError('Marketplace status must be true or false');
      if (!harvested || sold) listed = false;

      let quantity: number | null = null;
      let unit = '';
      let comment = '';
      if (listed) {
        quantity = Number(body.quantity);
        unit = typeof body.unit === 'string' ? body.unit.trim().toLowerCase() : '';
        comment = typeof body.comment === 'string' ? body.comment.trim() : '';
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 9999999999.99) {
          throw new FpoError('Enter a marketplace quantity greater than zero');
        }
        if (!MARKET_UNITS.has(unit)) throw new FpoError('Choose a valid quantity unit');
        if (comment.length > 2000) throw new FpoError('Marketplace comments must be 2,000 characters or fewer');
      }

      const [result] = await tx`
        UPDATE crops
        SET is_harvested = ${harvested},
            is_marketplace_sold = ${sold},
            is_marketplace_listed = ${listed},
            marketplace_quantity = CASE WHEN ${listed} THEN ${quantity} ELSE marketplace_quantity END,
            marketplace_unit = CASE WHEN ${listed} THEN ${unit} ELSE marketplace_unit END,
            marketplace_comment = CASE WHEN ${listed} THEN ${comment} ELSE marketplace_comment END
        WHERE id = ${cropId} AND user_id = ${actor.id}
        RETURNING id, is_harvested, is_marketplace_sold, is_marketplace_listed,
                  marketplace_quantity, marketplace_unit, marketplace_comment
      `;
      return result;
    });

    return NextResponse.json(updated);
  } catch (error) {
    return fpoError(error);
  }
}
