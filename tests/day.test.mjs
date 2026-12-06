#!/usr/bin/env node
/*
 * Does the day keep its books?
 *
 * The crew is the only thing in this game that says "not yet", and it is one float with no
 * type around it. The page prints it on a pill and divides it by its starting value to set
 * the width of a bar, so a single NaN does not merely read wrong: `width: NaN%` is dropped
 * by CSS, so the bar freezes where it was while the number next to it says NaN until the
 * day ends. Observed from a script that computed a cell index off the wrong handle --
 * `world.cols` read off the app object, which does not have one -- and the day charged the
 * crew 15 m for ground that was never opened, then printed `crew NaN m of line left`.
 *
 * The hole is the shape of the guard, not the arithmetic: the rule that stops overspend is
 * `cost > this.labour`, and every comparison with NaN is false, so a cost that did not look
 * up fails open and is subtracted anyway. Cutting is the only action that spends the crew,
 * so this measures it against the indexes a caller can actually hand it.
 *
 *   node tests/day.test.mjs
 */
import { CELL, FUEL, makeWorld } from '../src/world.js';
import { clock, dayMoisture } from '../src/weather.js';
import { Fire, moistureFactor } from '../src/fire.js';
import { Day, LABOUR_START } from '../src/day.js';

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

function freshDay() {
  const world = makeWorld(11, 60, 40);
  return { world, day: new Day(world, { seed: 4, strike: { at: 10.3, cell: null } }) };
}

console.log('the crew is charged only for ground that was opened');
{
  const { world, day } = freshDay();
  const cell = world.fuel.indexOf(FUEL.FOREST);
  const before = day.labour;
  const metres = day.cutAt(cell, null);
  check('the most expensive fuel still costs less than a day of crew',
    before === LABOUR_START && metres === CELL && day.labour < before && before - day.labour < 4 * CELL,
    `${CELL} m of forest cost ${before - day.labour} m of crew`);
  check('and the ground is really open',
    world.fuel[cell] === FUEL.BARREN && world.cut[cell] === 1,
    `fuel ${world.fuel[cell]}, cut ${world.cut[cell]}`);
}

console.log('');
console.log('an index that is not a cell is refused, not charged');
{
  const bogus = [NaN, undefined, -1, 1.5, Infinity, 'north', {}, null];
  for (const index of bogus) {
    const { world, day } = freshDay();
    const cutsBefore = world.cut.reduce((n, v) => n + v, 0);
    const metres = day.cutAt(index, null);
    const cutsAfter = world.cut.reduce((n, v) => n + v, 0);
    check(`${String(index)} costs nothing and opens nothing`,
      metres === 0 && day.labour === LABOUR_START && cutsAfter === cutsBefore,
      `charged ${metres} m, crew ${day.labour}`);
  }
  // The two quantities the page reads, rather than the float itself: a pill can print a
  // rounded number while the bar it sits beside has silently stopped moving.
  const { day } = freshDay();
  for (const index of bogus) day.cutAt(index, null);
  check('the crew stays a number the page can print', Number.isFinite(day.labour), `crew ${day.labour}`);
  check('and the bar it drives stays a fraction',
    Number.isFinite(day.labour / LABOUR_START), `bar ${(100 * (day.labour / LABOUR_START)).toFixed(0)}%`);
}

console.log('');
console.log('a crew too small for the ground is still refused');
{
  const { world, day } = freshDay();
  day.labour = 5;
  const cell = world.fuel.indexOf(FUEL.FOREST);
  const metres = day.cutAt(cell, null);
  check('no line is opened on credit',
    metres === 0 && day.labour === 5 && world.cut[cell] === 0,
    `charged ${metres} m, crew ${day.labour}`);
}

console.log('');
console.log('the clock on the map cannot print a minute that does not exist');
{
  // `hour` accumulates one dt at a time, so it lands just under an integer as often as on
  // it. Rounding the minutes apart from the hour turned 17.9999 into "17:60", which is what
  // the pill in the corner of the map shows and what every sentence that quotes a time
  // quotes. Observed while sweeping how many slices a nine-hour day is taken in.
  check('a fraction under the hour rolls over', clock(17.99999) === '18:00', `got ${clock(17.99999)}`);
  check('five-ninety-seven seconds past five is five past six',
    clock(17 + 59.7 / 60) === '18:00', `got ${clock(17 + 59.7 / 60)}`);
  check('a whole hour is a whole hour', clock(9) === '09:00', `got ${clock(9)}`);
  check('and a half hour is a half hour', clock(14.5833) === '14:35', `got ${clock(14.5833)}`);
  const stray = [];
  for (let i = 0; i <= 36000; i += 1) {
    const text = clock(9 + i / 3600);
    const minutes = Number(text.slice(3));
    if (!(minutes >= 0 && minutes < 60)) stray.push(`${text} at ${i}`);
  }
  check('a second at a time for ten hours never leaves the hour', stray.length === 0, stray.slice(0, 3).join(' '));
}

