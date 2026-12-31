import sql from '@/app/api/utils/sql';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function ensureSchema() {
  await sql`CREATE TABLE IF NOT EXISTS farmer_products (
    id SERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    name VARCHAR(160) NOT NULL,
    category VARCHAR(100),
    description TEXT,
    price NUMERIC(12, 2) NOT NULL,
    unit VARCHAR(30) NOT NULL DEFAULT 'kg',
    quantity NUMERIC(12, 2),
    image_url TEXT,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS farmer_products_user_id_idx ON farmer_products(user_id)`;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const userId = params.get('userId');
  const search = params.get('search')?.trim() || '';
  const category = params.get('category')?.trim() || '';
  const minPrice = params.get('minPrice') || '';
  const maxPrice = params.get('maxPrice') || '';
  const state = params.get('state') || '';
  const district = params.get('district') || '';
  const talukId = params.get('talukId') || '';
  const sort = params.get('sort') || 'newest';
  const latitude = Number(params.get('latitude'));
  const longitude = Number(params.get('longitude'));
  const hasViewerLocation = Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
    && (latitude !== 0 || longitude !== 0);

  try {
    await ensureSchema();
    if (params.get('categoriesOnly') === '1') {
      const categories = await sql`SELECT DISTINCT TRIM(category) AS category FROM farmer_products WHERE NULLIF(TRIM(category), '') IS NOT NULL ORDER BY category`;
      return NextResponse.json(categories.map(row => row.category));
    }
    const products = userId
      ? await sql`
          SELECT p.id, p.user_id, p.name, p.category, p.description, p.price, p.unit,
                 p.quantity, p.image_url, p.created_at, p.updated_at,
                 u.name AS seller_name, u.location AS seller_location, u.image AS seller_image,
                 u.latitude AS seller_latitude, u.longitude AS seller_longitude,
                 CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL
                   THEN 6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(u.latitude - ${latitude}) / 2), 2)
                     + COS(RADIANS(${latitude})) * COS(RADIANS(u.latitude)) * POWER(SIN(RADIANS(u.longitude - ${longitude}) / 2), 2)))
                   ELSE NULL END AS distance_km
          FROM farmer_products p
          LEFT JOIN "user" u ON u.id = p.user_id
          WHERE p.user_id = ${userId}
          ORDER BY p.created_at DESC
        `
      : await sql`
          SELECT p.id, p.user_id, p.name, p.category, p.description, p.price, p.unit,
                 p.quantity, p.image_url, p.created_at, p.updated_at,
                 u.name AS seller_name, u.location AS seller_location, u.image AS seller_image,
                 u.latitude AS seller_latitude, u.longitude AS seller_longitude
          FROM farmer_products p
          LEFT JOIN "user" u ON u.id = p.user_id
          LEFT JOIN fpo_districts d ON d.id = u.district_id
          WHERE (${search} = ''
             OR p.name ILIKE ${`%${search}%`}
             OR COALESCE(p.category, '') ILIKE ${`%${search}%`}
             OR COALESCE(p.description, '') ILIKE ${`%${search}%`}
             OR COALESCE(u.name, '') ILIKE ${`%${search}%`}
             OR COALESCE(u.location, '') ILIKE ${`%${search}%`})
            AND (${category} = '' OR LOWER(TRIM(COALESCE(p.category, ''))) = LOWER(TRIM(${category})))
            AND (${minPrice} = '' OR p.price >= NULLIF(${minPrice}, '')::numeric)
            AND (${maxPrice} = '' OR p.price <= NULLIF(${maxPrice}, '')::numeric)
            AND (${state} = '' OR d.state = ${state})
            AND (${district} = '' OR d.district = ${district})
            AND (${talukId} = '' OR u.taluk_id::text = ${talukId})
          ORDER BY CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} THEN
                     CASE WHEN u.latitude IS NOT NULL AND u.longitude IS NOT NULL THEN 0 ELSE 1 END END ASC,
                   CASE WHEN ${sort} = 'nearest' AND ${hasViewerLocation} AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL
                     THEN 6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(u.latitude - ${latitude}) / 2), 2)
                       + COS(RADIANS(${latitude})) * COS(RADIANS(u.latitude)) * POWER(SIN(RADIANS(u.longitude - ${longitude}) / 2), 2))) END ASC,
                   CASE WHEN ${sort} = 'price_asc' THEN p.price END ASC,
                   CASE WHEN ${sort} = 'price_desc' THEN p.price END DESC,
                   p.created_at DESC
        `;
    return NextResponse.json(products);
  } catch (error: any) {
    console.error('Error fetching farmer products:', error);
    return NextResponse.json({ error: error?.message || 'Failed to fetch products' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const name = String(body.name || '').trim();
    const userId = String(body.user_id || '').trim();
    const price = Number(body.price);
    const quantity = Number(body.quantity);

    if (!userId || !name) {
      return NextResponse.json({ error: 'Product name and user are required' }, { status: 400 });
    }
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: 'Enter a valid product price' }, { status: 400 });
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return NextResponse.json({ error: 'Enter the quantity this price is for' }, { status: 400 });
    }

    await ensureSchema();
    const result = await sql`
      INSERT INTO farmer_products
        (user_id, name, category, description, price, unit, quantity, image_url)
      VALUES
        (${userId}, ${name}, ${body.category || null}, ${body.description || null},
         ${price}, ${body.unit || 'kg'}, ${quantity}, ${body.image_url || null})
      RETURNING *
    `;
    return NextResponse.json(result[0], { status: 201 });
  } catch (error: any) {
    console.error('Error creating farmer product:', error);
    return NextResponse.json({ error: error?.message || 'Failed to add product' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const id = Number(body.id);
    const userId = String(body.user_id || '').trim();
    const name = String(body.name || '').trim();
    const price = Number(body.price);
    const quantity = Number(body.quantity);
    if (!Number.isInteger(id) || !userId || !name) return NextResponse.json({ error: 'Product, name and user are required' }, { status: 400 });
    if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: 'Enter a valid product price' }, { status: 400 });
    if (!Number.isFinite(quantity) || quantity <= 0) return NextResponse.json({ error: 'Enter the quantity this price is for' }, { status: 400 });

    await ensureSchema();
    const result = await sql`
      UPDATE farmer_products
      SET name = ${name}, category = ${body.category || null}, description = ${body.description || null},
          price = ${price}, unit = ${body.unit || 'kg'}, quantity = ${quantity},
          image_url = ${body.image_url || null}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING *
    `;
    if (!result.length) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    return NextResponse.json(result[0]);
  } catch (error: any) {
    console.error('Error updating farmer product:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update product' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = Number(params.get('id'));
  const userId = params.get('userId');
  if (!Number.isInteger(id) || !userId) {
    return NextResponse.json({ error: 'Product id and userId are required' }, { status: 400 });
  }

  try {
    await ensureSchema();
    const deleted = await sql`
      DELETE FROM farmer_products WHERE id = ${id} AND user_id = ${userId} RETURNING id
    `;
    if (!deleted.length) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting farmer product:', error);
    return NextResponse.json({ error: error?.message || 'Failed to delete product' }, { status: 500 });
  }
}
