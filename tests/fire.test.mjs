#!/usr/bin/env node
/*
 * Does the front obey the numbers the page prints?
 *
 * The claim this project makes is that rate of spread is not painted: one law drives
 * the pixels and the readout. That claim is worth nothing unless a front measured out of
 * the cellular model lands inside the band the published figures describe, so this
 * measures one. The bands are Australian: Vesta Mk 2 gives a free-burning rate of spread
 * from about 2 m/min to about 25 m/min, and a backing fire is a fraction of the head.
 * The slope case is checked against the exp(3.7 tan theta) the model claims to use.
 *
 * This suite is the reason the model exists in its own module with no canvas in it: the
 * fastest way to know whether a fire model is telling the truth is to run a few thousand
 * seconds of it in a millisecond and read out where the front got to.
 *
 *   node tests/fire.test.mjs
 */
import { CELL, CONSUMABLE_LOAD, FUEL, fmcAt, makeWorld, siteBucket } from '../src/world.js';
import { Fire, BURNING, UNBURNT, BURNT, buildTable, spreadLaw, spreadLawWith, breakWidthFor, BREAK_FLAME_LENGTHS, windAssist } from '../src/fire.js';
import { Day } from '../src/day.js';

let failures = 0;
let checks = 0;

function check(name, ok, detail) {
  checks += 1;
  if (ok) console.log(`  ok   ${name}${detail === undefined ? '' : ` -- ${detail}`}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` -- ${detail}`}`);
  }
}

/**
 * A plane of one fuel, so a measured front has nothing else to blame.
 *
 * Written here rather than in `world.js` because it is a fixture: it exists to hold the
 * spread law still, and a factory inside the module under test would let a world change
 * quietly change what this measures. The field list is the contract `Fire` reads, and the
 * assertion is what catches the day it starts reading another field.
 */
function plane({ cols = 200, rows = 40, fuel = FUEL.GRASS, tan = 0, site = 1.0 } = {}) {
  // `tan` is the ground rising eastwards, because every test front in this file runs
  // east or west. Written as a north-facing incline instead, the front travels along a
  // contour and the slope test passes for the wrong reason -- which is what it did.
  const count = cols * rows;
  const elev = new Float32Array(count);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) elev[y * cols + x] = 200 + (x - cols / 2) * tan * CELL;
  }
  const world = {
    cols, rows, count,
    elev,
    fuel: new Uint8Array(count).fill(fuel),
    site: new Uint8Array(count).fill(siteBucket(site)),
    // The fuel stock, at the type's full consumable load. Every test in this file measures
    // a plane with its crop standing, which is what makes a measured front comparable with
    // the published band; the tests that burn the stock down say so on their own cells.
    load: new Float32Array(count).fill(CONSUMABLE_LOAD[fuel]),
    // Nothing is cut on a plane. The field is here because it is part of what a world is,
    // not because these fronts use it -- `windAssist` reads it, and a fixture that omitted it
    // would be a fixture that quietly stops being a world.
    cut: new Uint8Array(count),
    // Which morning of a season spent each cell. A plane measured over one afternoon has one
    // morning, and the field is here for the same reason `cut` is: `Fire.cool` writes it, so a
    // fixture without it is a fixture that stops being a world the moment a cell cools.
    taken: new Uint8Array(count),
    day: 1,
  };
  const missing = ['cols', 'rows', 'count', 'elev', 'fuel', 'site', 'load', 'cut', 'taken']
    .filter((k) => world[k] === undefined);
  if (missing.length > 0) throw new Error(`fixture is missing ${missing.join(', ')}`);
  return world;
}

/** The wind the tests ask for, in the shape `buildTable` requires. */
function breeze(kmh, fromDegrees) {
  const to = ((fromDegrees + 180) * Math.PI) / 180;
  return { speed: kmh / 3.6, x: Math.sin(to), y: -Math.cos(to) };
}

/**
 * Rate of spread across a plane, in m/min, measured as arrival times at two columns so
 * the number is a slope rather than one event.
 *
 * `against` reverses which end is seeded and which way the edge is followed, which is how
 * a backing fire is measured as a backing fire instead of inferred from the head fire and
 * a ratio the model itself produced.
 */
