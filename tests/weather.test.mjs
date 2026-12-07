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
import { airTravel, clock, dayMoisture, dayWindDegrees, dayWindSpeed, forecast, REGIMES, weatherAt }
  from '../src/weather.js';
import { dryHour } from '../src/day.js';
import { buildTable, moistureFactor, windFactor } from '../src/fire.js';
import { readFileSync } from 'node:fs';

// Everything this file already measured was measured on the day the page ships with. It is named
// rather than assumed, because a file that never says which weather it is testing can go green
// against a different one.
const BLUE = REGIMES.BLUE;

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
const metres = (from, to, seed = SEED) => length(airTravel(from, to, BLUE, seed));

// ---------------------------------------------------------------- the arithmetic
for (const hour of [7, 9.25, 12, 15.75, 19]) {
  const motionless = airTravel(hour, hour, BLUE, SEED);
  check(`air seen at ${hour} has not gone anywhere`, motionless.x === 0 && motionless.y === 0,
    `${motionless.x}, ${motionless.y}`);
}

const there = airTravel(9.5, 13.25, BLUE, SEED);
const back = airTravel(13.25, 9.5, BLUE, SEED);
check('going and coming back is no distance at all', Math.hypot(there.x + back.x, there.y + back.y) < 1e-9,
  `${length(there)} m out and ${length(back)} m back`);

const whole = airTravel(9, 12, BLUE, SEED);
const halves = airTravel(9, 10.5, BLUE, SEED);
const other = airTravel(10.5, 12, BLUE, SEED);
check('a path read in two pieces is the same path',
  Math.abs(whole.x - halves.x - other.x) < 1e-6 && Math.abs(whole.y - halves.y - other.y) < 1e-6,
  `${length(whole)} m whole against ${length({ x: halves.x + other.x, y: halves.y + other.y })} m in two`);

// The table is memoized per seed. Read backwards, and read again after that, it has to give
// the same answer: a cache that filled in a different order would move the plume between two
// runs of the same minute, which is the exact failure a pixel baseline is supposed to catch.
const backwards = airTravel(17, 15, BLUE, SEED);
const forwards = airTravel(15, 17, BLUE, SEED);
const again = airTravel(15, 17, BLUE, SEED);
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
    const a = weatherAt(h, BLUE, seed);
    const b = weatherAt(Math.min(h + step, to), BLUE, seed);
    const dt = Math.min(step, to - h) * 3600;
    x += ((a.x * a.speed + b.x * b.speed) / 2) * dt;
    y += ((a.y * a.speed + b.y * b.speed) / 2) * dt;
  }
  return { x, y };
}

for (const [from, to] of [[9, 10], [12, 13], [15, 16], [9, 16]]) {
  const coarse = airTravel(from, to, BLUE, SEED);
  const reference = fine(from, to, SEED);
  const error = Math.abs(length(coarse) - length(reference)) / Math.max(1, length(reference));
  check(`${from}:00 to ${to}:00 agrees with a thirty-second integration of the same wind`,
    error < 0.01 && length({ x: coarse.x - reference.x, y: coarse.y - reference.y }) < 0.01 * length(reference),
    `${Math.round(length(coarse))} m against ${Math.round(length(reference))} m, ${(error * 100).toFixed(3)}% apart`);
}

const morning = airTravel(9.5, 10, BLUE, SEED);
const afternoon = airTravel(15, 15.5, BLUE, SEED);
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
  const smooth = dayWindSpeed(h, 0, BLUE) * (0.25 * 3600);
  const actual = metres(h, h + 0.25, SEED);
  gustiest = Math.max(gustiest, Math.abs(actual - smooth) / smooth);
}
check('the ledger is built from the gusty wind, not the forecast one', gustiest > 0.05,
  `the most gusty quarter-hour of the day differs from the smooth wind by ${(gustiest * 100).toFixed(1)}%`);

