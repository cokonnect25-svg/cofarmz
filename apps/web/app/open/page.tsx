'use client';

import { Suspense, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { useSearchParams } from 'next/navigation';
import { buildAndroidIntentUrl, COFARMZ_PLAY_STORE_URL, getInAppPathFromSharedUrl, getNativePathFromSharedUrl, COFARMZ_WEB_ORIGIN } from '@/lib/deep-link';

function OpenInAppContent() {
  const searchParams = useSearchParams();
  const intentPath = `/open?${searchParams.toString()}`;
  const isWhatsApp = searchParams.get('source') === 'whatsapp';
  const openUrl = `${COFARMZ_WEB_ORIGIN}${intentPath}`;
  const targetPath = getInAppPathFromSharedUrl(openUrl) || '/';
  const androidIntentUrl = buildAndroidIntentUrl(intentPath);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      window.location.replace(getNativePathFromSharedUrl(openUrl) || '/notifications');
      return;
    }
    if (isWhatsApp) return;

    const isAndroid = /Android/i.test(navigator.userAgent);

    if (isAndroid) {
      window.location.href = androidIntentUrl;
      const fallback = window.setTimeout(() => {
        window.location.href = COFARMZ_PLAY_STORE_URL;
      }, 2500);
      return () => window.clearTimeout(fallback);
    }
  }, [androidIntentUrl, isWhatsApp, openUrl]);

  return (
    <main className="min-h-[100dvh] bg-white flex items-center justify-center px-6 text-center">
      <div className="max-w-sm">
        <div className="mx-auto mb-4 h-12 w-12 rounded-full border-4 border-green-600 border-t-transparent animate-spin" />
        <h1 className="text-xl font-black text-gray-950">Opening CoFarmz</h1>
        <p className="mt-2 text-sm font-medium text-gray-500">If the app is installed, this link opens there. Otherwise, install CoFarmz from Play Store.</p>
        <div className="mt-5 flex flex-col gap-3">
          <a href={androidIntentUrl} className="rounded-xl bg-green-700 px-4 py-3 text-sm font-black text-white shadow-sm">
            Open CoFarmz app
          </a>
          {!isWhatsApp && <a href={targetPath} className="text-sm font-bold text-green-700">Continue on website</a>}
          <a href={COFARMZ_PLAY_STORE_URL} className="rounded-xl bg-gray-100 px-4 py-3 text-sm font-black text-gray-800">
            Install CoFarmz
          </a>
        </div>
      </div>
    </main>
  );
}

export default function OpenInAppPage() {
  return (
    <Suspense fallback={<OpenInAppLoading />}>
      <OpenInAppContent />
    </Suspense>
  );
}

function OpenInAppLoading() {
  return (
    <main className="min-h-[100dvh] bg-white flex items-center justify-center px-6 text-center">
      <div>
        <div className="mx-auto mb-4 h-12 w-12 rounded-full border-4 border-green-600 border-t-transparent animate-spin" />
        <h1 className="text-xl font-black text-gray-950">Opening CoFarmz</h1>
      </div>
    </main>
  );
}
