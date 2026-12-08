/*
 * How a fire moves, and what it is worth when it does.
 *
 * Three published relations carry this model, and each one is stated in the page in
 * plain language next to the number it produces, because the point of the project is
 * that a visitor can see *why* a slope runs faster and *why* a narrow line fails.
 *
 *  - Rate of spread rises steeply with wind and falls to nothing as fine dead fuel
 *    moisture rises. The band this model is held inside is the Australian one: the
 *    Vesta Mk 2 user guide gives a free-burning rate of spread from about 2 m/min to
 *    about 25 m/min.
 *    https://research.csiro.au/vestamk2/wp-content/uploads/sites/443/2021/12/Vesta-Mk-2-users-guide-2021_a.pdf
 *  - Fireline intensity and flame length. Byram: intensity I = H w R in kW/m with
 *    H = 18.6 MJ/kg, and mean flame length L = 0.0775 I^0.46.
 *    https://www.ruralfireresearch.co.nz/__data/assets/pdf_file/0010/63964/43200-FireDangerClassCriteria.pdf
 *  - A crown fire needs a flame long enough to reach the lowest branches, which is
 *    Byram's criterion for crowning, and slope multiplies rate of spread by an
 *    exponential in the tangent. The slope constant 3.7 is `assumed` here in the
 *    narrow sense that it is a convention repeated across surface-spread models
 *    rather than a number this project re-derived from a primary source.
 *
 * What is `mine` is the cellular front in `step()`: one preheat integrator per cell,
 * driven by those relations. The reason to build it that way rather than move a front
 * is that the number the interface prints and the number the picture obeys are then
 * literally the same number, and `tests/fire.test.mjs` measures a front crossing a
 * uniform grid to assert that it arrives inside the published band. A model whose
 * readout is decoration is the failure this project is built to avoid.
 */

import { CELL, CONSUMABLE_LOAD, FUEL, FUEL_BURN_SECONDS, FUEL_FLAME_SECONDS, FUEL_CANOPY, FUEL_ROS0, SITE_BUCKETS, fmcAt } from './world.js';

export const UNBURNT = 0;
export const BURNING = 1;
export const BURNT = 2;

/** Rate of spread is multiplied by exp(0.33 U) for wind of U m/s. Nil wind to 10 km/h
 *  (2.8 m/s) multiplies a grass run by 2.5; nil wind to 25 km/h (7 m/s) by 10. */
export const K_WIND = 0.33;

/** Fuel moisture at which spread stops, and the driest dead fuel gets in a long dry
 *  spell. Australian practice puts the no-spread moisture near 30 per cent. */
export const FMC_STOP = 0.30;
export const FMC_DRIEST = 0.06;

/** Rate-of-spread ceiling in m/s: 25 m/min, the top of the measured band. Letting the
 *  exponential run past it does not make a bigger fire, it makes a broken timestep. */
export const ROS_MAX = 0.42;

/** Directional asymmetry, as a fraction reached at a wind of about 15 km/h. With 0.8 a
 *  backing fire runs at a fifth of the head fire, which is where observations put it. */
export const K_DIRECTION = 0.8;

/** Slope: rate of spread multiplied by exp(3.7 tan theta), with a ceiling. */
export const K_SLOPE = 3.7;
export const SLOPE_MAX_BOOST = 10;

/**
 * One tick of the simulation, in seconds of fire time.
 *
 * The clock advances in whole ticks and nothing else, with the remainder of a request carried
 * on the fire until it makes one. That is the whole reason it is a constant rather than
 * whatever the caller asked for: `observed` 2026-12-07, stepping the shipped afternoon in
 * calls of sixty seconds ended with 706.8 ha gone and all three buildings down, and the same
 * afternoon stepped in calls of ten ended with 282.9 ha and one building standing -- and the
 * two callers were not disagreeing about accuracy, they were disagreeing about *phase*. The
 * founding minute of this day sits near enough to a divide that the length of the first slice
 * decides which side of it the run-up afternoon falls on; shifting the whole tick grid by one
 * second, six, eleven or sixteen seconds put the day on the losing side, and the other sixteen
 * seconds of twenty put it on the winning one.
 *
 * A fire is allowed to be that sensitive. A player is not: their frame rate is not a decision
 * they made, and neither is the speed of the machine. One anchored grid makes the afternoon a
 * function of elapsed time alone, which is what the page tells its reader it is.
 */
export const SIM_TICK_SECONDS = 10;

/** How many sub-slices one tick deserves, at the rate the front was last moving.
 *
 *  A tick stays short enough that the front moves under `0.4 * CELL` inside it, which is the
 *  rule this model has always had; what the tick adds is that the number of slices depends on
 *  the fire and not on the size of the request.
 */
export function subSteps(tickSeconds, lastMaxROS) {
  const fastest = Math.max(0.02, lastMaxROS);
  return Math.max(1, Math.ceil(tickSeconds / ((0.4 * CELL) / fastest)));
}

/**
 * Advance a day and its fire by `seconds`, on the anchored tick grid.
 *
 * The only integrator: the animation loop, the page's `step` door and every fixture that plays
 * a day come through here -- `tests/fire.test.mjs` still calls `step` directly when it is
 * measuring the physics at a chosen dt, which is a question about the law and not about the
 * clock. Because the leftover of every request is carried rather than dropped or
 * rounded, a day advanced in one call of ten hours is the same afternoon as the same day
 * advanced in three thousand six hundred calls of ten seconds, or in the uneven pieces a
 * browser's frame clock hands out.
 */
