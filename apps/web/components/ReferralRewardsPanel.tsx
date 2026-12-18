'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gift, Share2, Copy, Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { fpoFetch } from '@/lib/fpo-fetch';
import { useAuth } from '@/hooks/useAuth';

type ReferralSummary = {
  code: string;
  link: string;
  points: number;
  pendingCount: number;
  receivedReferralStatus: 'pending_aadhaar' | 'rewarded' | null;
  referrals: Array<{ status: 'pending_aadhaar' | 'rewarded' }>;
};

export default function ReferralRewardsPanel() {
  const { user, loading } = useAuth();
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const loadSummary = useCallback(async () => {
    const response = await fpoFetch('/api/referrals', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Referral rewards are unavailable');
    setSummary(data);
  }, []);

  useEffect(() => {
    if (loading || !user?.id) return;
    const savedCode = localStorage.getItem('cofarmz_referral_code');
    const claim = savedCode
      ? fpoFetch('/api/referrals', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: savedCode }),
        }).then(async response => {
          const data = await response.json();
          if (response.ok || response.status === 403 || response.status === 404) localStorage.removeItem('cofarmz_referral_code');
          if (!response.ok && response.status !== 403 && response.status !== 404) throw new Error(data.error || 'Could not apply referral link');
          if (response.ok && data.status === 'pending_aadhaar') setMessage('Referral saved. Your Aadhaar verification will unlock 20 points for both of you.');
          if (response.ok && data.status === 'rewarded') setMessage('Referral reward added: 20 points for you and your referrer.');
        })
      : Promise.resolve();
    claim.then(loadSummary).catch(error => setMessage(error instanceof Error ? error.message : 'Referral details are unavailable.'));
  }, [loading, user?.id, loadSummary]);

  async function copyLink() {
    if (!summary?.link) return;
    try {
      await navigator.clipboard.writeText(summary.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setMessage('Copy was unavailable. You can select the referral link above.');
    }
  }

  async function shareLink() {
    if (!summary?.link) return;
    if (Capacitor.isNativePlatform()) {
      await Share.share({ title: 'Join CoFarmz', text: 'Join me on CoFarmz. We can both earn 20 points after your Aadhaar verification.', url: summary.link }).catch(() => {});
      return;
    }
    if (navigator.share) {
      await navigator.share({ title: 'Join CoFarmz', text: 'Join me on CoFarmz. We can both earn 20 points after your Aadhaar verification.', url: summary.link }).catch(() => {});
    } else {
      await copyLink();
    }
  }

  if (loading || !user?.id) return null;

  return (
    <section className="mt-4 rounded-2xl border border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 p-4" aria-labelledby="referral-rewards-title">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-green-600 text-white"><Gift className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="referral-rewards-title" className="font-bold text-gray-900">Invite friends, earn points</h2>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">You and your new invitee each get 20 points after the new user completes Aadhaar verification. The referrer does not need Aadhaar verification.</p>
        </div>
      </div>
      {summary ? <>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-bold text-green-800">{summary.points} points</span>
          <span className="text-xs text-gray-600">{summary.pendingCount} referral{summary.pendingCount === 1 ? '' : 's'} awaiting Aadhaar verification</span>
        </div>
        {summary.receivedReferralStatus && <p className="mt-1 text-xs text-gray-600">Your referral reward: {summary.receivedReferralStatus === 'rewarded' ? '20 points added' : 'waiting for your Aadhaar verification'}.</p>}
        <div className="mt-3 flex min-w-0 items-center gap-2 rounded-xl border border-green-100 bg-white p-2">
          <code className="min-w-0 flex-1 truncate px-1 text-xs text-gray-700">{summary.link}</code>
          <button type="button" onClick={copyLink} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-50 px-2.5 py-2 text-xs font-bold text-green-800 hover:bg-green-100" aria-label="Copy referral link">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={shareLink} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-2 text-xs font-bold text-white hover:bg-green-700">
            <Share2 className="h-4 w-4" />Share
          </button>
        </div>
      </> : <p className="mt-3 text-xs text-gray-600" role="status">{message || 'Loading your referral link…'}</p>}
      {summary && message && <p className="mt-2 text-xs font-medium text-green-800" role="status">{message}</p>}
      <p className="mt-2 text-[10px] leading-relaxed text-gray-500">Aadhaar verification is not available until CoFarmz connects a verification provider. No points or verified badge are issued until a trusted provider confirms verification.</p>
    </section>
  );
}
