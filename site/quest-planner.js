const races = {
  Human: 1, Orc: 2, Dwarf: 4, 'Night Elf': 8, Undead: 16, Tauren: 32, Gnome: 64, Troll: 128,
};
const factionRaces = { Alliance: 4294967373, Horde: 8589934770 };
const classes = {
  Warrior: 1, Paladin: 2, Hunter: 4, Rogue: 8, Priest: 16, Shaman: 64, Mage: 128, Warlock: 256, Druid: 1024,
};
// Battlegrounds, raids and trade work are not places to level by questing.
const activities = new Set([
  'Warsong Gulch', 'Arathi Basin', 'Alterac Valley', 'Darkspear Islands', 'Crafting', 'Deeprun Tram',
  'Molten Core', "Onyxia's Lair", 'Blackwing Lair', "Zul'Gurub", "Temple of Ahn'Qiraj", "Ruins of Ahn'Qiraj",
  'Naxxramas', 'Hyjal Summit',
]);

export function questChains(quests) {
  const links = new Map(quests.map(({ id }) => [id, new Set()]));
  for (const quest of quests) {
    for (const id of [...(quest.allOf ?? []), ...(quest.anyOf ?? []), quest.next, quest.parent, quest.breadcrumb]) {
      if (!links.has(id) || id === quest.id) continue;
      links.get(quest.id).add(id);
      links.get(id).add(quest.id);
    }
  }
  const chains = new Map();
  const byId = new Map(quests.map((quest) => [quest.id, quest]));
  for (const [id, neighbors] of links) {
    if (chains.has(id) || !neighbors.size) continue;
    const members = new Set([id]);
    for (const member of members) {
      for (const neighbor of links.get(member)) members.add(neighbor);
    }
    const records = [...members].map((member) => byId.get(member));
    const successorIds = new Set(records.flatMap((quest) => [quest.next, quest.breadcrumb]));
    const roots = records.filter((quest) => !quest.anyOf?.length && !quest.allOf?.length
      && !quest.parent && !successorIds.has(quest.id));
    const root = (roots.length ? roots : records).sort((a, b) => a.id - b.id)[0];
    const chain = { name: root.name, id: root.id, count: members.size };
    for (const member of members) chains.set(member, chain);
  }
  return chains;
}

const territory = {
  Alliance: new Set(['Stormwind City', 'Ironforge', 'Darnassus', 'The Stockade', 'The Hall of Thanes']),
  Horde: new Set(['Orgrimmar', 'Thunder Bluff', 'Undercity', 'Ragefire Chasm']),
};

/** Quest givers a faction can reach, leaving out those inside the other faction's capitals. */
export function reachableStarts(quest, faction) {
  const hostile = territory[faction === 'Horde' ? 'Alliance' : 'Horde'];
  return (quest.starts ?? []).filter((start) => !hostile.has(start.zone));
}

/** Highest quest level that no longer gives useful experience at this character level. */
function trivialLevel(level) {
  if (level <= 5) return 0;
  if (level < 40) return level - 5 - Math.floor(level / 10);
  if (level < 60) return level - 1 - Math.floor(level / 5);
  return 51;
}

/** True when a quest still gives good experience and is not far above the character. */
export function isOnLevel(quest, level) {
  return quest.level > trivialLevel(level) && quest.level <= level + 3;
}

/** Every quest ID a character has ever been reported to complete. */
export function completedQuestIds(character) {
  const { completed, history } = character?.questLog ?? {};
  return new Set([...(completed ?? []), ...(history ?? [])].map(({ id }) => id));
}

/** True when the quest is offered to this race, faction and class. */
export function isOfferedTo(quest, profile) {
  if (quest.classMask && !(quest.classMask & (classes[profile?.className] ?? 0))) return false;
  if (!quest.raceMask) return true;
  if (!Object.hasOwn(factionRaces, profile?.faction ?? '')) return false;
  const mask = BigInt(quest.raceMask);
  const faction = BigInt(factionRaces[profile.faction]);
  if ((mask & faction) === faction) return true;
  const race = races[profile.race];
  return !!race && (mask & BigInt(race)) !== 0n;
}

