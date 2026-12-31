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
    const params = new URL(request.url).searchParams;
    const dateFrom = params.get('dateFrom') || '';
    const dateTo = params.get('dateTo') || '';
    const talukId = params.get('talukId') || '';
    const state = params.get('state') || '';
    const district = params.get('district') || '';
    const aggregationStates = (params.get('aggregationStates') || '').split(',').map(value => value.trim()).filter(Boolean);
    const aggregationDistrictIds = (params.get('aggregationDistrictIds') || '').split(',').map(value => value.trim()).filter(value => /^\d+$/.test(value));
    const aggregationTalukIds = (params.get('aggregationTalukIds') || '').split(',').map(value => value.trim()).filter(value => /^\d+$/.test(value));
    const grade = params.get('grade') || '';
    const minQuantity = params.get('minQuantity') || '';
    const quantityUnit = params.get('quantityUnit') || '';
    const sort = params.get('sort') || 'newest';
    const latitude = Number(params.get('latitude'));
    const longitude = Number(params.get('longitude'));
    const hasViewerLocation = Number.isFinite(latitude) && Number.isFinite(longitude)
      && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
      && (latitude !== 0 || longitude !== 0);
    if (params.get('gradesOnly') === '1') {
      const grades = await sql`SELECT DISTINCT TRIM(grade) AS grade FROM crops WHERE NULLIF(TRIM(grade), '') IS NOT NULL AND COALESCE(is_marketplace_listed, false) = true AND COALESCE(is_marketplace_sold, false) = false ORDER BY grade`;
      return NextResponse.json(grades.map(row => row.grade));
    }
    const hasYieldDateFilter = Boolean(dateFrom && dateTo);
    const aggregation = hasYieldDateFilter ? await sql`
      SELECT d.id AS district_id, d.state, d.district, t.name AS taluk, c.crop_name, COUNT(*)::int AS count,
        COALESCE(SUM(CASE LOWER(TRIM(COALESCE(c.marketplace_unit, '')))
          WHEN 'kg' THEN c.marketplace_quantity
          WHEN 'tons' THEN c.marketplace_quantity * 1000
          WHEN 'quintals' THEN c.marketplace_quantity * 100
          ELSE 0 END), 0) AS total_weight_kg,
        COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE(c.marketplace_unit, ''))) = 'bags'
          THEN c.marketplace_quantity ELSE 0 END), 0) AS total_bags
      FROM crops c
      LEFT JOIN "user" u ON u.id = c.user_id
      LEFT JOIN fpo_districts d ON d.id = u.district_id
      LEFT JOIN fpo_taluks t ON t.id = u.taluk_id
      WHERE COALESCE(c.is_marketplace_listed, false) = true
        AND COALESCE(c.is_marketplace_sold, false) = false
        AND c.expected_yield_date IS NOT NULL
        AND (${dateFrom} = '' OR c.expected_yield_date >= NULLIF(${dateFrom}, '')::date)
        AND (${dateTo} = '' OR c.expected_yield_date <= NULLIF(${dateTo}, '')::date)
        AND (cardinality(${aggregationStates}::text[]) = 0 OR d.state = ANY(${aggregationStates}::text[]))
        AND (cardinality(${aggregationDistrictIds}::text[]) = 0 OR d.id::text = ANY(${aggregationDistrictIds}::text[]))
        AND (cardinality(${aggregationTalukIds}::text[]) = 0 OR u.taluk_id::text = ANY(${aggregationTalukIds}::text[]))
        AND (${grade} = '' OR LOWER(TRIM(COALESCE(c.grade, ''))) = LOWER(TRIM(${grade})))
        AND (${minQuantity} = '' OR (${quantityUnit} <> '' AND c.marketplace_quantity >= NULLIF(${minQuantity}, '')::numeric))
        AND (${quantityUnit} = '' OR LOWER(COALESCE(c.marketplace_unit, '')) = LOWER(${quantityUnit}))
        AND (${search} = '' OR LOWER(TRIM(COALESCE(c.crop_name, ''))) LIKE LOWER(${`%${search}%`})
          OR COALESCE(c.marketplace_comment, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.name, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.location, '') ILIKE ${`%${search}%`}
          OR COALESCE(d.district, '') ILIKE ${`%${search}%`}
          OR COALESCE(t.name, '') ILIKE ${`%${search}%`})
      GROUP BY d.id, d.state, d.district, t.name, c.crop_name
      ORDER BY d.state NULLS LAST, d.district NULLS LAST, t.name NULLS LAST, COUNT(*) DESC, c.crop_name
    ` : [];
    const crops = await sql`
      SELECT c.id, c.user_id, c.crop_name, c.image_url, c.grade,
             (COALESCE(c.is_harvested, false) OR COALESCE(c.expected_yield_date < CURRENT_DATE, false)) AS is_harvested,
             c.marketplace_quantity AS quantity, c.marketplace_unit AS unit,
             c.marketplace_comment AS comment, c.created_at, c.expected_yield_date,
             CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL
               THEN 6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(u.latitude - ${latitude}) / 2), 2)
                 + COS(RADIANS(${latitude})) * COS(RADIANS(u.latitude)) * POWER(SIN(RADIANS(u.longitude - ${longitude}) / 2), 2)))
               ELSE NULL END AS distance_km,
             u.name AS seller_name, u.location AS seller_location, u.image AS seller_image,
             u.latitude AS seller_latitude, u.longitude AS seller_longitude,
             d.state, d.district, t.name AS taluk
      FROM crops c
      LEFT JOIN "user" u ON u.id = c.user_id
      LEFT JOIN fpo_districts d ON d.id = u.district_id
      LEFT JOIN fpo_taluks t ON t.id = u.taluk_id
      WHERE true
        AND COALESCE(c.is_marketplace_listed, false) = true
        AND COALESCE(c.is_marketplace_sold, false) = false
        AND (${dateFrom} = '' OR c.expected_yield_date >= NULLIF(${dateFrom}, '')::date)
        AND (${dateTo} = '' OR c.expected_yield_date <= NULLIF(${dateTo}, '')::date)
        AND (cardinality(${aggregationStates}::text[]) = 0 OR d.state = ANY(${aggregationStates}::text[]))
        AND (cardinality(${aggregationDistrictIds}::text[]) = 0 OR d.id::text = ANY(${aggregationDistrictIds}::text[]))
        AND (cardinality(${aggregationTalukIds}::text[]) = 0 OR u.taluk_id::text = ANY(${aggregationTalukIds}::text[]))
        AND (${grade} = '' OR LOWER(TRIM(COALESCE(c.grade, ''))) = LOWER(TRIM(${grade})))
        AND (${minQuantity} = '' OR (${quantityUnit} <> '' AND c.marketplace_quantity >= NULLIF(${minQuantity}, '')::numeric))
        AND (${quantityUnit} = '' OR LOWER(COALESCE(c.marketplace_unit, '')) = LOWER(${quantityUnit}))
        AND (${search} = '' OR LOWER(TRIM(COALESCE(c.crop_name, ''))) LIKE LOWER(${`%${search}%`})
          OR COALESCE(c.marketplace_comment, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.name, '') ILIKE ${`%${search}%`}
          OR COALESCE(u.location, '') ILIKE ${`%${search}%`}
          OR COALESCE(d.district, '') ILIKE ${`%${search}%`}
          OR COALESCE(t.name, '') ILIKE ${`%${search}%`})
      ORDER BY CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} THEN
                 CASE WHEN u.latitude IS NOT NULL AND u.longitude IS NOT NULL THEN 0 ELSE 1 END END ASC,
               CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL
                 THEN 6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(u.latitude - ${latitude}) / 2), 2)
                   + COS(RADIANS(${latitude})) * COS(RADIANS(u.latitude)) * POWER(SIN(RADIANS(u.longitude - ${longitude}) / 2), 2))) END ASC,
               c.created_at DESC
      LIMIT 200
    `;
    return NextResponse.json({ crops, aggregation, hasYieldDateFilter }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Marketplace crops unavailable', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'Could not load crop listings' }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireActor(request);
    if (actor.role !== 'farmer') throw new FpoError('Only farmers can list crops', 403);
    const body = await request.json();
    const cropId = Number(body.cropId);
    if (!Number.isSafeInteger(cropId) || cropId <= 0) throw new FpoError('A valid crop is required');

    await ensureMarketplaceSchema();
    const updated = await sql.begin(async tx => {
      const [crop] = await tx`
        SELECT id, user_id, expected_yield_date, expected_yield_date >= CURRENT_DATE AS has_future_yield,
               COALESCE(is_harvested, false) OR COALESCE(expected_yield_date < CURRENT_DATE, false) AS is_harvested,
               COALESCE(is_marketplace_sold, false) AS is_marketplace_sold,
               COALESCE(is_marketplace_listed, false) AS is_marketplace_listed
        FROM crops WHERE id = ${cropId} FOR UPDATE
      `;
      if (!crop) throw new FpoError('Crop not found', 404);
      if (crop.user_id !== actor.id) throw new FpoError('You can only list your own crops', 403);

      const harvested = crop.is_harvested || body.is_harvested === true;
      const sold = body.is_marketplace_sold === undefined ? crop.is_marketplace_sold : body.is_marketplace_sold;
      if (typeof harvested !== 'boolean' || typeof sold !== 'boolean') throw new FpoError('Harvest and sold status must be true or false');
      let listed = body.is_marketplace_listed === undefined ? crop.is_marketplace_listed : body.is_marketplace_listed;
      if (typeof listed !== 'boolean') throw new FpoError('Marketplace status must be true or false');
      if (sold) listed = false;
      if (listed && !harvested && !crop.has_future_yield) {
        if (body.is_marketplace_listed === true) throw new FpoError('A crop must be harvested or have a future expected yield date to be listed');
        listed = false;
      }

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