function spreadAcross(world, { kmh, from, fmc, against = false, spotting = false, beyond = null, seconds = 2400, dt = 1 }) {
  const wind = breeze(kmh, from);
  const fire = new Fire(world, { seed: 11, spotting });
  const table = buildTable(fmc, wind);
  const { cols, rows } = world;
  // The column a seed strip goes in, and the direction the measured edge travels.
  const east = wind.x >= 0;
  const headStart = east ? 0 : cols - 1;
  const start = against ? (east ? cols - 1 : 0) : headStart;
  for (let y = 0; y < rows; y += 1) fire.ignite(y * cols + start, table);

  const reached = new Map();
  let t = 0;
  const first = 600;
  const last = seconds;
  while (t <= last) {
    fire.step(dt, table);
    t += dt;
    if (t === first || t === last) {
      let edge = against ? (east ? cols : -1) : (east ? -1 : cols);
      for (let i = 0; i < fire.state.length; i += 1) {
        if (fire.state[i] === UNBURNT) continue;
        const x = i % cols;
        const better = against
          ? (east ? x < edge : x > edge)
          : (east ? x > edge : x < edge);
        if (better) edge = x;
      }
      reached.set(t, edge);
    }
  }
  const [a, b] = [first, last];
  const metres = Math.abs(reached.get(b) - reached.get(a)) * CELL;
  let past = 0;
  if (beyond !== null) {
    for (let i = 0; i < fire.state.length; i += 1) {
      if (fire.state[i] === UNBURNT) continue;
      if (i % cols > beyond) past += 1;
    }
  }
  return { ros: metres / ((b - a) / 60), past, tally: fire.tally(), spots: fire.spots };
}

console.log('== a head fire on flat dry grass, against the published band ==');
for (const [kmh, low, high] of [[0, 0.5, 3], [10, 2, 9], [25, 8, 25], [40, 12, 25]]) {
  const { ros } = spreadAcross(plane(), { kmh, from: 270, fmc: 0.06 });
  check(`${kmh} km/h runs between ${low} and ${high} m/min`, ros >= low && ros <= high,
    `measured ${ros.toFixed(1)} m/min`);
}

console.log('== a backing fire is a fraction of the head ==');
{
  const head = spreadAcross(plane(), { kmh: 25, from: 270, fmc: 0.06 }).ros;
  const back = spreadAcross(plane(), { kmh: 25, from: 90, fmc: 0.06, against: true }).ros;
  const ratio = back / head;
  check('backing fire between 5 and 35 per cent of the head', ratio > 0.05 && ratio < 0.35,
    `back ${back.toFixed(1)} against head ${head.toFixed(1)} m/min, ratio ${ratio.toFixed(2)}`);
}

console.log('== wet fuel stops it, damp fuel only slows it ==');
{
  const dry = spreadAcross(plane(), { kmh: 25, from: 270, fmc: 0.06 }).ros;
  const damp = spreadAcross(plane(), { kmh: 25, from: 270, fmc: 0.20 }).ros;
  const wet = spreadAcross(plane(), { kmh: 25, from: 270, fmc: 0.30 }).ros;
  check('damp fuel still carries fire, more slowly', damp > 0 && damp < dry * 0.6,
    `${damp.toFixed(1)} against ${dry.toFixed(1)} m/min`);
  check('fuel at 30 per cent does not spread at all', wet === 0, `measured ${wet.toFixed(2)} m/min`);
}

console.log('== slope ==');
{
  const flat = spreadAcross(plane({ tan: 0 }), { kmh: 0, from: 270, fmc: 0.06 }).ros;
  const up = spreadAcross(plane({ tan: 0.2 }), { kmh: 0, from: 270, fmc: 0.06 }).ros;
  const want = Math.exp(3.7 * 0.2);
  const got = up / flat;
  check('a 20 per cent slope multiplies spread by about exp(3.7 tan)', Math.abs(got / want - 1) < 0.3,
    `measured x${got.toFixed(2)} against x${want.toFixed(2)} claimed, ${flat.toFixed(1)} to ${up.toFixed(1)} m/min`);
}

