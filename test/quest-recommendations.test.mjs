import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { worthDoing, worthDoingQuests } from '../site/worth-doing.js';
import { bagQuests } from '../site/bags.js';
import { completionMap } from '../site/completion-map.js';
import { planDungeon } from '../site/dungeon-plan.js';
import { dungeonRanges, dungeonEntrances } from '../site/leveling-data.js';
import {
  groupConflict, groupQuests, isOnLevel, missingPrerequisites, questReadiness, recommendedQuests, sharedQuests,
} from '../site/quest-planner.js';
import { activityGrid, questTimeline } from '../site/quest-timeline.js';

const catalog = JSON.parse(gunzipSync(readFileSync(new URL('../site/data/quest-catalog.json.gz', import.meta.url))));
const start = { name: 'Giver', zone: 'The Barrens', x: 10, y: 20 };
const base = { name: 'Quest', zone: 'The Barrens', level: 20, minLevel: 10, starts: [start] };
const player = (key, level, profile = {}, done = []) => ({
  key, person: key, region: 'us', name: key, snapshots: [],
  profile: { name: key, level, faction: 'Horde', race: 'Orc', className: 'Warrior', ruleset: 'PvP', ...profile },
  questLog: { completed: done.map((id) => ({ id })) },
});
const ids = (quests) => quests.map(({ id }) => id);

test('recommends only quests near the character level', () => {
  assert.ok(isOnLevel({ level: 35 }, 35));
  assert.ok(!isOnLevel({ level: 27 }, 35));
  assert.ok(!isOnLevel({ level: 39 }, 35));
  assert.deepEqual(ids(recommendedQuests([
    { ...base, id: 1 }, { ...base, id: 2, level: 5 }, { ...base, id: 3, level: 30 },
    { ...base, id: 4, starts: [] }, { ...base, id: 5, repeatable: true },
    { ...base, id: 6, starts: [{ ...start, zone: 'Stormwind City' }] },
  ], player('a', 20))), [1]);
});

test('offers class quests to the right class and professions at the right skill', () => {
  const quests = [{ ...base, id: 1, classMask: 1 }, { ...base, id: 2, classMask: 128 }, { ...base, id: 3, skill: ['Cooking', 50] }];
  assert.deepEqual(ids(recommendedQuests(quests, player('a', 20))), [1]);
  assert.deepEqual(ids(recommendedQuests(quests, player('b', 20, {
    className: 'Mage', professions: [{ name: 'Cooking', skill: 60 }],
  }))), [2, 3]);
});

test('groups must match in level, ruleset and person', () => {
  const quests = [{ ...base, id: 1 }];
  const [low, high] = [player('low', 20), player('high', 39)];
  assert.deepEqual(groupQuests(quests, [low, high]), []);
  assert.deepEqual(ids(groupQuests(quests, [low, player('friend', 21)])), [1]);
  assert.match(groupConflict([low, player('pve', 20, { ruleset: 'Normal' })]), /rulesets \(PvP and Normal\)/);
  assert.match(groupConflict([low, { ...player('alt', 20), person: 'low' }]), /more than one/);
  const near = { ...player('near', 21), person: 'friend' };
  const far = { ...player('far', 22), person: 'friend' };
  assert.deepEqual(sharedQuests(quests, low, [low, far, near])[0].players.map(({ key }) => key), ['low', 'near']);
});

test('prerequisites are listed in order, skipping branches for others', () => {
  const quests = [
    { ...base, id: 1 }, { ...base, id: 2, anyOf: [1] }, { ...base, id: 3, raceMask: 4294967373 },
    { ...base, id: 4, anyOf: [3, 2] }, { ...base, id: 5, allOf: [6] }, { ...base, id: 6, allOf: [5] },
  ];
  const byId = new Map(quests.map((quest) => [quest.id, quest]));
  assert.deepEqual(ids(missingPrerequisites(byId.get(4), player('a', 20), byId)), [1, 2]);
  assert.equal(questReadiness(byId.get(4), player('a', 20, {}, [2]), byId).state, 'ready');
  assert.ok(missingPrerequisites(byId.get(5), player('a', 20), byId).length < 3, 'loops end');
});