export function advance(day, fire, seconds) {
  // A settled day does not advance, for any caller. The frame loop has always asked this
  // question; every other door has to give the same answer, or a check that steps the clock
  // moves an afternoon the player stopped having.
  if (day.outcome !== null) return;
  fire.tickCarry += seconds;
  while (fire.tickCarry >= SIM_TICK_SECONDS) {
    const subs = subSteps(SIM_TICK_SECONDS, fire.lastMaxROS);
    const dt = SIM_TICK_SECONDS / subs;
    for (let i = 0; i < subs; i += 1) {
      day.step(dt, fire);
      fire.step(dt, day.table);
      // Stop on the tick that ends the day, rather than finishing the ones that were asked
      // for. Without this the clock ran up to a tick past its own `settled` hour, so the hour
      // the card names and the hour the page shows were 10 s apart, and a front still running
      // at dusk burnt for a few seconds after the day had been written off.
      if (day.outcome !== null) return;
    }
    fire.tickCarry -= SIM_TICK_SECONDS;
  }
}

/** Net heat of combustion, kJ per kg of dry fuel. */
export const HEAT_KJ = 18600;

/** Byram's mean flame length coefficients. */
const FLAME_A = 0.0775;
const FLAME_B = 0.46;

/** A break holds a fire if it is wider than this many mean flame lengths.
 *  `observed` as 1.5 to 3 flame lengths for bare mineral soil; the model takes the near
 *  end of that range, so a line the page calls wide enough errs towards losing anyway. */
export const BREAK_FLAME_LENGTHS = 1.5;

/** How much of the front's own rate of spread arrives on the far side of a bare gap,
 *  as a function of how wide that gap is against the flame. The rule is linear in the
 *  width and reaches zero at `BREAK_FLAME_LENGTHS` flame lengths, which is the published
 *  width rule itself: a break that wide cannot be crossed at all, and one a third of it
 *  is nearly as good as contiguous fuel. There is deliberately no separate clock here --
 *  an exposure time constant would be a second, tunable story about the same heat, and
 *  the first one (6 s, whatever the flame) let a crowning front ignite every cell within
 *  reach in a single step, which is how the whole valley went up in ninety minutes. */
export function gapPenalty(gapMetres, reachMetres) {
  if (gapMetres <= 0) return 1;
  return Math.max(0, 1 - gapMetres / reachMetres);
}

/** Brands lift from a flame this long in a wind this strong. Below both, no spotting. */
export const SPOT_FLAME_METRES = 8;
export const SPOT_WIND_METRES_PER_SECOND = 4;

/** Spot fires started, per metre of crowning front, per second, at one flame length and
 *  one threshold wind above both. `assumed`: embers are counted per metre of front rather
 *  than per burning cell because a cell is an artefact of the grid -- a rate per cell
 *  would make the number of spot fires depend on how finely the map happens to be cut up,
 *  and the old rate (0.25 per cell per minute at 10 m/s) lifted roughly one brand per
 *  cell per minute from a crowning front, which is a firestorm no line can answer. The
 *  behaviour it is set against, measured here and in `tests/fire.test.mjs`: a crowning
 *  front in a 40 km/h storm lifts a brand about every twenty minutes, which is often
 *  enough that a line is never a wall and rare enough that the line is still worth
 *  cutting. */
export const SPOT_PER_METRE_SECOND = 3e-7;

/** The chance a brand that lands on fuel actually holds. Half, because an ember that
 *  arrives on damp ground or in the middle of a rock bar does nothing. */
export const SPOT_HOLD_CHANCE = 0.55;

/** Extra rate of spread when the fire has found the crowns, and the foliage load it
 *  then burns. Crown runs are the top of the band, and they are the reason a fire can
 *  cross a road. */
export const CROWN_ROS_FACTOR = 3;

/**
 * Rate of spread ceiling for a crown fire, in m/s.
 *
 * `ROS_MAX` is the ceiling on a free-burning front at ground level, and a fire that has
 * found the crowns is not that fire: accounts of eucalypt crown runs put them at 1-2.5 m/s,
 * which is why a crown fire outruns a hand crew and crosses a road. Applying the surface
 * ceiling after the crown factor -- which is what this file used to do -- pinned every
 * crowning fuel at 25.2 m/min once the wind passed about 8 m/s. Measured against the
 * season's own weather, that meant every afternoon of every day ran at the ceiling: grass
 * 4.5 m of flame, heath 10.7 m, forest 12.3 m, identical at 9.9 m/s and at 10.9 m/s, so the
 * forecast the player reads had nothing to say and no fuel on this map could ever carry a
 * flame long enough to reach a building from the trees beside it.
 *
 * 1.0 m/s is inside the published band, well below the extreme, and it is the difference
 * between a crowning forest front that needs 18.5 m of line and one that needs 28 m -- the
 * decision the page is about. It bites only above about 10 m/s, so the damp morning and the
 * moderate days are untouched by it.
 */