console.log('== a break holds a fire if it is wider than the flame can throw ==');
{
  // The published rule is a width: a break holds when it is 1.5 mean flame lengths
  // across. These measure the rule from both sides -- a fuel whose flame is shorter than
  // one cell, and a fuel whose flame is longer than one cell but shorter than two -- so
  // the check is about width and not about how long the run was allowed to be.
  const cut = (world, columns) => {
    for (const c of columns) for (let y = 0; y < world.rows; y += 1) world.fuel[y * world.cols + c] = FUEL.BARREN;
    return world;
  };
  const storm = { kmh: 40, from: 270, fmc: 0.06, seconds: 3600 };

  const grassLaw = spreadLaw(FUEL.GRASS, 0.06, 11);
  const forestLaw = spreadLaw(FUEL.FOREST, 0.06, 11);
  check('the storm puts grass under one cell of flame and forest over one but under two',
    breakWidthFor(grassLaw.flame) < CELL && breakWidthFor(forestLaw.flame) > CELL && breakWidthFor(forestLaw.flame) < 2 * CELL,
    `grass ${grassLaw.flame.toFixed(1)} m needs ${breakWidthFor(grassLaw.flame).toFixed(1)} m, forest ${forestLaw.flame.toFixed(1)} m needs ${breakWidthFor(forestLaw.flame).toFixed(1)} m`);

  const open = spreadAcross(cut(plane({ fuel: FUEL.FOREST }), []), storm);
  check('with nothing in the way the front runs', open.ros > 5, `${open.ros.toFixed(1)} m/min in forest`);

  const grassHold = spreadAcross(cut(plane({ fuel: FUEL.GRASS }), [40]), { ...storm, beyond: 40 });
  check('a break wider than the flame holds, even one cell of grass', grassHold.past === 0,
    `${grassHold.past} cells beyond a ${CELL} m break, ${grassHold.tally.hectares.toFixed(1)} ha burnt before it`);

  const forestCross = spreadAcross(cut(plane({ fuel: FUEL.FOREST }), [40]), { ...storm, beyond: 40 });
  check('a break narrower than the flame is crossed', forestCross.past > 0,
    `${forestCross.past} cells burnt beyond a ${CELL} m break, ${(CELL / breakWidthFor(forestLaw.flame)).toFixed(2)} of the width it needs`);

  const forestHold = spreadAcross(cut(plane({ fuel: FUEL.FOREST }), [40, 41]), { ...storm, beyond: 41 });
  check('one more cell of the same line is enough', forestHold.past === 0,
    `${forestHold.past} cells beyond a ${2 * CELL} m break, ${forestHold.tally.hectares.toFixed(1)} ha burnt before it`);
}

console.log('== brands carry fire across a break that would otherwise hold ==');
{
  // A front the length of the valley the game ships, because embers are counted per
  // metre of it: a 40-cell channel lifts about one brand an hour and the test would be
  // measuring its own seed rather than the mechanism.
  // Two runs over the same country have to be two countries: the front spends the fuel,
  // so a second run through the first one's ground is a different experiment. That is what
  // the stock model says a valley does, and it is why this fixture is built twice rather
  // than reset -- the model has no reset, and neither does a season.
  const cut = () => {
    const w = plane({ fuel: FUEL.FOREST, cols: 200, rows: 150 });
    for (const c of [40, 41]) for (let y = 0; y < w.rows; y += 1) w.fuel[y * w.cols + c] = FUEL.BARREN;
    return w;
  };
  const run = { kmh: 40, from: 270, fmc: 0.06, beyond: 41, seconds: 7200, dt: 2 };
  const stopped = spreadAcross(cut(), { ...run, spotting: false });
  const spotted = spreadAcross(cut(), { ...run, spotting: true });
  check('a storm throws brands past a line that stops the front, and some of them hold',
    stopped.past === 0 && stopped.spots === 0 && spotted.spots > 0 && spotted.past > 0,
    `${stopped.past} cells and ${stopped.spots} brands without spotting; ${spotted.spots} brands lifted with it, ${(spotted.past * 0.0225).toFixed(0)} ha beyond the line`);
}

