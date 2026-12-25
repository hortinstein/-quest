import { el, questLink } from './dom.js';
import { rewardProgress, setupRewardTable } from './reward-table.js';

/**
 * Bags from quest rewards: item ID, name, slots, kind, and the quests that give it. Several quests
 * on one line are versions of the same quest, for each faction or reputation level.
 *
 * Quests come from QuestieDB's item records, slots from the Forever client's ItemSparse table
 * (build 1.60.1.71619). QuestieDB has no quest for Hyjal Postal Satchel or Big Bauble Bag, so
 * those come from published guides. The client table lacks Red Bag and Ban'ethil Quiver, so their
 * slots come from Wowhead.
 */
export const bagRewards = [
  [918, 'Deviate Hide Pack', 10, 'Bag', [1486]],
  [1537, "Old Blanchy's Feed Pouch", 8, 'Bag', [151]],
  [1729, 'Gunnysack of the Night Watch', 10, 'Bag', [58]],
  [2082, "Wizbang's Gunnysack", 8, 'Bag', [1003]],
  [3343, "Captain Sander's Booty Bag", 8, 'Bag', [140]],
  [3352, 'Ooze-covered Bag', 10, 'Bag', [470]],
  [3573, 'Hunting Quiver', 10, 'Quiver', [531]],
  [3574, 'Hunting Ammo Sack', 10, 'Ammo pouch', [531]],
  [3604, 'Bandolier of the Night Watch', 12, 'Ammo pouch', [58]],
  [3605, 'Quiver of the Night Watch', 12, 'Quiver', [58]],
  [9587, 'Thawpelt Sack', 14, 'Bag', [2439, 2440]],
  [10959, 'Demon Hide Sack', 16, 'Bag', [3628]],
  [11324, "Explorer's Knapsack", 14, 'Bag', [626]],
  [11845, 'Handmade Leather Bag', 6, 'Bag', [791]],
  [18714, 'Ancient Sinew Wrapped Lamina', 18, 'Quiver', [7634]],
  [19291, 'Darkmoon Storage Box', 14, 'Bag', [7934]],
  [22243, 'Small Soul Pouch', 14, 'Soul bag', [1474, 1513, 1739]],
  [22244, 'Box of Souls', 16, 'Soul bag', [1795]],
  [22679, 'Supply Bag', 18, 'Bag', [9221, 9223, 9226, 9227]],
  [221498, 'Old Toolbox', 12, 'Bag', [79192]],
  [226697, 'Red Bag', 16, 'Bag', [84146]],
  [256935, 'Simple Leather Satchel', 6, 'Bag', [92515]],
  [260307, 'Hyjal Postal Satchel', 18, 'Bag', [93269]],
  [270017, 'Hunting Satchel', 10, 'Bag', [531]],
  [274926, 'Matriarch Quiver', 14, 'Quiver', [96109]],
  [276891, 'Spidersilk Pouch', 12, 'Bag', [96260]],
  [276892, 'Spidersilk Sack', 10, 'Reagent bag', [96260]],
  [277200, 'Scorched Leather Pouch', 6, 'Bag', [95805]],
  [277332, 'Scuffed Shipping Crate', 8, 'Bag', [97253]],
  [277977, 'Canvas Latchbag', 6, 'Bag', [97277]],
  [279936, 'Book Bag', 6, 'Bag', [91775]],
  [279939, 'Collecting Basket', 6, 'Bag', [86784]],
  [280088, 'Soft Saber Sack', 6, 'Bag', [87288]],
  [282286, "Shipwright's Satchel", 6, 'Reagent bag', [97926]],
  [286734, "Ban'ethil Quiver", 10, 'Quiver', [99053]],
  [294110, 'Big Bauble Bag', 22, 'Bag', [99602]],
].map(([id, name, slots, kind, quests]) => ({ id, name, slots, kind, quests }));

/** One row per quest, biggest bag first, with each character's progress. */
export function bagQuests(characters, byId) {
  const rows = new Map();
  for (const bag of bagRewards) {
    const quests = bag.quests.map((id) => byId.get(id)).filter(Boolean);
    if (!quests.length) continue;
    const key = bag.quests.join();
    if (!rows.has(key)) rows.set(key, { quests, bags: [] });
    rows.get(key).bags.push(bag);
  }
  return [...rows.values()].map(({ quests, bags }) => ({
    bags: bags.sort((a, b) => b.slots - a.slots),
    ...rewardProgress(quests, characters, byId),
  })).sort((a, b) => b.bags[0].slots - a.bags[0].slots || a.quest.level - b.quest.level);
}

const bagText = ({ slots, kind }) => `${slots} slots${kind === 'Bag' ? '' : ` · ${kind}`}`;

export function setupBags(characters) {
  return setupRewardTable('bags', characters, {
    build: (byId) => bagQuests(characters, byId),
    reward: ({ bags }) => bags.flatMap((bag) => [el('strong', { textContent: bag.name }), el('span', { textContent: bagText(bag) })]),
    summary: (offered, ready) => `${offered.length} bag quests are open to these characters. ${ready} can be picked up now by at least one of them.`,
    onRows(rows) {
      const others = document.getElementById('bags-others');
      const rest = rows.filter((row) => !row.offered);
      others.hidden = !rest.length;
      others.replaceChildren(el('summary', { textContent: `${rest.length} more for another faction or class` }),
        el('ul', {}, ...rest.map(({ bags, quest }) => el('li', {},
          `${bags.map((bag) => `${bag.name} (${bagText(bag)})`).join(', ')}: `, questLink(quest), `, level ${quest.level}`))));
    },
  });
}
