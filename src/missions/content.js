// Mission content tables (German): cargo, clients, daily challenge pool, side quests, tutorial steps.
// Pure data + tiny helpers; no THREE / game access here.

/** Seeded PRNG (mulberry32). Returns () => 0..1 */
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length) % arr.length];
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const fmtLire = (n) => `${Math.round(n).toLocaleString('de-DE')} ₤`;

// ------------------------------------------------------------------ delivery cargo
// urgency: multiplies the expected riding speed (higher = less time). payMul: base pay multiplier.
export const CARGO = [
  { id: 'brot', name: 'Frisches Brot', icon: '🥖', fragile: false, urgency: 1.0, payMul: 0.9, desc: 'Noch warm aus dem Ofen.' },
  { id: 'espresso', name: 'Espressobohnen', icon: '☕', fragile: false, urgency: 1.0, payMul: 1.0, desc: 'Ohne Kaffee steht die Stadt still.' },
  { id: 'blumen', name: 'Blumenstrauß', icon: '💐', fragile: true, urgency: 1.05, payMul: 1.15, desc: 'Für eine Verlobung – keine Knicke!' },
  { id: 'torte', name: 'Hochzeitstorte', icon: '🎂', fragile: true, urgency: 0.95, payMul: 1.6, desc: 'Drei Stockwerke Sahne. Bitte nicht kippen.' },
  { id: 'wein', name: 'Weinflaschen', icon: '🍷', fragile: true, urgency: 1.0, payMul: 1.35, desc: 'Ein guter Jahrgang klirrt nicht.' },
  { id: 'vase', name: 'Porzellanvase', icon: '🏺', fragile: true, urgency: 0.9, payMul: 1.7, desc: 'Ein Erbstück der Familie Rossi.' },
  { id: 'medizin', name: 'Medizin', icon: '💊', fragile: false, urgency: 1.3, payMul: 1.4, desc: 'Dringend! Jede Sekunde zählt.' },
  { id: 'gelato', name: 'Gelato', icon: '🍨', fragile: false, urgency: 1.35, payMul: 1.3, desc: 'Schmilzt in der Sonne – schnell!' },
  { id: 'pizza', name: 'Pizza Margherita', icon: '🍕', fragile: false, urgency: 1.25, payMul: 1.1, desc: 'Heiß serviert oder gar nicht.' },
  { id: 'briefe', name: 'Briefe', icon: '✉️', fragile: false, urgency: 1.0, payMul: 0.85, desc: 'Die Post von heute morgen.' },
  { id: 'zeitungen', name: 'Zeitungen', icon: '📰', fragile: false, urgency: 1.1, payMul: 0.8, desc: 'Druckfrisch – „Schatten über Vespera?"' },
  { id: 'ersatzteile', name: 'Rollerersatzteile', icon: '🔧', fragile: false, urgency: 0.95, payMul: 1.05, desc: 'Schwer, aber robust.' },
  { id: 'grammophon', name: 'Antikes Grammophon', icon: '🎺', fragile: true, urgency: 0.85, payMul: 1.9, desc: 'Älter als der Glockenturm.' },
  { id: 'oel', name: 'Lampenöl', icon: '🛢️', fragile: false, urgency: 1.0, payMul: 1.2, desc: 'Für die Laternen der Stadt.' },
  { id: 'eier', name: 'Frische Eier', icon: '🥚', fragile: true, urgency: 1.0, payMul: 1.1, desc: 'Zwei Dutzend vom Bauernhof.' },
];
export const cargoById = (id) => CARGO.find((c) => c.id === id) || CARGO[0];

export const CLIENTS = [
  'Signora Bruni', 'Herr Albrecht', 'Nonna Pina', 'Dottore Ferri', 'Frau Lindqvist', 'Marco Valli', 'Giulia Conti',
  'Familie Rossi', 'Pater Anselm', 'Bürgermeister Oddo', 'Frau Hartmann', 'Luca der Maler', 'Tante Rosa', 'Kapitän Moretti',
  'Professorin Weiß', 'Enzo vom Markt', 'Die Zwillinge Sala', 'Madame Colette', 'Herr Kowalski', 'Bianca Fiore',
];