console.log('== a ray that leaves the map stops at the edge ==');
{
  // A ray that leaves the map has nowhere to land. The gap walk used to break out of its
  // loop on the bounds test with `k` still inside the reach, and then index the cell it had
  // just declared off the map -- and `(row, -1)` is the row above's last column. A front at
  // the west edge therefore lit the east edge of the valley, which made every line on that
  // far side worthless and looked exactly like a spot fire nobody could explain.
  const cols = 60;
  const rows = 30;
  const edge = plane({ cols, rows, fuel: FUEL.FOREST });
  for (let y = 0; y < rows; y += 1) {
    edge.fuel[y * cols] = FUEL.BARREN;
    for (let x = 8; x < cols; x += 1) {
      edge.fuel[y * cols + x] = x === cols - 1 ? FUEL.FOREST : FUEL.BARREN;
    }
  }
  const fire = new Fire(edge, { seed: 11, spotting: false });
  const table = buildTable(0.06, breeze(40, 270));
  for (let y = 0; y < rows; y += 1) fire.ignite(y * cols + 1, table);
  const flame = spreadLaw(FUEL.FOREST, 0.06, 40);
  check('the storm is fierce enough to aim a ray off the map', breakWidthFor(flame.flame) > CELL,
    `forest needs ${breakWidthFor(flame.flame).toFixed(1)} m, the west edge is ${CELL} m away`);
  for (let t = 0; t < 3600; t += 1) fire.step(1, table);
  let west = 0;
  for (let i = 0; i < fire.state.length; i += 1) {
    if (fire.state[i] !== UNBURNT && i % cols > 0 && i % cols < 8) west += 1;
  }
  let far = 0;
  for (let y = 0; y < rows; y += 1) if (fire.state[y * cols + cols - 1] !== UNBURNT) far += 1;
  check('the west edge does not light the east edge', west > 0 && far === 0,
    `${west} cells burnt against the edge, ${far} alight on the far side of the map`);
}

console.log('== the step is cheap enough to run at sixty frames ==');
{
  const world = plane({ cols: 220, rows: 150 });
  const fire = new Fire(world, { seed: 3 });
  const table = buildTable(0.06, breeze(25, 270));
  for (let y = 0; y < world.rows; y += 1) fire.ignite(y * world.cols, table);
  for (let i = 0; i < 300; i += 1) fire.step(2, table);
  const alight = fire.tally().alight;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 30; i += 1) fire.step(2, table);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 30;
  check('one step over the shipped grid takes under 4 ms', ms < 4 && alight > 200,
    `${ms.toFixed(2)} ms with ${alight} cells alight`);
}

