# Referral rewards

Apply `migrations/20261218_referrals_and_aadhaar.sql` before deploying the referral UI and API. The migration adds referral codes, pending referral attribution, an idempotent points ledger, and an Aadhaar verification status that defaults to false.

Every signed-in user can share their referral link from their own profile. A newly created account can attach one referral code during signup. Self-referrals are rejected, and an account can only be attributed once. Each side receives 20 points after the referred user's Aadhaar verification has been confirmed. The referrer does not need Aadhaar verification. Profile completion is not a reward condition.

**Aadhaar provider integration is not configured.** Until a provider is selected and its authenticated verification callback is implemented, `aadhaar_verified` remains false, no Aadhaar badge is shown, and no referral points are awarded. A trusted provider integration must set the status and call `awardReferralRewards` in the same database transaction. Do not expose a client API that lets users set the Aadhaar status themselves, and do not collect Aadhaar numbers in CoFarmz without an approved verification provider and flow.

Run `npm run test:referrals` to check the reward gate and ledger idempotency.