export const CROWN_ROS_MAX = 1.0;
export const CROWN_LOAD = 4;

/** Wind below which crowning is not sustained, m/s. */
export const CROWN_MIN_WIND = 5;

export function moistureFactor(fmc) {
  if (fmc >= FMC_STOP) return 0;
  const t = (FMC_STOP - fmc) / (FMC_STOP - FMC_DRIEST);
  return t >= 1 ? 1 : Math.pow(t, 1.15);
}

export function windFactor(speed) {
  return Math.exp(K_WIND * speed);
}

/** Slope multiplier for a front climbing tan theta. Descending is slowed, but only so
 *  far: a fire running downhill still runs. */
export function slopeFactor(tan) {
  const e = K_SLOPE * tan;
  if (e > Math.log(SLOPE_MAX_BOOST)) return SLOPE_MAX_BOOST;
  if (e < -1.2) return Math.exp(-1.2);
  return Math.exp(e);
}

/**
 * The whole law for one fuel, one moisture, one wind.
 *
 * Returning the rate, whether it has found the crowns, and the flame that rate carries
 * is what keeps the readout honest: `buildTable` tabulates this one function, the front
 * consumes the table, and every number the page prints comes from the same arithmetic.
 * A second copy would be a second thing to keep true, and on the day it drifted the page
 * would be describing a fire nobody was simulating.
 */
/** The law once the rate the fuel, moisture and wind allow is known: what that rate
 *  carries, and whether it lifts into the crowns. Takes the load standing on the cell, so
 *  the ground the front is on says how much fire it has to give -- see `spreadLawWith`. */
function lawFromBase(fuelType, base, windSpeed, load) {
  if (base <= 0 || load <= 0) return { ros: 0, crowned: false, flame: 0 };
  const surfaceFlame = flameLengthOf(HEAT_KJ * load * base);
  const crowns = FUEL_CANOPY[fuelType] > 1
    && windSpeed > CROWN_MIN_WIND
    && surfaceFlame >= FUEL_CANOPY[fuelType] * 0.5;
  const ros = crowns ? Math.min(CROWN_ROS_MAX, base * CROWN_ROS_FACTOR) : Math.min(ROS_MAX, base);
  return {
    ros,
    crowned: crowns,
    flame: flameLengthOf(HEAT_KJ * (load + (crowns ? CROWN_LOAD : 0)) * ros),
  };
}

/**
 * The law for a cell carrying `load` kg/m2 of consumable fuel.
 *
 * Fuel is a stock, not a type: a grass flat burnt ten days ago is still grass, and the
 * green flush on it carries no fire because there is no dead fine fuel to carry it. That
 * is what `world.load` holds, and this is where it enters the physics. A front crossing
 * last week's burn slows to its uncrowned rate and loses its flame length with it, which
 * is why a burn scar is a firebreak -- the cheapest line there is, and not one the crew
 * has to cut.
 */
export function spreadLawWith(fuelType, fmc, windSpeed, load) {
  const base = FUEL_ROS0[fuelType] * windFactor(windSpeed) * moistureFactor(fmc);
  return lawFromBase(fuelType, base, windSpeed, load);
}

/** The same law on ground with its fuel standing at the type's full load. */
export function spreadLaw(fuelType, fmc, windSpeed) {
  return spreadLawWith(fuelType, fmc, windSpeed, CONSUMABLE_LOAD[fuelType]);
}

/** Rate of spread of a head fire on this fuel, in m/s. */
export function headROS(fuelType, fmc, windSpeed) {
  return spreadLaw(fuelType, fmc, windSpeed).ros;
}

/** Whether a fire on this fuel has found the crowns, for the words in the readout. */
export function isCrowning(fuelType, fmc, windSpeed) {
  return spreadLaw(fuelType, fmc, windSpeed).crowned;
}

/** Fireline intensity in kW per metre of front: Byram's H w R. */
export function intensity(fuelType, ros, crowned) {
  const load = CONSUMABLE_LOAD[fuelType] + (crowned ? CROWN_LOAD : 0);
  return HEAT_KJ * load * ros;
}

/** Mean flame length in metres from intensity in kW/m. Mean, not the tallest tongue
 *  anyone photographs. */
export function flameLengthOf(intensityKwPerMetre) {
  return FLAME_A * Math.pow(intensityKwPerMetre, FLAME_B);
}

/** Narrowest break, in metres, that holds a flame of this length. */
export function breakWidthFor(flameMetres) {
  return BREAK_FLAME_LENGTHS * flameMetres;
}

/** m/min, the unit the literature and the interface both use. */
export function metresPerMinute(metresPerSecond) {
  return metresPerSecond * 60;
}

/** A flame's life over the seconds its cell burns: up quickly, down slower. */
function profile(fraction) {
  return Math.sin(Math.PI * fraction) ** 0.7;
}

const SLOPE_MIN = -0.35;
const SLOPE_STEP = 0.025;
const SLOPE_BUCKETS = 45;
const SLOPE_LUT = (() => {
  const t = new Float32Array(SLOPE_BUCKETS);
  for (let b = 0; b < SLOPE_BUCKETS; b += 1) t[b] = slopeFactor(SLOPE_MIN + (b + 0.5) * SLOPE_STEP);
  return t;
})();