console.log('== the same run twice gives the same fire ==');
{
  const make = () => new Fire(plane({ cols: 120, rows: 60 }), { seed: 5 });
  const once = make();
  const twice = make();
  const table = buildTable(0.08, breeze(29, 240));
  for (const run of [once, twice]) {
    run.ignite(30 * 120 + 20, table);
    for (let i = 0; i < 600; i += 1) run.step(3, table);
  }
  const hash = (f) => {
    let h = 2166136261;
    for (const v of f.state) { h ^= v; h = Math.imul(h, 16777619); }
    for (const v of f.pre) { h ^= Math.round(v * 1000); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  check('two identical runs end identical', hash(once) === hash(twice) && once.tally().hectares > 0,
    `${once.tally().hectares.toFixed(2)} ha each, ${once.spots} brands lifted`);
}

console.log('== nothing goes numeric sideways ==');
{
  const world = plane({ cols: 90, rows: 60, fuel: FUEL.FOREST });
  const fire = new Fire(world, { seed: 9 });
  const table = buildTable(0.05, breeze(43, 200));
  fire.ignite(30 * 90 + 45, table);
  let bad = 0;
  for (let i = 0; i < 1200; i += 1) {
    fire.step(2, table);
    for (const v of fire.pre) if (!Number.isFinite(v)) bad += 1;
    for (const v of fire.flame) if (!Number.isFinite(v)) bad += 1;
  }
  const t = fire.tally();
  check('no NaN or infinity after 1200 steps in the worst weather', bad === 0, `${bad} bad values`);
  check('a flame the page can name', t.flame > 0 && t.flame < 60, `largest flame ${t.flame.toFixed(1)} m, crowning ${t.crowning}`);
  let threw = false;
  try { buildTable(0.06, { x: 1, y: 0 }); } catch { threw = true; }
  check('a wind with no speed is refused rather than turned into NaN', threw);
}


console.log('== fuel is a stock: the front spends it, and the ground it leaves stops a front ==');
{
  // The season's whole mechanism, measured on a plane. A fire does not consume the valley,
  // it consumes the crop: what is left is the same grass with no dead fine fuel to carry a
  // fire across it. Everything in this block is about the difference between "this cell has
  // already burnt" (a fact about one Fire's state array) and "this cell has nothing to burn"
  // (a fact about the ground, which outlives the Fire that made it).
  const world = plane({ cols: 200, rows: 40 });
  const wind = breeze(22, 270);
  const table = buildTable(0.06, wind);
  const full = CONSUMABLE_LOAD[FUEL.GRASS];

  check('a valley starts with each fuel carrying its full consumable load',
    // 1e-6, not exact: `load` is a Float32Array, and 0.855 is not representable in it.
    world.load.every((kg) => Math.abs(kg - full) < 1e-6),
    `${world.count} cells at ${full.toFixed(2)} kg/m2`);

  const fire = new Fire(world, { seed: 5 });
  for (let y = 0; y < world.rows; y += 1) fire.ignite(y * world.cols + 2, table);
  for (let t = 0; t < 1800; t += 1) fire.step(1, table);

  let burntCells = 0;
  let burntWithStock = 0;
  let alightWithoutStock = 0;
  let ahead = 0;
  let aheadEmpty = 0;
  for (let i = 0; i < world.count; i += 1) {
    if (fire.state[i] === BURNT) {
      burntCells += 1;
      if (world.load[i] > 0) burntWithStock += 1;
    } else if (fire.state[i] === BURNING) {
      // A cell still alight is still burning its fuel, and the flame it throws is the flame
      // of the load standing on it. Spending the stock at ignition instead would cut a
      // grass cell's flame to nothing in the minute it is supposed to be at its tallest.
      if (world.load[i] <= 0) alightWithoutStock += 1;
    } else if (i % world.cols > 60) {
      ahead += 1;
      if (world.load[i] <= 0) aheadEmpty += 1;
    }
  }
  check('ground the fire has been through gives up its stock',
    burntCells > 200 && burntWithStock === 0,
    `${burntCells} cells burnt out, ${burntWithStock} of them still carrying fuel`);
  check('a cell still alight has not finished spending it',
    alightWithoutStock === 0, `${alightWithoutStock} burning cells with no load left to burn`);
  check('ground the fire never reaches keeps it',
    ahead > 200 && aheadEmpty === 0, `${ahead} cells ahead of the front, ${aheadEmpty} of them empty`);

  // The claim that matters for a season: a fresh fire -- a clean state array, no memory of
  // the first one -- cannot be lit on the scar, and is lit the moment it stands on ground
  // the first fire missed.
  const next = new Fire(world, { seed: 6 });
  const scar = world.load.findIndex((kg) => kg <= 0);
  const standing = world.load.findIndex((kg) => kg > 0);
  const onScar = next.ignite(scar, table);
  const onStanding = next.ignite(standing, table);
  check('a new fire cannot be lit on the scar, and can be lit beside it',
    onScar === false && onStanding === true,
    `ignite on the scar returned ${onScar}, on standing grass ${onStanding}`);

  // And the scar is a line the fire is stopped by, not merely ground that will not start:
  // light the country on both sides of the band the first run made and the second front has
  // to die at its edges rather than walk across it.
  const edge = (i) => `${i % world.cols},${(i / world.cols) | 0}`;
  void edge;
  const third = new Fire(world, { seed: 7 });
  const farEdge = world.count - 3;
  third.ignite(farEdge, table);
  for (let t = 0; t < 900; t += 1) third.step(1, table);
  let crossed = 0;
  for (let i = 0; i < world.count; i += 1) {
    if (third.state[i] === UNBURNT) continue;
    if (world.load[i] <= 0 && third.state[i] !== BURNT) crossed += 1;
  }
  check('a front starting on standing ground does not advance across the scar',
    crossed === 0, `${crossed} cells alight on ground with no stock to carry them`);
}

console.log('== the table is the law, at every load ==');
{
  // `buildTable` caches the fuel/moisture/wind half of the law and `table.at` re-derives
  // the flame and the crown decision from the cell's own load. That is two paths to one
  // number, which is exactly the drift this file exists to catch: the day they disagree the
  // page would be quoting a fire nobody is simulating. Swept rather than sampled at one
  // point, because the fast path is taken at full load and the slow path everywhere below
  // it, and the crown threshold sits in between.
  const speeds = [0, 8, 22, 40];
  let worstRos = 0;
  let worstFlame = 0;
  let cases = 0;
  let crownChanges = 0;
  // Relative, with a floor: the caches are Float32Array and the function is float64, so
  // agreement is float32 agreement (about 6e-8 of the value). A rate is O(0.01) and a flame
  // O(20) metres, so one absolute bound would be either meaningless or unreachable -- and
  // anything tighter than this measures the storage, not the law.
  const rel = (a, b) => (Math.abs(a - b) < 1e-9 ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)));
  for (const kmh of speeds) {
    const table = buildTable(0.08, breeze(kmh, 270));
    for (let f = 0; f < 4; f += 1) {
      for (let b = 0; b < 32; b += 4) {
        for (const share of [1, 0.75, 0.5, 0.25, 0.05]) {
          const load = CONSUMABLE_LOAD[f] * share;
          const cached = table.at(f, b, load);
          const direct = spreadLawWith(f, fmcAt(0.08, b), kmh / 3.6, load);
          worstRos = Math.max(worstRos, rel(cached.ros, direct.ros));
          worstFlame = Math.max(worstFlame, rel(cached.flame, direct.flame));
          if (cached.crowned !== direct.crowned) crownChanges += 1;
          cases += 1;
        }
      }
    }
  }
  check('every load reads the same law through the table as through the function',
    Math.max(worstRos, worstFlame) < 1e-6 && crownChanges === 0 && cases > 100,
    `${cases} cases, worst relative difference ${worstRos.toExponential(1)} in rate and `
    + `${worstFlame.toExponential(1)} in flame, ${crownChanges} disagreements about the crowns`);
}

