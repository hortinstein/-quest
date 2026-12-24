import { el } from './dom.js';
import { pickupText, questReadiness } from './quest-planner.js';

const nameOf = (character) => character.profile?.name ?? character.name;
const names = (characters) => characters.map(nameOf).join(', ');
const percent = (done, total) => (total ? Math.floor(done / total * 100) : 0);
const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
const SHADES = [[1, '1'], [2, '2–3'], [4, '4–5'], [6, '6+']];
const shade = (count) => SHADES.filter(([minimum]) => count >= minimum).length;

/** Draws a box for every quest, grouped by region and zone. */
export function setupCompletionView(container, onSelect) {
  const summary = el('div', { className: 'completion-summary' });
  const legend = el('div', { className: 'legend' });
  const regions = el('div');
  const tooltip = el('div', { className: 'tooltip completion-tooltip', hidden: true });
  tooltip.setAttribute('aria-hidden', 'true'); // Boxes have labels, and selecting one shows the full details.
  container.append(summary, legend, regions, tooltip);
  let context;
  let entries = new Map();
  const collapsed = new Set();

  function progress(done, total) {
    const bar = el('span', { className: 'completion-bar' });
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('span');
    fill.style.width = `${total ? done / total * 100 : 0}%`;
    bar.append(fill);
    return bar;
  }

  function statusLines({ quest, done, ready, later }) {
    const { character, byId } = context;
    if (!character) {
      return [
        done.length ? `Done by ${names(done)}` : 'Nobody has done this yet',
        ...(ready.length ? [`Can do now: ${names(ready)}`] : []),
        ...(later.length ? [`Not yet: ${names(later)}`] : []),
      ];
    }
    if (done.length) {
      const seen = character.questLog.history?.find(({ id }) => id === quest.id)?.firstSeen;
      return [seen ? `Done, first seen ${shortDate(seen)}` : 'Done before tracking began'];
    }
    const { state, detail, steps } = questReadiness(quest, character, byId);
    return [{
      ready: 'Can pick up now',
      level: `Needs level ${detail}`,
      requirement: `Also needs: ${detail}`,
      prerequisite: steps?.length
        ? `Do first: ${steps.slice(0, 3).map(({ name }) => name).join(', then ')}${steps.length > 3 ? ` and ${steps.length - 3} more` : ''}`
        : 'Needs an earlier quest',
    }[state] ?? 'Not available right now'];
  }

  function showTooltip(box) {
    const entry = entries.get(Number(box.dataset.id));
    if (!entry) return;
    const { quest } = entry;
    const { characters, character, chains, byId } = context;
    const chain = chains.get(quest.id);
    const objectives = quest.objectives?.replace(/\s+/g, ' ').trim();
    const line = (label, text) => el('div', {}, el('span', { className: 'sub', textContent: `${label} ` }), text);
    const [status, ...more] = statusLines(entry);
    const others = character ? characters.filter((other) => other !== character
      && other.questLog?.history?.some(({ id }) => id === quest.id)) : [];
    tooltip.replaceChildren(
      el('div', { className: 'tooltip-title', textContent: quest.name }),
      el('div', { className: entry.done.length ? 'completion-done' : 'completion-open', textContent: status }),
      ...more.map((text) => el('div', { textContent: text })),
      line('Level', `${quest.level > 0 ? quest.level : 'varies'}${quest.minLevel > 1 ? ` (from ${quest.minLevel})` : ''}`),
      line('Pick up', pickupText(quest, (character ?? characters[0])?.profile?.faction)),
      ...(chain && chain.name !== quest.name ? [line('Chain', `${chain.name}, ${chain.count} quests`)] : []),
      ...(others.length ? [line('Also done by', names(others))] : []),
      ...(objectives ? [el('p', { textContent: objectives.length > 180 ? `${objectives.slice(0, 177).trimEnd()}…` : objectives })] : []),
    );
    tooltip.hidden = false;
    const area = container.getBoundingClientRect();
    const target = box.getBoundingClientRect();
    const left = target.left - area.left + target.width / 2 - tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.max(0, Math.min(left, area.width - tooltip.offsetWidth))}px`;
    const above = target.top - tooltip.offsetHeight - 8;
    tooltip.style.top = `${(above > 0 ? above : target.bottom + 8) - area.top}px`;
  }
  const hideTooltip = () => { tooltip.hidden = true; };
  const boxOf = (event) => event.target.closest?.('.quest-box');

  // One set of listeners serves every box, since there can be thousands.
  regions.addEventListener('mouseover', (event) => (boxOf(event) ? showTooltip(boxOf(event)) : hideTooltip()));
  regions.addEventListener('mouseleave', hideTooltip);
  regions.addEventListener('focusin', (event) => { if (boxOf(event)) showTooltip(boxOf(event)); });
  regions.addEventListener('focusout', hideTooltip);
  regions.addEventListener('click', (event) => {
    const box = boxOf(event);
    if (!box) return;
    regions.querySelector('.quest-box[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    box.setAttribute('aria-pressed', 'true');
    hideTooltip(); // The details panel says more.
    onSelect(Number(box.dataset.id), box);
  });
  // Each zone is one tab stop. Arrow keys move between its boxes.
  regions.addEventListener('keydown', (event) => {
    const box = boxOf(event);
    if (event.key === 'Escape') hideTooltip();
    if (!box || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const boxes = [...box.parentElement.children];
    const perRow = boxes.filter(({ offsetTop }) => offsetTop === boxes[0].offsetTop).length;
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow }[event.key];
    const next = boxes[boxes.indexOf(box) + move];
    if (!next) return;
    box.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });

  function questBox(entry, index, selection) {
    const { character } = context;
    const { quest, done, ready } = entry;
    const box = el('button', { type: 'button', className: 'quest-box', tabIndex: index ? -1 : 0 });
    box.dataset.id = quest.id;
    if (done.length) box.dataset.step = character ? 3 : shade(done.length);
    else if (ready.length) box.classList.add('quest-box-ready');
    box.setAttribute('aria-pressed', String(selection === quest.id));
    const state = done.length ? (character ? 'done' : `done by ${done.length}`) : ready.length ? 'can do now' : 'not yet';
    box.setAttribute('aria-label', `${quest.name}, level ${quest.level}, ${state}`);
    return box;
  }

  function zoneCard(zone, selection) {
    const complete = zone.done === zone.total;
    const range = zone.low ? ` Level ${zone.low === zone.high ? zone.low : `${zone.low}–${zone.high}`}` : '';
    const grid = el('div', { className: 'quest-boxes' }, ...zone.entries.map((entry, index) => questBox(entry, index, selection)));
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', `${zone.name} quests. Use the arrow keys to move between them.`);
    return el('section', { className: 'completion-zone' },
      el('h5', {}, el('span', { textContent: zone.name }),
        el('span', { className: complete ? 'completion-done' : '', textContent: `${complete ? '✓ ' : ''}${zone.done} / ${zone.total}` })),
      el('span', { className: 'sub', textContent: `${range} · ${percent(zone.done, zone.total)}%`.replace(/^ · /, '') }),
      grid);
  }

  /** `character` is null when showing everyone. */
  return function render(map, options) {
    context = options;
    const { character, selection } = options;
    hideTooltip();
    entries = new Map(map.regions.flatMap(({ zones }) => zones.flatMap((zone) => zone.entries)).map((entry) => [entry.quest.id, entry]));
    summary.replaceChildren(
      el('strong', { textContent: `${map.done.toLocaleString()} of ${map.total.toLocaleString()} quests` }),
      el('span', { textContent: `${percent(map.done, map.total)}% done by ${character ? nameOf(character) : 'at least one character'}` }),
      progress(map.done, map.total));
    const key = (label, props, step) => {
      const swatch = el('i', { className: 'quest-box', ...props });
      if (step) swatch.dataset.step = step;
      return el('span', {}, swatch, label);
    };
    legend.replaceChildren(
      ...(character ? [key('Done', {}, 3)] : ['Characters who have done it:', ...SHADES.map(([, label], index) => key(label, {}, index + 1))]),
      key(character ? 'Can do now' : 'Nobody yet, someone can do it now', { className: 'quest-box quest-box-ready' }),
      key('Not yet', {}));
    regions.replaceChildren(...map.regions.map((region) => el('details', {
      className: 'completion-region', open: !collapsed.has(region.name),
      ontoggle: ({ target }) => (target.open ? collapsed.delete(region.name) : collapsed.add(region.name)),
    },
      el('summary', {}, el('strong', { textContent: region.name }),
        el('span', { textContent: `${region.done.toLocaleString()} / ${region.total.toLocaleString()} · ${percent(region.done, region.total)}%` }),
        progress(region.done, region.total)),
      el('div', { className: 'completion-zones' }, ...region.zones.map((zone) => zoneCard(zone, selection))))));
    if (!map.regions.length) regions.append(el('p', { textContent: 'No quests match these filters.' }));
  };
}
