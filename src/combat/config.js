// VESPERA combat balance. Every tunable number of the combat system lives here.
// Other systems may read it via `game.get('combat').config` (and tweak at runtime for difficulty).
export const COMBAT = {
  // ---------------------------------------------------------------- general
  critChance: 0.12,          // base crit chance for player attacks
  critMultiplier: 1.85,
  damageVariance: 0.08,      // ±8 % random spread on every hit
  comboWindow: 2.6,          // s – hits within this window build the combo counter
  comboBonusPerHit: 0.02,    // +2 % damage per combo hit …
  comboBonusMax: 0.3,        // … up to +30 %
  defaultXp: 10,

  // ---------------------------------------------------------------- melee (lantern staff)
  melee: {
    baseDamage: 20,          // × player:attack.damage multiplier (1 / 1.1 / 1.8)
    reachBonus: 0.35,        // m added to the player's reach (+ target radius)
    arcBonus: 20,            // deg added to the player's swing arc (generous feel)
    knockback: [3.8, 4.6, 10.5],   // m/s per combo hit (index 0..2)
    stun: [0, 0.12, 0.85],         // s stun per combo hit
    finisherLightShare: 0.45,      // part of the finisher's damage dealt as 'light'
    finisherRadius: 2.6,           // slam also hits everything around the impact point
    hitStopFinisher: 95,           // ms (normal hits: camera rig's automatic hit-stop)
    magnetRange: 4.2,              // aim assist: enlarge the arc towards the closest target in this range
  },

  // ---------------------------------------------------------------- lantern beam
  beam: {
    range: 15,               // m
    angle: 17,               // deg half-angle of the cone
    dps: 34,                 // light damage per second at the cone's centre line (edges ~55 %)
    burnApply: 2.2,          // s of 'burning' applied per second of exposure (capped by status duration)
    drain: 14,               // oil per second while burning light
    minOilToStart: 12,
    turnRate: 14,            // aim smoothing (1/s)
    tickInterval: 0.4,       // s – aggregated beam damage events (combat:dot)
    spotIntensity: 90,
    spotDistance: 24,
  },

  // ---------------------------------------------------------------- lantern oil
  oil: {
    max: 100,
    regenBase: 2.2,          // per second when not beaming
    regenPerLight: 7,        // × environment.lightLevelAt(player) (0..2)
    regenLantern: 34,        // per second when a lit lantern is within lanternRadius
    lanternRadius: 6.5,
    regenDelay: 0.8,         // s after the beam stops
  },

  // ---------------------------------------------------------------- flares
  flare: {
    start: 3,
    max: 5,
    cooldown: 0.55,          // s between throws
    throwSpeed: 15,          // m/s along the aim direction
    throwUp: 5.2,            // m/s extra upward
    gravity: 18,
    fuse: 1.25,              // s in the air before it bursts at the latest
    armTime: 0.18,           // can't burst on the first ground touch before this
    burstDamage: 26,         // light damage on burst (falls off to 45 % at the edge)
    burstRadius: 7.5,
    knockback: 7,
    duration: 6.5,           // s the burst light keeps burning
    dps: 9,                  // light damage per second inside the area
    scareDuration: 4.5,      // s – Schatten flee
    stun: 0.6,
    lightIntensity: 140,
    lightDistance: 20,
    regenTime: 55,           // s of play to regain one flare (0 = off), only below `start`
  },

  // ---------------------------------------------------------------- status effects
  status: {
    burning: { dps: 7, maxDuration: 3.5, type: 'light' },
    stunned: { maxDuration: 3 },
    scared: { maxDuration: 8 },
  },

  // ---------------------------------------------------------------- vehicle ramming
  ram: {
    damageMul: 1,            // × vehicle:ram.damage (speed × 3.5, × 5 boosting)
    minSpeed: 3,
    knockbackPerSpeed: 0.75, // m/s knockback per m/s scooter speed
    lift: 0.25,
    stun: 1.1,
    critWhenBoosting: true,
  },

  // ---------------------------------------------------------------- knockback physics for entities without applyKnockback
  knock: { friction: 7.5, max: 16 },

  // ---------------------------------------------------------------- default damage-type multipliers (entity.resist overrides)
  resist: { light: 1, physical: 1 },

  // ---------------------------------------------------------------- target lock
  lock: { range: 24, cone: 70 },
};

export default COMBAT;
