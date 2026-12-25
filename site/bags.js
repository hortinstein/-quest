import { el, questLink } from './dom.js';
import { loadQuestCatalog } from './quest-catalog.js';
import { isOfferedTo, pickupText, questReadiness } from './quest-planner.js';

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

/**
 * One row per quest, biggest bag first, with each character's progress. `offered` is false when
 * none of the characters can ever take the quest.
 */
export function bagQuests(characters, byId) {
  const rows = new Map();
  for (const bag of bagRewards) {
    const quests = bag.quests.map((id) => byId.get(id)).filter(Boolean);
    if (!quests.length) continue;
    const key = bag.quests.join();
    if (!rows.has(key)) rows.set(key, { quests, bags: [] });
    rows.get(key).bags.push(bag);
  }
  return [...rows.values()].map(({ quests, bags }) => {
    const progress = characters.map((character) => {
      const available = quests.filter((quest) => character.profile && isOfferedTo(quest, character.profile));
      if (!available.length) return { state: 'unavailable' };
      if (!Array.isArray(character.questLog?.completed)) return { state: 'unknown', quest: available[0] };
      const results = available.map((quest) => ({ quest, ...questReadiness(quest, character, byId) }));
      return results.find(({ state }) => state === 'done') ?? results.find(({ state }) => state === 'ready') ?? results[0];
    });
    bags.sort((a, b) => b.slots - a.slots);
    return {
      bags, progress,
      quest: progress.find(({ quest }) => quest)?.quest ?? quests[0],
      offered: progress.some(({ state }) => state !== 'unavailable'),
    };
  }).sort((a, b) => b.bags[0].slots - a.bags[0].slots || a.quest.level - b.quest.level);
}

const bagText = ({ slots, kind }) => `${slots} slots${kind === 'Bag' ? '' : ` · ${kind}`}`;

function progressCell({ state, detail, steps, quest }, character, chainStart) {
  const cell = el('td');
  const first = steps?.length ? `${steps.length} quest${steps.length === 1 ? '' : 's'} first` : '';
  const [text, more] = {
    done: ['✓ Done'],
    ready: ['Ready'],
    level: [`Level ${detail}`, first],
    prerequisite: [first || 'Earlier quest first'],
    requirement: [detail === 'reputation' ? 'Needs reputation' : detail === 'special category' ? 'During the Faire' : `Needs ${detail}`,
      character.profile.level < quest?.minLevel ? `Level ${quest.minLevel}` : ''],
    closed: ['No longer offered'],
    unknown: ['No sync'],
  }[state] ?? ['—'];
  if (state === 'unavailable') cell.setAttribute('aria-label', 'Not offered');
  cell.dataset.progress = state === 'done' ? 'done' : state === 'ready' ? 'partial' : 'none';
  cell.append(text);
  if (more) cell.append(el('span', { textContent: more }));
  // The quest column names the start of the chain, so only mention a later step.
  if (steps?.length && steps[0].id !== chainStart?.id) cell.append(el('span', {}, 'Next: ', questLink(steps[0])));
  return cell;
}

export async function setupBags(characters) {
  const status = document.getElementById('bags-status');
  const retry = document.getElementById('bags-retry');
  const table = document.getElementById('bags-table');
  const others = document.getElementById('bags-others');
  retry.addEventListener('click', load);
  document.getElementById('bags-head').append(...characters.map((character) => el('th', { scope: 'col' },
    character.profile?.name ?? character.name,
    el('span', { textContent: `${character.person}${character.profile?.level ? ` · level ${character.profile.level}` : ''}` }))));

  async function load() {
    retry.hidden = true;
    status.textContent = 'Loading the quest catalog…';
    let catalog;
    try {
      catalog = await loadQuestCatalog();
    } catch {
      status.textContent = 'Could not load the quest catalog.';
      retry.hidden = false;
      return;
    }
    const rows = bagQuests(characters, new Map(catalog.map((quest) => [quest.id, quest])));
    const offered = rows.filter((row) => row.offered);
    const ready = offered.filter(({ progress }) => progress.some(({ state }) => state === 'ready')).length;
    status.textContent = `${offered.length} bag quests are open to these characters. ${ready} can be picked up now by at least one of them.`;
    table.hidden = !offered.length;
    document.getElementById('bags-rows').replaceChildren(...offered.map(({ bags, quest, progress }) => {
      const where = quest.restricted === 'special category' ? 'Darkmoon Faire'
        : quest.starts?.length || quest.items?.length ? pickupText(quest) : quest.zone;
      const chain = progress.map(({ steps }) => steps ?? []).sort((a, b) => b.length - a.length)[0];
      return el('tr', {},
        el('th', { scope: 'row' }, ...bags.flatMap((bag) => [el('strong', { textContent: bag.name }), el('span', { textContent: bagText(bag) })])),
        el('td', { className: 'bag-quest' }, questLink(quest),
          el('span', { textContent: `Level ${quest.level}${quest.minLevel > 1 ? ` (from ${quest.minLevel})` : ''}` }),
          ...(where ? [el('span', { textContent: where })] : []),
          ...(chain?.length ? [el('span', { className: 'bag-chain' }, 'Chain starts with ', questLink(chain[0]),
            chain[0].starts?.length || chain[0].items?.length ? `: ${pickupText(chain[0])}` : '')] : [])),
        ...progress.map((result, index) => progressCell(result, characters[index], chain?.[0])));
    }));
    const rest = rows.filter((row) => !row.offered);
    others.hidden = !rest.length;
    others.replaceChildren(el('summary', { textContent: `${rest.length} more for another faction or class` }),
      el('ul', {}, ...rest.map(({ bags, quest }) => el('li', {},
        `${bags.map((bag) => `${bag.name} (${bagText(bag)})`).join(', ')}: `, questLink(quest), `, level ${quest.level}`))));
  }
  await load();
}