function slopeBucket(tan) {
  const b = Math.round((tan - SLOPE_MIN) / SLOPE_STEP - 0.5);
  return b < 0 ? 0 : b > SLOPE_BUCKETS - 1 ? SLOPE_BUCKETS - 1 : b;
}

const NEIGHBOURS = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
  [-1, -1], [1, -1], [-1, 1], [1, 1],
];

/**
 * Everything the front needs for one step of one wind, tabulated.
 *
 * Built once per step from `spreadLaw`, so the inner loop is three array reads and two
 * multiplies per neighbour. `align` is the directional factor for each of the eight
 * directions, normalised so that straight downwind is exactly 1 -- which is what makes
 * the head fire the page prints the fire the picture obeys.
 */
export function buildTable(dayFmc, wind) {
  if (!Number.isFinite(dayFmc)) throw new Error(`dayFmc must be a number, got ${dayFmc}`);
  if (!Number.isFinite(wind.speed) || !Number.isFinite(wind.x) || !Number.isFinite(wind.y)) {
    throw new Error(`wind needs a finite speed and unit vector, got ${JSON.stringify(wind)}`);
  }
  const head = new Float32Array(4 * SITE_BUCKETS);
  const flame = new Float32Array(4 * SITE_BUCKETS);
  const crown = new Uint8Array(4 * SITE_BUCKETS);
  // The rate before the crown factor and before the cap, kept because a cell with less
  // than its full load has to be asked the law again and the moisture and wind halves of
  // it are the expensive ones. Same arithmetic as `spreadLawWith`, by construction: it is
  // the same two factors, and `tests/fire.test.mjs` holds the two paths together over a
  // sweep of loads.
  const raw = new Float32Array(4 * SITE_BUCKETS);
  const wf = windFactor(wind.speed);
  for (let f = 0; f < 4; f += 1) {
    for (let b = 0; b < SITE_BUCKETS; b += 1) {
      const base = FUEL_ROS0[f] * wf * moistureFactor(fmcAt(dayFmc, b));
      raw[f * SITE_BUCKETS + b] = base;
      const law = lawFromBase(f, base, wind.speed, CONSUMABLE_LOAD[f]);
      head[f * SITE_BUCKETS + b] = law.ros;
      flame[f * SITE_BUCKETS + b] = law.flame;
      crown[f * SITE_BUCKETS + b] = law.crowned ? 1 : 0;
    }
  }
  // `authority` is how much the wind's head counts over its flanks, 0 to 1: at nil wind every
  // direction has the same rate, so there is no head to draw a picture from. Anything that
  // shows the wind's bearing owes the reader that much. See `windAssist`.
  const authority = Math.tanh(wind.speed / 5);
  const a = K_DIRECTION * authority;
  const align = NEIGHBOURS.map(([ox, oy]) => {
    const cos = (ox * wind.x + oy * wind.y) / Math.hypot(ox, oy);
    return (1 + a * cos) / (1 + a);
  });
  return {
    dayFmc, wind, align, head, flame, crown,
    /** How much authority this wind's head has over its flanks and back, 0 to 1. */
    authority,
    /**
     * The law for one cell. `bucket` is `world.site`, already bucketed at world build,
     * and `load` is `world.load` for that cell -- the fuel standing on it now, which is
     * the type's full load until a front or a line takes it.
     */
    at(fuelType, bucket, load) {
      const b = bucket;
      if (load >= CONSUMABLE_LOAD[fuelType]) {
        return {
          ros: head[fuelType * SITE_BUCKETS + b],
          flame: flame[fuelType * SITE_BUCKETS + b],
          crowned: crown[fuelType * SITE_BUCKETS + b] === 1,
        };
      }
      return lawFromBase(fuelType, raw[fuelType * SITE_BUCKETS + b], wind.speed, load);
    },
    /** Rate of spread onto a cell carrying `load`, with none of the rest of the law built.
     *  The contact loop asks this for every cell the front could reach, once a step. */
    headAt(fuelType, bucket, load) {
      const b = bucket;
      if (load >= CONSUMABLE_LOAD[fuelType]) return head[fuelType * SITE_BUCKETS + b];
      return lawFromBase(fuelType, raw[fuelType * SITE_BUCKETS + b], wind.speed, load).ros;
    },
  };
}

/**
 * How much the ground helps or hinders a fire the wind is driving onto each cell.
 *
 * The number is one the front already multiplies in -- `slopeFactor` of the climb along the
 * direction of travel -- read at the day's own wind bearing instead of at the eight the front
 * is allowed to travel in. It is a ratio, and it means one thing: **a fire driven onto this
 * ground by this wind runs this many times faster than the same fire would run over the same
 * fuel on level ground at the same hour.** One is level. Four is a face the wind is pushing a
 * fire up. A third is a face it is driving a fire down, which is the only ground on this map
 * where a line has a chance of being finished before the fire arrives.
 *
 * Sampling the climb along the bearing itself, rather than out of the eight neighbours, costs
 * one bilinear read of the elevation and buys two things: the picture turns smoothly behind
 * the change instead of snapping between eight bearings, and it stays two-sided. Averaging the
 * eight was tried first and measured a field no cell fell below 0.83 in, because on country
 * this broken there is always *some* direction a fire can come from uphill -- a true statement
 * about the front and a useless thing to draw, since the whole point of the picture is that a
 * face either cooperates with the wind or gets in its way.
 *
 * Ground with nothing on it to carry is nil: bare rock, a cut line, and any cell the *state*
 * passed in says is already alight or burnt. Asking the state rather than the day's fuel load
 * is what lets a half-past-twelve picture show that hour's own scar, which is the frame the
 * reader is looking at. Blank therefore always means "nothing to carry", never "slow".
 *
 * Where the bearing runs off the edge of the map, the climb is measured to the last cell that
 * is on it: a face cut in half by the window is understated by up to a cell, and the picture
 * says so by being one cell wide rather than by inventing country outside the valley.
 */