console.log('');
console.log('the day says when the morning stops holding the fire back');
{
  // The weather file has always known the shape of the day -- "you get an hour of slow fire
  // in which to cut the lines that the afternoon will test", in `weather.js` -- and nothing
  // on the page ever said it, so a player spent the only hours when cutting is cheap without
  // knowing they were cheap. These pin the sentence to the law rather than to a phrase: the
  // hour is wherever `moistureFactor` first stops being less than one, and the sentence is
  // said only while that factor is still holding the fire.
  const world = makeWorld(11, 60, 40);
  const grass = world.fuel.indexOf(FUEL.GRASS);
  const at = (hour) => {
    const day = new Day(world, { seed: 4, strike: { at: 8, cell: grass } });
    const fire = new Fire(world, { seed: 3 });
    // Lit by hand: a `strike` with a cell already in it is a day that has already been
    // struck, and `step` only calls the lightning branch when it is still waiting.
    fire.ignite(grass, day.table);
    while (day.hour < hour - 1e-9) day.step(60, fire);
    return { day, fire };
  };

  const factor = (hour) => moistureFactor(dayMoisture(hour));
  const morning = at(9.4);
  const afternoon = at(15);
  const dryAt = morning.day.dryAt;
  const named = Number.isFinite(dryAt);
  // The curve reaches saturation asymptotically -- 0.985 half an hour before the hour, so a
  // "was clearly slower before" bound is the wrong shape. What has to hold is that the hour
  // the day names is the step where the law crosses over, found off `dayMoisture` here
  // rather than off the function being tested.
  check('the day names the hour the law stops being slowed by damp',
    named && factor(dryAt) >= 1 && factor(dryAt - 5 / 60) < 1,
    named ? `${dryAt.toFixed(2)}: factor ${factor(dryAt).toFixed(4)} there against ${factor(dryAt - 5 / 60).toFixed(4)} a step before`
      : `the day carries no dry hour (${typeof dryAt})`);
  check('which on the shipped curve is about two in the afternoon',
    named && dryAt > 13.5 && dryAt < 14.5, named ? dryAt.toFixed(2) : 'none');
  const wet = morning.day.advisory(morning.fire).lines.join(' ');
  const dry = afternoon.day.advisory(afternoon.fire).lines.join(' ');
  check('while the damp holds, the sentence says by how much',
    /faster/.test(wet) && /damp/i.test(wet), wet);
  check('and it is not said once the law has stopped caring',
    !/faster/.test(dry), dry);
  // Before the strike there is no fire to describe, which is exactly when the crew is
  // cheapest, so the calm card carries the same measured fact rather than leaving the hour
  // unexplained -- and it stops carrying it once the damp has gone, because by four o'clock
  // a fresh fire would not be held back at all.
  const calm = (hour) => {
    const day = new Day(world, { seed: 4, strike: { at: 99, cell: null } });
    const fire = new Fire(world, { seed: 3 });
    while (day.hour < hour - 1e-9) day.step(60, fire);
    return { day, fire };
  };
  const calmMorning = calm(9.5).day.advisory(calm(9.5).fire).lines.join(' ');
  const calmEvening = calm(16.5).day.advisory(calm(16.5).fire).lines.join(' ');
  check('the calm morning says what the damp is worth',
    /per cent of its afternoon speed/.test(calmMorning), calmMorning);
  check('and a dry calm afternoon does not claim it',
    !/afternoon speed/.test(calmEvening), calmEvening);

  // The first sentence is also where an arithmetic hole prints: at the moment of ignition
  // the head has a flame but no measured rate, and the distance divided by that rate is
  // Infinity -- which this fixture reproduced on its first run, as "about Infinity hours
  // away at this rate". A day is stepped by the page at every hour, so the sentences are
  // swept for a number that does not exist rather than trusted at one hour.
  const absurd = [];
  for (let hour = 9.05; hour < 19; hour += 0.05) {
    const { day, fire } = at(hour);
    for (const line of day.advisory(fire).lines) {
      if (/Infinity|NaN|undefined/.test(line)) absurd.push(`${hour.toFixed(2)}: ${line}`);
    }
  }
  check('no sentence the page can print contains a number that does not exist',
    absurd.length === 0, absurd.slice(0, 2).join(' | '));

  check('the fire is really slower in the morning than in the afternoon',
    moistureFactor(morning.day.weather.fmc) < 0.5 && moistureFactor(afternoon.day.weather.fmc) > 0.99,
    `morning ${moistureFactor(morning.day.weather.fmc).toFixed(2)} against afternoon ${moistureFactor(afternoon.day.weather.fmc).toFixed(2)}`);
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures === 0 ? 0 : 1);
