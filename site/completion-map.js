import { dungeonArea } from './dungeons.js';
import { dungeonRanges, zonePositions } from './leveling-data.js';
import { completedQuestIds, eligibleIncompleteQuests, isClosed, isOfferedTo } from './quest-planner.js';
import { earnedQuests } from './quest-timeline.js';

const cities = {
  Orgrimmar: 'Kalimdor', 'Thunder Bluff': 'Kalimdor', Darnassus: 'Kalimdor',
  Undercity: 'Eastern Kingdoms', 'Stormwind City': 'Eastern Kingdoms', Ironforge: 'Eastern Kingdoms',
};
const battlegroundsAndRaids = new Set([
  'Warsong Gulch', 'Arathi Basin', 'Alterac Valley', 'Darkspear Islands', 'Molten Core', "Onyxia's Lair",
  'Blackwing Lair', "Zul'Gurub", "Temple of Ahn'Qiraj", "Ruins of Ahn'Qiraj", 'Naxxramas', 'Hyjal Summit',
]);
const dungeons = new Set(dungeonRanges.map(([name]) => dungeonArea(name)));
export const REGIONS = ['Kalimdor', 'Eastern Kingdoms', 'Dungeons', 'Battlegrounds and raids', 'Everything else'];

export function regionOf(zone) {
  if (cities[zone]) return cities[zone];
  if (dungeons.has(zone)) return 'Dungeons';
  if (battlegroundsAndRaids.has(zone)) return 'Battlegrounds and raids';
  // The world map draws Kalimdor on its left half.
  if (Object.hasOwn(zonePositions, zone)) return zonePositions[zone][0] < 748 ? 'Kalimdor' : 'Eastern Kingdoms';
  return 'Everything else';
}

/** Repeatable, holiday and profession quests have no finish line, so they are left out. */
function counts(quest) {
  return !quest.repeatable && !quest.skill && quest.zone !== 'Crafting'
    && quest.restricted !== 'special category' && quest.restricted !== 'profession';
}

/**
 * Every quest these characters can finish, by region and zone. Each quest lists who has done it,
 * who can start it now, and who still could later. A quest that is closed to a character, such as
 * the other side of a choice, is not held against them.
 */
export function completionMap(quests, characters, byId, matches = () => true) {
  const people = characters.filter(({ questLog, profile }) => Array.isArray(questLog?.completed) && profile).map((character) => {
    const { completed, history } = character.questLog;
    const records = [...new Map([...(history ?? []), ...completed].map((record) => [record.id, record])).values()];
    return {
      character,
      completed: completedQuestIds(character),
      earned: new Set(earnedQuests(records, character, byId).map(({ id }) => id)),
      ready: new Set(eligibleIncompleteQuests(quests, character).map(({ id }) => id)),
    };
  });
  const zones = new Map();
  for (const quest of quests) {
    if (!counts(quest) || !matches(quest)) continue;
    const entry = { quest, done: [], ready: [], later: [] };
    for (const { character, completed, earned, ready } of people) {
      if (!isOfferedTo(quest, character.profile)) continue;
      if (earned.has(quest.id)) entry.done.push(character);
      else if (isClosed(quest, completed)) continue;
      else entry[ready.has(quest.id) ? 'ready' : 'later'].push(character);
    }
    if (!entry.done.length && !entry.ready.length && !entry.later.length) continue;
    const name = quest.zone ?? (quest.classMask ? 'Class quests' : 'Other quests');
    if (!zones.has(name)) zones.set(name, []);
    zones.get(name).push(entry);
  }
  const summary = (entries) => ({ total: entries.length, done: entries.filter(({ done }) => done.length).length });
  const list = [...zones].map(([name, entries]) => {
    entries.sort((a, b) => a.quest.level - b.quest.level || a.quest.id - b.quest.id);
    const levels = entries.map(({ quest }) => quest.level).filter((level) => level > 0);
    return {
      name, entries, ...summary(entries),
      // The middle of the zone's quests, so one stray quest does not move it.
      low: levels[Math.floor(levels.length * 0.1)], middle: levels[Math.floor(levels.length / 2)] ?? 99,
      high: levels[Math.floor(levels.length * 0.9)],
    };
  });
  const regions = REGIONS.map((name) => {
    const members = list.filter((zone) => regionOf(zone.name) === name)
      .sort((a, b) => a.middle - b.middle || a.name.localeCompare(b.name));
    return { name, zones: members, ...summary(members.flatMap(({ entries }) => entries)) };
  }).filter((region) => region.zones.length);
  return { regions, ...summary(list.flatMap(({ entries }) => entries)) };
}
