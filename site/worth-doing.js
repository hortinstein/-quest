import { el } from './dom.js';
import { rewardProgress, setupRewardTable } from './reward-table.js';

/**
 * Hand-picked quests whose reward stays useful: experience, travel speed, bag space or a shortcut.
 * Effects come from the Forever item tooltips. The size of the Cozy Sleeping Bag bonus, and the
 * quests for Hyjal Postal Clasp and Big Bauble Bag, come from published guides.
 */
export const worthDoing = [
  { quest: 79976, reward: 'Cozy Sleeping Bag', benefit: 'Up to 3% more experience from everything after resting in it' },
  { quest: 778, reward: 'Nifty Stopwatch', benefit: '40% run speed for 10 seconds, every 6 minutes' },
  { quest: 97821, reward: 'Mirage Mirror', benefit: '25% speed for 10 seconds, or 50% and invisible out of combat in deserts' },
  { quest: 2770, reward: 'Carrot on a Stick', benefit: '3% mount speed while worn' },
  { quest: 618, reward: "Smotts' Compass", benefit: 'Finds the nearest treasure chest outdoors' },
  { quest: 7046, reward: 'Scepter of Celebras', benefit: 'Opens a portal to inner Maraudon for the group' },
  { quest: 92066, reward: 'Guidance of Ursoc', benefit: '2% movement speed in forests and grasslands while worn' },
  { quest: 7441, reward: 'Spry Boots', benefit: 'Small run and swim speed boost while worn' },
  { quest: 93269, reward: 'Hyjal Postal Clasp', benefit: '5% run and swim speed while worn. The quest also gives an 18-slot bag' },
  { quest: 99602, reward: 'Big Bauble Bag', benefit: '22-slot bag, from the Hyjal Summit raid' },
];

/** One row per quest, lowest required level first, with each character's progress. */
export function worthDoingQuests(characters, byId) {
  return worthDoing.filter(({ quest }) => byId.has(quest)).map(({ quest, reward, benefit }) => ({
    reward, benefit, ...rewardProgress([byId.get(quest)], characters, byId),
  })).sort((a, b) => a.quest.minLevel - b.quest.minLevel);
}

export function setupWorthDoing(characters) {
  return setupRewardTable('worth', characters, {
    build: (byId) => worthDoingQuests(characters, byId),
    reward: ({ reward, benefit }) => [el('strong', { textContent: reward }), el('span', { textContent: benefit })],
    summary: (offered, ready) => `${offered.length} quests with a reward that keeps paying off, lowest level first. ${ready} can be picked up now by at least one of these characters.`,
  });
}