export function windAssist(world, table, state, out) {
  const { cols, rows, elev, fuel, cut } = world;
  // One cell of run upwind, in cell units, and the bilinear weights for it. `wind.x` is east
  // and `wind.y` is south, so subtracting them walks back along the bearing the fire would
  // come from.
  const { x, y } = table.wind;
  const lastX = cols - 2;
  const lastY = rows - 2;
  for (let cy = 0; cy < rows; cy += 1) {
    const sy = Math.min(lastY, Math.max(0, cy - y));
    const fy = sy - Math.floor(sy);
    const row0 = Math.floor(sy) * cols;
    const row1 = (Math.floor(sy) + 1) * cols;
    for (let cx = 0; cx < cols; cx += 1) {
      const i = cy * cols + cx;
      if (fuel[i] === FUEL.BARREN || cut[i] === 1 || state[i] !== UNBURNT) {
        out[i] = 0;
        continue;
      }
      const sx = Math.min(lastX, Math.max(0, cx - x));
      const fx = sx - Math.floor(sx);
      const x0 = Math.floor(sx);
      const up = elev[row0 + x0] + (elev[row0 + x0 + 1] - elev[row0 + x0]) * fx;
      const down = elev[row1 + x0] + (elev[row1 + x0 + 1] - elev[row1 + x0]) * fx;
      out[i] = slopeFactor((elev[i] - (up + (down - up) * fy)) / CELL);
    }
  }
  return out;
}

/**
 * The simulation.
 *
 * One preheat integrator per cell: a burning neighbour pours `dt * R / distance` into
 * it and the cell lights when it has had a cell's worth of heat. That is the whole
 * trick, and its virtue is that a front made of it moves at exactly R, which is
 * measured rather than assumed in `tests/fire.test.mjs`.
 */
/**
 * Ground with nothing on it to carry a fire: bare rock, a cut line, or a scar whose stock is
 * gone.
 *
 * One predicate for two questions that are the same question. `ignite` refuses to start a fire
 * here; `Day.mopAt` will only work an edge that touches it, because that is the ground a crew
 * can stand on. A cell that is `BURNT` is in the second term already -- cooling a cell spends
 * its stock in the same statement -- and a cut cell is in the first, so there is nothing to add.
 */
export function isBlack(w, i) {
  return w.fuel[i] === FUEL.BARREN || w.load[i] <= 0;
}

export class Fire {
  /**
   * `spotting` turns brands off. Tests that measure a front need it off, because an
   * ember landing a kilometre ahead is not a front; the game always runs with it on,
   * and one test asserts what it does when a fire is strong enough to use it.
   */
  constructor(world, { seed = 7, spotting = true } = {}) {
    const { count, cols, rows } = world;
    this.world = world;
    this.cols = cols;
    this.rows = rows;
    this.state = new Uint8Array(count);
    this.pre = new Float32Array(count);
    this.age = new Float32Array(count);
    this.flame = new Float32Array(count);
    this.crown = new Uint8Array(count);
    this.burntArea = 0;
    this.burningCount = 0;
    /** Seconds asked for but not yet worth a tick. See `advance` and `SIM_TICK_SECONDS`. */
    this.tickCarry = 0;
    this.lastMaxROS = 0;
    this.spots = 0;
    // Brands that took hold. Not the same as `caught`: two embers can land in one cell, and
    // the sentence the page says about embers counts brands, not ground.
    this.holds = 0;
    this.spotting = spotting;
    // Cells lit during the last step, so the painter can add their glow without
    // scanning a grid that did not change. `burningCells` is emptied here for the same reason
    // it is filled in `step`: the painter renders the first frame before the first step, and
    // `undefined.length` is a boot crash rather than an empty fire.
    this.justLit = [];
    this.burningCells = [];
    // Where brands came down during the last step, whether or not they held. Per step, and
    // overwritten by the next: it is a count of what arrived, which is what the map's ember
    // marks and the day's sentence need.
    this.brandLands = [];
    // Which cells a brand actually caught in, and left marked for the rest of the day. A place
    // that went up behind its own line has to be able to say so three minutes later, after
    // twenty more steps have overwritten `brandLands`, and the two causes -- a front stopped
    // at the line, fuel the line did not reach -- read differently on the page. `newDay` clears
    // it: a brand from yesterday is yesterday's sentence.
    this.caught = new Uint8Array(count);
    // When each cell came into flame and when its flame came down, in seconds of this day's
    // clock (`this.clock`). Two arrays rather than one because the question the page asks --
    // "where was the fire at half past two?" -- is the difference between them: a cell that lit
    // at 13:02 and cooled at 13:31 is ash by a quarter past two, and a cell that lit at 14:19 is
    // flaming then. `NaN` is "never", which is what a Float32Array can hold and what
    // `Number.isFinite` reads back; the review never has to guess.
    this.litAt = new Float32Array(count).fill(Number.NaN);
    this.coolAt = new Float32Array(count).fill(Number.NaN);
    // Seconds of fire time this day, accumulated on the same ticks `Day.hour` advances by, so
    // `day.startHour + clock / 3600` is the hour the stamps belong to. Kept here because these
    // two arrays are written from inside the burn as well as from `Day.mopAt`, and a Fire that
    // asked the Day what time it was would have to hold a pointer to it.
    this.clock = 0;
    this.rng = makeRng(seed);
  }