// ---------------------------------------------------------------- the shipped day, pinned
/*
 * Three regimes now share one set of functions, so the risk is not that the new ones are wrong
 * -- they are authored, and nothing outside this file depends on their exact shape yet. The
 * risk is that the blue day moved while the plumbing was being laid: the README quotes 283 ha,
 * 15:19, a dry hour at 14:00 and a head fire at 14.5 m/min, and every one of them is a fact
 * about this curve.
 *
 * So the curve is pinned against a fixture captured off `src/weather.js` before regimes
 * existed, at fifteen-minute steps for the whole day and for the strip that draws it. Exact
 * equality, not a tolerance: this is a regression guard, and a guard with a tolerance is a
 * statement about how much drift the author was prepared to accept.
 */
{
  const fixture = JSON.parse(readFileSync(
    new URL('../tests/fixtures/blue-weather.json', import.meta.url), 'utf8'));
  let worst = 0;
  let bad = 0;
  for (const row of fixture.rows) {
    const w = weatherAt(row.hour, BLUE, 7);
    const pairs = [[dayMoisture(row.hour, BLUE), row.fmc], [dayWindSpeed(row.hour, 0, BLUE), row.speed],
      [dayWindDegrees(row.hour, 0, BLUE), row.degrees], [w.speed, row.liveSpeed],
      [w.degrees, row.liveDegrees], [w.fmc, row.liveFmc], [w.x, row.x], [w.y, row.y]];
    for (const [now, then] of pairs) {
      const d = Math.abs(now - then);
      if (d > 0) bad += 1;
      worst = Math.max(worst, d);
    }
  }
  check('the blue day is the day the README was measured on', bad === 0 && fixture.rows.length === 49,
    `${fixture.rows.length} hours, ${fixture.rows.length * 8} figures, worst difference ${worst.toExponential(1)}`);

  const strip = forecast(BLUE, 7);
  check('the strip a visitor reads is the same strip it always was',
    strip.length === fixture.strip.length
    && strip.every((s, i) => s.fmc === fixture.strip[i].fmc && s.speed === fixture.strip[i].speed
      && s.degrees === fixture.strip[i].degrees),
    `${strip.length} forecast samples, exact`);

  // The walk steps by fifths of an hour, so it can only land *near* the hour: an equality here
  // would be a test of float dust rather than of the damp. One step of slack, which is what the
  // marker on the strip is drawn to anyway.
  check('and the hour the damp lifts is still half past two',
    Math.abs(dryHour(9, 19, BLUE) - 14) < 5 / 60, `${clock(dryHour(9, 19, BLUE))} on the five-minute walk`);
}

