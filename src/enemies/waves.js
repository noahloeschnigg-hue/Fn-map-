// Night/wave composition. A night is a sequence of waves; each wave has a point budget spent on types
// unlocked by the night number. Every 5th night is "Die Lange Nacht" with the Nachtkönig.

export const COST = { kriecher: 1, flatterer: 2.2, spucker: 2.6, lampenfresser: 3.2, waechter: 5.5 };
export const UNLOCK = { kriecher: [1, 1], lampenfresser: [1, 2], spucker: [2, 1], flatterer: [2, 3], waechter: [3, 2] };
// [first night, first wave in that night]

export function isBossNight(n) { return n > 0 && n % 5 === 0; }

export function wavesForNight(n) { return Math.min(7, 3 + Math.floor((n - 1) / 2)); }

/** Returns an array of type ids for wave `w` (1-based) of night `n`. */
export function composeWave(n, w, diff, rng = Math.random) {
  const boss = isBossNight(n);
  let budget = (5 + n * 2.4 + w * 2.2) * diff.count * (boss ? 0.55 : 1);
  const avail = Object.keys(COST).filter((t) => n > UNLOCK[t][0] || (n === UNLOCK[t][0] && w >= UNLOCK[t][1]));
  const out = [];
  // guarantee one of the newest unlocked type to introduce it
  const intro = avail.filter((t) => n === UNLOCK[t][0] && w === UNLOCK[t][1]);
  for (const t of intro) { out.push(t); budget -= COST[t]; }
  // Lampenfresser: at most 1 + n/3 per wave
  let lampLeft = 1 + Math.floor(n / 3);
  let guard = 0;
  while (budget > 0.9 && guard++ < 200) {
    const weights = avail.map((t) => {
      if (t === 'lampenfresser' && lampLeft <= 0) return 0;
      if (COST[t] > budget + 0.5) return 0;
      return t === 'kriecher' ? 5 : t === 'spucker' ? 1.6 + n * 0.1 : t === 'flatterer' ? 1.3 + n * 0.1 : t === 'waechter' ? 0.5 + n * 0.12 : 1.0;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    if (sum <= 0) break;
    let r = rng() * sum, pick = avail[0];
    for (let i = 0; i < avail.length; i++) { r -= weights[i]; if (r <= 0) { pick = avail[i]; break; } }
    if (pick === 'lampenfresser') lampLeft--;
    out.push(pick); budget -= COST[pick];
  }
  return out;
}
