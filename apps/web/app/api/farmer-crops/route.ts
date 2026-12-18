import { enqueueWhatsAppEvent } from '@/lib/whatsapp';
import { requireActor, FpoError, fpoError } from '@/lib/fpo-access';
import { validateCropProfileFields } from '@/lib/crop-profile-fields';
import { isValidCropYieldDate } from '@/lib/crop-yield-date';
import sql from "@/app/api/utils/sql";
import { sendCropMatchPushes } from "@/app/api/utils/crop-match-push";
import { sendPushToFollowers } from "@/app/api/utils/push";
import { NextResponse } from "next/server";

export const dynamic = 'force-dynamic';

// ─── ensure schema is up to date ─────────────────────────────────────────────
async function ensureSchema() {
  await sql`CREATE TABLE IF NOT EXISTS crops (
    id SERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    crop_name VARCHAR(100) NOT NULL,
    expertise_level VARCHAR(50) DEFAULT 'Beginner',
    expected_yield_date DATE,
    expected_yield_quantity NUMERIC,
    expected_yield_quantity_uom VARCHAR(20) DEFAULT 'kg',
    crop_type VARCHAR(20) DEFAULT 'grow',
    is_crop_waste BOOLEAN DEFAULT false,
    certificate_url TEXT,
    image_url TEXT,
    grade VARCHAR(10),
    certification_type VARCHAR(50) DEFAULT NULL,
    is_harvested BOOLEAN NOT NULL DEFAULT false,
    is_marketplace_listed BOOLEAN NOT NULL DEFAULT false,
    is_marketplace_sold BOOLEAN NOT NULL DEFAULT false,
    marketplace_quantity NUMERIC(12, 2),
    marketplace_unit VARCHAR(20),
    marketplace_comment TEXT,
    created_at TIMESTAMP DEFAULT NOW()
  )`.catch(() => {});

  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS crop_type VARCHAR(20) DEFAULT 'grow'`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_crop_waste BOOLEAN DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS certificate_url TEXT`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS image_url TEXT`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS grade VARCHAR(10)`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS certification_type VARCHAR(50) DEFAULT NULL`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_harvested BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_marketplace_listed BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS is_marketplace_sold BOOLEAN NOT NULL DEFAULT false`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_quantity NUMERIC(12, 2)`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_unit VARCHAR(20)`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS marketplace_comment TEXT`.catch(() => {});
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS comment TEXT`;
  await sql`ALTER TABLE crops ADD COLUMN IF NOT EXISTS cultivated_acres NUMERIC`;
  await sql`ALTER TABLE crops DROP CONSTRAINT IF EXISTS crops_crop_type_check`.catch(() => {});
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  // BUG FIX 1: support both param names used across the codebase
  const userId = searchParams.get('userId') || searchParams.get('user_id');

  if (!userId) {
    return NextResponse.json({ error: 'userId is required' }, { status: 400 });
  }

  try {
    await ensureSchema();

    const crops = await sql`
      SELECT
        id, crop_name, expertise_level,
        expected_yield_date, expected_yield_quantity, expected_yield_quantity_uom,
        is_crop_waste, crop_type, certification_type, certificate_url, image_url, grade, comment, cultivated_acres, created_at,
        COALESCE(is_harvested, false) AS is_harvested,
        COALESCE(is_marketplace_listed, false) AS is_marketplace_listed,
        COALESCE(is_marketplace_sold, false) AS is_marketplace_sold,
        marketplace_quantity, marketplace_unit, marketplace_comment
      FROM crops
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
    `;
    return NextResponse.json(crops);
  } catch (error: any) {
    console.error('Error fetching crops:', error);
    return NextResponse.json({ error: `Failed to fetch crops: ${error.message}` }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      user_id, crop_name, expertise_level,
      expected_yield_date, expected_yield_quantity, expected_yield_quantity_uom,
      crop_type, is_crop_waste, certificate_url, image_url, grade,
    } = body;

    // BUG FIX 2: normalise certification_type — empty string → null
    const certification_type = body.certification_type || null;

    if (!user_id || !crop_name) {
      return NextResponse.json({ error: 'user_id and crop_name are required' }, { status: 400 });
    }

    if (expected_yield_quantity !== null && expected_yield_quantity !== undefined) {
      if (isNaN(expected_yield_quantity) || expected_yield_quantity <= 0) {
        return NextResponse.json({ error: 'Invalid quantity value' }, { status: 400 });
      }
    }

    if (!isValidCropYieldDate(expected_yield_date)) return NextResponse.json({error:'A valid yield date is required'}, {status:400});
    const actor = await requireActor(request);
    const trimmedCropName = crop_name.trim();

    await ensureSchema();

    if (String(user_id) !== String(actor.id)) throw new FpoError('You can only change your own crops',403);
    let profileFields;
    try { profileFields = validateCropProfileFields(body, actor.role); }
    catch (e) { throw new FpoError(e instanceof Error ? e.message : 'Invalid crop details'); }

    const existing = await sql`
      SELECT id FROM crops
      WHERE user_id = ${user_id}
      AND LOWER(crop_name) = LOWER(${trimmedCropName})
    `;

    if (existing.length > 0) {
      return NextResponse.json({ error: 'Crop already exists for this user' }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO crops (
        user_id, crop_name, expertise_level,
        expected_yield_date, expected_yield_quantity, expected_yield_quantity_uom,
        crop_type, is_crop_waste, certificate_url, image_url, grade, certification_type, comment, cultivated_acres,
        is_marketplace_sold
      )
      VALUES (
        ${user_id},
        ${trimmedCropName},
        ${expertise_level || 'Beginner'},
        ${expected_yield_date || null},
        ${expected_yield_quantity ?? null},
        ${expected_yield_quantity_uom || 'kg'},
        ${crop_type || 'grow'},
        ${is_crop_waste ?? false},
        ${certificate_url || null},
        ${image_url || null},
        ${grade || null},
        ${certification_type},
        ${profileFields.comment},
        ${profileFields.cultivated_acres},
        (${actor.role === 'farmer' && (crop_type || 'grow') === 'grow' && !is_crop_waste}
          AND ${expected_yield_date}::date > CURRENT_DATE + INTERVAL '1 month')
      )
      RETURNING *
    `;

    await sendCropMatchPushes(user_id, trimmedCropName);
    const creators = await sql`SELECT name FROM "user" WHERE id=${user_id} LIMIT 1`;
    await enqueueWhatsAppEvent('followed_member_update', `farmer-crops:${result[0].id}`, {body:[creators[0]?.name || 'a CoFarmz member', is_crop_waste ? 'a new crop-waste listing' : 'a new crop listing'],button:`farmer-profile?id=${user_id}`}, {followersOf:user_id});
    await sendPushToFollowers(user_id, {
      title: `New ${is_crop_waste ? "crop waste" : "crop"} from ${creators[0]?.name || "a member"}`,
      body: `${creators[0]?.name || "A member"} added ${trimmedCropName}`,
      image: image_url || null,
      url: `/farmer-profile?id=${user_id}`,
      tag: `followed-crop-${result[0].id}`,
      data: { type: "followed_crop", cropId: result[0].id },
    });

    const { years_of_experience: _legacyExperience, ...crop } = result[0];
    return NextResponse.json(crop);
  } catch (error: any) {
    if (error instanceof FpoError) return fpoError(error);
    console.error('Error creating crop:', error);
    return NextResponse.json({ error: `Failed to create crop: ${error.message}` }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const {
      id, crop_name, expertise_level,
      expected_yield_date, expected_yield_quantity, expected_yield_quantity_uom,
      crop_type, is_crop_waste, certificate_url, image_url, grade,
    } = body;

    // BUG FIX 2: normalise certification_type — empty string → null
    const certification_type = body.certification_type || null;

    if (!id || !crop_name) {
      return NextResponse.json({ error: 'id and crop_name are required' }, { status: 400 });
    }

    if (!isValidCropYieldDate(expected_yield_date)) return NextResponse.json({error:'A valid yield date is required'}, {status:400});
    const actor = await requireActor(request);
    const trimmedCropName = crop_name.trim();

    await ensureSchema();

    const cropRow = await sql`
      SELECT user_id, crop_name, crop_type, COALESCE(is_crop_waste, false) AS is_crop_waste,
             COALESCE(is_harvested, false) AS is_harvested,
             COALESCE(is_marketplace_sold, false) AS is_marketplace_sold
      FROM crops
      WHERE id = ${parseInt(id)}
    `;

    if (cropRow.length === 0) {
      return NextResponse.json({ error: 'Crop not found' }, { status: 404 });
    }

    const user_id = cropRow[0].user_id;

    if (String(user_id) !== String(actor.id)) throw new FpoError('You can only change your own crops',403);
    if ((body.is_harvested !== undefined && typeof body.is_harvested !== 'boolean') ||
        (body.is_marketplace_sold !== undefined && typeof body.is_marketplace_sold !== 'boolean')) {
      throw new FpoError('Harvest and sold status must be selected as true or false');
    }
    if ((body.is_harvested !== undefined || body.is_marketplace_sold !== undefined) && actor.role !== 'farmer') {
      throw new FpoError('Only farmers can update harvested and sold crop status', 403);
    }
    const nextHarvested = body.is_harvested ?? cropRow[0].is_harvested;
    const nextSold = body.is_marketplace_sold ?? cropRow[0].is_marketplace_sold;
    let profileFields;
    try { profileFields = validateCropProfileFields(body, actor.role); }
    catch (e) { throw new FpoError(e instanceof Error ? e.message : 'Invalid crop details'); }

    const existing = await sql`
      SELECT id FROM crops
      WHERE user_id = ${user_id}
      AND LOWER(crop_name) = LOWER(${trimmedCropName})
      AND id != ${parseInt(id)}
    `;

    if (existing.length > 0) {
      return NextResponse.json({ error: 'Crop already exists' }, { status: 400 });
    }

    const result = await sql`
      UPDATE crops
      SET
        crop_name             = ${trimmedCropName},
        expertise_level       = ${expertise_level || 'Beginner'},
        expected_yield_date   = ${expected_yield_date || null},
        expected_yield_quantity     = ${expected_yield_quantity ?? null},
        expected_yield_quantity_uom = ${expected_yield_quantity_uom || 'kg'},
        crop_type             = ${crop_type || 'grow'},
        is_crop_waste         = ${is_crop_waste ?? false},
        certificate_url       = ${certificate_url || null},
        image_url             = ${image_url || null},
        grade                 = ${grade || null},
        certification_type    = ${certification_type},
        is_harvested          = ${nextHarvested},
        is_marketplace_sold   = (${nextSold} OR ${actor.role === 'farmer' && cropRow[0].crop_type === 'grow' && !cropRow[0].is_crop_waste}
          AND ${expected_yield_date}::date > CURRENT_DATE + INTERVAL '1 month'),
        is_marketplace_listed = CASE WHEN NOT ${nextHarvested} OR ${nextSold}
          OR (${actor.role === 'farmer' && cropRow[0].crop_type === 'grow' && !cropRow[0].is_crop_waste}
            AND ${expected_yield_date}::date > CURRENT_DATE + INTERVAL '1 month')
          THEN false ELSE is_marketplace_listed END,
        comment               = ${body.comment === undefined ? sql`comment` : profileFields.comment},
        cultivated_acres      = ${body.cultivated_acres === undefined ? sql`cultivated_acres` : profileFields.cultivated_acres}
      WHERE id = ${parseInt(id)}
      RETURNING *
    `;

    if (
      String(cropRow[0].crop_name).trim().toLowerCase() !==
      trimmedCropName.toLowerCase()
    ) {
      await sendCropMatchPushes(user_id, trimmedCropName);
    }

    const { years_of_experience: _legacyExperience, ...crop } = result[0];
    return NextResponse.json(crop);
  } catch (error: any) {
    if (error instanceof FpoError) return fpoError(error);
    console.error('Error updating crop:', error);
    return NextResponse.json({ error: `Failed to update crop: ${error.message}` }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');

  if (!id) {
    return NextResponse.json({ error: 'id is required' }, { status: 400 });
  }

  try {
    await sql`DELETE FROM crops WHERE id = ${parseInt(id)}`;
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting crop:', error);
    return NextResponse.json({ error: 'Failed to delete crop' }, { status: 500 });
  }
}