// ---------------------------------------------------------------- the three kinds of air
/*
 * What each regime is *for*. These are not tuning targets -- they are the reasons the page may
 * say "a norsequaller" or "an inversion" out loud, and each one fails if the authored curve stops
 * meaning what the card claims it means.
 */
{
  const peak = (regime) => {
    let best = { speed: 0, hour: 9 };
    for (let h = 9; h <= 19; h += 1 / 12) {
      const s = dayWindSpeed(h, 0, regime);
      if (s > best.speed) best = { speed: s, hour: h };
    }
    return best;
  };
  /*
   * The ceiling a regime is allowed to reach is a *wind*, not a rate: 40 km/h is the last column
   * the README's published table quotes, and the head fire that belongs to it is measured by a
   * cellular run in `tests/fire.test.mjs`, which is where the band is asserted.
   *
   * Multiplying the spread law out here and calling the result a head fire was tried first, and
   * it fails twice over. It puts a blue afternoon at 38 m/min against a band the same repository
   * measures at 24 m/min for a windier hour, because the front is a 15 m cellular march with
   * eight weighted directions in it, while `exp(0.33 U)` is the point rate the cells are built
   * from; and it would make this file a second, coarser owner of a number it does not own.
   */
  for (const regime of Object.values(REGIMES)) {
    let threw = false;
    let fastest = 0;
    let fastestForecast = 0;
    for (let h = 7; h <= 19; h += 1 / 12) {
      try { weatherAt(h, regime, 7); } catch { threw = true; }
      // The felt wind, gusts and all -- the forecast curve is what the strip draws, but it is the
      // gusts the front is multiplied by, so a cap on the smooth curve alone would let a regime
      // spend minutes at a rate the published table has no column for.
      fastest = Math.max(fastest, weatherAt(h, regime, 7).speed * 3.6);
      fastestForecast = Math.max(fastestForecast, dayWindSpeed(h, 0, regime) * 3.6);
    }
    check(`${regime}: the air is defined for every hour of the day`, !threw);
    check(`${regime}: its worst gust is one the published table has a column for`,
      fastest <= 40.5, `fastest minute of the day is ${fastest.toFixed(1)} km/h `
        + `(forecast curve ${fastestForecast.toFixed(1)}), and the table runs out at 40`);
  }

  /*
   * What actually distinguishes the norsequaller. Its peak is *not* above a blue day's -- both
   * are pinned near the top of the published band, one at noon and one at five -- so the claim
   * this file is allowed to make is the one the regime is authored around: the morning. A blue
   * morning is the hour the page tells you to cut in; a norsequaller takes it away.
   */
  const mean = (regime, from, to) => {
    let sum = 0;
    let n = 0;
    for (let h = from; h <= to; h += 1 / 12) { sum += dayWindSpeed(h, 0, regime); n += 1; }
    return sum / n;
  };
  const blueMorning = mean(REGIMES.BLUE, 9, 12);
  const norseMorning = mean(REGIMES.NORSEQUALLER, 9, 12);
  const calmDay = peak(REGIMES.INVERSION);
  check('a norsequaller takes away the quiet morning a blue day is built around',
    norseMorning > 2 * blueMorning,
    `the first three hours average ${(norseMorning * 3.6).toFixed(0)} km/h against `
    + `${(blueMorning * 3.6).toFixed(0)} on a blue morning`);
  // Both sides in metres per second: the first draft of this compared a km/h figure against an
  // m/s one and failed on a day that was in fact calmer than claimed.
  check('and an inversion barely moves at any hour of either of them',
    calmDay.speed < blueMorning,
    `its windiest minute is ${(calmDay.speed * 3.6).toFixed(1)} km/h, below a blue morning's `
    + `average of ${(blueMorning * 3.6).toFixed(1)}`);

  // The card says the fuel never gets below fourteen per cent. If the curve ever did, the day
  // would stop being the one the sentence describes -- and `dryHour` would stop returning null,
  // which the page has a branch for and would then never take.
  let floor = 1;
  for (let h = 7; h <= 19; h += 1 / 12) floor = Math.min(floor, dayMoisture(h, REGIMES.INVERSION));
  check('an inversion never dries out, and the page is told so by the same figure',
    floor > 0.13 && dryHour(9, 19, REGIMES.INVERSION) === null,
    `driest ${(floor * 100).toFixed(1)} per cent, no hour where the damp stops mattering`);
  check('while a norsequaller is dry two hours before a blue day does',
    dryHour(9, 19, REGIMES.NORSEQUALLER) < dryHour(9, 19, REGIMES.BLUE),
    `half past twelve against half past two, measured ${clock(dryHour(9, 19, REGIMES.NORSEQUALLER))}`);

  // The head has to be worth calling a head, or the wind layer and the plume are painting a
  // bearing with no authority behind it. This is the number `windAssist`'s opacity is scaled by.
  /** How much faster the head runs than the back at one hour: the ratio the wind-on-the-ground
   *  layer's opacity is scaled from, and the reason the picture is worth asking for. */
  const headToBack = (regime, hour) => {
    const w = weatherAt(hour, regime, 7);
    const { align } = buildTable(w.fmc, w);
    return Math.max(...align) / Math.min(...align);
  };
  check('a blue afternoon has a head worth drawing, and an inversion does not',
    headToBack(REGIMES.BLUE, 14.5) > 5 && headToBack(REGIMES.INVERSION, 14.5) < 2,
    `head ${headToBack(REGIMES.BLUE, 14.5).toFixed(1)} times the back at half past two on a blue `
    + `day, ${headToBack(REGIMES.INVERSION, 14.5).toFixed(1)} times on an inversion`);

  /**
   * The trap this file exists to keep shut. The air path is cached, and the cache used to be
   * keyed on the seed alone -- so a second regime with the same seed was handed the first
   * regime's plume, silently, forever. Two regimes, one seed, and a comparison of where the air
   * says it went.
   */
  const blueAir = airTravel(13, 14, REGIMES.BLUE, 9);
  const norseAir = airTravel(13, 14, REGIMES.NORSEQUALLER, 9);
  const againBlue = airTravel(13, 14, REGIMES.BLUE, 9);
  check('the air remembers which regime it belongs to, not only which seed',
    Math.hypot(blueAir.x - norseAir.x, blueAir.y - norseAir.y) > 100
    && Math.abs(blueAir.x - againBlue.x) < 1e-9,
    `one hour of air: ${Math.round(Math.hypot(blueAir.x, blueAir.y))} m on a blue day against `
    + `${Math.round(Math.hypot(norseAir.x, norseAir.y))} m on a norsequaller, same seed`);

  check('a regime nobody authored is refused rather than defaulted', (() => {
    try { weatherAt(12, 'hurricane', 7); return false; } catch { return true; }
  })(), 'weatherAt with a made-up regime throws instead of picking one');
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
// `exitCode`, not `process.exit()`: the hard exit was measured parking node 24.21.0 after the
// verdict had printed, and it truncated piped stdout. See knowledge/nix-bash.md.
process.exitCode = failures === 0 ? 0 : 1;
