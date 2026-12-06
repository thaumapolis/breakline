/*
 * The ground a fire runs on.
 *
 * One valley, generated from a seed, so every visitor meets the same country and a
 * golden screenshot has something fixed to agree with. The valley matters to the
 * simulation, not only to the picture: slope is the second driver of rate of spread
 * after wind, and what grows where is what decides whether a fire has anything to
 * eat at all.
 *
 * Cell size is 15 m. Two things set it. A firebreak has to be judged against a flame
 * length of 1-20 m, so a cell much bigger than that cannot express the decision the
 * game is about. And the whole valley has to be stepped sixty times a second: 15 m
 * over 220 x 150 cells is 3.3 km x 2.3 km of country, which is a day's work for a
 * rural fire brigade and about the largest grid whose eight-neighbour heat exchange
 * still costs under a millisecond.
 */

export const CELL = 15;

/**
 * What grows, and therefore what a fire can eat.
 *
 * Loads are dry mass of the fuel a surface front moves through, in kg/m2, in the
 * ranges Australian accounts give for these formations: improved pasture and cured
 * grass carry well under 1, heath a couple, dry sclerophyll forest a deep litter of
 * bark and leaves with more fuel under the trees than in the air between them.
 */
export const FUEL = { BARREN: 0, GRASS: 1, HEATH: 2, FOREST: 3 };

export const FUEL_NAME = ['bare ground', 'grass', 'heath', 'forest'];

/** Dry load available to a front, kg/m2. */
export const FUEL_LOAD = [0, 0.9, 2.2, 7.0];

/** The fraction of that load a front actually burns off. Coarse fuel is harder to
 *  ignite and a larger share of it survives as charcoal. */
export const FUEL_CONSUMED = [0, 0.95, 0.8, 0.55];

/**
 * What a front can actually carry on each fuel, kg/m2: the load, times the share of it
 * that burns. This is the number the spread law and the map's fuel stock both use, and
 * one cell's `world.load` is this value until something takes it -- a front, or a line.
 */
export const CONSUMABLE_LOAD = FUEL_LOAD.map((load, fuel) => load * FUEL_CONSUMED[fuel]);

/** Rate of spread of a head fire at nil wind in dry fuel, m/s. */
export const FUEL_ROS0 = [0, 0.025, 0.016, 0.010];

/**
 * Seconds a cell stays a contributor to its neighbours' ignition, and seconds it carries
 * a flame. They are not the same and the difference is not decoration.
 *
 * A front modelled as "a cell lights once it has had one cell's worth of heat from the
 * law's rate" needs the cell behind it to still be there when that arrives, and one
 * cell's worth at the slowest rate this model produces -- 1.5 m/min in still air -- is
 * ten minutes across a 15 m cell. A grass flame lasts a minute. So the glowing residue
 * has to do the pilotting after the flame has gone, which is what it does: stubble and
 * bark smoulder long after the front has moved on, and a fire creeping through damp fuel
 * is a black band of smoking ground, not a wall of flame.
 */
export const FUEL_BURN_SECONDS = [0, 900, 1500, 2400];
export const FUEL_FLAME_SECONDS = [0, 90, 220, 480];

/** Canopy height in metres. Used for spotting, which needs something to lift the
 *  fire into the crowns, and for the crown-fire rule below. */
export const FUEL_CANOPY = [0, 0.2, 1.6, 9];

/**
 * Site moisture buckets.
 *
 * A cell's fuel moisture is the day's value multiplied by a factor for where the cell
 * is -- exposed or shaded, above or near water -- and that factor is fixed when the
 * world is made. Bucketting it turns the spread law into a table lookup in the inner
 * loop, which is the difference between stepping this grid at sixty frames a second and
 * at eight. 32 buckets over 0.40 to 1.68 is 4 per cent of moisture per step, far finer
 * than anyone can see in a fire.
 */
export const SITE_MIN = 0.4;
export const SITE_STEP = 0.04;
export const SITE_BUCKETS = 32;

/** The day's moisture on a site this bucket dry. */
export function fmcAt(dayFmc, bucket) {
  return dayFmc * (SITE_MIN + (bucket + 0.5) * SITE_STEP);
}

export function siteBucket(site) {
  const b = Math.round((site - SITE_MIN) / SITE_STEP - 0.5);
  return b < 0 ? 0 : b > SITE_BUCKETS - 1 ? SITE_BUCKETS - 1 : b;
}

/** Cells the player has opened. Not a fuel type: a cut cell keeps no load, and the
 *  difference between "never had fuel" and "had it cut" is what the labour tally and
 *  the map's shading both need. */
export const CUT = 1;

/** A deterministic generator: xorshift32, then value noise built on it.
 *  Value noise rather than gradient noise because the only thing the terrain has to
 *  do is give a slope, and a slope read off a bilinear lattice is exact at the cell
 *  centres where it is measured. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function lattice(random, n) {
  const g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i += 1) g[i] = random();
  return g;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Bilinear value noise at scale `n`, sampled at u, v in [0, 1). */
