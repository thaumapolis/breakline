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

/**
 * How much of a country still carries stock a front could run in.
 *
 * Counted against the country as it was made -- every cell whose formation has a consumable
 * load, whether or not anything has eaten it -- so the share says what has been done to the map
 * rather than what one afternoon happened to burn. `Day.countrySpent` tests this and the season
 * close prints it, which is why it is measured in one place: a second count of the fuel stock
 * would be a place for the two to disagree.
 */
export function countryStanding(world) {
  const { load, fuel } = world;
  let standing = 0;
  let burnable = 0;
  for (let i = 0, n = load.length; i < n; i += 1) {
    if (CONSUMABLE_LOAD[fuel[i]] <= 0) continue;
    burnable += 1;
    if (load[i] > 0) standing += 1;
  }
  return { standing, burnable, fraction: burnable === 0 ? 0 : standing / burnable };
}

/**
 *  What a hand crew pays to open one metre of line in each fuel. The numbers are the ratio of
 *  the work: grass is a swathe, heath is a machete, forest is a chain and a day. It sits with
 *  the fuel definitions because the ground decides both -- `CONSUMABLE_LOAD` says how much fire
 *  a formation carries and this says what it costs to take that fuel away -- and because
 *  `pickHomesteads` has to price the work a site is asking for before any day exists.
 */
const CUT_COST = { 0: 0.35, 1: 1, 2: 1.9, 3: 3.4 };

/** What one 15 m cell of this fuel costs the crew, in metres of line.
 *
 *  Exported because the key under the map prints the same list, and a price the player is
 *  charged must not be restated somewhere else -- `MAP_COLOURS` in `paint.js` exists for the
 *  same reason about colours.
 */
export function cutCostMetres(fuelType) {
  return CUT_COST[fuelType] * CELL;
}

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

  const homesteads = pickHomesteads({ elev, fuel, cols, rows });

  // A building stands on a yard, not on fuel. Left as grass, the section cell is the one
  // piece of ground in the valley that a lightning strike may land on and no crew is allowed
  // to cut: `pickStrike` reads it as standing fuel and the front reads it as fuel, and the day
  // then reports that a place burned down with the flame 0 m from its door -- which is not
  // ember attack, it is the model setting fire to a house to win an argument. Gravel, a tank,
  // a mown yard, bare to the doorstep, which is also what the fire authorities tell people
  // who actually have one. Ember attack on the building is `Day`'s rule, not the ground's.
  for (const h of homesteads) fuel[h.y * cols + h.x] = FUEL.BARREN;

  // The standing crop, per cell. It starts at each fuel's full consumable load and only
  // ever goes down inside a season: a front takes it, and so does a line. `fuel` keeps
  // saying what grows there -- the ash tone and the labour price both need that -- while
  // `load` says what is left to burn, which is the difference between "a forest" and "a
  // forest that came down in the storm last week and has no litter to carry a fire".
  // Fuel comes back when grass cures next year, not next Tuesday, so there is no growth
  // term here and the absence is the model, not an omission.
  const load = new Float32Array(count);
  for (let i = 0; i < count; i += 1) load[i] = CONSUMABLE_LOAD[fuel[i]];

  // Which morning of the season spent each cell's stock. Zero is "not a front" -- stock still
  // standing, or ground a line opened -- and 1 to 7 is the morning whose fire took it. A season
  // is several afternoons over one country, and on the map they are one colour: the close tints
  // its ash from this array so the week can be read off the valley instead of out of a ledger.
  // It is written where the stock is actually spent (`Fire.cool`), which is the one place it
  // cannot disagree with the burn, and it is season memory about the ground, which is why it
  // lives beside `load` rather than on the day that happened to be running.
  const taken = new Uint8Array(count);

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
    taken,
    // The morning the country is living through, set by the page's calendar and read where a
    // cell is spent. `Day` knows its own number; `Fire` deliberately does not hold a pointer to
    // the day, and the world is the one thing both of them already have.
    day: 1,
    creek,
    homesteads,
    metres: { east: cols * CELL, north: rows * CELL },
    /** Put the country back the way it was made, and every building back on its legs. */
    reset() {
      load.set(pristine.load);
      cut.set(pristine.cut);
      fuel.set(pristine.fuel);
      taken.fill(0);
      this.day = 1;
      for (const h of homesteads) h.lost = false;
    },
  };
  return world;
}

/**
 * How much ground each morning of the season took, in cells.
 *
 * Indexed by morning, so entry 0 counts the cells no front has taken -- stock standing, ground a
 * line opened, rock that never carried anything -- and the entries past it are the days the week
 * was actually made of. A short array rather than a padded seven says the true thing: a season
 * that ended on the third morning has no fourth morning to show, which is also how the page knows
 * not to draw swatches for days that burnt nothing.
 */
