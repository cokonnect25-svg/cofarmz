const DEFAULT_COFARMZ_WEB_ORIGIN = 'https://cofarmz-backend-866114557322.asia-south1.run.app';

export const COFARMZ_WEB_ORIGIN = (
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  DEFAULT_COFARMZ_WEB_ORIGIN
).replace(/\/$/, '');
export const COFARMZ_APP_PACKAGE = 'com.cofarmz.com';
export const COFARMZ_PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${COFARMZ_APP_PACKAGE}`;

const ALLOWED_SHARED_LINK_HOSTS = new Set([
  'cofarmz.com',
  'www.cofarmz.com',
  'cofarmz-backend-866114557322.asia-south1.run.app',
  new URL(COFARMZ_WEB_ORIGIN).hostname,
]);

const ALLOWED_IN_APP_PATHS = new Set([
  '/farmer-profile',
  '/reels',
  '/machinery-details',
  '/posts',
  '/user-profile',
  '/nearby-farmers',
  '/whatsapp',
  '/messages',
  '/notifications',
  '/rent-machinery',
  '/booking-requests',
  '/my-reservations',
  '/fpo-group',
  '/top-picks',
]);

export function buildOpenUrl(path: string, params: Record<string, string | number | null | undefined> = {}) {
  const url = new URL('/open', COFARMZ_WEB_ORIGIN);
  url.searchParams.set('path', path);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && String(value).trim()) {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
}

export function buildAndroidIntentUrl(pathWithQuery: string) {
  const target = new URL(pathWithQuery, COFARMZ_WEB_ORIGIN);
  const intentPath = `${target.host}${target.pathname}${target.search}`;
  return `intent://${intentPath}#Intent;scheme=https;package=${COFARMZ_APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(COFARMZ_PLAY_STORE_URL)};end`;
}

export function getAllowedInAppPath(pathWithQuery: string) {
  const [path] = pathWithQuery.split('?', 1);
  return ALLOWED_IN_APP_PATHS.has(path) ? pathWithQuery : null;
}

export function getInAppPathFromSharedUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);

    if (url.protocol === 'cofarmz:') {
      const path = url.pathname.startsWith('/') ? url.pathname : `/${url.hostname}${url.pathname}`;
      return ALLOWED_IN_APP_PATHS.has(path) ? `${path}${url.search}` : null;
    }

    if (!['https:', 'http:'].includes(url.protocol) || !ALLOWED_SHARED_LINK_HOSTS.has(url.hostname)) return null;

    if (url.pathname === '/open') {
      if (url.searchParams.get('source') === 'whatsapp') {
        const destination = url.searchParams.get('to');
        if (destination !== null) {
          return getAllowedInAppPath(`/${destination}`);
        }
      }
      const path = url.searchParams.get('path') || '';
      if (!ALLOWED_IN_APP_PATHS.has(path)) return null;

      const params = new URLSearchParams(url.search);
      params.delete('path');
      if (params.get('source') === 'whatsapp') params.delete('source');
      const query = params.toString();
      return query ? `${path}?${query}` : path;
    }

    if (ALLOWED_IN_APP_PATHS.has(url.pathname)) {
      return `${url.pathname}${url.search}`;
    }
  } catch {}

  return null;
}

export function getNativePathFromSharedUrl(rawUrl: string) {
  const target = getInAppPathFromSharedUrl(rawUrl);
  if (!target) return null;

  const url = new URL(rawUrl);
  if (url.pathname === '/open' && url.searchParams.get('source') === 'whatsapp'
      && !target.startsWith('/whatsapp?') && target !== '/whatsapp') {
    return `/whatsapp?${new URLSearchParams({ next: target })}`;
  }
  return target;
}
