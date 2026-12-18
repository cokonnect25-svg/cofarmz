type SqlTransaction = (strings: TemplateStringsArray, ...values: any[]) => any;

/** Awards each side of one referral once, and only after the referred user's
 * Aadhaar status has been set by the trusted verification provider. */
export async function awardReferralRewards(tx: SqlTransaction, referredUserId: string) {
  const [attribution] = await tx`
    SELECT a.referrer_user_id, u.aadhaar_verified
    FROM referral_attributions a
    JOIN "user" u ON u.id = a.referred_user_id
    WHERE a.referred_user_id = ${referredUserId}
    FOR UPDATE OF a, u
  `;
  if (!attribution || attribution.aadhaar_verified !== true) return false;

  const eventKey = `referral:${referredUserId}`;
  await tx`
    INSERT INTO reward_points_ledger (user_id, points, reason, event_key)
    VALUES
      (${attribution.referrer_user_id}, 20, 'Successful referral', ${eventKey}),
      (${referredUserId}, 20, 'Referral welcome reward', ${eventKey})
    ON CONFLICT (user_id, event_key) DO NOTHING
  `;
  await tx`
    UPDATE referral_attributions
    SET status = 'rewarded', rewarded_at = COALESCE(rewarded_at, NOW())
    WHERE referred_user_id = ${referredUserId}
  `;
  return true;
}
