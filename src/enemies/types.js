// Schatten type definitions: stats, AI tuning, rewards. German display names.
// Distances in metres, speeds in m/s, times in seconds. Damage values are base values (scaled by night + difficulty).

export const TYPES = {
  kriecher: {
    id: 'kriecher', name: 'Kriecher', desc: 'Schnelle kleine Schwarmwesen',
    hp: 34, speed: 6.4, accel: 26, turn: 10, radius: 0.45, height: 0.7, mass: 0.6,
    damage: 7, attackRange: 1.35, attackWindup: 0.32, attackCooldown: 1.1, lunge: 7,
    aggroRange: 60, fear: 0.55, fearLantern: 0.9, staggerThreshold: 10, staggerTime: 0.45,
    xp: 8, money: 3, capacity: 72, wanderSpeed: 2.2, separation: 1.1, sizeVar: 0.18,
    edge: '#8a5cff', eye: [1.5, 0.35, 2.6],
  },
  waechter: {
    id: 'waechter', name: 'Wächter', desc: 'Gepanzert, mit Schattenschild',
    hp: 190, shield: 110, speed: 2.7, accel: 9, turn: 3.2, radius: 0.95, height: 2.4, mass: 4,
    damage: 22, attackRange: 2.8, attackWindup: 0.95, attackCooldown: 2.6, slamRadius: 3.0,
    aggroRange: 55, fear: 1.25, fearLantern: 2.2, staggerThreshold: 55, staggerTime: 0.9,
    xp: 40, money: 16, capacity: 18, wanderSpeed: 1.1, separation: 2.1, sizeVar: 0.08,
    edge: '#5a7bff', eye: [0.5, 1.0, 2.8],
  },
  spucker: {
    id: 'spucker', name: 'Spucker', desc: 'Spuckt Schattengeschosse aus der Ferne',
    hp: 62, speed: 3.8, accel: 14, turn: 6, radius: 0.6, height: 1.7, mass: 1.2,
    damage: 11, attackRange: 18, keepAway: [9, 15], attackWindup: 0.75, attackCooldown: 2.3,
    projectileSpeed: 15, aggroRange: 60, fear: 0.7, fearLantern: 1.1, staggerThreshold: 18, staggerTime: 0.6,
    xp: 18, money: 7, capacity: 24, wanderSpeed: 1.4, separation: 1.6, sizeVar: 0.12,
    edge: '#c65cff', eye: [2.6, 0.45, 1.7],
  },
  flatterer: {
    id: 'flatterer', name: 'Flatterer', desc: 'Fliegt und stürzt sich herab',
    hp: 44, speed: 8.5, accel: 18, turn: 4, radius: 0.6, height: 0.6, mass: 0.5, flying: true, altitude: [5.5, 8.5],
    damage: 12, attackRange: 14, diveSpeed: 19, attackWindup: 0.55, attackCooldown: 3.2,
    aggroRange: 70, fear: 0.6, fearLantern: 99, staggerThreshold: 14, staggerTime: 0.5,
    xp: 15, money: 6, capacity: 24, wanderSpeed: 5, separation: 2.4, sizeVar: 0.15,
    edge: '#5ad1ff', eye: [0.4, 1.9, 2.5],
  },
  lampenfresser: {
    id: 'lampenfresser', name: 'Lampenfresser', desc: 'Verschlingt die Laternen der Stadt',
    hp: 95, speed: 4.1, accel: 12, turn: 5, radius: 0.7, height: 2.6, mass: 1.6,
    damage: 13, attackRange: 1.9, attackWindup: 0.5, attackCooldown: 1.6, eatTime: 3.2,
    aggroRange: 9, fear: 2.0, fearLantern: 99, staggerThreshold: 24, staggerTime: 0.6,
    xp: 30, money: 14, capacity: 14, wanderSpeed: 1.6, separation: 1.6, sizeVar: 0.08,
    edge: '#ffb35a', eye: [2.8, 1.4, 0.3],
  },
  nachtkoenig: {
    id: 'nachtkoenig', name: 'Der Nachtkönig', title: 'Herrscher der Langen Nacht', boss: true,
    hp: 2600, speed: 3.6, accel: 10, turn: 2.6, radius: 1.6, height: 5.2, mass: 20,
    damage: 26, attackRange: 26, aggroRange: 120, fear: 99, fearLantern: 99, staggerThreshold: 260, staggerTime: 1.4,
    xp: 650, money: 400, capacity: 1, wanderSpeed: 1.5, separation: 3.5, sizeVar: 0,
    edge: '#ff5a3a', eye: [3.2, 0.5, 0.25],
  },
};

export const TYPE_IDS = Object.keys(TYPES);
export const REGULAR_TYPES = TYPE_IDS.filter((t) => !TYPES[t].boss);

/** Difficulty → multipliers. Accepts 'leicht'|'normal'|'schwer'|'albtraum' (or English), or a number (1 = normal). */
export function difficultyScale(d) {
  if (typeof d === 'number' && Number.isFinite(d)) return { hp: d, dmg: d, count: 0.6 + 0.4 * d, aggression: d };
  const k = String(d ?? 'normal').toLowerCase();
  if (k === 'leicht' || k === 'easy' || k === 'story') return { hp: 0.75, dmg: 0.6, count: 0.75, aggression: 0.8 };
  if (k === 'schwer' || k === 'hard') return { hp: 1.25, dmg: 1.3, count: 1.2, aggression: 1.15 };
  if (k === 'albtraum' || k === 'nightmare' || k === 'brutal') return { hp: 1.6, dmg: 1.6, count: 1.45, aggression: 1.3 };
  return { hp: 1, dmg: 1, count: 1, aggression: 1 };
}

/** Per-night scaling (night 1 = 1). */
export function nightScale(n) {
  const k = Math.max(0, (n | 0) - 1);
  return { hp: 1 + k * 0.12, dmg: 1 + k * 0.07, reward: 1 + k * 0.08 };
}
