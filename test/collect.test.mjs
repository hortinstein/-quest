import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armoryUrl, collect, extractCharacter, parseWatched } from '../scripts/collect.mjs';

const sleep = async () => {};

const character = (level, extra = {}) => ({
  name: 'Thè',
  surname: 'Demiurge',
  level,
  averageItemLevel: 4,
  class: { name: 'Priest' },
  race: { name: 'Undead' },
  faction: { name: 'Horde' },
  ruleset: { name: 'PvP' },
  pvp: { honorableKills: { value: 0 } },
  lastUpdatedTimestamp: { iso8601: '2026-11-09T02:40:51Z' },
  professions: {
    primaries: [{ name: 'Tailoring', tiers: [{ skillPoints: 41, maxSkillPoints: 75 }] }],
    secondaries: [],
  },
  ...extra,
});

const page = (c) =>
  new Response(`<html><script>var characterProfileInitialState = ${JSON.stringify({ character: c })};\n</script></html>`);

function site(handler) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return handler(String(url));
  };
  return { fetchImpl, calls };
}

const entries = parseWatched('Alex, Thè Demiurge');
const run = (fetchImpl, previous, iso) => collect({ entries, previous, fetchImpl, sleep, now: new Date(iso) });

test('seeds gear captures for existing characters, captures level differences only, and keeps history', async () => {
  const existing = (await run(site(() => page(character(10))).fetchImpl, null, '2026-01-01T00:00:00Z')).data;
  const levels = [];
  const captureGear = async (c) => {
    levels.push(c.profile.level);
    return `screenshots/test/level${c.profile.level}.png`;
  };
  const capture = async (level, previous, extra = {}) => (await collect({
    entries, previous, fetchImpl: site(() => page(character(level, extra))).fetchImpl,
    sleep, captureGear, now: new Date('2026-01-02T00:00:00Z'),
  })).data;
  const seeded = await capture(10, existing);
  assert.deepEqual(seeded.characters[0].gearCaptures, [{
    t: '2026-01-02T00:00:00.000Z', level: 10, path: 'screenshots/test/level10.png',
  }]);
  const same = await capture(10, seeded, { averageItemLevel: 99 });
  const up = await capture(12, same);
  const down = await capture(11, up);
  assert.deepEqual(levels, [10, 12, 11]);
  assert.deepEqual(down.characters[0].gearCaptures.map((c) => c.level), [10, 12, 11]);
});

test('failed screenshots preserve profile data and retry even without another level change', async () => {
  const options = { entries, sleep, fetchImpl: site(() => page(character(10))).fetchImpl };
  const failed = await collect({ ...options, previous: null, captureGear: async () => { throw new Error('model unavailable'); } });
  assert.equal(failed.capturesFailed, 1);
  assert.equal(failed.data.characters[0].profile.level, 10);
  assert.match(failed.data.characters[0].captureError, /model unavailable/);
  assert.equal(failed.data.characters[0].gearCaptures, undefined);
  const retried = await collect({ ...options, previous: failed.data, captureGear: async () => 'screenshots/test.png' });
  assert.equal(retried.capturesFailed, 0);
  assert.equal(retried.data.characters[0].captureError, null);
  assert.equal(retried.data.characters[0].gearCaptures.length, 1);
});

test('failed armory lookups never trigger a screenshot', async () => {
  const result = await collect({ entries, previous: null, sleep,
    fetchImpl: site(() => new Response('', { status: 404 })).fetchImpl,
    captureGear: async () => { assert.fail('must not capture a failed lookup'); },
  });
  assert.equal(result.failed, 1);
  assert.equal(result.capturesFailed, 0);
});

test('parses comments, optional region and duplicates', () => {
  const parsed = parseWatched('# note\n\nA, One Two\nA, One Two\nB, Three Four, EU\n');
  assert.deepEqual(parsed.map((e) => [e.slug, e.region]), [['one-two', 'us'], ['three-four', 'eu']]);
  assert.throws(() => parseWatched('only-a-person'), /line 1/);
  assert.throws(() => parseWatched('A, B C, mars'), /unknown region/);
});

test('builds the armory URL with an encoded slug', () => {
  assert.equal(
    armoryUrl('us', entries[0].slug),
    'https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/th%C3%A8-demiurge',
  );
});

test('extracts embedded state and rejects pages without it', () => {
  const html = 'x var characterProfileInitialState = {"character":{"level":3,"note":"a;b"}};\n</script> y';
  assert.equal(extractCharacter(html).level, 3);
  assert.equal(extractCharacter('<html></html>'), null);
  assert.equal(extractCharacter('var characterProfileInitialState = {bad};\n</script>'), null);
});

