import sql from '@/app/api/utils/sql';
import { FpoError, requireActor } from '@/lib/fpo-access';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireActor(request, true);
    await sql`CREATE TABLE IF NOT EXISTS app_events (id BIGSERIAL PRIMARY KEY, event_type TEXT NOT NULL, user_id TEXT, user_name TEXT, user_email TEXT, page_path TEXT, entity_type TEXT, entity_id TEXT, entity_name TEXT, metadata JSONB DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ DEFAULT NOW())`;
    const [totals] = await sql`
      SELECT COUNT(*)::int AS referrals,
             COUNT(DISTINCT referrer_user_id)::int AS referrers
      FROM referral_attributions
    `;
    const referrals = await sql`
      SELECT a.created_at::text AS referred_at, a.status,
        referrer.id AS referrer_id, COALESCE(referrer.name, 'Unknown user') AS referrer_name,
        COALESCE(referrer.email, '') AS referrer_email,
        referred.id AS referred_id, COALESCE(referred.name, 'Unknown user') AS referred_name,
        COALESCE(referred.email, '') AS referred_email,
        (SELECT COUNT(*)::int FROM app_events e WHERE e.user_id = referred.id AND e.created_at >= a.created_at) AS activity_events,
        (SELECT COUNT(*)::int FROM reservations r WHERE (r.user_id = referred.id OR r.owner_id = referred.id) AND r.created_at >= a.created_at) AS bookings
      FROM referral_attributions a
      JOIN "user" referrer ON referrer.id = a.referrer_user_id
      JOIN "user" referred ON referred.id = a.referred_user_id
      ORDER BY a.created_at DESC
      LIMIT 500
    `;
    return NextResponse.json({ totals, referrals }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof FpoError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Admin referral report unavailable', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'Referral report is unavailable.' }, { status: 503 });
  }
}