  /**
   * The next morning, on the same fire.
   *
   * `state`, `pre`, `age`, `flame` and `crown` describe the country, not the day: a front
   * alight at 19:00 is alight at 09:00, and the player is allowed to press Next day in the
   * middle of a bad afternoon, which must not be a way to put a fire out by changing the
   * date. What belongs to a day and starts again is the bookkeeping -- the hectares the card
   * quotes, the per-step lists the painter and the ember rule read -- and the random stream,
   * which is this day's gusts and this day's brands.
   */
  newDay(seed) {
    this.burntArea = 0;
    // The arrival history belongs to a day. A front carried over the night entered this morning
    // already burning, and ground burnt on an earlier day entered it already ash: stamp both at
    // zero, which is the first instant this day can speak about, rather than leaving them
    // `NaN` (which would read as "never burnt", contradicting the map) or inventing a time.
    this.litAt.fill(Number.NaN);
    this.coolAt.fill(Number.NaN);
    for (let i = 0; i < this.state.length; i += 1) {
      if (this.state[i] === BURNING) this.litAt[i] = 0;
      else if (this.state[i] === BURNT) this.coolAt[i] = 0;
    }
    this.clock = 0;
    // `lastMaxROS` deliberately survives: it is the last rate measured *on this fire*, not a
    // figure the day owes. Zeroing it made a carried morning print "0.0 metres / minute" next
    // to a crown fire, which the map contradicted in the same glance; the first step of the
    // new morning replaces it with the damp morning's own number.
    this.spots = 0;
    this.holds = 0;
    this.justLit.length = 0;
    this.brandLands.length = 0;
    this.rng = makeRng(seed);
  }

  /**
   * Put the whole country out. One door: the season starting again, which is the only thing
   * in this game that can honestly un-burn a hillside.
   */
  extinguish() {
    this.state.fill(0);
    this.litAt.fill(Number.NaN);
    this.coolAt.fill(Number.NaN);
    this.clock = 0;
    this.tickCarry = 0;
    this.pre.fill(0);
    this.age.fill(0);
    this.flame.fill(0);
    this.crown.fill(0);
    this.burningCount = 0;
    this.justLit.length = 0;
    this.brandLands.length = 0;
    this.caught.fill(0);
  }

  /**
   * Light a cell. False on ground with nothing to carry, which is the point of cutting it
   * and of last week's burn: bare rock, a line, and a scar with its litter gone are all
   * refused here, by the same test rather than by three.
   */
  ignite(i, table) {
    const w = this.world;
    if (isBlack(w, i) || this.state[i] !== UNBURNT) return false;
    this.litAt[i] = this.clock;
    this.state[i] = BURNING;
    this.age[i] = 0;
    this.pre[i] = 0;
    const law = table.at(w.fuel[i], w.site[i], w.load[i]);
    this.crown[i] = law.crowned ? 1 : 0;
    this.flame[i] = law.flame;
    this.justLit.push(i);
    return true;
  }

  /**
   * End this cell's burn: the flame is down, the stock is spent, the ground is ash.
   *
   * One transition with two ways in. `step` reaches it on its own when a cell's burn time is
   * up; `Day.mopAt` brings it forward for a crew working the edge with a swatter. It is defined
   * once so the two cannot drift apart, because "the cooled edge holds tomorrow" is a claim
   * about the ground it leaves, and that ground has to be the ground a burn leaves.
   *
   * The stock is spent here rather than on ignition so a cell that is alight keeps giving its
   * flame for the whole of its burn time, and so the ground left behind is the ground the next
   * day meets: the same forest, with nothing on the floor to carry a fire across it.
   */
  cool(i) {
    this.coolAt[i] = this.clock;
    this.state[i] = BURNT;
    this.flame[i] = 0;
    this.world.load[i] = 0;
    // The morning that spent it, for the close's ash tint. Unconditional because this is the
    // one transition and a cell cannot come back to BURNING inside a season -- `ignite` refuses
    // anything that is not UNBURNT -- so a second write here would be a bug, not a race.
    this.world.taken[i] = this.world.day;
    this.burntArea += CELL * CELL;
  }

