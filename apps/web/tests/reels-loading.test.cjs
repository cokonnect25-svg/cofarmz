const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relativePath) =>
  fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

const page = read('app/reels/page.tsx');
const layout = read('app/layout.tsx');
const cache = read('lib/reels-feed-cache.ts');

test('authenticated app startup prefetches the Tales feed', () => {
  assert.match(layout, /prefetchReelsFeed\(user\.id\)/);
  assert.match(cache, /requestReelsFeed\(userId, null, 20\)/);
});

test('Tales opens from cache and refreshes the first 20 reels', () => {
  assert.match(page, /readCachedReelsFeed<Reel>\(user\.id, filterUserId\)/);
  assert.match(page, /searchParams\.get\("reelId"\) \? 50 : 20/);
  assert.match(page, /requestReelsFeed\(user\.id, filterUserId, initialLimit\)/);
});

test('scrolling requests and caches the next 20 reels', () => {
  assert.match(page, /cursor: nextCursor, limit: "20"/);
  assert.match(page, /writeCachedReelsFeed\(user\.id/);
  assert.match(page, /newIndex >= reels\.length - 3/);
});

test('startup warms only metadata for the first video', () => {
  assert.match(cache, /video\.preload = 'metadata'/);
  assert.match(cache, /const firstVideoUrl = payload\.data\[0\]\?\.video_url/);
});

test('comments and liker lists load only when their panels are opened', () => {
  assert.match(page, /const handleOpenComments = \(reelId: string\) => \{\s*setShowComments\(true\);\s*fetchComments\(reelId\);/);
  assert.match(page, /const handleShowLikers = \(reelId: string\) => \{\s*setShowLikers\(true\);\s*fetchLikers\(reelId\);/);
});
