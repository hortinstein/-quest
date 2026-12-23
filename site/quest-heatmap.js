import { el } from './dom.js';

const STEPS = [[1, '1–2'], [3, '3–5'], [6, '6–10'], [11, '11+']];
const nameOf = (character) => character.profile?.name ?? character.name;
const longDay = (date) => date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const step = (count) => STEPS.filter(([minimum]) => count >= minimum).length;

/** Quest activity by character and day. Cells, day headings and names all call back when chosen. */
export function setupQuestHeatmap(container, { onCell, onDay, onCharacter }) {
  const tooltip = el('div', { className: 'tooltip', hidden: true });
  tooltip.setAttribute('aria-hidden', 'true'); // Each cell's label says the same.
  const scroller = el('div', { className: 'heatmap-scroll' });
  const legend = el('div', { className: 'legend heatmap-legend' }, 'Quests finished:',
    ...[['0', '0'], ...STEPS.map(([, label], index) => [String(index + 1), label])].map(([value, label]) => {
      const swatch = el('i', { className: 'heat' });
      swatch.dataset.step = value;
      return el('span', {}, swatch, label);
    }),
    el('span', {}, el('i', { className: 'heat heat-level' }), 'Level up'),
    el('span', {}, el('i', { className: 'heat heat-untracked' }), 'Not tracked yet'));
  container.append(scroller, legend, tooltip);
  let scrolled = false;
  let focus; // Row and column that arrow keys move from.

  function showTooltip(button, character, cell) {
    tooltip.replaceChildren(el('div', { className: 'tooltip-title', textContent: `${nameOf(character)} · ${longDay(cell.date)}` }),
      el('div', { textContent: !cell.tracked ? 'Not tracked yet' : `${cell.quests.length} quest${cell.quests.length === 1 ? '' : 's'}` }));
    if (cell.level) tooltip.append(el('div', { className: 'timeline-level', textContent: `Reached level ${cell.level}` }));
    const zones = new Map();
    for (const { zone } of cell.quests) if (zone) zones.set(zone, (zones.get(zone) ?? 0) + 1);
    for (const [zone, count] of [...zones].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
      tooltip.append(el('div', { className: 'sub', textContent: `${zone} ${count}` }));
    }
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    const left = target.left - box.left + target.width / 2 - tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.max(0, Math.min(left, box.width - tooltip.offsetWidth))}px`;
    const below = target.bottom - box.top + 6;
    const above = target.top - box.top - tooltip.offsetHeight - 6;
    tooltip.style.top = `${target.top - tooltip.offsetHeight - 6 > 0 ? above : below}px`;
  }
  const hideTooltip = () => { tooltip.hidden = true; };
  scroller.addEventListener('scroll', hideTooltip);

  return function render({ days, rows }, { character: chosen, day }) {
    const left = scroller.scrollLeft;
    const restoreFocus = scroller.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    hideTooltip();
    container.hidden = !days.length;
    if (!days.length) return;
    const table = el('table', { className: 'heatmap' });
    table.setAttribute('aria-label', 'Quests finished by character and day. Use the arrow keys to move between cells.');

    const months = el('tr', {}, el('td'));
    for (const { date } of days) {
      const label = date.toLocaleDateString(undefined, { month: 'short' });
      const previous = months.lastChild;
      if (previous.textContent === label) previous.colSpan += 1;
      else months.append(el('th', { scope: 'colgroup' }, el('span', { textContent: label })));
    }
    const heading = el('tr', {}, el('td'), ...days.map(({ key, date }) => {
      const button = el('button', { type: 'button', textContent: date.getDate(), title: `Everyone on ${longDay(date)}` });
      button.setAttribute('aria-label', `Everyone on ${longDay(date)}`);
      button.setAttribute('aria-pressed', String(!chosen && day === key));
      button.dataset.focus = `day ${key}`;
      button.tabIndex = -1;
      button.addEventListener('click', () => onDay(key));
      return el('th', { scope: 'col' }, button);
    }));
    table.append(el('thead', {}, months, heading));

    const cells = [];
    const body = el('tbody');
    rows.forEach(({ character, cells: row }, y) => {
      const name = el('button', { type: 'button', className: 'map-character-button', textContent: nameOf(character) });
      name.setAttribute('aria-pressed', String(chosen === character && !day));
      name.dataset.focus = `name ${character.key}`;
      name.addEventListener('click', () => onCharacter(character));
      const total = row.reduce((sum, { quests }) => sum + quests.length, 0);
      const line = el('tr', {}, el('th', { scope: 'row' }, name,
        el('span', { className: 'sub', textContent: `${character.person} · ${total} quest${total === 1 ? '' : 's'}` })));
      cells.push(row.map((cell, x) => {
        const button = el('button', { type: 'button', className: 'heat', disabled: !cell.tracked, tabIndex: -1 });
        button.dataset.step = step(cell.quests.length);
        button.dataset.focus = `cell ${character.key} ${cell.key}`;
        button.classList.toggle('heat-level', !!cell.level);
        button.classList.toggle('heat-untracked', !cell.tracked);
        button.setAttribute('aria-pressed', String(day === cell.key && (!chosen || chosen === character)));
        button.setAttribute('aria-label', `${nameOf(character)}, ${longDay(cell.date)}: ${cell.quests.length} quests${cell.level ? `, reached level ${cell.level}` : ''}`);
        button.addEventListener('click', () => {
          focus = [y, x];
          onCell(character, cell.key);
        });
        button.addEventListener('mouseenter', () => showTooltip(button, character, cell));
        button.addEventListener('mouseleave', hideTooltip);
        button.addEventListener('focus', () => showTooltip(button, character, cell));
        button.addEventListener('blur', hideTooltip);
        line.append(el('td', {}, button));
        return button;
      }));
      body.append(line);
    });
    // One tab stop for the whole grid. Arrow keys move between tracked cells.
    const usable = (at) => at && cells[at[0]]?.[at[1]] && !cells[at[0]][at[1]].disabled;
    if (!usable(focus)) focus = [cells.findIndex((row) => !row.at(-1).disabled), days.length - 1];
    if (usable(focus)) cells[focus[0]][focus[1]].tabIndex = 0;
    body.addEventListener('keydown', (event) => {
      const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
      if (!move || !event.target.classList.contains('heat')) return;
      event.preventDefault();
      let next = [focus[0] + move[0], focus[1] + move[1]];
      while (cells[next[0]]?.[next[1]]?.disabled) next = [next[0] + move[0], next[1] + move[1]];
      if (!usable(next)) return;
      cells[focus[0]][focus[1]].tabIndex = -1;
      focus = next;
      cells[focus[0]][focus[1]].tabIndex = 0;
      cells[focus[0]][focus[1]].focus();
    });
    table.append(body);
    scroller.replaceChildren(table);
    // Open on the most recent days, then leave the position alone.
    scroller.scrollLeft = scrolled ? left : scroller.scrollWidth;
    scrolled ||= scroller.clientWidth > 0;
    if (restoreFocus) {
      [...scroller.querySelectorAll('button')].find(({ dataset }) => dataset.focus === restoreFocus)?.focus({ preventScroll: true });
      hideTooltip(); // The list below now shows this day.
    }
  };
}