  /**
   * Advance by `dt` seconds of fire time.
   *
   * The caller keeps dt small enough that the fastest front moves under half a cell
   * (`lastMaxROS` says how fast it was going): a step that outruns a cell does not
   * merely blur the front, it lets a fire cross a break it should have been stopped by.
   */
  step(dt, table) {
    const w = this.world;
    const { cols, rows, fuel, elev, site } = w;
    const { state, pre, age, flame } = this;
    this.justLit.length = 0;
    this.brandLands.length = 0;
    // Stamped before anything burns, so a cell that comes down in this step is stamped with the
    // hour this step ends on -- the same hour `Day.hour` now holds.
    this.clock += dt;

    const burning = [];
    for (let i = 0, n = state.length; i < n; i += 1) {
      if (state[i] === BURNING) burning.push(i);
    }
    this.burningCount = burning.length;
    // Kept, not just counted: the painter needs to place smoke on cells that are actually
    // alight, and sampling the grid blind was measured at an empty plume over a fire with
    // 3,540 cells burning, because four hours in, most of the grid is burnt and the odds
    // of hitting a hot cell in forty tries are one in ten.
    this.burningCells = burning;
    if (burning.length === 0) {
      this.lastMaxROS = 0;
      return;
    }

    let maxRos = 0;
    for (const i of burning) {
      age[i] += dt;
      if (age[i] >= FUEL_BURN_SECONDS[fuel[i]]) {
        this.cool(i);
        continue;
      }
      const law = table.at(fuel[i], site[i], w.load[i]);
      if (law.ros > maxRos) maxRos = law.ros;
      this.crown[i] = law.crowned ? 1 : 0;
      const lit = age[i] / FUEL_FLAME_SECONDS[fuel[i]];
      flame[i] = lit >= 1 ? 0 : law.flame * profile(lit);
    }
    this.lastMaxROS = maxRos;

    // Contact spread. The strongest flame reaching a cell heats it; a cell does not
    // cook faster for having three identical flames behind it. Summing the neighbours
    // instead -- the obvious way to write this -- was measured at 31 m/min for a law
    // that says 15, because a cell at the leading edge has three burning neighbours and
    // each one's contribution arrived as if it were the only one. Taking the strongest
    // makes a flat front move at exactly the rate the law gives, which is what
    // `tests/fire.test.mjs` then holds it to.
    for (let j = 0, n = state.length; j < n; j += 1) {
      const fj = fuel[j];
      if (fj === FUEL.BARREN || state[j] !== UNBURNT) continue;
      const x = j % cols;
      const y = (j / cols) | 0;
      const head = table.headAt(fj, site[j], w.load[j]);
      if (head === 0) continue;
      let best = 0;
      let bestDist = 0;
      for (let k = 0; k < 8; k += 1) {
        const sx = x - NEIGHBOURS[k][0];
        const sy = y - NEIGHBOURS[k][1];
        if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) continue;
        const i = sy * cols + sx;
        if (state[i] !== BURNING) continue;
        const dist = DIAG[k] * CELL;
        const tan = (elev[j] - elev[i]) / dist;
        // `sx = x - offset` puts the source at -offset, so the fire travels along
        // +offset and `align[k]` is the factor for that travel. Reading it the other way
        // round was measured at 2.6 m/min for a law that says 14.8, because every front
        // in the world then spread as a backing fire.
        const r = head * table.align[k] * SLOPE_LUT[slopeBucket(tan)];
        if (r > best) { best = r; bestDist = dist; }
      }
      if (best === 0) continue;
      pre[j] += (dt * best) / bestDist;
      if (pre[j] >= 1) this.ignite(j, table);
    }