function noise(g, n, u, v) {
  const x = u * n;
  const y = v * n;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const w = (i, j) => g[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
  const a = w(x0, y0);
  const b = w(x0 + 1, y0);
  const c = w(x0, y0 + 1);
  const d = w(x0 + 1, y0 + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/** Fractal sum over octaves doubling from `base`. Amplitude halves with each. */
function fbm(octaves, u, v) {
  let sum = 0;
  let weight = 1;
  let total = 0;
  for (const [g, n] of octaves) {
    sum += noise(g, n, u, v) * weight;
    total += weight;
    weight *= 0.5;
  }
  return sum / total;
}

/**
 * @param {number} seed pinned so the valley is the same valley in every run
 * @param {number} cols
 * @param {number} rows
 */
export function makeWorld(seed, cols, rows) {
  const random = rng(seed);
  const ridges = [[lattice(random, 4), 4], [lattice(random, 9), 9], [lattice(random, 21), 21]];
  const detail = [[lattice(random, 13), 13], [lattice(random, 37), 37], [lattice(random, 83), 83]];
  const patch = [[lattice(random, 7), 7], [lattice(random, 17), 17], [lattice(random, 41), 41]];

  const count = cols * rows;
  const elev = new Float32Array(count);
  const fuel = new Uint8Array(count);
  const cut = new Uint8Array(count);
  const wet = new Float32Array(count);

  // The creek. A meander across the valley floor, written as a centre line so a cell
  // is watered by its distance to that line and nothing else: water in this model is
  // a gap in the fuel and nothing more, which is exactly what a creek does to a fire.
  const creek = new Float32Array(cols);
  for (let x = 0; x < cols; x += 1) {
    const u = x / cols;
    creek[x] = rows * (0.52 + 0.11 * noise(ridges[1][0], 9, u, 0.31) + 0.05 * Math.sin(u * 7.1));
  }

  for (let y = 0; y < rows; y += 1) {
    const v = y / rows;
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      const u = x / cols;
      // Distance from the creek in cells, then a ridge to the north and a ridge to the
      // south: two walls with a floor between them, which is the shape that makes slope
      // a decision. A plain would leave the wind the only thing to read.
      const d = Math.abs(y - creek[x]);
      const floor = 120;
      const rise = Math.min(300, Math.pow(Math.min(d / (rows * 0.42), 1), 1.5) * 380);
      const bumps = (fbm(detail, u, v) - 0.5) * 42;
      const h = floor + rise + bumps + (fbm(ridges, u, v) - 0.5) * 96;
      elev[i] = Math.max(60, h);
      wet[i] = Math.max(0, 1 - d / 6);
    }
  }

  // Ground smoothed before anything reads it, twice over. A cell is 15 m, so a lattice
  // octave at 83 cells puts metre-scale relief into metre-scale cells: the picture comes
  // out crumpled foil rather than country, and -- worse -- the slope between two cells
  // then reaches 0.6, where exp(3.7 tan theta) has long since saturated against its
  // ceiling and the model stops telling uphill from very uphill. Three passes of a 3x3
  // kernel leave ridges and a valley floor and put the typical slope back in the 0.05 to
  // 0.3 range the slope term is fitted to.
  for (let pass = 0; pass < 3; pass += 1) {
    const out = new Float32Array(count);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= rows) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            if (xx < 0 || xx >= cols) continue;
            sum += elev[yy * cols + xx];
            n += 1;
          }
        }
        out[y * cols + x] = sum / n;
      }
    }
    elev.set(out);
  }

  // Fuel from height and water, with patches so no band is a clean contour line: a
  // map of rings is a map of a formula, and the player has to read country.
  for (let y = 0; y < rows; y += 1) {
    const v = y / rows;
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      const u = x / cols;
      if (Math.abs(y - creek[x]) < 0.9) {
        fuel[i] = FUEL.BARREN;
        continue;
      }
      const rock = fbm(patch, u + 0.37, v);
      const steep = slopeOf(elev, cols, rows, i) > 0.55;
      if (steep && rock > 0.55) {
        fuel[i] = FUEL.BARREN;
        continue;
      }
      const m = fbm(patch, u + 0.11, v + 0.73);
      const height = elev[i];
      if (height < 175) fuel[i] = FUEL.GRASS;
      else if (height < 265) fuel[i] = m > 0.56 ? FUEL.GRASS : FUEL.HEATH;
      else fuel[i] = m > 0.34 ? FUEL.FOREST : FUEL.HEATH;
    }
  }

  // Site: an exposed north face dries first, a creek flat last. In the southern
  // hemisphere the equator is north, so a face tilted towards it takes the sun all day,
  // and rows increase southwards here -- a normal with a negative y is a north face.
  const site = new Uint8Array(count);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      const l = elev[x > 0 ? i - 1 : i];
      const r = elev[x < cols - 1 ? i + 1 : i];
      const u = elev[y > 0 ? i - cols : i];
      const d = elev[y < rows - 1 ? i + cols : i];
      const gx = (r - l) / (2 * CELL);
      const gy = (d - u) / (2 * CELL);
      const len = Math.hypot(gx, gy, 1);
      const northness = -(gy / len);
      const factor = 1 + 0.3 * northness - 0.38 * wet[i] + 0.12 * ((elev[i] - 200) / 300);
      site[i] = siteBucket(factor < 0.5 ? 0.5 : factor > 1.6 ? 1.6 : factor);
    }
  }

  const homesteads = pickHomesteads({ elev, fuel, cols, rows, creek });

  // The standing crop, per cell. It starts at each fuel's full consumable load and only
  // ever goes down inside a season: a front takes it, and so does a line. `fuel` keeps
  // saying what grows there -- the ash tone and the labour price both need that -- while
  // `load` says what is left to burn, which is the difference between "a forest" and "a
  // forest that came down in the storm last week and has no litter to carry a fire".
  // Fuel comes back when grass cures next year, not next Tuesday, so there is no growth
  // term here and the absence is the model, not an omission.
  const load = new Float32Array(count);
  for (let i = 0; i < count; i += 1) load[i] = CONSUMABLE_LOAD[fuel[i]];

  // Everything a season changes, taken before any of it has been. A front takes the load,
  // a line takes the load and the fuel, and a burning building takes itself out of the
  // list; nothing else about the valley moves. The page needs this to start a new season,
  // and the screenshot harness needs it more: a frame pinned to a baseline has to be the
  // same valley as the frame the baseline was painted from, however much fire there was
  // in between.
  const pristine = { load: load.slice(), cut: cut.slice(), fuel: fuel.slice() };

  const world = {
    seed, cols, rows, count,
    elev, fuel, cut, wet, site, load,
    creek,
    homesteads,
    metres: { east: cols * CELL, north: rows * CELL },
    /** Put the country back the way it was made, and every building back on its legs. */
    reset() {
      load.set(pristine.load);
      cut.set(pristine.cut);
      fuel.set(pristine.fuel);
      for (const h of homesteads) h.lost = false;
    },
  };
  return world;
}

