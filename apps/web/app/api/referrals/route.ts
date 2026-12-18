import { randomBytes } from 'node:crypto';
import sql from '@/app/api/utils/sql';
import { FpoError, requireActor } from '@/lib/fpo-access';
import { awardReferralRewards } from '@/lib/referrals';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request);
    let [profile] = await sql`SELECT referral_code FROM "user" WHERE id = ${actor.id}`;
    if (!profile) throw new FpoError('User not found', 404);

    if (!profile.referral_code) {
      for (let attempt = 0; attempt < 3 && !profile.referral_code; attempt++) {
        const code = randomBytes(5).toString('hex').toUpperCase();
        try {
          [profile] = await sql`
            UPDATE "user" SET referral_code = ${code}
            WHERE id = ${actor.id} AND referral_code IS NULL
            RETURNING referral_code
          `;
          if (!profile) [profile] = await sql`SELECT referral_code FROM "user" WHERE id = ${actor.id}`;
        } catch (error) {
          if ((error as { code?: string })?.code !== '23505' || attempt === 2) throw error;
        }
      }
    }
    if (!profile?.referral_code) throw new Error('Referral code could not be created');

    const [totals] = await sql`
      SELECT COALESCE(SUM(points), 0)::INTEGER AS points
      FROM reward_points_ledger WHERE user_id = ${actor.id}
    `;
    const [pending] = await sql`
      SELECT COUNT(*)::INTEGER AS count FROM referral_attributions
      WHERE referrer_user_id = ${actor.id} AND status = 'pending_aadhaar'
    `;
    const referrals = await sql`
      SELECT a.status, a.created_at, a.rewarded_at
      FROM referral_attributions a
      WHERE a.referrer_user_id = ${actor.id}
      ORDER BY a.created_at DESC
      LIMIT 100
    `;
    const [receivedReferral] = await sql`
      SELECT status FROM referral_attributions WHERE referred_user_id = ${actor.id}
    `;
    const origin = new URL(request.url).origin;
    return reply({
      code: profile.referral_code,
      link: `${origin}/signup?ref=${encodeURIComponent(profile.referral_code)}`,
      points: Number(totals?.points || 0),
      referrals,
      receivedReferralStatus: receivedReferral?.status || null,
      pendingCount: Number(pending?.count || 0),
    });
  } catch (error) {
    if (error instanceof FpoError) return reply({ error: error.message }, error.status);
    console.error('Referral summary unavailable', error instanceof Error ? error.name : 'UnknownError');
    return reply({ error: 'Referral rewards are not available yet. Please try again later.' }, 503);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request);
    const body = await request.json();
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!/^[A-F0-9]{10}$/.test(code)) throw new FpoError('Referral link is invalid');

    const result = await sql.begin(async tx => {
      const [referred] = await tx`
        SELECT id, "createdAt", aadhaar_verified
        FROM "user" WHERE id = ${actor.id} FOR UPDATE
      `;
      if (!referred) throw new FpoError('User not found', 404);
      const [existing] = await tx`
        SELECT status FROM referral_attributions WHERE referred_user_id = ${actor.id}
      `;
      if (existing) {
        await awardReferralRewards(tx, actor.id);
        const [updated] = await tx`SELECT status FROM referral_attributions WHERE referred_user_id = ${actor.id}`;
        return updated || existing;
      }

      const createdAt = new Date(referred.createdAt).getTime();
      if (!Number.isFinite(createdAt) || Date.now() - createdAt > 24 * 60 * 60 * 1000) {
        throw new FpoError('Referral links can only be attached to a newly created account', 403);
      }
      const [referrer] = await tx`
        SELECT id FROM "user" WHERE referral_code = ${code}
      `;
      if (!referrer) throw new FpoError('Referral link is invalid or expired', 404);
      if (referrer.id === actor.id) throw new FpoError('You cannot use your own referral link');

      const [attribution] = await tx`
        INSERT INTO referral_attributions (referred_user_id, referrer_user_id, referral_code)
        VALUES (${actor.id}, ${referrer.id}, ${code})
        ON CONFLICT (referred_user_id) DO NOTHING
        RETURNING status
      `;
      if (!attribution) {
        const [prior] = await tx`SELECT status FROM referral_attributions WHERE referred_user_id = ${actor.id}`;
        return prior;
      }

      if (referred.aadhaar_verified === true) {
        await awardReferralRewards(tx, actor.id);
        return { status: 'rewarded' };
      }
      return attribution;
    });

    return reply({ status: result.status, pointsPerUser: result.status === 'rewarded' ? 20 : 0 });
  } catch (error) {
    if (error instanceof FpoError) return reply({ error: error.message }, error.status);
    console.error('Referral claim failed', error instanceof Error ? error.name : 'UnknownError');
    return reply({ error: 'Could not save this referral. Please try again later.' }, 503);
  }
}