console.log('== the wind read off the ground, against the front it describes ==');
{
  // The map colours every face by one number: how much this wind speeds a fire arriving on it.
  // That layer is only allowed to exist while it is the multiplier the front actually takes, so
  // this asks the field and the front the same question on the same 20 per cent slope.
  const rising = plane({ tan: 0.2 });
  const out = new Float64Array(rising.count);
  // Every field here is asked of ground that has not gone anywhere, so the state is all green.
  const unburnt = new Uint8Array(rising.count);
  const middle = 20 * rising.cols + 100;
  // A westerly up the incline and the same wind off the other side: `breeze` writes the vector
  // the front travels along, so 270 degrees is a wind blowing eastwards.
  const helped = windAssist(rising, buildTable(0.06, breeze(0, 270)), unburnt, out)[middle];
  const hindered = windAssist(rising, buildTable(0.06, breeze(0, 90)), unburnt, out)[middle];
  check('a face the wind drives a fire up gets the slope law, and the same face from behind gets its reciprocal',
    Math.abs(helped - Math.exp(3.7 * 0.2)) < 1e-2 && Math.abs(helped * hindered - 1) < 1e-2,
    `x${helped.toFixed(3)} with the wind, x${hindered.toFixed(3)} against it, product ${(helped * hindered).toFixed(4)}`);

  const flat = spreadAcross(plane({ tan: 0 }), { kmh: 0, from: 270, fmc: 0.06 }).ros;
  const climb = spreadAcross(plane({ tan: 0.2 }), { kmh: 0, from: 270, fmc: 0.06 }).ros;
  check('the front measured on that slope agrees with the number the map paints it',
    Math.abs(climb / flat / helped - 1) < 0.3,
    `front x${(climb / flat).toFixed(2)} against the field's x${helped.toFixed(2)}`);

  // An easterly wind over ground that rises northwards travels along the contour, so the
  // multiplier is exactly one -- the complement of the note on the fixture, and the check that
  // catches the day the bearing is read off the wrong axis.
  const along = plane({ cols: 200, rows: 40 });
  for (let y = 0; y < along.rows; y += 1) {
    for (let x = 0; x < along.cols; x += 1) along.elev[y * along.cols + x] = 200 + y * 0.2 * CELL;
  }
  const contour = windAssist(along, buildTable(0.06, breeze(0, 270)), new Uint8Array(along.count), new Float64Array(along.count))[middle];
  const upslope = windAssist(along, buildTable(0.06, breeze(0, 0)), new Uint8Array(along.count), new Float64Array(along.count))[middle];
  check('along the contour the ground neither helps nor hinders, and up it the field knows the difference',
    Math.abs(contour - 1) < 1e-6 && Math.abs(upslope - Math.exp(3.7 * 0.2)) < 1e-2,
    `x${contour.toFixed(6)} along, x${upslope.toFixed(3)} up`);

  // Half a bearing: the field reads the climb along the wind itself rather than out of the
  // eight neighbours the front is allowed to travel in, so a wind 45 degrees off the fall line
  // is charged the cosine of it. Nothing else in this file would notice if that sampling were
  // done on cell centres instead, and the layer would be quietly quantised to eight bearings.
  const half = 0.2 * CELL * Math.SQRT1_2 / CELL;
  const diagonal = windAssist(plane({ tan: 0.2 }), buildTable(0.06, breeze(0, 315)), unburnt, new Float64Array(rising.count))[middle];
  check('a wind 45 degrees off the fall line is charged the cosine of it',
    Math.abs(diagonal - Math.exp(3.7 * half)) < 1e-2,
    `x${diagonal.toFixed(3)} against x${Math.exp(3.7 * half).toFixed(3)} at 45 degrees`);

  // The blank half of the picture: nothing is claimed where there is nothing to carry.
  // On a rising plane, so the ground beside them reads over one: nil here is the fuel being
  // gone, not the ground being level.
  const cut = plane({ cols: 40, rows: 20, tan: 0.2 });
  const i = 10 * 40 + 20;
  cut.cut[i] = 1;
  cut.fuel[i + 1] = FUEL.BARREN;
  // A cell alight at the hour being drawn is blank too, and that is what lets a read-back of
  // the morning show the scar that had happened by then rather than the whole day's.
  const alight = new Uint8Array(cut.count);
  alight[i + 2] = BURNING;
  const blank = windAssist(cut, buildTable(0.06, breeze(20, 270)), alight, new Float64Array(cut.count));
  check('nothing is claimed on ground with nothing on it to carry',
    blank[i] === 0 && blank[i + 1] === 0 && blank[i + 2] === 0 && blank[i + 3] > 1,
    `line ${blank[i]}, rock ${blank[i + 1]}, alight ${blank[i + 2]}, standing grass beside `
    + `them x${blank[i + 3].toFixed(2)}`);
}