function hasSkill(quest, profile) {
  if (!quest.skill) return true;
  const [name, value] = quest.skill;
  return profile.professions?.some((profession) => profession.name === name && profession.skill >= value) ?? false;
}

/** The quest is over for good: finished, replaced by a later step, or locked out by a choice. */
export function isClosed(quest, completed) {
  return completed.has(quest.id) || completed.has(quest.next) || completed.has(quest.breadcrumb)
    || completed.has(quest.until) || !!quest.exclusive?.some((id) => completed.has(id));
}

function hasPrerequisites(quest, completed) {
  return !quest.allOf?.some((id) => !completed.has(id))
    && (!quest.anyOf?.length || quest.anyOf.some((id) => completed.has(id)))
    && (!quest.after || completed.has(quest.after));
}

function canStart(quest, character, completed) {
  const { profile } = character;
  return !quest.restricted && quest.minLevel >= 1
    && profile.level >= quest.minLevel && profile.level <= (quest.maxLevel ?? Infinity)
    && !isClosed(quest, completed) && hasPrerequisites(quest, completed)
    && hasSkill(quest, profile) && isOfferedTo(quest, profile);
}

function isPlannable(character) {
  return Array.isArray(character?.questLog?.completed) && Number.isInteger(character.profile?.level)
    && Object.hasOwn(factionRaces, character.profile.faction ?? '');
}

export function eligibleIncompleteQuests(quests, character) {
  if (!isPlannable(character)) return [];
  const completed = completedQuestIds(character);
  return quests.filter((quest) => canStart(quest, character, completed));
}

/** One-time quests worth doing now: on level, startable, and with a known way to pick them up. */
export function recommendedQuests(quests, character) {
  if (!isPlannable(character)) return [];
  const { level, faction } = character.profile;
  return eligibleIncompleteQuests(quests, character).filter((quest) => !quest.repeatable
    && !activities.has(quest.zone) && isOnLevel(quest, level)
    && (!quest.starts || !!quest.items?.length || reachableStarts(quest, faction).length > 0));
}

/** Why these characters cannot group up, or null when they can. */
export function groupConflict(group) {
  const [first] = group;
  const differs = (value) => group.some((character) => value(character) !== value(first));
  const list = (value) => [...new Set(group.map(value))].join(' and ');
  const name = (character) => character.profile?.name ?? character.name;
  if (group.length < 2) return null;
  const unsynced = group.filter((character) => !isPlannable(character));
  if (unsynced.length) return `No quest sync for ${unsynced.map(name).join(', ')}.`;
  if (differs((c) => c.region)) return 'These characters are in different regions.';
  if (differs((c) => c.profile.faction)) return 'These characters are on opposing factions.';
  if (differs((c) => c.profile.ruleset)) {
    return `These characters are on different rulesets (${list((c) => c.profile.ruleset ?? 'unknown')}).`;
  }
  const players = new Set();
  for (const { person } of group) {
    if (players.has(person)) return `${person} plays more than one of these characters.`;
    players.add(person);
  }
  return null;
}

export function questPartners(leader, characters) {
  if (!isPlannable(leader) || leader.questLog.error || !leader.profile.ruleset) return [];
  return characters.filter((character) => character.key !== leader.key
    && isPlannable(character) && !character.questLog.error && !groupConflict([leader, character]));
}

/** Quests the leader and at least one partner should both do now, with who is ready for each. */
export function sharedQuests(quests, leader, characters) {
  const partners = questPartners(leader, characters)
    // Of one person's characters, prefer the one closest in level to the leader.
    .sort((a, b) => Math.abs(a.profile.level - leader.profile.level) - Math.abs(b.profile.level - leader.profile.level));
  if (!partners.length) return [];
  const ready = partners.map((character) => ({
    character, ids: new Set(recommendedQuests(quests, character).map(({ id }) => id)),
  }));
  const results = [];
  for (const quest of recommendedQuests(quests, leader)) {
    const matches = new Map([[leader.person, leader]]);
    for (const { character, ids } of ready) {
      if (ids.has(quest.id) && !matches.has(character.person)) matches.set(character.person, character);
    }
    if (matches.size < 2) continue;
    const players = [...matches.values()];
    const distance = players.reduce((total, player) => total + Math.abs(player.profile.level - quest.level), 0) / players.length;
    results.push({ ...quest, players, distance });
  }
  return results.sort((a, b) => b.players.length - a.players.length || a.distance - b.distance || a.id - b.id);
}

