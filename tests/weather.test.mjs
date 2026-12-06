#!/usr/bin/env node
/*
 * Does the air keep a ledger?
 *
 * The plume is the only place in this page that says what the wind has already *done*. Every
 * other number is instantaneous -- the pill, the strip, the rate of spread -- and a wrong one
 * of those prints a wrong figure somewhere. `airTravel` prints nothing. Get it wrong and the
 * column leans the wrong way, which is worse than a wrong figure: it is a confident statement
 * about the one thing the map exists to let a person see for themselves.
 *
 * So it is measured the way a path is measured. Against the arithmetic any displacement has
 * to satisfy whatever the wind happens to be; against a finer integration of the same wind,
 * written here from the definitions rather than from the table it is checking; and against
 * the two hours the day is built around, a hot northeasterly in the morning and a
 * southwesterly behind the change, which have to come out pointing at different corners.
 *
 *   node tests/weather.test.mjs
 */
import { airTravel, dayWindSpeed, weatherAt } from '../src/weather.js';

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

const SEED = 4;
const length = (v) => Math.hypot(v.x, v.y);
const metres = (from, to, seed = SEED) => length(airTravel(from, to, seed));

// ---------------------------------------------------------------- the arithmetic
for (const hour of [7, 9.25, 12, 15.75, 19]) {
  const still = airTravel(hour, hour, SEED);
  check(`air seen at ${hour} has not gone anywhere`, still.x === 0 && still.y === 0,
    `${still.x}, ${still.y}`);
}

const there = airTravel(9.5, 13.25, SEED);
const back = airTravel(13.25, 9.5, SEED);
check('going and coming back is no distance at all', Math.hypot(there.x + back.x, there.y + back.y) < 1e-9,
  `${length(there)} m out and ${length(back)} m back`);

const whole = airTravel(9, 12, SEED);
const halves = airTravel(9, 10.5, SEED);
const other = airTravel(10.5, 12, SEED);
check('a path read in two pieces is the same path',
  Math.abs(whole.x - halves.x - other.x) < 1e-6 && Math.abs(whole.y - halves.y - other.y) < 1e-6,
  `${length(whole)} m whole against ${length({ x: halves.x + other.x, y: halves.y + other.y })} m in two`);

// The table is memoized per seed. Read backwards, and read again after that, it has to give
// the same answer: a cache that filled in a different order would move the plume between two
// runs of the same minute, which is the exact failure a pixel baseline is supposed to catch.
const backwards = airTravel(17, 15, SEED);
const forwards = airTravel(15, 17, SEED);
const again = airTravel(15, 17, SEED);
check('the ledger does not depend on the order it was read in',
  Math.abs(backwards.x + forwards.x) < 1e-9 && Math.abs(forwards.x - again.x) < 1e-12
  && Math.abs(forwards.y - again.y) < 1e-12);

// ---------------------------------------------------------------- the wind itself
/** Trapezoid on the same published wind, at thirty seconds, written from `weatherAt` rather
 *  than from the two-minute table. What this buys is a check on the table's resolution: a
 *  gust wave is a few minutes long, and a rule coarse enough to cut its corners would show up
 *  here as a distance error rather than as a plume that looks slightly wrong. */
function fine(from, to, seed) {
  const step = 0.5 / 3600;
  let x = 0;
  let y = 0;
  for (let h = from; h < to - 1e-12; h += step) {
    const a = weatherAt(h, seed);
    const b = weatherAt(Math.min(h + step, to), seed);
    const dt = Math.min(step, to - h) * 3600;
    x += ((a.x * a.speed + b.x * b.speed) / 2) * dt;
    y += ((a.y * a.speed + b.y * b.speed) / 2) * dt;
  }
  return { x, y };
}

for (const [from, to] of [[9, 10], [12, 13], [15, 16], [9, 16]]) {
  const coarse = airTravel(from, to, SEED);
  const reference = fine(from, to, SEED);
  const error = Math.abs(length(coarse) - length(reference)) / Math.max(1, length(reference));
  check(`${from}:00 to ${to}:00 agrees with a thirty-second integration of the same wind`,
    error < 0.01 && length({ x: coarse.x - reference.x, y: coarse.y - reference.y }) < 0.01 * length(reference),
    `${Math.round(length(coarse))} m against ${Math.round(length(reference))} m, ${(error * 100).toFixed(3)}% apart`);
}

const morning = airTravel(9.5, 10, SEED);
const afternoon = airTravel(15, 15.5, SEED);
check('the morning air travels south-west', morning.x < 0 && morning.y > 0,
  `${Math.round(morning.x)} m east, ${Math.round(morning.y)} m south`);
check('the afternoon air travels north-east', afternoon.x > 0 && afternoon.y < 0,
  `${Math.round(afternoon.x)} m east, ${Math.round(afternoon.y)} m south`);
check('and the two are not the same way', morning.x * afternoon.x + morning.y * afternoon.y < 0,
  'the veer should put the two hours in opposite quadrants');

// ---------------------------------------------------------------- what the plume assumes
/** A parcel lives 95 to 175 seconds. At the worst hour of the day that has to be a visible
 *  run downwind and not the whole map: `paint.js` draws the near field of a column, and it
 *  can only do that if the near field is smaller than the picture. The valley is 220 cells of
 *  15 m, so 3.3 km across. */
const ride = metres(15, 15 + 175 / 3600, SEED);
check('a puff rides the afternoon wind a third of the map and not the whole of it',
  ride > 500 && ride < 2400, `${Math.round(ride)} m of ground in its lifetime`);

/** The morning is the hour a crew can act, and the game says so out loud: the same grass at
 *  nine holds a fire to a third of its afternoon speed. The air has to agree, or the plume
 *  over a calm morning would stream like the afternoon's. */
check('the morning air moves less than half as far as the afternoon air',
  metres(9, 9.25, SEED) < 0.5 * metres(15, 15.25, SEED),
  `${Math.round(metres(9, 9.25, SEED))} m against ${Math.round(metres(15, 15.25, SEED))} m in fifteen minutes`);

/** Smoke rides the wind the fire feels, gusts and all -- the gusts the forecast strip
 *  deliberately leaves out. If the table were ever "simplified" onto the strip's smooth wind,
 *  the plume would stop twitching and nothing else in the page would change, so the difference
 *  is asserted where it can be seen to matter. */
let gustiest = 0;
for (let h = 9; h <= 17; h += 0.25) {
  const smooth = dayWindSpeed(h, 0) * (0.25 * 3600);
  const actual = metres(h, h + 0.25, SEED);
  gustiest = Math.max(gustiest, Math.abs(actual - smooth) / smooth);
}
check('the ledger is built from the gusty wind, not the forecast one', gustiest > 0.05,
  `the most gusty quarter-hour of the day differs from the smooth wind by ${(gustiest * 100).toFixed(1)}%`);

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
// `exitCode`, not `process.exit()`: the hard exit was measured parking node 24.21.0 after the
// verdict had printed, and it truncated piped stdout. See knowledge/nix-bash.md.
process.exitCode = failures === 0 ? 0 : 1;
