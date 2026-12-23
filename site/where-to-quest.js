import { setupAreaQuests } from './area-quests.js';
import { el, spreadLabels, svg } from './dom.js';
import { recommendations } from './leveling.js';
import { zonePositions } from './leveling-data.js';
import { loadQuestCatalog } from './quest-catalog.js';
import { groupConflict, groupQuests, questPairs, rankZones } from './quest-planner.js';

const MAX_ZONES = 6;
const MAX_PAIRS = 6;
const MAX_DUNGEONS = 4;
const $ = (id) => document.getElementById(id);
const nameOf = (character) => character.profile?.name ?? character.name;
const withLevel = (character) => `${nameOf(character)} (${character.profile?.level ?? '?'})`;
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * Where a group should go. Zones come from quests every member can start now. The level guide
 * fills in until the quest catalog loads, or when a character has no quest sync.
 */
export function planGroup(group, catalog) {
  const guides = group.map(({ profile }) => recommendations(profile));
  const shared = (kind) => (guides[0]?.[kind] ?? []).filter(({ name }) =>
    guides.every((guide) => guide?.[kind].some((place) => place.name === name)));
  const conflict = groupConflict(group);
  const synced = group.every((character) => Array.isArray(character.questLog?.completed));
  if (group.length > 1 && conflict && synced) return { zones: [], dungeons: [], quests: [], conflict };
  if (!catalog || !synced) return { zones: shared('zones'), dungeons: shared('dungeons'), quests: null };
  const quests = groupQuests(catalog, group);
  const zones = rankZones(quests, (zone) => Object.hasOwn(zonePositions, zone)).slice(0, MAX_ZONES)
    .map((zone) => ({ ...zone, position: zonePositions[zone.name] }));
  return { zones: zones.length || group.length > 1 ? zones : shared('zones'), dungeons: shared('dungeons'), quests };
}

function drawMap(plan, title) {
  const markers = [];
  const labels = [];
  for (const kind of ['zones', 'dungeons']) {
    for (const { name, position } of plan[kind]) {
      if (!position) continue;
      const [x, y] = position;
      const marker = svg('g', { class: `map-pin ${kind}`, transform: `translate(${x} ${y})` });
      marker.append(svg('title', {}, name), kind === 'zones'
        ? svg('circle', { r: 12 })
        : svg('path', { d: 'M0 -10 L10 0 L0 10 L-10 0 Z' }));
      markers.push(marker);
      labels.push({ name, x, y, kind, position });
    }
  }
  // Fit labels in each continent's half of the map and keep their baselines apart.
  const annotations = [];
  for (const side of [labels.filter((p) => p.x < 748), labels.filter((p) => p.x >= 748)]) {
    spreadLabels(side, 30, 25, 830);
    for (const label of side) {
      const west = label.x < 748;
      const [pinX, pinY] = label.position;
      const x = pinX + (west ? 18 : -18);
      annotations.push(
        svg('line', { x1: pinX, y1: pinY, x2: x, y2: label.y, class: 'map-label-line' }),
        svg('text', { x, y: label.y, 'text-anchor': west ? 'start' : 'end', 'dominant-baseline': 'central',
          class: `map-label ${label.kind}` }, label.name),
      );
    }
  }
  $('map-markers').replaceChildren(...annotations, ...markers);
  $('map-title').textContent = `Recommended locations: ${title}. See the character table for names.`;
}

