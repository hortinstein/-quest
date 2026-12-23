import { setupDungeonModal } from './dungeon-modal.js';
import { setupDungeonPrep } from './dungeon-prep.js';
import { dungeonRanges } from './leveling-data.js';
import { loadQuestCatalog } from './quest-catalog.js';
import { completedQuestIds, isOfferedTo } from './quest-planner.js';

// Typical-group editorial estimates, Mmonster Forever dungeon guide, 19 Nov 2026.
// Index matches dungeonRanges. Quest categories can cover multiple wings.
const durations = [
  [25, 35], [35, 45], [30, 40], [45, 60], [40, 55], [45, 60], [45, 60], [60, 80],
  [60, 85], [20, 30], [45, 65], [35, 50], [40, 55], [40, 55], [20, 30], [55, 75],
  [40, 55], [20, 30], [25, 35], [20, 30], [35, 50], [25, 40], [60, 90], [50, 70],
  [75, 110], [70, 100], [120, 180], [35, 50], [75, 105], [35, 50], [40, 60],
  [75, 105], [55, 80], [55, 80], [60, 90],
];
// Catalog names, where they differ from the name in the level guide.
const categories = {
  'Hall of Thanes': 'The Hall of Thanes',
  'Excavation Site': 'Excavation Site: Wetlands',
  "Shaper's Terrace": "The Shaper's Terrace",
  "Krol'dok": "Krol'dok Stronghold",
  'Scarlet Monastery Graveyard': 'Scarlet Monastery',
  'Scarlet Monastery Library': 'Scarlet Monastery',
  'Scarlet Monastery Armory': 'Scarlet Monastery',
  'Scarlet Monastery Cathedral': 'Scarlet Monastery',
  'Lower Spire': 'Blackrock Spire',
  'Upper Blackrock Spire': 'Blackrock Spire',
  'Dire Maul East': 'Dire Maul',
  'Dire Maul North': 'Dire Maul',
  'Dire Maul West': 'Dire Maul',
  'Stratholme Live Main Gate': 'Stratholme',
  'Stratholme Service Gate': 'Stratholme',
};
const shared = new Set(['Blackrock Spire', 'Dire Maul', 'Stratholme', 'Scarlet Monastery']);
// Quests that send you into a dungeon but are filed under a class, a profession or another zone.
const elsewhere = {
  'Razorfen Kraul': [79360, 96264],
  "The Temple of Atal'Hakkar": [8257, 8422, 8425, 9053],
  Stratholme: [5305, 5307, 98979, 98981, 99004],
  'Blackrock Spire': [5306, 98969, 98970, 98974],
  'Dire Maul': [5526, 7463, 7581, 7643, 97182, 99008, 99010, 99015, 99027, 99030, 99033],
  Scholomance: [7629, 7647, 7668, 8258, 97169, 97185, 99036, 99039, 99042],
  "The Shaper's Terrace": [99019, 99020, 99025],
  'Blackmaw Hold': [99187],
};

/** The catalog's name for a dungeon. Wings of one dungeon share it. */
export const dungeonArea = (name) => categories[name] ?? name;

export function dungeonQuests(catalog, name) {
  const area = dungeonArea(name);
  const extra = new Set(elsewhere[area]);
  return {
    quests: catalog.filter((quest) => !quest.repeatable && (quest.zone === area || extra.has(quest.id))),
    shared: shared.has(area),
  };
}

export function dungeonCompletion(quests, character, onlyOffered) {
  if (onlyOffered && !character.profile?.faction) return { unknown: true };
  const offered = quests.filter((quest) => !onlyOffered || isOfferedTo(quest, character.profile));
  const log = character.questLog;
  const completed = completedQuestIds(character);
  return {
    total: offered.length,
    completed: offered.filter(({ id }) => completed.has(id)).length,
    synced: Array.isArray(log?.completed),
    stale: !!log?.error,
  };
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  return element;
}

export function setupDungeons(characters) {
  const tab = document.getElementById('dungeons-tab');
  const filter = document.getElementById('dungeons-faction');
  const status = document.getElementById('dungeons-status');
  const retry = document.getElementById('dungeons-retry');
  const table = document.getElementById('dungeons-table');
  const heading = document.getElementById('dungeons-head');
  const body = document.getElementById('dungeons-rows');
  const prep = setupDungeonPrep(characters, dungeonQuests);
  const openDungeon = setupDungeonModal(characters, dungeonCompletion, prep.open);
  let catalog;
  let loading = false;

  for (const character of characters) {
    const cell = node('th', character.profile?.name ?? character.name);
    cell.scope = 'col';
    cell.append(node('span', character.person));
    heading.append(cell);
  }

  function render() {
    body.replaceChildren();
    const rows = dungeonRanges.map((range, index) => ({ range, duration: durations[index] }))
      .sort((a, b) => a.range[1] - b.range[1] || a.range[0].localeCompare(b.range[0]));
    for (const { range: [name, low, high], duration } of rows) {
      const row = body.insertRow();
      const title = node('th');
      const button = node('button', name);
      button.type = 'button';
      button.className = 'map-character-button';
      button.setAttribute('aria-haspopup', 'dialog');
      title.append(button);
      title.scope = 'row';
      const association = dungeonQuests(catalog, name);
      row.addEventListener('click', () => openDungeon(name, association, filter.checked, button, catalog));
      if (association.shared) title.append(node('span', 'Shared wing quest pool'));
      row.append(title);
      row.insertCell().textContent = `${low}–${high}`;
      row.insertCell().textContent = `${duration[0]}–${duration[1]} min`;
      for (const character of characters) {
        const cell = row.insertCell();
        const result = dungeonCompletion(association.quests, character, filter.checked);
        cell.textContent = !association.quests.length ? 'No quests known'
          : result.unknown ? 'Faction unknown'
          : !result.synced ? `Unknown / ${result.total}`
          : !result.total ? '—'
          : `${result.completed} / ${result.total}`;
        if (result.synced && result.total) {
          cell.dataset.progress = result.completed === result.total ? 'done' : result.completed ? 'partial' : 'none';
        }
        if (result.stale && result.synced) cell.append(node('span', 'Last known'));
      }
    }
    table.hidden = false;
    status.textContent = characters.length ? '' : 'No watched characters available.';
  }

  async function load() {
    if (loading || catalog) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Loading dungeon quests…';
    try {
      catalog = await loadQuestCatalog();
      render();
      prep.load(catalog);
    } catch {
      status.textContent = 'Could not load dungeon quests.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }
  filter.addEventListener('change', () => { if (catalog) render(); });
  retry.addEventListener('click', load);
  tab.addEventListener('click', load);
  tab.addEventListener('focus', load);
  if (tab.getAttribute('aria-selected') === 'true') load();
}