/** The earliest and latest morning that took ground, or zero and zero if no front has run. */
export function takenSpan(world) {
  const { taken } = world;
  let first = 0;
  let last = 0;
  for (let i = 0, n = taken.length; i < n; i += 1) {
    const d = taken[i];
    if (d === 0) continue;
    if (first === 0 || d < first) first = d;
    if (d > last) last = d;
  }
  return { first, last };
}

/** The mornings with ground enough on them to be worth picking out.
 *
 *  The line is the close's own rounding rather than a size judged by eye: the ledger prints a
 *  day's hectares to the nearest whole hectare, so an afternoon below half a hectare -- 22 cells
 *  of this map's 15 m lattice -- is one the page has already told the player took nothing, and a
 *  highlight for it would point at an ember while the number beside it said nought. Inherited
 *  fronts going out at nine in the morning are exactly that case.
 */
export function visibleMornings(world) {
  const counts = takenByDay(world);
  const floor = (0.5 * 10000) / (CELL * CELL);
  const days = [];
  for (let d = 1; d < counts.length; d += 1) if (counts[d] >= floor) days.push(d);
  return days;
}

/** The afternoons a walk can be taken over: `visibleMornings`, but only from two onward.
 *
 *  One afternoon picked out is the picture the plain map already gives, so below two there is
 *  nothing to step through. Three readers have to agree about that number -- the button's
 *  `hidden`, the cycle's own refusal, and the close's sentence, which must not tell the player
 *  to press a control the page decided not to draw. Hence one rule with three callers rather
 *  than a `2` written down beside each of them.
 */
export function walkableMornings(world) {
  const days = visibleMornings(world);
  return days.length >= 2 ? days : [];
}

export function takenByDay(world) {
  const { taken } = world;
  const { last } = takenSpan(world);
  const counts = new Array(last + 1).fill(0);
  for (let i = 0, n = taken.length; i < n; i += 1) counts[taken[i]] += 1;
  return counts;
}

/** What one afternoon is worth where the close prints it: whole hectares, the ledger's own
 *  rounding. The walk's threshold and the two places that quote an afternoon's size all read
 *  this, so a step the map offers can never disagree with the number beside it.
 */
export function morningHectares(counts, day) {
  return Math.round((counts[day] * CELL * CELL) / 10000);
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
 * Where the three places are, and roughly how much each is being asked to have cleared.
 *
 * A building has to be worth defending. Put a section in the middle of a cured paddock and the
 * honest answer is that nothing needs doing -- grass carrying four metres of flame cannot reach
 * a wall from one cell away -- and a place that cannot burn is a place with nothing to decide.
 * So each anchor asks for a definite amount of work at its own fence, priced in the units the
 * day charges for it: `cutCostMetres` of the fuel that can actually reach the section. The
 * cheap place is an hour of one crew; the dear place is more than a whole day of labour, and
 * the three together are more than a day, which is the triage the season turns on.
 *
 * `SITING_REACH` is what each class throws at the top of this valley's wind band, measured
 * from `spreadLaw` rather than remembered, and it is used only to *choose* ground before any
 * day exists. What a place really has to fell is measured every minute by `Day.exposure` off
 * the live table; `tests/day.test.mjs` holds the two together, so if the law or the weather
 * ever moves the answer, the siting fails loudly instead of quietly making the game pointless.
 */
const HOMESTEADS = [
  { name: 'the lower farm', fx: 0.20, fy: 0.71, want: 57 },
  { name: 'the mill', fx: 0.62, fy: 0.43, want: 200 },
  { name: 'the ridge hut', fx: 0.69, fy: 0.78, want: 340 },
];

const SITING_REACH = [0, 7, 24, 28];

function pickHomesteads({ elev, fuel, cols, rows }) {
  const found = [];
  for (const spot of HOMESTEADS) {
    const ax = cols * spot.fx;
    const ay = rows * spot.fy;
    let best = null;
    for (let y = Math.max(2, Math.round(ay) - 11); y <= Math.min(rows - 3, Math.round(ay) + 11); y += 1) {
      for (let x = Math.max(2, Math.round(ax) - 11); x <= Math.min(cols - 3, Math.round(ax) + 11); x += 1) {
        const i = y * cols + x;
        let job = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const fuelType = fuel[(y + dy) * cols + (x + dx)];
            if (SITING_REACH[fuelType] >= Math.hypot(dx, dy) * CELL) job += cutCostMetres(fuelType);
          }
        }
        // A crew works on ground, so a steep section is a worse section even when the fuel is
        // the price the anchor asked for: 0.45 is above the 0.05-0.3 band most of the valley
        // sits in and below the faces where `slopeFactor` has long since saturated.
        const slope = slopeOf(elev, cols, rows, i);
        if (slope > 0.45) continue;
        const score = Math.abs(job - spot.want) + 150 * slope + Math.hypot(x - ax, y - ay);
        if (best === null || score < best.score) best = { x, y, i, job, slope, score };
      }
    }
    if (best !== null) found.push({ x: best.x, y: best.y, i: best.i, name: spot.name, lost: false });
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
