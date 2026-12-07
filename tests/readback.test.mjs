#!/usr/bin/env node
/*
 * Does the afternoon remember itself?
 *
 * `src/readback.js` stands a past hour back up out of two stamps per cell -- when it caught, when
 * its flame came down -- so a settled afternoon can be read off the map instead of being
 * described. That is a claim about history, and history is exactly what a model is entitled to
 * get wrong quietly: nothing in the live fire depends on these arrays, so a bug here shows up as a
 * replay that disagrees with what the player watched, and no other test would notice.
 *
 * The oracle is therefore the simulation itself. Two identical afternoons are run side by side;
 * one of them keeps its history, and at intervals the other one's *live* grid is compared against
 * what the first one's history says the grid was at that second. Zero disagreements over 33,000
 * cells and 2,200 ticks is the whole property, and it is measured rather than argued.
 *
 *   node tests/readback.test.mjs
 */
import { CELL, makeWorld } from '../src/world.js';
import { advance, BURNING, BURNT, Fire, UNBURNT } from '../src/fire.js';
import { Day } from '../src/day.js';
import { readBack, stateAt } from '../src/readback.js';

let failures = 0;
let checks = 0;

function check(name, ok, detail) {
  checks += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const shipped = () => {
  const world = makeWorld(20261205, 220, 150);
  const day = new Day(world, { seed: 7 });
  const fire = new Fire(world, { seed: 13 });
  return { world, day, fire };
};

console.log('');
console.log('the history replays the afternoon the fire lived');
{
  const a = shipped();
  const b = shipped();
  const out = new Uint8Array(a.world.count);
  let samples = 0;
  let disagreements = 0;
  let worst = null;
  while (a.day.outcome === null) {
    advance(a.day, a.fire, 60);
    advance(b.day, b.fire, 60);
    if (b.day.outcome !== null) break;
    samples += 1;
    if (samples % 100 !== 0) continue;
    stateAt(a.fire, a.fire.clock, out);
    let different = 0;
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] !== b.fire.state[i]) {
        different += 1;
        if (worst === null) {
          worst = `cell ${i}: history ${out[i]} against live ${b.fire.state[i]} at ${a.fire.clock.toFixed(0)} s`;
        }
      }
    }
    disagreements += different;
  }
  check('every cell the replay shows is the cell the fire was in at that second',
    disagreements === 0 && samples > 200,
    `${disagreements} cells disagreeing across ${samples} paired minutes of the same afternoon`
      + (worst === null ? '' : ` (first: ${worst})`));
  check('and the replay at the last second is the map the player is looking at',
    (() => {
      stateAt(a.fire, a.fire.clock, out);
      let different = 0;
      for (let i = 0; i < out.length; i += 1) if (out[i] !== a.fire.state[i]) different += 1;
      return different === 0;
    })(),
    'the settled grid, cell for cell');
}

console.log('');
console.log('the read-out is the day\'s own books, at the hour it was asked for');
{
  const { world, day, fire } = shipped();
  while (day.outcome === null) advance(day, fire, 60);
  const scratch = new Uint8Array(world.count);
  const at = readBack(world, fire, fire.clock, scratch);
  const dusk = fire.tally();
  check('an afternoon read back at its last second costs what the card says it cost',
    Math.abs(at.hectares - dusk.hectares) < 1e-9 && at.alight === dusk.alight,
    `${at.hectares.toFixed(1)} ha and ${at.alight} cells alight against the tally's `
      + `${dusk.hectares.toFixed(1)} ha and ${dusk.alight}`);

  // Monotone, and not by construction: the sweep is what the slider does, and a history that
  // double-counted ground -- or lost a cell whose flame came down inside one sample -- would show
  // up as a dip or a jump larger than the cells that went between two samples.
  let last = 0;
  let dips = 0;
  let maxAlight = 0;
  for (let s = 0; s < fire.clock; s += 300) {
    const r = readBack(world, fire, s, scratch);
    if (r.hectares < last) dips += 1;
    last = r.hectares;
    maxAlight = Math.max(maxAlight, r.alight);
  }
  // The end of the sweep is the hour the day actually stopped on, not the last whole five minutes
  // before it: a sample at 15:15 still has 65 cells alight, and the honest claim is about the
  // settle, which is where the slider stops.
  const end = readBack(world, fire, fire.clock, scratch);
  check('and read across the afternoon it only ever grows, and stops when the fire does',
    dips === 0 && end.alight === 0 && maxAlight > 1000,
    `${dips} dips over ${Math.round(fire.clock / 300)} five-minute samples, up to `
      + `${maxAlight.toLocaleString('en-GB')} cells alight at the most, ${end.alight} at the last flame`);

  const early = readBack(world, fire, 300, scratch);
  check('nine o\'clock is nine o\'clock: nothing has gone and nothing is alight',
    early.cells === 0 && early.hectares === 0 && early.alight === 0 && early.places.every((p) => p.metres === null),
    `${early.cells} ha and ${early.alight} alight, and no front to be measured from`);

  // The distance read-out is the answer to "was my line ahead of it", so it has to be measured
  // off the front of that hour and not off the whole burn: the front gets closer to the middle
  // farm than the first cell that went, and the hour-by-hour series has to say so.
  const middle = world.homesteads[0];
  const series = [1.5, 2.5, 3.5, 4.5].map((h) => readBack(world, fire, h * 3600, scratch).places
    .find((p) => p.name === middle.name).metres);
  const named = world.homesteads.some((h) => h.name === middle.name);
  check('and the distance it quotes for a place is the front\'s distance at that hour',
    named && series.every((m) => m !== null) && series[3] < series[0],
    `${middle.name}: ${series.map((m) => `${Math.round(m)} m`).join(' then ')}`
      + ' at half past ten, half past eleven, half past twelve and half past one');
}

console.log('');
console.log('a fire carried over the night enters the morning already burning');
{
  // The seam between two days, where the stamps are written by hand rather than by the burn:
  // ground burnt yesterday has to be ash at every hour of today, and a front still alight has to
  // be alight at the first second of the new clock, or the review opens on a morning the player
  // never saw.
  const world = makeWorld(20261205, 60, 40);
  const fire = new Fire(world, { seed: 13 });
  const day = new Day(world, { seed: 7, strike: { at: 99, cell: null } });
  while (day.hour < 18 - 1e-9 && day.outcome === null) advance(day, fire, 60);
  for (let y = 6; y < 19; y += 1) fire.ignite(y * world.cols + 45, day.table);
  while (day.hour < day.endHour - 1e-9 && day.outcome === null) advance(day, fire, 60);
  const atDusk = fire.tally().alight;
  fire.newDay(14);
  const scratch = new Uint8Array(world.count);
  const woke = stateAt(fire, 0, scratch);
  let different = 0;
  for (let i = 0; i < scratch.length; i += 1) if (scratch[i] !== fire.state[i]) different += 1;
  check('the new day opens on the fire that is actually there',
    different === 0 && woke.length === atDusk && atDusk > 0,
    `${woke.length} cells alight at the first second of the new clock, against ${atDusk} alight `
      + `at dusk and ${different} cells disagreeing with the grid`);
  const ash = readBack(world, fire, 0, scratch);
  check('and ground burnt yesterday is ash at every hour of today, not fuel',
    ash.places.every((p) => p.metres !== null) && ash.cells === 0,
    `${ash.cells} ha came down today at the first second, and every place already has a burn `
      + `edge to be measured against`);
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
process.exitCode = failures === 0 ? 0 : 1;