/** Quests every member of the group should do now. One character gets their own recommendations. */
export function groupQuests(quests, group) {
  if (!group.length || groupConflict(group)) return [];
  return group.reduce((shared, character) => recommendedQuests(shared, character), quests);
}

/** Zones with the most quests, best first. Pass the zones worth showing, such as mapped outdoor zones. */
export function rankZones(quests, isZone) {
  const zones = new Map();
  for (const quest of quests) {
    if (!quest.zone || !isZone(quest.zone)) continue;
    if (!zones.has(quest.zone)) zones.set(quest.zone, []);
    zones.get(quest.zone).push(quest);
  }
  return [...zones].map(([name, members]) => ({ name, quests: members }))
    .sort((a, b) => b.quests.length - a.quests.length || a.name.localeCompare(b.name));
}

/** Every pair of characters that can group, with the quests they share, best first. */
export function questPairs(quests, characters) {
  const pairs = [];
  characters.forEach((first, index) => {
    for (const second of characters.slice(index + 1)) {
      if (groupConflict([first, second])) continue;
      pairs.push({ characters: [first, second], quests: groupQuests(quests, [first, second]) });
    }
  });
  return pairs.sort((a, b) => b.quests.length - a.quests.length);
}

/**
 * Unfinished quests that must be done before this one, in order. Where any one of several quests
 * is enough, the shortest route offered to the character is used.
 */
export function missingPrerequisites(quest, character, byId, completed = completedQuestIds(character), visited = new Set()) {
  if (visited.has(quest.id)) return [];
  const path = new Set(visited).add(quest.id);
  const route = (id) => {
    const step = byId.get(id);
    return step ? [...missingPrerequisites(step, character, byId, completed, path), step] : [];
  };
  const required = [...(quest.allOf ?? []), ...(quest.after ? [quest.after] : [])].filter((id) => !completed.has(id));
  const routes = required.map(route);
  if (quest.anyOf?.length && !quest.anyOf.some((id) => completed.has(id))) {
    const known = quest.anyOf.filter((id) => byId.has(id));
    const offered = known.filter((id) => isOfferedTo(byId.get(id), character.profile));
    const options = (offered.length ? offered : known).map(route).sort((a, b) => a.length - b.length);
    if (options.length) routes.push(options[0]);
  }
  return [...new Map(routes.flat().map((step) => [step.id, step])).values()];
}

/**
 * How ready a character is for a quest: done, closed, unavailable, level, prerequisite,
 * requirement or ready.
 */
export function questReadiness(quest, character, byId, completed = completedQuestIds(character)) {
  const { profile } = character;
  if (completed.has(quest.id)) return { state: 'done' };
  if (!isOfferedTo(quest, profile)) return { state: 'unavailable' };
  if (isClosed(quest, completed)) return { state: 'closed' };
  if (quest.restricted) return { state: 'requirement', detail: quest.restricted };
  if (!hasSkill(quest, profile)) return { state: 'requirement', detail: quest.skill.join(' ') };
  const steps = missingPrerequisites(quest, character, byId, completed);
  const minLevel = Math.max(quest.minLevel, ...steps.map((step) => step.minLevel));
  if (profile.level < minLevel) return { state: 'level', detail: minLevel, steps };
  if (!hasPrerequisites(quest, completed)) return { state: 'prerequisite', steps };
  return { state: 'ready', steps };
}

function place({ name, zone, x, y }) {
  const position = x == null ? '' : ` (${x.toFixed(1)}, ${y.toFixed(1)})`;
  return zone ? `${name}, ${zone}${position}` : name;
}

/** Where to pick a quest up, in words. */
export function pickupText(quest, faction) {
  const [start] = faction ? reachableStarts(quest, faction) : quest.starts ?? [];
  if (start) return place(start);
  const [item] = quest.items ?? [];
  if (item) return item.drops.length ? `${item.name}, dropped by ${place(item.drops[0])}` : `${item.name} (item)`;
  return 'Pickup unknown';
}