test('maps the armory fields', async () => {
  const { data } = await run(site(() => page(character(12))).fetchImpl, null, '2026-01-01T00:00:00Z');
  const { profile, snapshots, status } = data.characters[0];
  assert.equal(status, 'ok');
  assert.equal(profile.name, 'Thè Demiurge');
  assert.equal(profile.className, 'Priest');
  assert.deepEqual(profile.professions, [{ name: 'Tailoring', skill: 41, max: 75 }]);
  assert.deepEqual(snapshots, [
    { t: '2026-01-01T00:00:00.000Z', level: 12, itemLevel: 4, honorableKills: 0, skills: { Tailoring: 41 } },
  ]);
});

test('keeps firstSeen and only stores snapshots that changed', async () => {
  const same = site(() => page(character(10))).fetchImpl;
  const first = (await run(same, null, '2026-01-01T00:00:00Z')).data;
  const second = (await run(same, first, '2026-01-02T00:00:00Z')).data;
  const third = (await run(site(() => page(character(14))).fetchImpl, second, '2026-01-03T00:00:00Z')).data;

  const [c] = third.characters;
  assert.equal(c.firstSeen, '2026-01-01T00:00:00.000Z');
  assert.equal(c.lastSeen, '2026-01-03T00:00:00.000Z');
  assert.deepEqual(c.snapshots.map((s) => s.level), [10, 14]);
  assert.equal(c.slot, 0);
  assert.equal(c.stats.levelsGained, 4);
  assert.equal(c.stats.levelsPerDay, 2);
});

test('tracks skill changes at the same level and counts skills learned later', async () => {
  const skilled = (primaries) =>
    site(() => page(character(10, { professions: { primaries, secondaries: [] } }))).fetchImpl;
  const tailoring = (skillPoints) => ({ name: 'Tailoring', tiers: [{ skillPoints, maxSkillPoints: 75 }] });
  const cooking = { name: 'Cooking', tiers: [{ skillPoints: 7, maxSkillPoints: 75 }] };

  const first = (await run(skilled([tailoring(40)]), null, '2026-01-01T00:00:00Z')).data;
  const same = (await run(skilled([tailoring(40)]), first, '2026-01-02T00:00:00Z')).data;
  const raised = (await run(skilled([tailoring(52)]), same, '2026-01-03T00:00:00Z')).data;
  const learned = (await run(skilled([tailoring(52), cooking]), raised, '2026-01-04T00:00:00Z')).data;

  const [c] = learned.characters;
  assert.deepEqual(c.snapshots.map((s) => s.skills), [
    { Tailoring: 40 },
    { Tailoring: 52 },
    { Tailoring: 52, Cooking: 7 },
  ]);
  assert.deepEqual(c.stats.skillsGained, { Tailoring: 12, Cooking: 0 });
});

test('history from before skills were tracked gains them on the next run', async () => {
  const previous = (await run(site(() => page(character(10))).fetchImpl, null, '2026-01-01T00:00:00Z')).data;
  delete previous.characters[0].snapshots[0].skills;
  const { data } = await run(site(() => page(character(10))).fetchImpl, previous, '2026-01-02T00:00:00Z');
  assert.equal(data.characters[0].snapshots.length, 2);
  assert.deepEqual(data.characters[0].stats.skillsGained, { Tailoring: 0 });
});

test('a failed lookup keeps the history and reports the problem', async () => {
  const first = (await run(site(() => page(character(10))).fetchImpl, null, '2026-01-01T00:00:00Z')).data;
  const { data, failed } = await run(site(() => new Response('', { status: 500 })).fetchImpl, first, '2026-01-02T00:00:00Z');
  const [c] = data.characters;
  assert.equal(failed, 1);
  assert.equal(c.status, 'error');
  assert.match(c.message, /spelling/);
  assert.equal(c.snapshots.length, 1);
  assert.equal(c.profile.level, 10);
  assert.equal(c.lastSeen, '2026-01-01T00:00:00.000Z');
});

test('a page without character data is a failure, not an empty snapshot', async () => {
  const { data, failed } = await run(site(() => new Response('<html></html>')).fetchImpl, null, '2026-01-01T00:00:00Z');
  assert.equal(failed, 1);
  assert.match(data.characters[0].message, /format/);
  assert.equal(data.characters[0].snapshots.length, 0);
});

test('retries transient failures', async () => {
  let attempts = 0;
  const flaky = site(() => (++attempts < 3 ? new Response('', { status: 503 }) : page(character(10))));
  assert.equal((await run(flaky.fetchImpl, null, '2026-01-01T00:00:00Z')).failed, 0);
  assert.equal(attempts, 3);
});