export const GRADES = [
  { id: 'S', min: 0.9, label: 'Meisterlich', xp: 40 },
  { id: 'A', min: 0.72, label: 'Ausgezeichnet', xp: 25 },
  { id: 'B', min: 0.5, label: 'Gut', xp: 12 },
  { id: 'C', min: 0, label: 'Geliefert', xp: 0 },
];
export const gradeFor = (score) => GRADES.find((g) => score >= g.min) || GRADES[GRADES.length - 1];

// ------------------------------------------------------------------ daily challenges
// metric names are evaluated by the missions system (see docs/systems/missions.md).
export const DAILY_POOL = [
  { id: 'd_deliver3', text: 'Liefere 3 Pakete aus', metric: 'deliveries', target: 3, money: 150, xp: 120 },
  { id: 'd_deliver5', text: 'Liefere 5 Pakete aus', metric: 'deliveries', target: 5, money: 260, xp: 200 },
  { id: 'd_fragile', text: 'Liefere ein zerbrechliches Paket ohne Kratzer', metric: 'fragilePerfect', target: 1, money: 180, xp: 140 },
  { id: 'd_gradeS', text: 'Erreiche eine S-Bewertung bei einer Lieferung', metric: 'gradeS', target: 1, money: 200, xp: 160 },
  { id: 'd_drift500', text: 'Schaffe einen Drift mit 500 Punkten', metric: 'driftBest', target: 500, money: 140, xp: 110 },
  { id: 'd_drift3000', text: 'Sammle 3.000 Driftpunkte', metric: 'driftTotal', target: 3000, money: 170, xp: 130 },
  { id: 'd_ride3', text: 'Fahre 3 km mit dem Roller', metric: 'rideKm', target: 3, money: 120, xp: 100 },
  { id: 'd_shards2', text: 'Finde 2 Sonnensplitter', metric: 'shards', target: 2, money: 160, xp: 150 },
  { id: 'd_kills25', text: 'Vertreibe 25 Schatten', metric: 'kills', target: 25, money: 180, xp: 160 },
  { id: 'd_ram5', text: 'Überfahre 5 Schatten mit dem Roller', metric: 'ramKills', target: 5, money: 170, xp: 140 },
  { id: 'd_flares5', text: 'Wirf 5 Fackeln', metric: 'flares', target: 5, money: 100, xp: 80 },
  { id: 'd_air', text: 'Fliege 1,5 Sekunden durch die Luft', metric: 'airBest', target: 1.5, money: 150, xp: 120 },
  { id: 'd_jumps5', text: 'Springe 5-mal mit dem Roller', metric: 'jumps', target: 5, money: 110, xp: 90 },
  { id: 'd_tips', text: 'Verdiene 120 ₤ Trinkgeld', metric: 'tips', target: 120, money: 150, xp: 120 },
  { id: 'd_boost', text: 'Boost insgesamt 30 Sekunden lang', metric: 'boostTime', target: 30, money: 100, xp: 90 },
  { id: 'd_beam', text: 'Leuchte 20 Sekunden mit dem Laternenstrahl', metric: 'beamTime', target: 20, money: 110, xp: 100 },
  { id: 'd_lanterns', text: 'Überstehe eine Nacht ohne erloschene Laterne', metric: 'nightNoLanternLost', target: 1, money: 250, xp: 220 },
  { id: 'd_rescue', text: 'Rette einen Stadtbewohner', metric: 'rescues', target: 1, money: 220, xp: 200 },
];

