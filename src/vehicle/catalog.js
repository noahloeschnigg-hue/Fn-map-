// Garage catalogue: paints and parts (German names). Stat modifiers are additive multipliers
// (e.g. topSpeed: 0.06 = +6 %). Progression decides prices/unlocks; the vehicle only applies them.

export const BASE_STATS = Object.freeze({
  topSpeed: 17.5,  // m/s (~63 km/h)
  accel: 6.8,      // m/s² at low speed
  handling: 1,     // steering / grip multiplier
  boost: 1,        // boost meter capacity + strength multiplier
});

export const PAINTS = [
  { id: 'creme', name: 'Cremeweiß', color: '#efe8d6', stripe: '#131315' },
  { id: 'mint', name: 'Mintgrün', color: '#a9d6c2', stripe: '#1d2a26' },
  { id: 'himmel', name: 'Himmelblau', color: '#9cc3e0', stripe: '#f1ece0' },
  { id: 'rosso', name: 'Corsa-Rot', color: '#b7271f', stripe: '#f3ead8' },
  { id: 'sonne', name: 'Sonnengelb', color: '#f0c440', stripe: '#1b1b1d' },
  { id: 'salbei', name: 'Salbei', color: '#9fae8a', stripe: '#f2ead6' },
  { id: 'nacht', name: 'Mitternacht', color: '#1f2433', stripe: '#d8b25a' },
  { id: 'koralle', name: 'Koralle', color: '#ee8a6e', stripe: '#fff5e6' },
  { id: 'gold', name: 'Goldene Stunde', color: '#d9a441', stripe: '#3a1f0e' },
  { id: 'schwarz', name: 'Klavierlack', color: '#121214', stripe: '#e9e2d0' },
];

/** slot -> [{id, name, stats?, desc}] (first entry = default) */
export const PARTS = {
  exhaust: [
    { id: 'standard', name: 'Serienauspuff', desc: 'Leise und zuverlässig.' },
    { id: 'sport', name: 'Sportauspuff', desc: 'Mehr Druck, mehr Klang.', stats: { accel: 0.08, topSpeed: 0.04 } },
    { id: 'racing', name: 'Rennbirne', desc: 'Laut, schnell, unvernünftig.', stats: { accel: 0.14, topSpeed: 0.08, boost: 0.1 } },
  ],
  wheels: [
    { id: 'steel', name: 'Stahlfelgen', desc: 'Klassisch in Wagenfarbe.' },
    { id: 'chrome', name: 'Chromfelgen', desc: 'Glänzt in der Abendsonne.', stats: { handling: 0.05 } },
    { id: 'gold', name: 'Goldfelgen', desc: 'Für echte Lichtkuriere.', stats: { handling: 0.1, accel: 0.03 } },
  ],
  seat: [
    { id: 'classic', name: 'Zweifarbige Sitzbank', desc: 'Marineblau mit Cremekeder.' },
    { id: 'sport', name: 'Sportsitz', desc: 'Schwarz, straff, mit Höcker.', stats: { handling: 0.04 } },
    { id: 'tan', name: 'Cognac-Leder', desc: 'Weiches Sattelleder.' },
  ],
  rack: [
    { id: 'bag', name: 'Gepäckträger mit Tasche', desc: 'Platz für Lieferungen.' },
    { id: 'crate', name: 'Holzkiste', desc: 'Für Brot und Blumen.' },
    { id: 'none', name: 'Ohne Träger', desc: 'Leicht und schlank.', stats: { accel: 0.03 } },
  ],
  lights: [
    { id: 'classic', name: 'Rundscheinwerfer', desc: 'Warmes Halogenlicht.' },
    { id: 'bright', name: 'Lichtkurier-Scheinwerfer', desc: 'Heller, weiter Lichtkegel – Schatten hassen ihn.', stats: {} , light: 1.6 },
    { id: 'amber', name: 'Bernstein-Glas', desc: 'Goldenes Licht in der Nacht.', light: 1.2 },
  ],
  mirrors: [
    { id: 'round', name: 'Rundspiegel', desc: 'Klassische Chromspiegel.' },
    { id: 'tall', name: 'Mod-Spiegel', desc: 'Hoch und zahlreich.' },
    { id: 'none', name: 'Ohne Spiegel', desc: 'Puristisch.' },
  ],
  engine: [
    { id: 'stock', name: 'Serienmotor 125', desc: 'Zweitakt, 125 cm³.' },
    { id: 'tuned', name: 'Tuning 150', desc: 'Mehr Hubraum.', stats: { accel: 0.12, topSpeed: 0.1 } },
    { id: 'race', name: 'Rennzylinder 200', desc: 'Für die Lange Nacht.', stats: { accel: 0.22, topSpeed: 0.18, boost: 0.15 } },
  ],
};

export function findPaint(idOrHex) {
  if (!idOrHex) return PAINTS[0];
  const p = PAINTS.find((x) => x.id === idOrHex);
  if (p) return p;
  return { id: 'custom', name: 'Sonderlack', color: String(idOrHex), stripe: null };
}

export function findPart(slot, id) {
  const list = PARTS[slot];
  if (!list) return null;
  return list.find((p) => p.id === id) || null;
}
