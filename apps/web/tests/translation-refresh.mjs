import assert from 'node:assert/strict';
import { shouldReloadForTranslation } from '../lib/translation-refresh.ts';

assert.equal(shouldReloadForTranslation('en', undefined), false, 'English without a Translate cookie must not reload');
assert.equal(shouldReloadForTranslation('en', 'hi'), true, 'a stale translated cookie must be cleared');
assert.equal(shouldReloadForTranslation('hi', 'hi'), false, 'the selected translated language must not reload repeatedly');
assert.equal(shouldReloadForTranslation('hi', undefined), true, 'a missing cookie must be initialized for a translated language');
assert.equal(shouldReloadForTranslation('te', 'hi'), true, 'a changed language must apply once');
assert.equal(shouldReloadForTranslation('en', 'hi', true), false, 'a failed cookie clear must not create a reload loop');

console.log('translation refresh regression checks passed');
