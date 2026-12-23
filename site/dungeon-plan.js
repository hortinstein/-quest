import { completedQuestIds, questReadiness, reachableStarts } from './quest-planner.js';

/**
 * Sorts a dungeon's quests into what the party should do before entering:
 * - stops: quests to pick up now, grouped into as few zones as possible
 * - leadIns: quests that need other quests finished first, with those steps in order
 * - inside: quests that start in the dungeon or from a drop
 * - followUps: quests that open after another quest from this dungeon
 * - later: quests nobody can take yet, with the reason
 */
export function planDungeon(quests, party, byId) {
  const plan = { stops: [], leadIns: [], inside: [], followUps: [], later: [] };
  const completed = new Map(party.map((character) => [character, completedQuestIds(character)]));
  const poolIds = new Set(quests.map(({ id }) => id));
  const dungeonZones = new Set(quests.map(({ zone }) => zone));
  const pickups = [];
  for (const quest of [...quests].sort((a, b) => a.level - b.level || a.id - b.id)) {
    const members = party.map((character) => ({
      character, ...questReadiness(quest, character, byId, completed.get(character)),
    })).filter(({ state }) => !['done', 'unavailable', 'closed'].includes(state));
    if (!members.length) continue;
    const able = members.filter(({ state }) => state === 'ready' || state === 'prerequisite');
    if (!able.length) {
      plan.later.push({ quest, members });
      continue;
    }
    // Someone who can take it now decides where it goes. Others may still need the lead-in.
    if (!able.some(({ state }) => state === 'ready')) {
      const steps = [...new Map(able.flatMap((member) => member.steps).map((step) => [step.id, step])).values()];
      const outside = steps.filter(({ id }) => !poolIds.has(id));
      if (outside.length || !steps.length) plan.leadIns.push({ quest, members, steps });
      else plan.followUps.push({ quest, members, steps });
      continue;
    }
    const starts = reachableStarts(quest, party[0]?.profile?.faction)
      .filter((start) => start.x != null && !dungeonZones.has(start.zone));
    if (starts.length) pickups.push({ quest, members, starts });
    else plan.inside.push({ quest, members });
  }

  // Visit the zone that covers the most remaining quests first.
  let remaining = pickups;
  while (remaining.length) {
    const counts = new Map();
    for (const { starts } of remaining) {
      for (const zone of new Set(starts.map((start) => start.zone))) counts.set(zone, (counts.get(zone) ?? 0) + 1);
    }
    const [zone] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const here = remaining.filter(({ starts }) => starts.some((start) => start.zone === zone));
    plan.stops.push({
      zone,
      quests: here.map(({ quest, members, starts }) => ({
        quest, members, start: starts.find((start) => start.zone === zone),
      })).sort((a, b) => a.start.name.localeCompare(b.start.name)),
    });
    remaining = remaining.filter((entry) => !here.includes(entry));
  }
  return plan;
}