test('colour slots survive removing a character, and unwatched history is kept', async () => {
  const both = parseWatched('A, One X\nB, Two X');
  const fetchImpl = site(() => page(character(10))).fetchImpl;
  const first = (await collect({ entries: both, previous: null, fetchImpl, sleep })).data;
  const { data } = await collect({ entries: [both[1]], previous: first, fetchImpl, sleep });
  assert.deepEqual(data.characters.map((c) => [c.name, c.slot, c.watched]), [
    ['One X', 0, false],
    ['Two X', 1, true],
  ]);
});

test('refreshes a legacy render once for paired SD/HD mode and retries failures at the same level', async () => {
  const options = { entries, sleep, fetchImpl: site(() => page(character(10))).fetchImpl };
  const legacy = await collect({ ...options, captureGear: async () => 'legacy.png' });
  const failed = await collect({
    ...options, previous: legacy.data, gearRenderMode: 'sd-hd',
    captureGear: async () => { throw new Error('SD not ready'); },
  });
  assert.equal(failed.capturesFailed, 1);
  assert.equal(failed.data.characters[0].gearCaptures.length, 1);
  const refreshed = await collect({
    ...options, previous: failed.data, gearRenderMode: 'sd-hd',
    captureGear: async () => ({ path: 'sd.png', variants: { sd: 'sd.png', hd: 'hd.png' } }),
  });
  assert.equal(refreshed.data.characters[0].gearCaptures.at(-1).renderMode, 'sd-hd');
  assert.deepEqual(refreshed.data.characters[0].gearCaptures.at(-1).variants, { sd: 'sd.png', hd: 'hd.png' });
  const unchanged = await collect({
    ...options, previous: refreshed.data, gearRenderMode: 'sd-hd',
    captureGear: async () => { assert.fail('SD at this level was already captured'); },
  });
  assert.equal(unchanged.data.characters[0].gearCaptures.length, 2);
});

test('level 60 tracks item and enchant changes against the last saved pair', async () => {
  const legacy = { level: 60, path: 'old.png', renderMode: 'sd-hd' };
  const previous = { characters: [{ key: entries[0].key, snapshots: [], gearCaptures: [legacy] }] };
  const history = previous.characters[0].gearCaptures;
  let attempts = 0;
  const check = (gear, fail = false) => collect({
    entries, previous, sleep, gearRenderMode: 'sd-hd',
    fetchImpl: site(() => page(character(60, { gear }))).fetchImpl,
    captureGear: async (_, now, expected) => {
      attempts++;
      assert.ok(expected);
      if (fail) throw new Error('HD failed');
      const sd = attempts + '_SD.png';
      return { path: sd, variants: { sd, hd: attempts + '_HD.png' } };
    },
  });
  const chest = { item: { id: 12108 } };
  const initial = { chest, weapon: { id: 12969 } };
  await check(initial);
  assert.equal(history.length, 2);
  assert.deepEqual(history[1].changedSlots, []);
  await check({ weapon: { id: 12969, durability: 3, enchantments: [
    { enchantment_id: 1703, enchantment_slot: { type: 'TEMPORARY' } },
  ] }, chest });
  for (const missing of [undefined, {}, { chest, weapon: {} }]) await check(missing);
  assert.equal(attempts, 1);
  const swap = { chest, weapon: { id: 13983 } };
  assert.equal((await check(swap, true)).capturesFailed, 1);
  assert.equal(history.length, 2);
  await check(swap);
  assert.deepEqual(history.at(-1).changedSlots, ['weapon']);
  assert.equal(history.at(-1).variants.hd, '3_HD.png');
  await check(swap);
  assert.equal(attempts, 3);
  const enchanted = { ...chest, enchantments: [{ enchantment_id: 101, enchantment_slot: { type: 'PERMANENT' } }] };
  await check({ ...swap, chest: enchanted });
  assert.deepEqual(history.at(-1).changedSlots, ['chest']);
  await check({ chest: enchanted });
  assert.deepEqual(history.at(-1).changedSlots, ['weapon']);
  await check(initial);
  assert.deepEqual(history.at(-1).changedSlots, ['chest', 'weapon']);
  assert.deepEqual(history[0], { level: 60, path: 'old.png', renderMode: 'sd-hd' });
});

test('leveling captures still happen once per observed level including reaching 60', async () => {
  let previous;
  const captured = [];
  for (const [level, id] of [[59, 1], [59, 2], [60, 2], [60, 2], [60, 3]]) {
    previous = (await collect({
      entries, previous, sleep, fetchImpl: site(() => page(character(level, { gear: { chest: { id } } }))).fetchImpl,
      captureGear: async () => { captured.push([level, id]); return 'test.png'; },
    })).data;
  }
  assert.deepEqual(captured, [[59, 1], [60, 2], [60, 3]]);
});
