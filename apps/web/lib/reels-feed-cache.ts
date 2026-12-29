import { getApiUrl } from '@/lib/api';

export interface ReelsFeedPayload<T = any> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const requests = new Map<string, Promise<ReelsFeedPayload>>();

export const reelsFeedCacheKey = (userId: string, filterUserId?: string | null) =>
  `reels_feed_${userId}_${filterUserId || 'all'}`;

export function readCachedReelsFeed<T = any>(userId: string, filterUserId?: string | null): ReelsFeedPayload<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(reelsFeedCacheKey(userId, filterUserId));
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (Date.now() - cached.savedAt > CACHE_TTL_MS || !Array.isArray(cached.data)) return null;
    return { data: cached.data, nextCursor: cached.nextCursor || null, hasMore: Boolean(cached.hasMore) };
  } catch {
    return null;
  }
}

export function writeCachedReelsFeed<T = any>(userId: string, payload: ReelsFeedPayload<T>, filterUserId?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(reelsFeedCacheKey(userId, filterUserId), JSON.stringify({ ...payload, savedAt: Date.now() }));
  } catch {
    // Storage can be unavailable or full; keep the feed in memory.
  }
}

export function requestReelsFeed(userId: string, filterUserId?: string | null, limit = 20): Promise<ReelsFeedPayload> {
  const key = reelsFeedCacheKey(userId, filterUserId);
  const inFlight = requests.get(key);
  if (inFlight) return inFlight;

  const params = new URLSearchParams({ currentUserId: userId, limit: String(limit) });
  if (filterUserId) params.set('userId', filterUserId);
  const request = fetch(getApiUrl(`/api/reels?${params.toString()}`))
    .then(async (response) => {
      if (!response.ok) throw new Error(`Failed to load Tales (${response.status})`);
      const payload = await response.json();
      const normalized: ReelsFeedPayload = {
        data: Array.isArray(payload.data) ? payload.data : Array.isArray(payload) ? payload : [],
        nextCursor: payload.nextCursor || null,
        hasMore: Boolean(payload.hasMore),
      };
      writeCachedReelsFeed(userId, normalized, filterUserId);
      return normalized;
    })
    .finally(() => requests.delete(key));
  requests.set(key, request);
  return request;
}

export async function prefetchReelsFeed(userId: string) {
  const payload = readCachedReelsFeed(userId) || await requestReelsFeed(userId, null, 20);
  const firstVideoUrl = payload.data[0]?.video_url;
  if (firstVideoUrl && typeof document !== 'undefined') {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.src = firstVideoUrl;
    video.load();
  }
}
