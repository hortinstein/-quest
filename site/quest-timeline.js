import { isOfferedTo } from './quest-planner.js';

function dayKey(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Drops completions the character did not earn. Blizzard marks every version of a quest as
 * complete at once, including the opposing faction's and the ones for other professions.
 */
export function earnedQuests(records, character, byId) {
  const kept = new Set();
  return records.filter(({ id }) => {
    const quest = byId.get(id);
    if (quest && !isOfferedTo(quest, character.profile)) return false;
    if (quest?.exclusive?.some((other) => kept.has(other))) return false;
    kept.add(id);
    return true;
  });
}

/**
 * Quests and level-ups by local day, newest first. Quests with no first-seen date were already
 * complete at the first sync and are returned separately as `before`.
 */
export function questTimeline(characters, byId = new Map()) {
  const days = new Map();
  const before = new Map();
  const day = (iso) => {
    const date = new Date(iso);
    const key = dayKey(date);
    if (!days.has(key)) days.set(key, { key, date, quests: new Map(), levels: [] });
    return days.get(key);
  };
  for (const character of characters) {
    const log = character.questLog;
    for (const record of earnedQuests(log?.history ?? log?.completed ?? [], character, byId)) {
      const target = record.firstSeen ? day(record.firstSeen).quests : before;
      if (!target.has(record.id)) {
        const quest = byId.get(record.id);
        target.set(record.id, { ...quest, id: record.id, name: record.name ?? quest?.name, characters: [] });
      }
      target.get(record.id).characters.push(character);
    }
    let previous;
    for (const { t, level } of character.snapshots ?? []) {
      if (!Number.isInteger(level)) continue;
      if (previous != null && level > previous) {
        const { levels } = day(t);
        const existing = levels.find((entry) => entry.character === character);
        if (existing) existing.to = level;
        else levels.push({ character, from: previous, to: level });
      }
      previous = level;
    }
  }
  const quests = (map) => [...map.values()].sort((a, b) =>
    (a.zone ?? '\uffff').localeCompare(b.zone ?? '\uffff') || (a.level ?? 0) - (b.level ?? 0) || a.id - b.id);
  return {
    days: [...days.values()].sort((a, b) => b.key.localeCompare(a.key))
      .map((entry) => ({ ...entry, quests: quests(entry.quests) })),
    before: quests(before),
  };
}

/**
 * One row per character and one cell per local day, from the first day quests were tracked to the
 * latest sync. `matches` filters which quests count.
 */
export function activityGrid(characters, byId = new Map(), matches = () => true) {
  const synced = characters.filter(({ questLog }) => questLog?.updatedAt);
  const seen = synced.flatMap(({ questLog }) => (questLog.history ?? []).map(({ firstSeen }) => firstSeen)).filter(Boolean).sort();
  if (!seen.length) return { days: [], rows: [] };
  const end = dayKey(new Date(synced.map(({ questLog }) => questLog.updatedAt).sort().at(-1)));
  const first = new Date(seen[0]);
  const days = [];
  for (let offset = 0; ; offset += 1) {
    // Noon avoids skipping or repeating a day when the clocks change.
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + offset, 12);
    const key = dayKey(date);
    if (key > end) break;
    days.push({ key, date });
  }
  const rows = characters.map((character) => {
    const active = new Map(questTimeline([character], byId).days.map((day) => [day.key, day]));
    const since = character.questLog?.updatedAt && character.firstSeen ? dayKey(new Date(character.firstSeen)) : '\uffff';
    return {
      character,
      cells: days.map(({ key, date }) => ({
        key, date, tracked: key >= since,
        quests: (active.get(key)?.quests ?? []).filter(matches),
        level: active.get(key)?.levels[0]?.to ?? null,
      })),
    };
  });
  return { days, rows };
}