test('dungeon prep sorts quests by what to do first', () => {
  const at = (zone) => ({ ...start, zone });
  const quests = [
    { ...base, id: 1, zone: 'Dungeon', starts: [at('Orgrimmar')] },
    { ...base, id: 2, zone: 'Dungeon', starts: [at('Orgrimmar'), at('Durotar')] },
    { ...base, id: 3, zone: 'Dungeon', anyOf: [90] },
    { ...base, id: 4, zone: 'Dungeon', starts: [{ name: 'Prisoner', zone: 'Dungeon' }] },
    { ...base, id: 5, zone: 'Dungeon', minLevel: 40 },
    { ...base, id: 6, zone: 'Dungeon', anyOf: [1] },
    { ...base, id: 7, zone: 'Dungeon' },
  ];
  const byId = new Map([...quests, { ...base, id: 90 }].map((quest) => [quest.id, quest]));
  const plan = planDungeon(quests, [player('a', 20, {}, [7])], byId);
  assert.deepEqual(plan.stops.map(({ zone, quests: list }) => [zone, ids(list.map(({ quest }) => quest))]), [['Orgrimmar', [1, 2]]]);
  for (const [key, id] of [['leadIns', 3], ['inside', 4], ['later', 5], ['followUps', 6]]) {
    assert.deepEqual(plan[key].map(({ quest }) => quest.id), [id], key);
  }
});

test('timeline merges players, keeps level-ups and drops completions the character could not earn', () => {
  const t = '2026-12-01T12:00:00Z';
  const byId = new Map([[1, { ...base, id: 1 }], [2, { ...base, id: 2, raceMask: 4294967373 }]]);
  const make = (key) => ({
    ...player(key, 20), snapshots: [{ t: '2026-11-30T12:00:00Z', level: 19 }, { t, level: 20 }],
    questLog: { history: [{ id: 1, firstSeen: t }, { id: 2, firstSeen: t }, { id: 9, name: 'Old', firstSeen: null }] },
  });
  const { days, before } = questTimeline([make('a'), make('b')], byId);
  assert.equal(days.length, 1);
  assert.deepEqual(days[0].quests.map(({ id, characters }) => [id, characters.length]), [[1, 2]]);
  assert.deepEqual(days[0].levels.map(({ to }) => to), [20, 20]);
  assert.deepEqual(ids(before), [9]);
});

test('catalog files dungeon quests under their dungeon and knows the givers', () => {
  const byId = new Map(catalog.map((quest) => [quest.id, quest]));
  assert.equal(byId.get(2841).zone, 'Gnomeregan');
  assert.equal(byId.get(1221).zone, 'Razorfen Kraul');
  assert.equal(byId.get(94968).zone, "Krol'dok Stronghold");
  assert.equal(byId.get(1144).restricted, undefined, 'escort quests are not restricted');
  const forever = catalog.filter(({ id }) => id > 91000);
  assert.ok(forever.filter(({ starts, items }) => starts.length || items).length > forever.length * 0.95);
  for (const [name] of dungeonRanges) assert.ok(dungeonEntrances[name], name);
});

test('activity grid covers every day per character and respects filters', () => {
  const at = (day) => `2026-12-0${day}T12:00:00Z`;
  const make = (key, history, firstSeen) => ({
    ...player(key, 20), firstSeen, questLog: { updatedAt: at(4), completed: [], history },
  });
  const byId = new Map([[1, { ...base, id: 1 }], [2, { ...base, id: 2, zone: 'Durotar' }]]);
  const people = [
    make('a', [{ id: 1, firstSeen: at(1) }, { id: 2, firstSeen: at(3) }], at(1)),
    make('b', [{ id: 9, firstSeen: null }], at(3)),
  ];
  const { days, rows } = activityGrid(people, byId);
  assert.equal(days.length, 4);
  assert.deepEqual(rows[0].cells.map(({ quests }) => quests.length), [1, 0, 1, 0]);
  assert.deepEqual(rows[1].cells.map(({ tracked }) => tracked), [false, false, true, true]);
  const filtered = activityGrid(people, byId, ({ zone }) => zone === 'Durotar').rows[0];
  assert.deepEqual(filtered.cells.map(({ quests }) => quests.length), [0, 0, 1, 0]);
  assert.deepEqual(activityGrid([player('c', 20)]), { days: [], rows: [] });
});

