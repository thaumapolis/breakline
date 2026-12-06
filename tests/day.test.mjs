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
import { Day, LABOUR_START, SEASON_DAYS, standingSentence } from '../src/day.js';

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
console.log('a season: the valley keeps what the day spent');
{
  // The shipped valley and the shipped day, played to 19:00 with nobody touching it, because
  // the claim is about the morning after. Stepping a real day rather than writing
  // `lost = true` by hand is the point: the loss reaches the country through one write in
  // `#loseHouse`, and a fixture that poked the flag would pass with that write missing.
  const world = makeWorld(20261205, 220, 150);
  const first = new Day(world, { seed: 7 });
  const fire = new Fire(world, { seed: 13 });
  while (first.outcome === null) {
    first.step(60, fire);
    fire.step(60, first.table);
  }
  const burntToday = first.outcome.hectares;
  const gone = first.houses.filter((h) => h.lost).map((h) => h.name);
  check('an unattended day takes buildings, and not all of them',
    first.outcome.saved >= 1 && gone.length === first.outcome.of - first.outcome.saved,
    `${standingSentence(first.outcome.saved, first.outcome.of)}, ${burntToday.toFixed(0)} ha burnt`);
  check('the loss is written into the country, not just into the day',
    world.homesteads.filter((h) => h.lost).map((h) => h.name).join('|') === gone.join('|'),
    `day says ${gone.join(', ') || 'nothing'}; the valley says ${world.homesteads.filter((h) => h.lost).map((h) => h.name).join(', ') || 'nothing'}`);
  check('the season total on the first day is the day\'s own tally',
    first.burntOutHa().toFixed(0) === burntToday.toFixed(0),
    `season ${first.burntOutHa().toFixed(1)} ha against the fire's ${burntToday.toFixed(1)} ha -- bare rock carries no stock either, so a season that counts it reports the whole map`);

  const second = new Day(world, { seed: 8, number: 2 });
  check('the next morning is the same country',
    second.houses.filter((h) => h.lost).map((h) => h.name).join('|') === gone.join('|')
      && second.standing() === first.outcome.saved,
    `day 2 starts with ${second.standing()} standing and ${gone.length} down`);
  check('but today\'s forecast starts again every morning',
    second.houses.every((h) => h.threat === false && h.flameMetres === null),
    'no building inherits a threat that belongs to yesterday\'s wind');
  check('and the morning says what the valley remembers, in the numbers the model has',
    second.memoryLine().includes(`Day 2 of the season`)
      && second.memoryLine().includes(`${first.burntOutHa().toFixed(0)} ha`)
      && gone.every((name) => second.memoryLine().includes(name)),
    second.memoryLine());
  // The two ways a season ends, and the name the button has to carry.
  check('a season has days, and the label only changes when they run out',
    first.nextLabel() === 'Next day' && first.seasonOver() === false
      && new Day(world, { seed: 7, number: SEASON_DAYS }).nextLabel() === 'New season',
    `day 1 says "${first.nextLabel()}", day ${SEASON_DAYS} says "New season"`);
  for (const h of world.homesteads) h.lost = true;
  const cleared = new Day(world, { seed: 7, number: 2 });
  check('a valley with nothing left to defend ends the season early',
    cleared.standing() === 0 && cleared.seasonOver() && cleared.nextLabel() === 'New season',
    `${cleared.nextLabel()} on day 2 of ${SEASON_DAYS}, because every building is down`);
  check('and the season card says why rather than counting what is left',
    cleared.seasonSentence().includes('Nothing in the valley is left to defend')
      && !/of 3 buildings/.test(cleared.seasonSentence()),
    cleared.seasonSentence());

  // The other half of the promise: "New season" has to give the country back, ground as well
  // as buildings, or the season is a one-way door with a friendly name.
  world.reset();
  const third = new Day(world, { seed: 7 });
  check('a new season leaves no ground that has burnt',
    third.burntOutHa() === 0 && world.load.every((l, i) => (l > 0) === (world.fuel[i] !== FUEL.BARREN)),
    `${third.burntOutHa().toFixed(1)} ha burnt on the morning of the new season`);
  check('and no building is still down',
    third.standing() === 3 && world.homesteads.every((h) => !h.lost),
    `${third.standing()} standing`);
}

