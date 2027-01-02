// BLOCKBOUND ambience: six quiet loops, re-weighed once a second from where the head is: wind (louder up high), birds by
// day in green places, crickets at night, waves near the sea, drips deep underground, and a low hush underwater.
const BIRDS = { forest: 1, plains: 0.6, snow: 0.2, mountains: 0.3, beach: 0.35, desert: 0.08, ocean: 0.1 };
const CRICKETS = { forest: 1, plains: 1, snow: 0.08, mountains: 0.35, beach: 0.5, desert: 0.35, ocean: 0.15 };
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;

// Pure weighting (tested): env = { y, biome, day 0..1, cave 0..1, sea 0..1, under bool } -> gains per loop
export function ambienceGains(env, out = {}) {
  const open = 1 - env.cave, u = env.under ? 0.12 : 1;
  out.wind = (0.1 + clamp01((env.y - 52) / 45) * 0.55) * (0.15 + 0.85 * open) * u;
  out.birds = 0.32 * env.day * (BIRDS[env.biome] ?? 0.4) * open * u;
  out.crickets = 0.26 * (1 - env.day) * (CRICKETS[env.biome] ?? 0.5) * open * u;
  out.waves = 0.42 * env.sea * open * u;
  out.drips = 0.38 * env.cave * u;
  out.underwater = env.under ? 0.24 : 0; // a low hush, not a roar (update 2: was 0.5)
  return out;
}

export function createAmbience({ audio, world, loco }) {
  const names = ['wind', 'birds', 'crickets', 'waves', 'drips', 'underwater'], loops = {}, env = { y: 64, biome: 'plains', day: 1, cave: 0, sea: 0, under: false }, gains = {};
  let t = 1, started = false;
  const safe = (f, d) => { try { const v = f(); return v === undefined || v === null || v !== v ? d : v; } catch { return d; } };
  function sense() {
    const h = loco.head, x = Math.floor(h.x), z = Math.floor(h.z);
    env.y = h.y; env.biome = safe(() => world.biomeAt(x, z), 'plains');
    const sun = world.sunDir; env.day = sun && typeof sun.y === 'number' ? clamp01((sun.y + 0.08) / 0.25) : 1;
    const top = safe(() => world.surfaceY(x, z), -1), depth = top >= 0 ? top - h.y : 0; env.cave = clamp01((depth - 4) / 8);
    let sea = env.biome === 'ocean' ? 1 : env.biome === 'beach' ? 0.7 : 0;
    if (sea < 1) for (const [dx, dz] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) { const b = safe(() => world.biomeAt(x + dx, z + dz), ''); if (b === 'ocean') sea = Math.max(sea, 0.6); else if (b === 'beach') sea = Math.max(sea, 0.35); }
    env.sea = sea * clamp01((70 - h.y) / 20);
    env.under = !!safe(() => world.underwater(h), false);
  }
  return {
    env, gains,
    update(dt) {
      t += dt; if (t < 1) return; t = 0;
      if (!started) { started = true; for (const n of names) loops[n] = audio.loop(n, { gain: 0 }); }
      sense(); ambienceGains(env, gains);
      for (const n of names) if (loops[n]) loops[n].setGain(gains[n]);
    },
    stop() { for (const n of names) if (loops[n]) loops[n].stop(); started = false; },
  };
}
