import { el, questLink } from './dom.js';
import { completedQuestIds, isOfferedTo, pickupText, questChains } from './quest-planner.js';

/** Quest tables for the zones and dungeons recommended to the current selection. */
export function setupAreaQuests() {
  const status = document.getElementById('area-quest-status');
  const container = document.getElementById('area-quest-tables');
  const availableOnly = document.getElementById('area-quest-eligible');
  const retry = document.getElementById('area-quest-retry');
  let current;
  let chains;
  let onRetry;

  function areaTable(name, quests, group, completed) {
    const table = el('table');
    table.setAttribute('aria-label', `${name} quests`);
    const showStatus = !availableOnly.checked;
    table.createTHead().insertRow().append(...['Quest', 'Level', 'Pick up', ...(showStatus ? ['Completed by'] : [])]
      .map((label) => el('th', { scope: 'col', textContent: label })));
    const body = table.createTBody();
    for (const quest of quests) {
      const row = body.insertRow();
      const chain = chains.get(quest.id);
      row.insertCell().append(questLink(quest),
        ...(chain && chain.name !== quest.name ? [el('span', { className: 'sub', textContent: `Chain: ${chain.name}` })] : []));
      row.insertCell().textContent = quest.level > 0 ? quest.level : '—';
      const pickup = row.insertCell();
      pickup.className = 'wrap';
      pickup.textContent = pickupText(quest, group[0].profile?.faction);
      if (showStatus) {
        const done = group.filter((character) => completed.get(character).has(quest.id));
        const cell = row.insertCell();
        cell.textContent = done.map((character) => character.profile?.name ?? character.name).join(', ') || 'Nobody yet';
        cell.dataset.progress = !done.length ? 'none' : done.length === group.length ? 'done' : 'partial';
      }
    }
    return el('div', { className: 'table-scroll' }, table);
  }

  function render() {
    const { group, plan, catalog } = current;
    container.replaceChildren();
    if (!catalog) return;
    retry.hidden = true;
    status.textContent = '';
    if (!group.length || !plan.quests || plan.conflict) return;
    chains ??= questChains(catalog);
    const completed = new Map(group.map((character) => [character, completedQuestIds(character)]));
    const pool = availableOnly.checked ? plan.quests
      : catalog.filter((quest) => !quest.repeatable && group.every(({ profile }) => isOfferedTo(quest, profile)));
    const byZone = pool.reduce((map, quest) => {
      if (!map.has(quest.zone)) map.set(quest.zone, []);
      map.get(quest.zone).push(quest);
      return map;
    }, new Map());
    const mapped = plan.zones.map(({ name }) => name);
    // With availability on, also list cities, dungeons and unmapped zones that have quests.
    const names = availableOnly.checked
      ? [...mapped, ...[...byZone.keys()].filter((zone) => zone && !mapped.includes(zone))
        .sort((a, b) => byZone.get(b).length - byZone.get(a).length || a.localeCompare(b))]
      : mapped;
    names.forEach((name, index) => {
      const quests = [...(byZone.get(name) ?? [])].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name) || a.id - b.id);
      if (!quests.length) return;
      container.append(el('details', { open: index === 0 },
        el('summary', { textContent: `${name} · ${quests.length} quest${quests.length === 1 ? '' : 's'}` }),
        areaTable(name, quests, group, completed)));
    });
    if (!container.childNodes.length) status.textContent = 'No quests to show for this selection.';
  }

  availableOnly.addEventListener('change', () => { if (current) render(); });
  retry.addEventListener('click', () => onRetry?.());
  return {
    update(group, plan, catalog) {
      current = { group, plan, catalog };
      render();
    },
    loading() {
      retry.hidden = true;
      status.textContent = 'Loading area quests…';
    },
    failed(callback) {
      onRetry = callback;
      status.textContent = 'Could not load area quests.';
      retry.hidden = false;
    },
  };
}
