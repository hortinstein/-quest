import { el, questLink } from './dom.js';
import { loadQuestCatalog } from './quest-catalog.js';
import { isOfferedTo, pickupText, questReadiness } from './quest-planner.js';

/**
 * Each character's progress on a quest, given its versions for each faction or reputation level.
 * `offered` is false when none of the characters can ever take it.
 */
export function rewardProgress(quests, characters, byId) {
  const progress = characters.map((character) => {
    const available = quests.filter((quest) => character.profile && isOfferedTo(quest, character.profile));
    if (!available.length) return { state: 'unavailable' };
    if (!Array.isArray(character.questLog?.completed)) return { state: 'unknown', quest: available[0] };
    const results = available.map((quest) => ({ quest, ...questReadiness(quest, character, byId) }));
    return results.find(({ state }) => state === 'done') ?? results.find(({ state }) => state === 'ready') ?? results[0];
  });
  return {
    progress,
    quest: progress.find(({ quest }) => quest)?.quest ?? quests[0],
    offered: progress.some(({ state }) => state !== 'unavailable'),
  };
}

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

function questCell(quest, chain) {
  const where = quest.restricted === 'special category' ? 'Darkmoon Faire'
    : quest.starts?.length || quest.items?.length ? pickupText(quest) : quest.zone;
  return el('td', { className: 'reward-quest' }, questLink(quest),
    el('span', { textContent: `Level ${quest.level}${quest.minLevel > 1 ? ` (from ${quest.minLevel})` : ''}` }),
    ...(where ? [el('span', { textContent: where })] : []),
    ...(chain?.length ? [el('span', { className: 'reward-chain' }, 'Chain starts with ', questLink(chain[0]),
      chain[0].starts?.length || chain[0].items?.length ? `: ${pickupText(chain[0])}` : '')] : []));
}

/**
 * Fills the reward table in the section named `id`. `build` turns the catalog into rows of
 * rewardProgress results, and `reward` returns the contents of a row's heading.
 */
export async function setupRewardTable(id, characters, { build, reward, summary, onRows }) {
  const status = document.getElementById(`${id}-status`);
  const retry = document.getElementById(`${id}-retry`);
  retry.addEventListener('click', load);
  document.getElementById(`${id}-head`).append(...characters.map((character) => el('th', { scope: 'col' },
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
    const rows = build(new Map(catalog.map((quest) => [quest.id, quest])));
    const offered = rows.filter((row) => row.offered);
    status.textContent = summary(offered, offered.filter(({ progress }) => progress.some(({ state }) => state === 'ready')).length);
    document.getElementById(`${id}-table`).hidden = !offered.length;
    document.getElementById(`${id}-rows`).replaceChildren(...offered.map((row) => {
      const chain = row.progress.map(({ steps }) => steps ?? []).sort((a, b) => b.length - a.length)[0];
      return el('tr', {}, el('th', { scope: 'row' }, ...reward(row)), questCell(row.quest, chain),
        ...row.progress.map((result, index) => progressCell(result, characters[index], chain?.[0])));
    }));
    onRows?.(rows);
  }
  await load();
}