// ------------------------------------------------------------------ side quests (offered via npc:interact)
// type: 'errand' (bring item from the NPC to a place), 'find' (search area, then return), 'race' (checkpoints vs. clock),
// 'photo' (photo:taken near a POI).
export const SIDE_QUESTS = [
  {
    id: 's_liebesbrief', type: 'errand', title: 'Ein Brief für den Liebessteg', to: 'steg', cargo: 'briefe', time: 75,
    intro: ['Psst… kannst du ein Geheimnis bewahren?', 'Bring diesen Brief zum Liebessteg. Er wartet dort – aber nicht ewig!'],
    outro: ['Er hat ihn gelesen? Und gelächelt? Oh, danke, danke!'], money: 120, xp: 90,
  },
  {
    id: 's_katze', type: 'find', title: 'Wo ist Minou?', area: 'park', radius: 14, hold: 2.5,
    intro: ['Meine Katze Minou ist seit heute früh verschwunden!', 'Zuletzt hat man sie im Stadtpark gesehen… bitte such sie!'],
    found: 'Da ist ja Minou – sie schläft unter dem Musikpavillon.',
    outro: ['Minou! Du kleiner Ausreißer! Vielen Dank, Kurier.'], money: 140, xp: 110,
  },
  {
    id: 's_rennen', type: 'race', title: 'Die Wette am Corso', checkpoints: 5, time: 70,
    intro: ['Du bist also der schnelle Kurier? Ha!', 'Fünf Kontrollpunkte, siebzig Sekunden. Schaffst du das, gehört der Einsatz dir.'],
    outro: ['Unglaublich… Du bist wirklich so schnell, wie alle sagen.'], money: 220, xp: 160,
  },
  {
    id: 's_foto_turm', type: 'photo', title: 'Postkarte vom Glockenturm', poi: 'glockenturm', range: 70,
    intro: ['Ich drucke Postkarten, aber mir fehlt ein gutes Bild vom Glockenturm.', 'Mach ein Foto im Fotomodus [P] – nah genug, bitte!'],
    outro: ['Wunderschön! Das wird meine meistverkaufte Karte.'], money: 130, xp: 120,
  },
  {
    id: 's_markt', type: 'errand', title: 'Kisten für den Markt', to: 'markt', cargo: 'eier', time: 90,
    intro: ['Mein Karren ist kaputt, und der Markt öffnet gleich!', 'Bring die Eier zum Marktplatz – vorsichtig, bitte.'],
    outro: ['Kein einziges zerbrochen! Du bist ein Engel.'], money: 150, xp: 100,
  },
  {
    id: 's_brunnen_foto', type: 'photo', title: 'Erinnerung am Sonnenbrunnen', poi: 'brunnen', range: 45,
    intro: ['Mein Großvater hat den Sonnenbrunnen gebaut.', 'Würdest du ein Foto davon machen? Für sein Album.'],
    outro: ['Er wird sich so freuen. Grazie mille!'], money: 110, xp: 100,
  },
  {
    id: 's_ring', type: 'find', title: 'Der verlorene Ring', area: 'ponteVecchio', radius: 12, hold: 2.5,
    intro: ['Mein Verlobungsring ist mir an der Ponte Vecchio aus der Tasche gefallen!', 'Ich habe gesucht und gesucht… vielleicht hast du mehr Glück.'],
    found: 'Etwas glitzert zwischen den Pflastersteinen – der Ring!',
    outro: ['Du hast ihn gefunden! Die Hochzeit ist gerettet!'], money: 160, xp: 120,
  },
  {
    id: 's_rennen_tore', type: 'race', title: 'Tor zu Tor', checkpoints: 6, time: 95,
    intro: ['Die alten Kuriere fuhren früher von Tor zu Tor um die Wette.', 'Zeig mir, dass die Tradition noch lebt!'],
    outro: ['Bravo! Der alte Rekord wackelt.'], money: 260, xp: 180,
  },
];

// ------------------------------------------------------------------ tutorial
// Text uses {action} placeholders replaced with input labels at runtime.
export const TUTORIAL = [
  { id: 'move', text: 'Bewege dich mit {move}', hint: 'Lauf ein paar Schritte über das Pflaster.' },
  { id: 'mount', text: 'Steig auf deinen Roller: {mount}', hint: 'Geh zum weißen Roller und steig auf.' },
  { id: 'ride', text: 'Fahr los: {move} – mit {jump} driftest du', hint: 'Fahre 120 Meter über den Corso.' },
  { id: 'deliver', text: 'Liefere dein erstes Paket aus', hint: 'Folge den goldenen Pfeilen zum Lichtstrahl.' },
  { id: 'beam', text: 'Halte {beam}: der Laternenstrahl', hint: 'Licht verbrennt Schatten. Leuchte die Schattenpuppe an.' },
  { id: 'flare', text: 'Wirf eine Fackel: {flare}', hint: 'Fackeln vertreiben Schatten in einem großen Umkreis.' },
];
