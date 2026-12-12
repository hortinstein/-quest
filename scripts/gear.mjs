// Keep only stable equipped-item properties. Armory slot order, durability,
// temporary weapon buffs and the character's average item level can all vary.
export function gearSnapshot(gear) {
  if (!gear || typeof gear !== 'object' || Array.isArray(gear)) return null;
  const slots = {};
  for (const [key, item] of Object.entries(gear)) {
    if (item == null) continue;
    const id = item.item?.id ?? item.id;
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    if (item.enchantments != null && !Array.isArray(item.enchantments)) return null;
    const enchants = (item.enchantments ?? [])
      .filter(e => e?.enchantment_slot?.type !== 'TEMPORARY')
      .map(e => e?.enchantment_id ?? e?.display_string);
    if (enchants.some(id => id == null)) return null;
    slots[key] = [id, ...enchants.sort()];
  }
  return Object.keys(slots).length ? slots : null;
}

export function changedSlots(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key])).sort();
}