    // Radiant throw, and the only case it is asked about: bare ground between two pieces
    // of fuel. Each ray walks out over gap cells and stops at the first one with anything
    // on it, so contiguous fuel is spread by contact alone -- the two mechanisms cannot
    // both pour heat into the same cell and make a front faster than either law. The heat
    // that does arrive is the target's own rate of spread, discounted for the width of
    // the gap against the flame, integrated exactly as contact is: the far side of a
    // narrow break in a storm lights in minutes, and the far side of a wide one never
    // does, out of the same arithmetic that says a break has to be a flame length and a
    // half across.
    for (const i of burning) {
      // The flame that stands at the edge of a line is the fuel's own flame, held for as
      // long as the fuel beside the line lasts -- not the instantaneous flame of `flame[i]`,
      // which is the profile of one cell and is gone in minutes. That distinction is what
      // makes width the decision: a grass head (4.5 m flame) cannot reach across even one
      // cell at any wind, and a crowning forest head (12.3 m) reaches across one cell and
      // not two, because its own flame is 18.5 m and the gap between is 15 m or 30 m.
      const reach = BREAK_FLAME_LENGTHS * table.at(fuel[i], site[i], w.load[i]).flame;
      if (reach <= CELL) continue;
      const x = i % cols;
      const y = (i / cols) | 0;
      const limit = 1 + Math.ceil(reach / CELL);
      for (let n = 0; n < 8; n += 1) {
        const ox = NEIGHBOURS[n][0];
        const oy = NEIGHBOURS[n][1];
        let k = 1;
        for (; k <= limit; k += 1) {
          const nx = x + ox * k;
          const ny = y + oy * k;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) break;
          if (fuel[ny * cols + nx] !== FUEL.BARREN) break;
        }
        if (k < 2 || k > limit) continue; // no gap to cross, or nothing beyond it
        // The walk can also end on the bounds test, with `k` still inside the reach and the
        // cell it stopped at off the map. Indexing it anyway wrapped `(row, -1)` onto the
        // previous row's last column, so a front at the west edge lit the east edge; a gap
        // that runs off the valley has no far side, and the ray ends there.
        const lx = x + ox * k;
        const ly = y + oy * k;
        if (lx < 0 || ly < 0 || lx >= cols || ly >= rows) continue;
        const j = ly * cols + lx;
        if (state[j] !== UNBURNT) continue;
        const inside = gapPenalty((k - 1) * CELL, reach);
        if (inside <= 0) continue;
        const head = table.headAt(fuel[j], site[j], w.load[j]);
        if (head === 0) continue;
        const dist = DIAG[n] * k * CELL;
        const tan = (elev[j] - elev[i]) / dist;
        const r = head * table.align[n] * SLOPE_LUT[slopeBucket(tan)] * inside;
        pre[j] += (dt * r) / dist;
        if (pre[j] >= 1) this.ignite(j, table);
      }
    }

    this.#brands(dt, table);
  }

  /**
   * Embers. A long flame in a real wind lifts brands that land ahead of the front,
   * which is why a line at the bottom of a slope can be overtaken by a fire that starts
   * behind it, and why the page says the front is not the only danger.
   */
  #brands(dt, table) {
    const wind = table.wind;
    if (!this.spotting || wind.speed < SPOT_WIND_METRES_PER_SECOND) return;
    const w = this.world;
    const { cols, rows, fuel } = w;
    const { state } = this;
    for (let i = 0, n = state.length; i < n; i += 1) {
      if (state[i] !== BURNING || this.flame[i] < SPOT_FLAME_METRES) continue;
      if (!liftsBrands(this, cols, rows, i % cols, (i / cols) | 0)) continue;
      const chance = SPOT_PER_METRE_SECOND * CELL * dt
        * (this.flame[i] / SPOT_FLAME_METRES - 1)
        * (wind.speed / SPOT_WIND_METRES_PER_SECOND - 1);
      if (this.rng() > chance) continue;
      // How long a brand stays aloft, in the units the throw below uses. The range starts
      // short on purpose: short-range ember showers are what ignite a building standing
      // beside burning grass, and with a minimum of 25 nothing came down closer than about
      // 200 m, which made any cleared ring round a house a guaranteed save.
      const hang = 4 + this.rng() * 50;
      const drift = (this.rng() - 0.5) * 0.4;
      const dx = wind.x + drift * wind.y;
      const dy = wind.y - drift * wind.x;
      const len = Math.hypot(dx, dy) || 1;
      const x = i % cols;
      const y = (i / cols) | 0;
      const tx = Math.floor(x + ((dx / len) * wind.speed * hang) / CELL);
      const ty = Math.floor(y + ((dy / len) * wind.speed * hang) / CELL);
      if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) continue;
      const j = ty * cols + tx;
      if (state[j] === BURNT || state[j] === BURNING) continue;
      // Recorded whether or not the ground it came down on can burn. An ember over ground
      // you cleared still arrives, and a building is not made of the ground it stands on.
      this.spots += 1;
      this.brandLands.push(j);
      if (fuel[j] !== FUEL.BARREN && this.rng() < SPOT_HOLD_CHANCE && this.ignite(j, table)) {
        this.holds += 1;
        this.caught[j] = 1;
      }
    }
  }

  /** Cells alight, hectares burnt, biggest flame anywhere, whether it is in the crowns. */
  tally() {
    const { state, flame } = this;
    let alight = 0;
    let biggest = 0;
    let crowning = false;
    for (let i = 0; i < state.length; i += 1) {
      if (state[i] !== BURNING) continue;
      alight += 1;
      if (flame[i] > biggest) biggest = flame[i];
      if (this.crown[i] === 1) crowning = true;
    }
    return { alight, flame: biggest, hectares: this.burntArea / 10000, crowning };
  }
}

/**
 * Is this burning cell on an edge the wind can carry brands away from?
 *
 * Ground that has already burnt does not count, so a cell in the middle of the burn --
 * where an ember would land on ash and be invisible -- lifts nothing. Ground with no fuel
 * in it does count: a fire held at your line is the single most dangerous place on the
 * map for the ground behind it, and gating on unburnt fuel alone was measured at zero
 * brands from exactly the cells standing at the break.
 */
function liftsBrands(fire, cols, rows, x, y) {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (fire.state[j] !== BURNT) return true;
    }
  }
  return false;
}

/** Cell distance to each neighbour, so the inner loop never takes a square root. */
const DIAG = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  // The stream is one word of state, so an afternoon can be *copied* rather than
  // approximated. `Foresight` needs a shadow whose brands and gusts are the ones the real
  // minutes will draw; nothing else reads these two.
  next.state = () => s;
  next.setState = (value) => { s = value >>> 0; };
  return next;
}

/**
 * Wind from a compass bearing it blows FROM, in the service's convention, as a unit
 * vector in screen coordinates where +y is south. A south-westerly (225) therefore
 * points east and up the screen.
 */
export function windFrom(degrees) {
  const to = (((degrees + 180) % 360) * Math.PI) / 180;
  return { x: Math.sin(to), y: -Math.cos(to) };
}
