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
import { CELL, FUEL, siteBucket } from '../src/world.js';
import { Fire, UNBURNT, buildTable, spreadLaw, breakWidthFor, BREAK_FLAME_LENGTHS } from '../src/fire.js';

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
  };
  const missing = ['cols', 'rows', 'count', 'elev', 'fuel', 'site'].filter((k) => world[k] === undefined);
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
function spreadAcross(world, { kmh, from, fmc, against = false, spotting = false, beyond = null }) {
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
  const dt = 1;
  let t = 0;
  const first = 600;
  const last = 2400;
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
  return { ros: metres / ((b - a) / 60), past, tally: fire.tally() };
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
  const law = spreadLaw(FUEL.FOREST, 0.06, 11);
  const need = breakWidthFor(law.flame);
  check('the forest flame a storm produces needs between one and three cells of break',
    need > CELL && need < 3 * CELL, `flame ${law.flame.toFixed(1)} m, so ${need.toFixed(1)} m at ${BREAK_FLAME_LENGTHS} flame lengths`);

  const open = spreadAcross(plane({ fuel: FUEL.FOREST }), { kmh: 40, from: 270, fmc: 0.06 });
  check('with nothing in the way the front runs', open.ros > 5, `${open.ros.toFixed(1)} m/min in forest`);

  // The line goes in at column 40 so the front reaches it well inside a 2400 s run:
  // at 24 m/min the fire needs 25 minutes to get to column 90, and a crossing after the
  // last step is not a crossing.
  const cut = (world, columns) => {
    for (const c of columns) for (let y = 0; y < world.rows; y += 1) world.fuel[y * world.cols + c] = FUEL.BARREN;
    return world;
  };
  const one = spreadAcross(cut(plane({ fuel: FUEL.FOREST }), [40]), { kmh: 40, from: 270, fmc: 0.06, beyond: 40 });
  check('one cell of break is not enough for a crown fire', one.past > 0,
    `${one.past} cells burnt beyond a ${CELL} m break`);
  const three = spreadAcross(cut(plane({ fuel: FUEL.FOREST }), [40, 41, 42]), { kmh: 40, from: 270, fmc: 0.06, beyond: 42 });
  check('three cells of break are enough', three.past === 0,
    `${three.past} cells beyond a ${3 * CELL} m break, ${three.tally.hectares.toFixed(1)} ha burnt before it`);
}

console.log('== brands carry fire across a break that would otherwise hold ==');
{
  const cut = plane({ fuel: FUEL.FOREST, cols: 200 });
  for (const c of [40, 41, 42]) for (let y = 0; y < cut.rows; y += 1) cut.fuel[y * cut.cols + c] = FUEL.BARREN;
  const stopped = spreadAcross(cut, { kmh: 40, from: 270, fmc: 0.06, spotting: false, beyond: 42 });
  const spotted = spreadAcross(cut, { kmh: 40, from: 270, fmc: 0.06, spotting: true, beyond: 42 });
  check('a storm throws brands past a line that stops the front',
    stopped.past === 0 && spotted.past > 0,
    `beyond the line: ${stopped.past} cells without brands, ${spotted.past} with`);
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

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures === 0 ? 0 : 1);