/** Rise over run from the four neighbours, ignoring the edges. */
export function slopeOf(elev, cols, rows, i) {
  const x = i % cols;
  const y = (i / cols) | 0;
  const l = x > 0 ? elev[i - 1] : elev[i];
  const r = x < cols - 1 ? elev[i + 1] : elev[i];
  const u = y > 0 ? elev[i - cols] : elev[i];
  const d = y < rows - 1 ? elev[i + cols] : elev[i];
  const dx = (r - l) / (2 * CELL);
  const dy = (d - u) / (2 * CELL);
  return Math.hypot(dx, dy);
}

/**
 * Where the houses are.
 *
 * Three, on the floor near the creek where a farm actually sits, and far enough apart
 * that one line cannot save all three. Chosen from the generated map rather than hard
 * coded, because the map comes from a seed and the seed is the only thing pinned.
 */
function pickHomesteads({ elev, fuel, cols, rows, creek }) {
  const found = [];
  const names = ['the lower farm', 'the ridge hut', 'the mill'];
  for (const [fx, fy] of [[0.18, 0.55], [0.5, 0.42], [0.82, 0.62]]) {
    let best = null;
    for (let y = 2; y < rows - 2; y += 1) {
      for (let x = 2; x < cols - 2; x += 1) {
        if (Math.abs(x - cols * fx) > 9 || Math.abs(y - rows * fy) > 9) continue;
        const i = y * cols + x;
        if (fuel[i] === FUEL.BARREN) continue;
        const s = slopeOf(elev, cols, rows, i);
        // Flat, low, near water: a clearing a brigade would bother to defend.
        const score = -s * 8 - Math.abs(elev[i] - 190) / 60 - Math.abs(y - creek[x]) / 40;
        if (best === null || score > best.score) best = { x, y, i, score };
      }
    }
    if (best !== null) found.push({ x: best.x, y: best.y, i: best.i, name: names[found.length], lost: false });
  }
  return found;
}

/** The unit sun. Relief shading comes from this, and only from this: one light means
 *  a ridge reads as a ridge the same way in every frame and in every screenshot. */
export const SUN = { x: -0.52, y: -0.62, z: 0.59 };

/** Surface normal at a cell, into a scratch array so the painter allocates nothing. */
export function normalOf(elev, cols, rows, i, out) {
  const x = i % cols;
  const y = (i / cols) | 0;
  const l = elev[x > 0 ? i - 1 : i];
  const r = elev[x < cols - 1 ? i + 1 : i];
  const u = elev[y > 0 ? i - cols : i];
  const d = elev[y < rows - 1 ? i + cols : i];
  const nx = (l - r) / (2 * CELL);
  const ny = (u - d) / (2 * CELL);
  const len = Math.hypot(nx, ny, 1);
  out[0] = nx / len;
  out[1] = ny / len;
  out[2] = 1 / len;
  return out;
}
