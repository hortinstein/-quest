import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePath } from '../scripts/screenshots.mjs';

test('capture paths preserve accents, isolate regions, and cannot escape the screenshots folder', () => {
  const character = { slug: 'thè-demiurge', region: 'us', profile: { level: 16 } };
  const now = new Date('2026-11-12T12:34:56Z');
  assert.equal(capturePath(character, now), 'screenshots/thè-demiurge_us/20261112_thè-demiurge_LEVEL16.png');
  assert.notEqual(capturePath(character, now), capturePath({ ...character, region: 'eu' }, now));
  assert.ok(!capturePath({ ...character, slug: '../../escape' }, now).includes('..'));
});

test('paired renders have separate SD and HD filenames', () => {
  const character = { slug: 'thè-demiurge', region: 'us', profile: { level: 28 } };
  const now = new Date('2026-12-03T12:00:00Z');
  assert.match(capturePath(character, now, 'sd'), /_LEVEL28_SD.png$/);
  assert.match(capturePath(character, now, 'hd'), /_LEVEL28_HD.png$/);
});