export function setupWhereToQuest(watched) {
  const characters = [...watched].sort((a, b) => (b.profile?.level ?? -1) - (a.profile?.level ?? -1));
  const selected = new Set(characters.slice(0, 1));
  const areaQuests = setupAreaQuests();
  let catalog;
  let touched = false;

  $('leveling-empty').hidden = characters.length > 0;
  $('leveling-empty').textContent = 'No watched characters available.';

  function summarize(group, plan) {
    if (!group.length) return 'Select a character to see where to quest.';
    if (plan.conflict) return `${plan.conflict} They can’t quest together.`;
    if (!plan.quests) return catalog ? 'No quest sync for this selection, so these zones come from the level guide.' : '';
    if (group.length === 1) return `${plural(plan.quests.length, 'quest')} at a good level to do now.`;
    if (plan.quests.length) return `${plural(plan.quests.length, 'quest')} everyone selected can pick up now, at a good level for all.`;
    const levels = group.map((character) => character.profile.level);
    return Math.max(...levels) - Math.min(...levels) > 6
      ? `Levels ${Math.min(...levels)} and ${Math.max(...levels)} are too far apart: no quest suits everyone. Try a pairing below.`
      : 'No quest is available to everyone selected right now. Someone may need to catch up on a chain.';
  }

  function update() {
    const group = [...selected];
    const plan = group.length ? planGroup(group, catalog) : { zones: [], dungeons: [], quests: [] };
    const title = group.map(nameOf).join(' + ') || 'World map';
    for (const row of $('leveling-rows').rows) {
      const pressed = selected.has(characters[row.sectionRowIndex]);
      row.classList.toggle('map-active', pressed);
      row.querySelector('button').setAttribute('aria-pressed', String(pressed));
    }
    for (const button of $('quest-pairs').querySelectorAll('button')) {
      const keys = button.dataset.keys.split(' ');
      button.setAttribute('aria-pressed', String(keys.length === group.length && group.every(({ key }) => keys.includes(key))));
    }
    $('map-character').textContent = title;
    $('group-summary').textContent = summarize(group, plan);
    drawMap(plan, title);
    areaQuests.update(group, plan, catalog);
  }

  function placeList(places, format, fallback, limit = places.length) {
    if (!places.length) return fallback;
    return el('ul', {}, ...places.slice(0, limit).map((item) => el('li', { textContent: format(item) })),
      ...(places.length > limit ? [el('li', { className: 'muted', textContent: `+${places.length - limit} more` })] : []));
  }

  function renderRows() {
    $('leveling-rows').replaceChildren(...characters.map((character) => {
      const plan = planGroup([character], catalog);
      const row = el('tr', {},
        el('td', {}, el('button', { type: 'button', className: 'map-character-button', textContent: nameOf(character) }),
          el('span', { className: 'sub', textContent: [character.profile?.faction, character.profile?.ruleset].filter(Boolean).join(' · ') })),
        el('td', { className: 'num', textContent: character.profile?.level ?? '—' }),
        el('td', {}, placeList(plan.zones,
          ({ name, quests, position }) => `${name}${quests ? ` · ${quests.length}` : ''}${position ? '' : ' (off map)'}`,
          character.profile?.level ? 'No route for this character' : 'Level unavailable')),
        el('td', {}, placeList(plan.dungeons, ({ name, low, high }) => `${name} (${low}–${high})`, '—', MAX_DUNGEONS)),
      );
      row.addEventListener('click', () => {
        touched = true;
        if (!selected.delete(character)) selected.add(character);
        update();
      });
      return row;
    }));
  }

  function renderPairs() {
    const pairs = questPairs(catalog, characters);
    const useful = pairs.filter(({ quests }) => quests.length);
    $('quest-pairs').replaceChildren(...useful.slice(0, MAX_PAIRS).map(({ characters: pair, quests }) => {
      const zones = rankZones(quests, (zone) => Object.hasOwn(zonePositions, zone)).slice(0, 3)
        .map(({ name, quests: members }) => `${name} ${members.length}`).join(' · ');
      const button = el('button', { type: 'button' },
        el('strong', { textContent: pair.map(withLevel).join(' + ') }),
        el('span', { textContent: `${plural(quests.length, 'shared quest')}${zones ? `: ${zones}` : ''}` }));
      button.dataset.keys = pair.map(({ key }) => key).join(' ');
      button.addEventListener('click', () => {
        touched = true;
        selected.clear();
        for (const character of pair) selected.add(character);
        update();
      });
      return el('li', {}, button);
    }));
    const alone = characters.filter((character) => !useful.some(({ characters: pair }) => pair.includes(character)));
    $('quest-pairs-note').textContent = alone.map((character) => {
      const others = characters.filter(({ person }) => person !== character.person);
      const conflicts = others.map((other) => groupConflict([character, other]));
      const reason = !others.length ? 'No other player is tracked.'
        : conflicts.every(Boolean) ? conflicts[0]
        : 'Nobody they can group with is close enough in level.';
      return `${withLevel(character)} has no match. ${reason}`;
    }).join(' ');
    return useful;
  }

  async function load() {
    if (catalog) return;
    areaQuests.loading();
    try {
      catalog = await loadQuestCatalog();
    } catch {
      areaQuests.failed(load);
      return;
    }
    renderRows();
    const [best] = renderPairs();
    // Open on the best pairing, unless someone already chose characters.
    if (best && !touched) {
      selected.clear();
      for (const character of best.characters) selected.add(character);
    }
    update();
  }

  renderRows();
  update();
  const tab = $('leveling-tab');
  tab.addEventListener('click', load);
  tab.addEventListener('focus', load);
  if (tab.getAttribute('aria-selected') === 'true') load();
}