console.log('== the shipped valley, both sides of level, and the change that trades them ==');
{
  const world = makeWorld(20261205, 220, 150);
  const day = new Day(world, { seed: 7, number: 1 });
  const at = (hour) => {
    const read = day.reading((hour - day.startHour) * 3600);
    return windAssist(world, buildTable(read.weather.fmc, read.weather),
      new Uint8Array(world.count), new Float32Array(world.count));
  };
  const before = at(12.5);
  const after = at(14.5);
  let carrying = 0;
  let fast = 0;
  let slow = 0;
  let traded = 0;
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] === 0 || after[i] === 0) continue;
    carrying += 1;
    if (before[i] > 1.5) fast += 1;
    if (after[i] < 1 / 1.5) slow += 1;
    if (Math.sign(before[i] - 1) !== Math.sign(after[i] - 1)) traded += 1;
  }
  // The explainer under the map prints the trade as a percentage, so the percentage is a claim
  // about this valley and this day rather than a figure of speech.
  check('ground the afternoon wind drives fires over, and ground it drives them down, are both a real share',
    fast / carrying > 0.2 && slow / carrying > 0.2,
    `${(fast / carrying * 100).toFixed(0)} per cent helped at 12:30 and `
    + `${(slow / carrying * 100).toFixed(0)} per cent hindered at 14:30, of ${carrying} carrying cells`);
  check('behind the change the valley trades sides, as the page says it does',
    traded / carrying > 0.7,
    `${(traded / carrying * 100).toFixed(0)} per cent of carrying cells change side between 12:30 and 14:30`);
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
// `exitCode`, not `process.exit()`: the hard exit was measured parking node 24.21.0 after the
// verdict had printed, and it truncated piped stdout. See knowledge/nix-bash.md.
process.exitCode = failures === 0 ? 0 : 1;