console.log('');
console.log('lightning on ground with nothing to catch goes out, and says so');
{
  // A burnt-out country is the reward for a good day, and the only honest thing a strike can
  // do there is fail. `pickStrike` refuses dead ground and falls back to an arbitrary cell
  // when there is none left, which is the branch that has to be able to say "it went out" --
  // otherwise the page reports a day that starts with a fire the model refused to light.
  const world = makeWorld(20261205, 60, 40);
  world.load.fill(0);
  const day = new Day(world, { seed: 7 });
  const fire = new Fire(world, { seed: 13 });
  while (day.hour < 11) {
    day.step(60, fire);
    fire.step(60, day.table);
  }
  const said = day.notes.map((n) => n.text).join(' ');
  check('nothing lights, and the day says why',
    fire.tally().alight === 0 && /went out, with nothing on the ground to catch it/.test(said),
    said.slice(0, 110));
}

console.log('');
console.log('a fire left alight comes into the morning with the player');
{
  // The seam the season opens: the day can be abandoned at any hour, and pressing on must not
  // be a way to put a fire out. A band of the middle of the country is lit and the day is
  // stepped to dusk the way `frame()` steps it, which leaves a front running at 19:00.
  const world = makeWorld(20261205, 60, 40);
  const fire = new Fire(world, { seed: 13 });
  // No lightning: the front under test is the one lit here, and it is lit so late in the day
  // that dusk finds it flaming rather than already spent.
  const day = new Day(world, { seed: 7, strike: { at: 99, cell: null } });
  while (day.hour < 18) {
    day.step(60, fire);
    fire.step(60, day.table);
  }
  // Well away from all three buildings and from the map's west edge, so that an hour of it is
  // a fire on the country rather than a fire on the farm: the season has to still be running at
  // dusk for this branch of the card to be the one a player reads.
  for (let y = 6; y < 19; y += 1) fire.ignite(y * world.cols + 45, day.table);
  while (day.hour < day.endHour) {
    day.step(60, fire);
    fire.step(60, day.table);
  }
  const atDusk = fire.tally();
  const dusk = day.duskLine(fire);
  check('the day ends with a front still running',
    atDusk.alight > 0 && day.outcome !== null,
    `${atDusk.alight} cells alight at ${clock(day.endHour)}, and the clock has stopped`);
  check('the dusk card says the fire will be burning at 09:00, and names the button',
    /will be burning at 09:00/.test(dusk) && dusk.includes(day.nextLabel()), dusk);

  const yesterdayHa = atDusk.hectares;
  const morning = new Day(world, { seed: 8, number: 2, inherited: atDusk.alight });
  fire.newDay(14);
  const woke = fire.tally();
  check('the front survives the night, and the night itself burns nothing',
    woke.alight === atDusk.alight && woke.alight > 0,
    `${atDusk.alight} alight at dusk, ${woke.alight} at 09:00 -- the clock stops at 19:00, so the same cells are alight and no more`);
  check('and the head keeps the rate it was measured at, so a carried morning does not claim a still fire',
    woke.flame > 0.5 && morning.advisory(fire).lines.join(' ').match(/running at (\d+) m\/min/)[1] !== '0',
    morning.advisory(fire).lines[1]);
  check('but the hectares start again, so the card cannot quote yesterday\'s burn',
    yesterdayHa > 0 && woke.hectares === 0,
    `${yesterdayHa.toFixed(1)} ha had gone by the time the fire was carried over; the new day's tally reads ${woke.hectares}`);
  check('and the morning card says the fire is not today\'s',
    morning.advisory(fire).lines.join(' ').includes(`You woke to ${atDusk.alight} cells already alight`),
    morning.advisory(fire).lines.join(' ').slice(0, 130));
  const afterLightning = new Day(world, { seed: 8, number: 2, inherited: woke.alight });
  while (afterLightning.hour < 11.5) {
    afterLightning.step(60, fire);
    fire.step(60, afterLightning.table);
  }
  check('once today\'s lightning has come, the card stops calling the whole fire yesterday\'s',
    !/You woke to/.test(afterLightning.advisory(fire).lines.join(' ')),
    afterLightning.advisory(fire).lines.join(' ').slice(0, 130));
  fire.extinguish();
  check('a new season puts the country back and the fire out with it',
    fire.tally().alight === 0, `${fire.tally().alight} cells alight after extinguish()`);
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures === 0 ? 0 : 1);