test('completion map counts each finishable quest once, by region and zone', () => {
  const quests = [
    { ...base, id: 1 }, { ...base, id: 2, exclusive: [3] }, { ...base, id: 3, exclusive: [2] },
    { ...base, id: 4, minLevel: 40 }, { ...base, id: 5, raceMask: 4294967373 }, { ...base, id: 6, repeatable: true },
    { ...base, id: 7, zone: 'Westfall' }, { ...base, id: 8, zone: 'Gnomeregan' }, { ...base, id: 9, zone: undefined, classMask: 1 },
  ];
  const byId = new Map(quests.map((quest) => [quest.id, quest]));
  const [a, b] = [player('a', 20, {}, [1, 2, 5]), player('b', 20, {}, [1, 3])];
  const map = completionMap(quests, [a], byId);
  assert.deepEqual([map.done, map.total], [2, 6]);
  assert.deepEqual(map.regions.map(({ name, zones }) => [name, zones.map((zone) => zone.name)]), [
    ['Kalimdor', ['The Barrens']], ['Eastern Kingdoms', ['Westfall']], ['Dungeons', ['Gnomeregan']], ['Everything else', ['Class quests']],
  ]);
  const barrens = map.regions[0].zones[0].entries;
  assert.deepEqual(barrens.map(({ quest, done, later }) => [quest.id, done.length, later.length]), [[1, 1, 0], [2, 1, 0], [4, 0, 1]]);
  const both = completionMap(quests, [a, b], byId).regions[0].zones[0].entries;
  assert.deepEqual(both.map(({ quest, done }) => [quest.id, done.length]), [[1, 2], [2, 1], [3, 1], [4, 0]]);
});

test('bag quests show each character their own version and hide none that apply', () => {
  const alliance = 4294967373;
  const horde = 8589934770;
  const quests = [
    { ...base, id: 2439, raceMask: alliance }, { ...base, id: 2440, raceMask: horde, minLevel: 40 },
    { ...base, id: 1486 }, { ...base, id: 151, raceMask: alliance },
  ];
  const rows = bagQuests([player('a', 20, {}, [1486, 2439]), player('b', 45)], new Map(quests.map((quest) => [quest.id, quest])));
  // The Alliance version is marked complete too, but does not count for a Horde character.
  assert.deepEqual(rows.map(({ bags, quest, offered, progress }) => [bags[0].name, quest.id, offered, progress.map(({ state }) => state)]), [
    ['Thawpelt Sack', 2440, true, ['level', 'ready']],
    ['Deviate Hide Pack', 1486, true, ['done', 'ready']],
    ["Old Blanchy's Feed Pouch", 151, false, ['unavailable', 'unavailable']],
  ]);
});

test('worth doing lists quests by required level with each character\'s progress', () => {
  const quests = [{ ...base, id: 2770, minLevel: 40 }, { ...base, id: 79976, minLevel: 14, allOf: [79975] }, { ...base, id: 79975, minLevel: 14 }];
  const rows = worthDoingQuests([player('a', 20), player('b', 45, {}, [79975, 79976])], new Map(quests.map((quest) => [quest.id, quest])));
  assert.deepEqual(rows.map(({ reward, progress }) => [reward, progress.map(({ state }) => state)]), [
    ['Cozy Sleeping Bag', ['prerequisite', 'done']], ['Carrot on a Stick', ['level', 'ready']],
  ]);
  assert.equal(new Set(worthDoing.map(({ quest }) => quest)).size, worthDoing.length);
});
