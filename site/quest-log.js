import { loadQuestCatalog } from './quest-catalog.js';
import {
  completedQuestIds, eligibleIncompleteQuests, groupConflict, pickupText, questChains, questPartners, questReadiness,
  recommendedQuests, sharedQuests,
} from './quest-planner.js';
import { completionMap } from './completion-map.js';
import { setupCompletionView } from './completion-view.js';
import { setupQuestHeatmap } from './quest-heatmap.js';
import { activityGrid, questTimeline } from './quest-timeline.js';
import { dungeonQuests } from './dungeons.js';
import { dungeonRanges, zonePositions } from './leveling-data.js';

function node(tag, text, props = {}) {
  return Object.assign(document.createElement(tag), { textContent: text }, props);
}

const DAYS_PER_PAGE = 10;
const nameOf = (character) => character.profile?.name ?? character.name;
const plural = (count, noun) => `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;

function sourceLink(value) {
  try {
    const url = new URL(value);
    if (url.origin === 'https://thewowdb.com') return url.href;
  } catch {
    // A record may have no source URL.
  }
  return null;
}

function addLocation(detail, quest) {
  const zoneUrl = sourceLink(quest.zone_link);
  const parentZone = zoneUrl && new URL(zoneUrl).pathname.split('/').filter(Boolean).at(-1)
    ?.replace(/-\d+$/, '');
  const zone = Object.keys(zonePositions).find((name) =>
    name === quest.zone || name.toLowerCase().replaceAll("'", '').replaceAll(' ', '-') === parentZone);
  if (!quest.zone && !zone) return;
  detail.append(node('h3', 'Location'), node('p', quest.zone ?? zone));
  if (zoneUrl) detail.append(node('a', 'Open zone guide', { href: zoneUrl }));
  if (!zone) return;

  const figure = node('figure', '', { className: 'quest-map' });
  const image = node('img', '', {
    src: 'assets/world-map.jpg', alt: 'Kalimdor and the Eastern Kingdoms', width: 1497, height: 855,
  });
  const [x, y] = zonePositions[zone];
  const pin = node('span', '', { className: 'quest-pin' });
  pin.setAttribute('aria-hidden', 'true');
  pin.style.left = `${x / 1497 * 100}%`;
  pin.style.top = `${y / 855 * 100}%`;
  const map = node('div', '', { className: 'quest-map-image' });
  map.append(image, pin);
  image.addEventListener('error', () => { map.hidden = true; });
  figure.append(map, node('figcaption', `${zone} · approximate zone location`));
  detail.append(figure);
}

export function setupQuestLog(characters) {
  const $ = (id) => document.getElementById(id);
  const select = $('quest-character');
  const filter = $('quest-filter');
  const list = $('quest-list');
  const detail = $('quest-detail');
  const status = $('quest-status');
  const cache = new Map();
  let selection;
  let view = 'next';
  let shownDays = DAYS_PER_PAGE;
  let pickedDay = null;
  let catalog;
  let catalogError = false;
  let byId = new Map();
  let chains = new Map();
  let dungeonIds = new Set();
  let first = 0;
  const groupBy = $('quest-group');
  const zoneFilter = $('quest-zone');
  const eligibleOnly = $('quest-eligible');
  const partner = $('quest-partner');
  const everyone = $('quest-everyone');
  const mapEveryone = $('quest-map-everyone');
  const completion = $('quest-completion');
  const viewNote = $('quest-view-note');
  const retryCatalog = $('quest-catalog-retry');
  const selectedCharacter = () => characters[select.selectedIndex];
  let requestVersion = 0;
  const renderHeatmap = setupQuestHeatmap($('quest-heatmap'), {
    onCell: (character, day) => pickTimeline(character, day),
    onDay: (day) => pickTimeline(null, day),
    onCharacter: (character) => pickTimeline(character, null),
  });

  const renderCompletion = setupCompletionView(completion, show);

  /** Shows one character or everyone, for one day or all of them. Choosing the same again clears it. */
  function pickTimeline(character, day) {
    const same = pickedDay === day && everyone.checked === !character && (!character || character === selectedCharacter());
    everyone.checked = same || !character;
    pickedDay = same ? null : day;
    if (!everyone.checked && character !== selectedCharacter()) {
      select.selectedIndex = characters.indexOf(character);
      changeCharacter();
    }
    resetList();
  }

  const log = () => characters[select.selectedIndex]?.questLog;
  for (const character of characters) {
    select.append(node('option', `${character.person} · ${character.profile?.name ?? character.name} (${character.region.toUpperCase()})`));
  }
  select.disabled = !characters.length;

  function renderList() {
    const current = log();
    const quests = current?.completed ?? [];
    const query = filter.value.trim().toLowerCase();
    const timeline = view === 'timeline';
    const all = view === 'all';
    const suggesting = view === 'next' || view === 'party';
    const mapping = view === 'map';
    const planner = mapping || all || view === 'open' || suggesting;
    const known = new Set([...quests, ...(current?.history ?? [])].map(({ id }) => id));
    let records = quests;
    if (all) {
      const uncataloged = new Map([...quests, ...(current?.history ?? [])]
        .filter(({ id }) => !byId.has(id)).map((quest) => [quest.id, quest]));
      records = [...(catalog ?? []), ...uncataloged.values()];
    }
    const eligible = (all || view === 'open') && eligibleOnly.checked;
    $('quest-eligible-control').hidden = !all && view !== 'open';
    $('quest-partner-control').hidden = view !== 'party';
    $('quest-everyone-control').hidden = !timeline;
    if (!timeline) $('quest-heatmap').hidden = true;
    $('quest-group-control').hidden = timeline || mapping;
    $('quest-map-everyone-control').hidden = !mapping;
    completion.hidden = !mapping;
    list.hidden = mapping;
    $('quest-layout').classList.toggle('completion-layout', mapping);
    eligibleOnly.disabled = !catalog;
    if (all && eligible) {
      const available = new Set(eligibleIncompleteQuests(catalog ?? [], selectedCharacter()).map(({ id }) => id));
      records = records.filter(({ id }) => known.has(id) || available.has(id));
    }
    if (view === 'open') {
      records = eligible ? eligibleIncompleteQuests(catalog ?? [], selectedCharacter())
        : current?.completed ? (catalog ?? []).filter((quest) => !known.has(quest.id)) : [];
    }
    if (view === 'next') records = recommendedQuests(catalog ?? [], selectedCharacter());
    if (view === 'party') {
      records = sharedQuests(catalog ?? [], selectedCharacter(), characters.filter(({ key }) => !partner.value || key === partner.value));
    }
    const zones = [...new Set((eligible || suggesting ? records : catalog ?? []).map((quest) => quest.zone).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    const zone = zoneFilter.value;
    zoneFilter.replaceChildren(node('option', eligible || suggesting ? 'All available zones' : 'All zones', { value: '' }),
      ...zones.map((name) => node('option', name, { value: name })));
    if (zones.includes(zone)) zoneFilter.value = zone;
    const matches = records.map((quest) => ({ ...byId.get(quest.id), ...quest,
      name: quest.name ?? byId.get(quest.id)?.name }))
      .filter(({ id, name, zone }) => (!zoneFilter.value || zoneFilter.value === zone)
        && [id, name, zone, chains.get(id)?.name].some((value) => String(value ?? '').toLowerCase().includes(query)));
    const summary = current?.completed
      ? `${quests.length.toLocaleString()} completed · synced ${new Date(current.updatedAt).toLocaleString()}`
      : 'No quest sync available.';
    status.textContent = current?.error ? `${summary} Latest sync failed (${current.error}).` : summary;

    const group = (quest) => {
      if (groupBy.value === 'zone') return quest.zone ?? (quest.classMask ? 'Class quests' : 'Other quests');
      if (groupBy.value === 'chain') {
        const chain = chains.get(quest.id);
        return chain ? `${chain.name} (#${chain.id})` : 'No known chain';
      }
      return '';
    };
    const groupSizes = new Map();
    for (const quest of matches) groupSizes.set(group(quest), (groupSizes.get(group(quest)) ?? 0) + 1);
    if (groupBy.value !== 'none') {
      // Suggestions lead with the busiest zone. Every other view is alphabetical.
      matches.sort((a, b) => (suggesting ? groupSizes.get(group(b)) - groupSizes.get(group(a)) : 0)
        || group(a).localeCompare(group(b)) || (a.level ?? 0) - (b.level ?? 0));
    }
    groupBy.disabled = !catalog;
    zoneFilter.disabled = !catalog;
    retryCatalog.hidden = !catalogError;
    viewNote.textContent = catalogError ? 'Could not load the quest catalog. Retry to load quest grouping and planning.'
      : !catalog && planner ? 'Loading the quest catalog…'
      : all && !current?.completed ? 'Completion status is unavailable until this character syncs.'
      : eligible ? 'Showing quests that meet known faction, level, race, and prerequisite checks, plus recorded completions in All quests.'
      : mapping ? 'One box for each quest, by zone. Hover for a summary, or select a box for full details. Repeatable, holiday, profession and unavailable quests are left out, and a quest with several versions counts once, so totals are lower than the completed count above.'
      : view === 'open' ? 'Catalog quests with no completion recorded for this character. Some have eligibility requirements.'
      : view === 'next' ? `${plural(records.length, 'quest')} at a good level that ${nameOf(selectedCharacter())} can pick up now. Zones with the most quests come first.`
      : view === 'party' ? 'Quests at a good level for everyone named, that each of them can pick up now.'
      : timeline ? 'Select a square for that day, a date for everyone, or a name for one character. Days are when a sync first saw a quest or level, up to six hours after it happened, in your local time.' : '';

    list.setAttribute('aria-label', {
      all: 'All quests', list: 'Completed quests', open: 'Incomplete quests', party: 'Shared quest suggestions', next: 'Recommended quests', timeline: 'Quest timeline', map: 'Completion map',
    }[view]);
    list.replaceChildren();
    if (mapping) {
      if (catalog) renderCompletionMap(query);
      return;
    }
    if (timeline) {
      renderTimeline(query);
      return;
    }
    let previousGroup;
    const end = Math.min(matches.length, first + 100);
    for (const quest of matches.slice(first, end)) {
      const label = group(quest);
      if (label && label !== previousGroup) list.append(node('h4', `${label} · ${groupSizes.get(label)}`));
      previousGroup = label;
      const button = node('button', quest.name ?? `Quest #${quest.id}`, { type: 'button' });
      if (known.has(quest.id)) button.className = 'completed-quest';
      if (view === 'list' && catalog) {
        const type = dungeonIds.has(quest.id) ? 'Dungeon' : chains.has(quest.id) ? 'Chain'
          : byId.has(quest.id) ? 'Other' : 'Uncataloged';
        button.dataset.type = type;
        button.append(node('span', type));
      }
      if (quest.players) button.append(node('span', `Level ${quest.level} · ${quest.players.map(nameOf).join(', ')}`, { className: 'sub' }));
      else if (suggesting) button.append(node('span', `Level ${quest.level} · ${pickupText(quest, selectedCharacter().profile.faction)}`, { className: 'sub' }));
      button.setAttribute('aria-pressed', String(selection === quest.id));
      button.addEventListener('click', () => show(quest.id, button));
      if (all) {
        const checked = known.has(quest.id);
        const unknown = !checked && !current?.completed;
        const checkbox = node('input', '', { type: 'checkbox', checked, indeterminate: unknown, disabled: true });
        checkbox.setAttribute('aria-label', checked ? 'Completed' : unknown ? 'Completion unknown' : 'No completion reported');
        const row = node('div', '', { className: 'quest-check-row' });
        row.append(checkbox, button);
        list.append(row);
      } else {
        list.append(button);
      }
    }
    if (matches.length > 100) {
      const paging = node('div', '', { className: 'controls quest-controls' });
      paging.append(node('span', `${first + 1}–${end} of ${matches.length}`));
      for (const [label, delta, disabled] of [['Previous', -100, first === 0], ['Next', 100, end === matches.length]]) {
        const button = node('button', label, { type: 'button', disabled });
        button.addEventListener('click', () => {
          first += delta;
          renderList();
          list.scrollTop = 0;
          list.querySelector('button')?.focus();
        });
        paging.append(button);
      }
      list.append(paging);
    }
    if (!matches.length && current?.completed && (!planner || catalog)) {
      const message = view !== 'party' ? (eligible ? 'No eligible incomplete quests match these filters.' : 'No matching quests.')
        : !questPartners(selectedCharacter(), characters).length
          ? `Nobody else tracked can group with ${nameOf(selectedCharacter())}. ${conflictReason()}`
          : 'No quests suit both levels right now. Try another partner or character.';
      list.append(node('p', message));
    } else if (!current?.completed && !all && planner && catalog) {
      list.append(node('p', 'This character needs a successful Blizzard quest sync.'));
    }
  }

  function conflictReason() {
    const others = characters.filter(({ person }) => person !== selectedCharacter().person);
    return others.length ? groupConflict([selectedCharacter(), others[0]]) ?? '' : '';
  }

  function renderPartners() {
    const chosen = partner.value;
    const partners = questPartners(selectedCharacter(), characters);
    partner.replaceChildren(node('option', 'Anyone', { value: '' }), ...partners.map((character) =>
      node('option', `${nameOf(character)} (${character.profile.level})`, { value: character.key })));
    if (partners.some(({ key }) => key === chosen)) partner.value = chosen;
  }

  function renderCompletionMap(query) {
    const character = mapEveryone.checked ? null : selectedCharacter();
    if (character && !character.questLog?.completed) {
      completion.hidden = true;
      list.hidden = false;
      list.append(node('p', 'This character needs a successful Blizzard quest sync.'));
      return;
    }
    const matches = ({ id, name, zone }) => (!zoneFilter.value || zoneFilter.value === zone)
      && [id, name, zone, chains.get(id)?.name].some((value) => String(value ?? '').toLowerCase().includes(query));
    renderCompletion(completionMap(catalog, character ? [character] : characters, byId, matches),
      { character: character ?? null, characters, byId, chains, selection });
  }

  function timelineQuest(quest, others) {
    const button = node('button', quest.name ?? `Quest #${quest.id}`, { type: 'button', className: 'timeline-quest' });
    const detailText = [quest.zone, others].filter(Boolean).join(' · ');
    if (detailText) button.append(node('span', detailText, { className: 'sub' }));
    button.setAttribute('aria-pressed', String(selection === quest.id));
    button.addEventListener('click', () => show(quest.id, button));
    return button;
  }

  function renderTimeline(query) {
    const matches = ({ id, name, zone }) => (!zoneFilter.value || zoneFilter.value === zone)
      && [id, name, zone].some((value) => String(value ?? '').toLowerCase().includes(query));
    const chosen = everyone.checked ? null : selectedCharacter();
    renderHeatmap(activityGrid(characters, byId, matches), { character: chosen, day: pickedDay });

    // Everyone's timeline is always read, so one character's day can say who did the same quest.
    const { days, before } = questTimeline(characters, byId);
    const own = (quests) => quests.filter((quest) => matches(quest) && (!chosen || quest.characters.includes(chosen)));
    const who = (quest) => {
      const others = quest.characters.filter((character) => character !== chosen).map(nameOf).join(', ');
      return chosen && others ? `same day as ${others}` : others;
    };
    const filtered = !!query || !!zoneFilter.value;
    const visible = days.filter(({ key }) => !pickedDay || key === pickedDay).map((day) => ({
      ...day, quests: own(day.quests), levels: day.levels.filter(({ character }) => !chosen || character === chosen),
    })).filter(({ quests, levels }) => quests.length || (!filtered && levels.length));

    if (chosen || pickedDay) {
      const reset = node('button', 'Show everyone, all days', { type: 'button' });
      reset.addEventListener('click', () => {
        everyone.checked = true;
        pickedDay = null;
        resetList();
      });
      const bar = node('div', '', { className: 'timeline-selection' });
      bar.append(node('strong', chosen ? nameOf(chosen) : 'Everyone'), reset);
      list.append(bar);
    }
    for (const { date, quests, levels } of visible.slice(0, shownDays)) {
      const section = node('section', '', { className: 'timeline-day' });
      section.append(node('h4', date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })));
      for (const { character, to } of levels) {
        section.append(node('p', `${chosen ? 'Reached' : `${nameOf(character)} reached`} level ${to}`, { className: 'timeline-level' }));
      }
      if (quests.length) {
        const zones = new Map();
        for (const { zone } of quests) if (zone) zones.set(zone, (zones.get(zone) ?? 0) + 1);
        const busiest = [...zones].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([zone, count]) => `${zone} ${count}`);
        section.append(node('p', [plural(quests.length, 'quest'), ...busiest].join(' · '), { className: 'muted' }),
          ...quests.map((quest) => timelineQuest(quest, who(quest))));
      }
      list.append(section);
    }
    if (visible.length > shownDays) {
      const more = node('button', `Show ${plural(Math.min(DAYS_PER_PAGE, visible.length - shownDays), 'earlier day')}`, { type: 'button' });
      more.addEventListener('click', () => {
        const next = shownDays;
        shownDays += DAYS_PER_PAGE;
        renderList();
        list.querySelectorAll('.timeline-day')[next]?.querySelector('button')?.focus();
      });
      list.append(more);
    }
    const earlier = pickedDay ? [] : own(before);
    if (earlier.length) {
      const details = node('details', '');
      details.append(node('summary', `${plural(earlier.length, 'quest')} completed before tracking began`));
      details.addEventListener('toggle', () => {
        if (details.open && details.childElementCount === 1) {
          details.append(...earlier.map((quest) => timelineQuest(quest, chosen ? '' : who(quest))));
        }
      });
      list.append(details);
    }
    if (!visible.length && !earlier.length) {
      list.append(node('p', filtered ? 'Nothing on the timeline matches these filters.'
        : pickedDay ? 'No quests finished that day.' : 'Nothing tracked yet.'));
    }
  }

  function addReadiness(info, quest) {
    const character = selectedCharacter();
    if (!quest || !character?.questLog?.completed) return;
    const { state, detail: need, steps } = questReadiness(quest, character, byId, completedQuestIds(character));
    const name = nameOf(character);
    const text = {
      ready: `${name} can pick this up now.`,
      level: `${name} needs level ${need}.`,
      requirement: `${name} also needs: ${need}.`,
      unavailable: `Not offered to ${name}’s race, class or faction.`,
      closed: `No longer available to ${name}: a later or alternative quest is done.`,
    }[state];
    if (text) info.append(node('p', text));
    if (state !== 'done') info.append(node('p', `Pick up: ${pickupText(quest, character.profile?.faction)}`));
    if (steps?.length) {
      const items = node('ol', '');
      items.append(...steps.map((step) => node('li', `${step.name} (${pickupText(step, character.profile?.faction)})`)));
      info.append(node('h4', 'Do first'), items);
    }
  }

  async function show(id, trigger) {
    const version = ++requestVersion;
    selection = id;
    if (trigger) {
      list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      trigger.setAttribute('aria-pressed', 'true');
    } else {
      renderList();
    }
    const current = log();
    const completed = current?.completed?.find((quest) => quest.id === id);
    const observation = current?.history?.find((quest) => quest.id === id);
    const local = byId.get(id);
    const title = node('h3', completed?.name ?? observation?.name ?? local?.name ?? `Quest #${id}`);
    const state = completed ? 'Completed'
      : observation ? 'Previously reported as completed'
      : current?.completed ? 'No completion recorded in the last sync' : 'Completion data unavailable';
    const info = node('div', '');
    const links = node('p', '', { className: 'quest-guide-links' });
    links.append(
      node('a', 'ForeverDB guide', { href: `https://foreverdb.net/quest/${id}` }),
      node('a', 'Wowhead Forever reference', { href: `https://www.wowhead.com/forever/quest=${id}` }),
      node('a', 'Wowhead Classic reference', { href: `https://www.wowhead.com/classic/quest=${id}` }),
    );
    detail.replaceChildren(title, node('p', state, { className: 'muted' }), info, links);
    if (completed || observation) detail.children[1].dataset.progress = 'done';
    if (observation) {
      const when = observation.firstSeen
        ? `First seen ${new Date(observation.firstSeen).toLocaleString()}`
        : 'Completed before tracking began';
      detail.insertBefore(node('p', when, { className: 'muted' }), info);
    }
    function renderDetails(remote, message) {
      const quest = { ...local, ...remote, objectives: remote?.objectives || local?.objectives };
      info.replaceChildren();
      addReadiness(info, local);
      for (const [label, field] of [['Objectives', 'objectives'], ['Quest dialog', 'description'], ['Turn-in dialog', 'completion']]) {
        if (typeof quest[field] === 'string' && quest[field].trim()) {
          info.append(node('h4', label), node('p', quest[field], { className: 'quest-dialog-text' }));
        }
      }
      addLocation(info, { ...quest, zone: local?.zone ?? quest.zone });
      const chain = chains.get(id);
      if (chain) info.append(node('p', `Quest chain: ${chain.name} · ${chain.count} quests`));
      if (message) info.append(node('p', message, { className: 'muted' }));
    }
    renderDetails(null, 'Checking for quest dialog…');

    try {
      if (!cache.has(id)) {
        const pending = fetch(`https://thewowdb.com/api/v1/forever/quest/${id}`, { signal: AbortSignal.timeout(8_000) })
          .then((response) => {
            if (response.status === 404) return null;
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          });
        cache.set(id, pending);
        pending.catch(() => cache.delete(id));
      }
      const quest = await cache.get(id);
      if (version !== requestVersion) return;
      title.textContent = quest?.name ?? title.textContent;
      renderDetails(quest, quest?.description ? null : 'Full quest dialog is unavailable here. See the external guides below.');
      if (quest) links.prepend(node('a', 'Data from TheWoWDB', { href: sourceLink(quest.links?.html) ?? 'https://thewowdb.com/' }));
    } catch {
      if (version === requestVersion) renderDetails(null, 'The dialog provider did not respond. See the external guides below.');
    }

  }

  $('quest-lookup').addEventListener('submit', (event) => {
    event.preventDefault();
    const id = Number(new FormData(event.currentTarget).get('questId'));
    if (Number.isSafeInteger(id) && id > 0) show(id);
  });
  function resetList() {
    first = 0;
    shownDays = DAYS_PER_PAGE;
    renderList();
    list.scrollTop = 0;
  }
  const views = ['next', 'party', 'timeline', 'map', 'list', 'open', 'all'];
  for (const key of views) {
    $(`quest-${key}-view`).addEventListener('click', () => {
      view = key;
      for (const candidate of views) $(`quest-${candidate}-view`).setAttribute('aria-pressed', String(view === candidate));
      resetList();
    });
  }
  filter.addEventListener('input', resetList);
  groupBy.addEventListener('change', resetList);
  zoneFilter.addEventListener('change', resetList);
  eligibleOnly.addEventListener('change', resetList);
  partner.addEventListener('change', resetList);
  mapEveryone.addEventListener('change', resetList);
  everyone.addEventListener('change', () => {
    pickedDay = null;
    resetList();
  });
  function changeCharacter() {
    requestVersion++;
    selection = undefined;
    detail.replaceChildren(node('p', 'Select a quest or enter a quest ID.'));
    renderPartners();
  }
  select.addEventListener('change', () => {
    changeCharacter();
    everyone.checked = false;
    pickedDay = null;
    resetList();
  });
  if (characters.length) renderPartners();
  renderList();

  let loading = false;
  async function loadCatalog() {
    if (loading) return;
    if (catalog) return;
    loading = true;
    catalogError = false;
    renderList();
    try {
      catalog = await loadQuestCatalog();
      byId = new Map(catalog.map((quest) => [quest.id, quest]));
      chains = questChains(catalog);
      dungeonIds = new Set(dungeonRanges.flatMap(([name]) =>
        dungeonQuests(catalog, name).quests.map(quest => quest.id)));
      if (selection) show(selection);
    } catch {
      catalog = undefined;
      catalogError = true;
    } finally {
      loading = false;
      resetList();
    }
  }
  retryCatalog.addEventListener('click', loadCatalog);
  const questTab = $('quest-tab');
  questTab.addEventListener('click', loadCatalog, { once: true });
  questTab.addEventListener('focus', loadCatalog, { once: true });
  if (questTab.getAttribute('aria-selected') === 'true') loadCatalog();
}
