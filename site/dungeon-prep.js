import { el, questLink } from './dom.js';
import { planDungeon } from './dungeon-plan.js';
import { dungeonEntrances, dungeonRanges } from './leveling-data.js';
import { groupConflict, pickupText } from './quest-planner.js';

const STORAGE_KEY = 'dungeon-prep-picked-up';
const $ = (id) => document.getElementById(id);
const nameOf = (character) => character.profile?.name ?? character.name;
const names = (characters) => characters.map(nameOf).join(', ');
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function loadPicked() {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? []);
  } catch {
    return new Set(); // Storage can be blocked. Ticks then last until the page closes.
  }
}

export function setupDungeonPrep(characters, dungeonQuests) {
  const chooser = $('prep-dungeon');
  const members = $('prep-party');
  const output = $('prep-plan');
  const summary = $('prep-summary');
  const picked = loadPicked();
  const party = new Set();
  const dungeons = [...dungeonRanges].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  let catalog;
  let byId;

  const inRange = ([, low, high, , , side], { profile }) => profile?.level >= low && profile.level <= high
    && (!side || side === profile.faction);

  /** Largest set of in-range characters that can group: one per person, same region and ruleset. */
  function suggestedParty(dungeon) {
    const candidates = characters.filter((character) => inRange(dungeon, character))
      .sort((a, b) => b.profile.level - a.profile.level);
    return candidates.map((leader) => candidates.reduce((group, character) =>
      group.includes(character) || groupConflict([...group, character]) ? group : [...group, character], [leader]))
      .sort((a, b) => b.length - a.length)[0] ?? [];
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...picked]));
    } catch {
      // Ticks still work for this visit.
    }
  }

  function questItem({ quest, members: needs }, { pickup, steps, tick } = {}) {
    const title = el('span', { className: 'prep-quest' }, questLink(quest),
      el('span', { className: 'sub', textContent: [
        `Level ${quest.level}`, `for ${names(needs.map(({ character }) => character))}`,
        quest.sharable ? 'can be shared' : '',
      ].filter(Boolean).join(' · ') }));
    const item = el('li');
    if (tick) {
      const box = el('input', { type: 'checkbox', checked: picked.has(quest.id) });
      box.addEventListener('change', () => {
        if (box.checked) picked.add(quest.id);
        else picked.delete(quest.id);
        save();
        countPicked();
      });
      item.append(el('label', { className: 'prep-tick' }, box, title));
      box.setAttribute('aria-label', `Picked up ${quest.name}`);
    } else {
      item.append(title);
    }
    if (pickup) item.append(el('span', { className: 'sub', textContent: pickup }));
    if (steps?.length) {
      const faction = needs[0].character.profile?.faction;
      item.append(el('ol', { className: 'prep-steps' }, ...steps.map((step) =>
        el('li', {}, questLink(step), el('span', { className: 'sub', textContent: pickupText(step, faction) })))));
    }
    // A member who is behind the rest of the party on this quest.
    for (const { character, state, detail, steps: missing } of needs) {
      const note = state === 'level' ? `needs level ${detail}`
        : state === 'requirement' ? `also needs: ${detail}`
        : state === 'prerequisite' && !steps ? `must first finish ${missing.map(({ name }) => name).join(', then ') || 'an earlier quest'}`
        : '';
      if (note) item.append(el('span', { className: 'sub prep-warning', textContent: `${nameOf(character)} ${note}` }));
    }
    return item;
  }

  function section(title, note, items) {
    if (!items.length) return [];
    return [el('section', { className: 'prep-section' }, el('h4', { textContent: title }),
      ...(note ? [el('p', { className: 'muted', textContent: note })] : []), el('ul', { className: 'prep-list' }, ...items))];
  }

  function countPicked() {
    const boxes = [...output.querySelectorAll('.prep-tick input')];
    $('prep-progress').textContent = boxes.length
      ? `${boxes.filter(({ checked }) => checked).length} of ${boxes.length} picked up` : '';
  }

  function render() {
    const dungeon = dungeons[chooser.selectedIndex];
    const [name, low, high] = dungeon;
    const group = characters.filter((character) => party.has(character));
    output.replaceChildren();
    $('prep-progress').textContent = '';
    if (!group.length) {
      summary.textContent = `Nobody tracked is level ${low}–${high} right now. Tick who is going to see their quests.`;
      return;
    }
    const pool = dungeonQuests(catalog, name);
    const plan = planDungeon(pool.quests, group, byId);
    const conflict = groupConflict(group);
    const outside = group.filter((character) => !inRange(dungeon, character));
    const ready = plan.stops.reduce((total, stop) => total + stop.quests.length, 0);
    const unsynced = group.filter((character) => !Array.isArray(character.questLog?.completed));
    summary.replaceChildren(...[
      ready ? `${plural(ready, 'quest')} to pick up in ${plural(plan.stops.length, 'stop')}.` : 'No quests to pick up outside the dungeon.',
      plan.leadIns.length ? `${plural(plan.leadIns.length, 'more quest')} need a lead-in.` : '',
      pool.shared ? 'All wings share this quest list.' : '',
      conflict ?? '',
      !conflict && unsynced.length ? `No quest sync for ${names(unsynced)}, so finished quests may be listed.` : '',
      outside.length ? `Outside the recommended level ${low}–${high}: ${names(outside)}.` : '',
    ].filter(Boolean).join(' '));

    const stops = plan.stops.map((stop, index) => el('li', { className: 'prep-stop' },
      el('h4', { textContent: `Stop ${index + 1}: ${stop.zone}` }),
      el('ul', { className: 'prep-list' }, ...stop.quests.map((entry) => questItem(entry, {
        tick: true, pickup: `${entry.start.name} (${entry.start.x.toFixed(1)}, ${entry.start.y.toFixed(1)})`,
      })))));
    const entrance = dungeonEntrances[name];
    if (entrance) {
      stops.push(el('li', { className: 'prep-stop' }, el('h4', { textContent: `${stops.length ? 'Then enter' : 'Enter'} ${name}` }),
        el('p', { textContent: `Entrance: ${entrance[0]} (${entrance[1].toFixed(1)}, ${entrance[2].toFixed(1)})` })));
    }
    const faction = group[0].profile?.faction;
    output.append(
      el('ol', { className: 'prep-stops' }, ...stops),
      ...section('Quests with lead-ins', 'Finish these steps, in order, to unlock the dungeon quest.',
        plan.leadIns.map((entry) => questItem(entry, { steps: entry.steps }))),
      ...section('Pick up inside', 'These start in the dungeon or from an item that drops.',
        plan.inside.map((entry) => questItem(entry, { pickup: pickupText(entry.quest, faction) }))),
      ...section('Follow-ups', 'These open after another quest from this dungeon, so they may need a second run.',
        plan.followUps.map((entry) => questItem(entry, { steps: entry.steps }))),
      ...section('Not available yet', '', plan.later.map((entry) => questItem(entry))),
    );
    countPicked();
  }

  function renderParty() {
    const dungeon = dungeons[chooser.selectedIndex];
    members.replaceChildren(el('legend', { textContent: 'Who’s going' }), ...characters.map((character) => {
      const box = el('input', { type: 'checkbox', checked: party.has(character) });
      box.addEventListener('change', () => {
        if (box.checked) party.add(character);
        else party.delete(character);
        render();
      });
      return el('label', { className: inRange(dungeon, character) ? 'prep-in-range' : '' },
        box, ` ${nameOf(character)} (${character.profile?.level ?? '?'})`);
    }));
  }

  function choose(name) {
    chooser.selectedIndex = dungeons.findIndex(([candidate]) => candidate === name);
    party.clear();
    for (const character of suggestedParty(dungeons[chooser.selectedIndex])) party.add(character);
    renderParty();
    render();
  }

  chooser.append(...dungeons.map(([name, low, high]) => el('option', { value: name, textContent: `${name} (${low}–${high})` })));
  chooser.addEventListener('change', () => choose(chooser.value));

  return {
    load(quests) {
      catalog = quests;
      byId = new Map(quests.map((quest) => [quest.id, quest]));
      // Open on a dungeon a group can run, with the most to pick up.
      const [best] = dungeons.map((dungeon) => {
        const group = suggestedParty(dungeon);
        const plan = group.length ? planDungeon(dungeonQuests(quests, dungeon[0]).quests, group, byId) : null;
        return { name: dungeon[0], size: group.length, count: plan?.stops.reduce((sum, stop) => sum + stop.quests.length, 0) ?? 0 };
      }).sort((a, b) => Number(b.size > 1) - Number(a.size > 1) || b.count - a.count || b.size - a.size);
      $('dungeon-prep').hidden = false;
      choose(best.name);
    },
    open(name) {
      choose(name);
      $('dungeon-prep').scrollIntoView({ block: 'start' });
      chooser.focus({ preventScroll: true });
    },
  };
}
