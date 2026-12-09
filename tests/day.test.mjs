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
import { clock, dayMoisture, REGIMES } from '../src/weather.js';
import { advance, BURNING, BURNT, Fire, isBlack, moistureFactor, SIM_TICK_SECONDS, UNBURNT } from '../src/fire.js';
import { CUT, Day, HAND_FLAME_MAX, LABOUR_START, MOP, MOP_COST_METRES, SEASON_DAYS, TONES, standingSentence } from '../src/day.js';

let failures = 0;
let checks = 0;

// Does the prose agree with the number it just printed? "1 cells are still alight" is what this
// site said for a fire with one cell burning out, and the same trap sits in the dusk line, the
// morning line and the hectare count, so it is checked rather than read.
function disagrees(text) {
  for (const [, number, noun] of text.matchAll(/(\d+) (cells?|hectares?)/g)) {
    // Singular only for exactly one; zero and everything above it take the plural.
    if ((number === '1') === noun.endsWith('s')) return `${number} ${noun}`;
  }
  return null;
}

function check(name, ok, detail) {
  checks += 1;
  if (ok) console.log(`  ok   ${name}${detail === undefined ? '' : ` -- ${detail}`}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` -- ${detail}`}`);
  }
}

/**
 * Run the clock to `hour`, and stop when the afternoon stops.
 *
 * A day ends on the model's own condition now, not only at 19:00: once the lightning has come
 * and nothing is left alight, `advance` refuses to move the clock (see `Day#settle`). A fixture
 * that loops `while (day.hour < 11)` against a door that has closed never reaches 11, and node
 * sits there until the suite ceiling kills it. Every loop here that plays out an afternoon means
 * "to this hour, or as far as the day gets", so they all come through here.
 */
/**
 * Do the card and the rail's short line agree about which case this hour is?
 *
 * Both come out of `advisory()` in the same call, and the short one is written beside the long
 * one rather than cut from it, so the failure mode is not a wrong number -- it is the two of them
 * describing different hours after somebody edits one arm and not the other. The test is
 * therefore prose about prose: whichever case the card took, the band has an answer of that kind.
 * It deliberately does not pin *which* arm the valley takes, because that is a model fact that has
 * already moved once this week: a day whose strike hour passes with nothing alight settles at
 * once, so the card's "cut a line by dragging" arm is all but unreachable in play.
 */
function sameCase(advice) {
  const card = advice.lines.join(' ');
  const band = advice.brief;
  if (/is over|Press Next day|will be burning at 09:00|another forecast/.test(card)) {
    return band === '' || /Next day|New season|Still alight/.test(band);
  }
  if (/Nothing is alight/.test(card)) return /Lightning|Drag to cut/.test(band);
  if (/burning out/.test(card)) return /mop/.test(band);
  return /\d+ m/.test(band) || /in the fire now|not gaining yet/.test(band);
}

function runTo(day, fire, hour) {
  while (day.hour < hour - 1e-9 && day.outcome === null) advance(day, fire, 60);
}

/** The first cell of this fuel that is well inside the map, so a test can reason about its
 *  neighbours without falling off the edge of the valley. */
function middleCell(world, fuel) {
  for (let y = 6; y < world.rows - 6; y += 1) {
    for (let x = 6; x < world.cols - 6; x += 1) {
      const i = y * world.cols + x;
      if (world.fuel[i] === fuel && world.load[i] > 0) return i;
    }
  }
  throw new Error(`no interior cell of fuel ${fuel} in this valley`);
}

/** A cell of this fuel the day has not reached, with ground beside it that the saw will take.
 *  Tests that light a cell themselves need both: once the day's strike has a fire going, a cell
 *  inside it is refused by `ignite` and its neighbour by `cutAt`, and the answer then says
 *  something about where the afternoon got to rather than about the thing under test. */
function freshCell(world, fire, fuel) {
  for (let y = 7; y < world.rows - 7; y += 1) {
    for (let x = 7; x < world.cols - 8; x += 1) {
      const i = y * world.cols + x;
      if (world.fuel[i] !== fuel || world.load[i] <= 0 || isBlack(world, i + 1)) continue;
      let clear = true;
      for (let dy = -1; dy <= 1 && clear; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (fire.state[(y + dy) * world.cols + x + dx] !== UNBURNT) { clear = false; break; }
        }
      }
      if (clear) return i;
    }
  }
  throw new Error(`no unburnt interior cell of fuel ${fuel} with an openable neighbour`);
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
  const { metres } = day.cutAt(cell, null);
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
    const { metres } = day.cutAt(index, null);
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
  const { metres } = day.cutAt(cell, null);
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

  const factor = (hour) => moistureFactor(dayMoisture(hour, REGIMES.BLUE));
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
  let bandLongest = 0;
  for (let hour = 9.05; hour < 19; hour += 0.05) {
    const { day, fire } = at(hour);
    const advice = day.advisory(fire);
    for (const line of advice.lines) {
      if (/Infinity|NaN|undefined/.test(line)) absurd.push(`${hour.toFixed(2)}: ${line}`);
      const off = disagrees(line);
      if (off !== null) absurd.push(`${hour.toFixed(2)}: "${off}" in ${line}`);
    }
    // The rail's short line comes off the same call, so it gets swept for the same nonsense. Its
    // length is measured rather than assumed and printed below, because the cost of a long one is
    // not typographic: 84 px of rail is what pushes `Cool the edge` off a short glass.
    if (/Infinity|NaN|undefined/.test(advice.brief)) absurd.push(`${hour.toFixed(2)}: ${advice.brief}`);
    if (advice.brief.length > bandLongest) bandLongest = advice.brief.length;
    if (!sameCase(advice)) absurd.push(`${hour.toFixed(2)}: band "${advice.brief}" against card ${advice.lines.join(' ').slice(0, 90)}`);
  }
  check('no sentence the page can print holds a number that does not exist, or one that does '
    + 'not agree with its noun',
    absurd.length === 0, absurd.slice(0, 2).join(' | '));
  check('and the short line the rail prints stays inside the room the rail has',
    bandLongest <= 90, `longest ${bandLongest} characters against the two lines the rail will give it`);

  check('the fire is really slower in the morning than in the afternoon',
    moistureFactor(morning.day.weather.fmc) < 0.5 && moistureFactor(afternoon.day.weather.fmc) > 0.99,
    `morning ${moistureFactor(morning.day.weather.fmc).toFixed(2)} against afternoon ${moistureFactor(afternoon.day.weather.fmc).toFixed(2)}`);
}

console.log('');
console.log('the band says the hour the card says');
{
  // A phone held sideways has no room for the card: 278 px of frame with its clock pills, 193 px
  // of card, 390 px of glass, so for the whole sideways game the sentence about the fire was off
  // the screen while the fire was on it. The day therefore says the hour twice, once at each
  // length, and the short one is written from the same numbers rather than cut out of the card
  // afterwards -- half a sentence prints half a claim. Every case it can be in, reached the way
  // the page reaches it, read against the card it is standing in for.
  const world = makeWorld(20261205, 220, 150);

  const before = new Day(world, { seed: 4, strike: { at: 10.3, cell: null } });
  runTo(before, new Fire(world, { seed: 3 }), 9.5);
  const waitLine = before.advisory(new Fire(world, { seed: 3 })).brief;
  // The two arms of that hour differ because a still day cannot burn: what is pinned is that the
  // band names the strike and its hour either way, and picks one of the two verbs the model owns.
  check('an hour before the strike, it names the lightning and the hour it is due',
    /Lightning/.test(waitLine) && waitLine.includes(clock(before.strike.at))
      && (/cut your lines before it/.test(waitLine) || /will not let it run/.test(waitLine)),
    waitLine);

  // A day whose strike hour passes with nothing alight is settled by the model on the spot, so by
  // noon this one has stopped and the band says where the next morning is. Measured here rather
  // than assumed, because the sentence worth pinning is that the band went with the card into that
  // case and not that the case was expected.
  const struck = new Day(world, { seed: 4, strike: { at: 9.2, cell: null } });
  const struckFire = new Fire(world, { seed: 3 });
  runTo(struck, struckFire, 12);
  const struckAdvice = struck.advisory(struckFire);
  check('and a day that settled after its strike sends both lengths to the next morning',
    struck.outcome !== null && /Next day/.test(struckAdvice.brief) && sameCase(struckAdvice),
    `outcome at ${clock(struck.hour)}: ${struckAdvice.brief}`);

  // A front carried into dusk is the other arm of the same stopped day, and the only one a player
  // actually reads at 19:00: the card says it will still be burning at nine, and the band has to
  // say the same thing rather than the width of a line nobody is going to cut tonight.
  // Its own world: `Fire` writes states onto the grid it was handed, and a valley shared with the
  // case below would arrive already burnt and report nothing alight.
  const nightWorld = makeWorld(20261205, 220, 150);
  const running2 = new Day(nightWorld, { seed: 7, strike: { at: 99, cell: null } });
  const nightFire = new Fire(nightWorld, { seed: 5 });
  runTo(running2, nightFire, 14);
  for (let y = 6; y < 19; y += 1) nightFire.ignite(y * nightWorld.cols + 45, running2.table);
  runTo(running2, nightFire, running2.endHour + 0.05);
  const night = running2.advisory(nightFire);
  check('a front still running at dusk sends the band to the same button the card names',
    running2.outcome !== null && night.brief.includes(running2.nextLabel()) && sameCase(night),
    `${clock(running2.hour)}: ${night.brief}`);

  const last = new Day(world, { seed: 4, number: SEASON_DAYS });
  check('and a closed season hands the edge back to the plate',
    last.seasonOver() && last.bandOver === '', `"${last.bandOver}" on day ${last.number}`);

  const running = new Day(world, { seed: 4, strike: { at: 99, cell: null } });
  const runningFire = new Fire(world, { seed: 3 });
  runTo(running, runningFire, 14);
  for (let y = 6; y < 19; y += 1) runningFire.ignite(y * world.cols + 45, running.table);
  runTo(running, runningFire, 14.25);
  const hot = running.advisory(runningFire);
  const width = hot.lines.join(' ').match(/has to be (\d+) m wide/);
  check('a running front gets its width, and the width is the one the card printed',
    width !== null && (hot.brief.includes(`${width[1]} m`)
      || /in the fire now|not gaining yet/.test(hot.brief)),
    `card says ${width === null ? hot.lines[1] : `${width[1]} m wide`} -- band says ${hot.brief}`);

  const damp = makeWorld(11, 60, 40);
  const cooling = new Day(damp, { seed: 4, strike: { at: 99, cell: null } });
  const coolingFire = new Fire(damp, { seed: 3 });
  runTo(cooling, coolingFire, 9.2);
  coolingFire.ignite(damp.fuel.indexOf(FUEL.GRASS), cooling.table);
  coolingFire.step(60, cooling.table);
  coolingFire.step(60, cooling.table);
  const cool = cooling.advisory(coolingFire);
  check('and ground alight with no flame standing is told as ground you can walk up to',
    cool.lines.join(' ').includes('burning out') && /mop/.test(cool.brief)
      && cool.brief.includes(`${coolingFire.tally().alight}`), cool.brief);

  check('no band sentence disagrees with its own noun',
    [waitLine, struckAdvice.brief, night.brief, hot.brief, cool.brief]
      .every((line) => disagrees(line) === null),
    `${hot.brief} | ${cool.brief}`);
}

console.log('');
console.log('the afternoon stops when the last flame is down');
{
  // Measured on the shipped valley with nobody touching it: 84 cells alight at 12:30, 4,041 at
  // 14:00, and none at all by 15:30, with 283 ha gone. The clock used to run on to 19:00 over
  // country nothing could burn, and because `outcome` was only set at 19:00 the card under it
  // spent those four hours telling the player to cut a line. A day now ends when the model runs
  // out of day: the lightning has found the ridge and nothing is alight.
  const world = makeWorld(20261205, 220, 150);
  const day = new Day(world, { seed: 7 });
  const fire = new Fire(world, { seed: 13 });
  runTo(day, fire, day.endHour);
  const atSettle = { hour: day.hour, ha: fire.tally().hectares, ...day.outcome };
  check('an unattended day comes to an end hours before dusk',
    day.settled !== null && day.settled > 13.5 && day.settled < day.endHour - 1,
    `the last flame is down at ${clock(day.settled)} on a day that runs to ${clock(day.endHour)}`);
  check('and the day says so at the hour it happened',
    day.notes.some((n) => /last flame is down/.test(n.text) && n.hour === day.settled),
    day.notes.filter((n) => /last flame/.test(n.text)).map((n) => `${clock(n.hour)} ${n.text}`).join(' / ') || 'nothing said');
  check('the card under the clock reads the settle, not the dusk',
    /The fire was done at/.test(day.duskLine(fire))
      && day.duskLine(fire).includes(clock(day.settled))
      && day.duskLine(fire).includes(day.nextLabel()),
    day.duskLine(fire));

  // The four hours after the last flame have to be worth exactly nothing, or stopping early is
  // a cheat that hides an afternoon. Stepping past the settle by hand -- `day.step` and
  // `fire.step`, the doors `advance` closes for a stopped day -- is the only way to ask the
  // question inside the same model rather than arguing about it.
  while (day.hour < day.endHour - 1e-9) {
    day.step(60, fire);
    fire.step(60, day.table);
  }
  check('and the hours it saves would have cost nothing',
    fire.tally().hectares === atSettle.ha && day.houses.filter((h) => !h.lost).length === atSettle.saved,
    `${atSettle.ha.toFixed(1)} ha and ${atSettle.saved} of ${atSettle.of} standing at ${clock(atSettle.hour)};`
      + ` walked to dusk it is ${fire.tally().hectares.toFixed(1)} ha and ${day.houses.filter((h) => !h.lost).length} standing`);
  // One door for every caller: the page's `step` and the frame loop both ask `advance`, so a
  // stopped day must not move for a check that keeps pressing it either.
  const frozen = day.hour;
  const notes = day.noteSeq;
  advance(day, fire, 3600);
  check('a stopped day answers every caller with the same hour',
    day.hour === frozen && day.noteSeq === notes && day.settled === atSettle.hour,
    `still ${clock(frozen)} with the settle held at ${clock(day.settled)} after a further hour was asked`
      + ` for, ${day.noteSeq - notes} new sentences said`);

  // The two ways a day ends must stay distinguishable, because the difference between them is
  // the score. A front still running at dusk settles at dusk and says so.
  const lit = new Day(makeWorld(20261205, 60, 40), { seed: 7, strike: { at: 99, cell: null } });
  const litFire = new Fire(lit.world, { seed: 13 });
  check('and nothing settles before the lightning has even come',
    lit.outcome === null && lit.settled === null,
    `at ${clock(lit.hour)}: outcome ${lit.outcome === null ? 'unset' : 'set'}`);
  runTo(lit, litFire, 18);
  for (let y = 6; y < 19; y += 1) litFire.ignite(y * lit.world.cols + 45, lit.table);
  runTo(lit, litFire, lit.endHour);
  check('a day that is still burning at dusk ends at dusk, and says it is still burning',
    Math.abs(lit.settled - lit.endHour) < 1e-6 && /Still alight on/.test(lit.duskLine(litFire)),
    `settled at ${clock(lit.settled)} against a dusk of ${clock(lit.endHour)}, ${litFire.tally().alight}`
      + ` cells alight: ${lit.duskLine(litFire)}`);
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
   advance(first, fire, 60);
  }
  const burntToday = first.outcome.hectares;
  const gone = first.houses.filter((h) => h.lost).map((h) => h.name);
  check('an unattended day takes buildings, and not all of them',
    first.outcome.saved >= 1 && gone.length === first.outcome.of - first.outcome.saved,
    `${standingSentence(first.outcome.saved, first.outcome.of)}, ${burntToday.toFixed(0)} ha burnt`);
  // What the afternoon throws ahead of it, counted rather than described. README and the
  // explainer both quote this, and the sentence they quote is a claim about how often the
  // fire arrives twice: rare on this valley, not absent. The bounds say "a few"; a day that
  // lifted nothing, or threw a hundred brands, is a day the page should stop describing.
  check('and the brands the shipped day lifts are the few the page says it lifts',
    fire.spots > 0 && fire.spots <= 8 && fire.holds > 0 && fire.holds <= fire.spots,
    `${fire.spots} brands lifted in the day, ${fire.holds} of them caught, on `
      + `${fire.caught.reduce((a, v) => a + v, 0)} pieces of ground`);
  // The hour each place came down is what lets the afternoon be read back with the buildings in
  // their right places, so it has to be the hour the day actually took them -- not dusk, and not
  // null for a place that stood. Read off a day that was stepped, not poked.
  check('a place keeps the hour it came down, and a standing place keeps nothing',
    first.houses.every((h) => (h.lost
      ? Number.isFinite(h.lostHour) && h.lostHour >= first.strike.at && h.lostHour <= first.settled
      : h.lostHour === null)),
    first.houses.map((h) => `${h.name} ${h.lost ? clock(h.lostHour) : 'stood'}`).join(', '));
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
  runTo(day, fire, 11);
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
  runTo(day, fire, 18);
  // Well away from all three buildings and from the map's west edge, so that an hour of it is
  // a fire on the country rather than a fire on the farm: the season has to still be running at
  // dusk for this branch of the card to be the one a player reads.
  for (let y = 6; y < 19; y += 1) fire.ignite(y * world.cols + 45, day.table);
  runTo(day, fire, day.endHour);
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
  runTo(afterLightning, fire, 11.5);
  check('once today\'s lightning has come, the card stops calling the whole fire yesterday\'s',
    !/You woke to/.test(afterLightning.advisory(fire).lines.join(' ')),
    afterLightning.advisory(fire).lines.join(' ').slice(0, 130));
  fire.extinguish();
  check('a new season puts the country back and the fire out with it',
    fire.tally().alight === 0, `${fire.tally().alight} cells alight after extinguish()`);
}

console.log('');
console.log('the saw works on ground that is not burning');
{
  const { world, day } = freshDay();
  const fire = new Fire(world, { seed: 5 });
  const grass = middleCell(world, FUEL.GRASS);
  const rock = world.fuel.indexOf(FUEL.BARREN);

  const opened = day.cutAt(grass, fire);
  check('standing fuel opens, and is charged',
    opened.reason === CUT.OPENED && opened.metres === CELL && world.cut[grass] === 1,
    `${opened.reason}, ${opened.metres} m`);
  const twice = day.cutAt(grass, fire);
  // A felled cell *is* bare ground, so there is no separate state for "you cut this one": the
  // reason says barren and the crew does not move.
  check('the same cell is not sold twice',
    twice.reason === CUT.BARREN && twice.metres === 0 && day.labour === LABOUR_START - CELL,
    `${twice.reason}, crew ${day.labour}`);
  check('rock is refused by name, not by price',
    day.cutAt(rock, fire).reason === CUT.BARREN, day.cutAt(rock, fire).reason);

  // The case the rule exists for. The saw refuses ground the fire is in whatever its flame --
  // there is no version of felling a burning cell -- and the cell is left alight, which is the
  // half that matters: before this rule a drag through a young fire is how a day got won.
  fire.ignite(grass + 1, day.table);
  const refused = day.cutAt(grass + 1, fire);
  check('a cell the fire is in cannot be felled, and stays alight when the saw is refused',
    refused.reason === CUT.ON_FIRE && refused.metres === 0
      && fire.state[grass + 1] === BURNING && world.cut[grass + 1] === 0,
    `a ${fire.flame[grass + 1].toFixed(1)} m flame, refused as ${refused.reason}, crew ${day.labour}`);
  check('and the refusal is said, once for the gesture rather than once per cell',
    day.reportCut(new Map([[CUT.ON_FIRE, 3], [CUT.BARREN, 40]]))
      && /3 cells were alight, and a crew does not fell into a fire/.test(day.notes[0].text)
      && !/40/.test(day.notes[0].text),
    day.notes[0].text);
  check('but ground that opened or was already bare says nothing at all',
    !day.reportCut(new Map([[CUT.OPENED, 4], [CUT.BARREN, 9]])),
    'a drag across rock and yesterday\'s line is silence');
}

console.log('');
console.log('the mop cools an edge, and refuses four other things by name');
{
  const { world, day } = freshDay();
  const fire = new Fire(world, { seed: 5 });
  const cell = middleCell(world, FUEL.GRASS);

  check('nothing alight is refused rather than charged',
    day.mopAt(cell, fire).reason === MOP.NOT_ALIGHT && day.labour === LABOUR_START,
    day.mopAt(cell, fire).reason);
  for (const index of [NaN, undefined, -1, 1.5, Infinity, 'north', {}, null]) {
    const r = day.mopAt(index, fire);
    check(`mop refuses ${String(index)} with nothing spent`,
      r.reason === MOP.NOT_ALIGHT && r.metres === 0 && day.labour === LABOUR_START, r.reason);
  }

  // What a hand crew can stand beside, in the first hour of a damp day: this site lights with a
  // quarter of the flame the same fuel stands by two o'clock. The limit is not what keeps the
  // crew off the morning; the clock is what opens it.
  fire.ignite(cell, day.table);
  const litAtNine = fire.flame[cell];
  check('a cell lit in the morning damp is already cool enough to work',
    litAtNine <= HAND_FLAME_MAX,
    `${litAtNine.toFixed(2)} m at ${clock(day.hour)}, against the limit of ${HAND_FLAME_MAX} m`);

  // Two minutes on, the flame column has fallen and the ground is still alight: the state the
  // whole tool is about. The fire has not reached the next cell yet, so there is still no black
  // ground anywhere near it, and a crew has nowhere to stand.
  for (let k = 0; k < 2; k += 1) fire.step(60, day.table);
  check('and the same ground is workable as soon as the flame is down',
    fire.state[cell] === BURNING && fire.flame[cell] <= HAND_FLAME_MAX,
    `${fire.flame[cell].toFixed(2)} m of flame on a cell that is still alight`);
  // One cell alight and no flame standing is the branch that says so, and the sentence has to
  // count in the same words as the number in it.
  const burningOut = day.advisory(fire).lines.join(' ');
  check('a fire of one cell is described as one cell',
    fire.tally().alight === 1 && /\b1 cell is still alight\b/.test(burningOut) && disagrees(burningOut) === null,
    burningOut);
  check('ground with standing fuel all round it has no edge to work from',
    day.mopAt(cell, fire).reason === MOP.NO_EDGE && day.labour === LABOUR_START,
    day.mopAt(cell, fire).reason);

  // The neighbour is whatever the valley has there -- heath on this seed, at twice the grass
  // price -- so the two charges are measured rather than assumed equal.
  const neighbour = cell + 1;
  const crewBefore = day.labour;
  day.cutAt(neighbour, fire);
  const felled = crewBefore - day.labour;
  const cooled = day.mopAt(cell, fire);
  check('from a line, the edge cools: out of the fire, stock gone, ash counted',
    cooled.reason === MOP.COOLED && fire.state[cell] === BURNT && fire.flame[cell] === 0
      && world.load[cell] <= 0 && fire.tally().hectares > 0,
    `${cooled.reason}, ${fire.tally().hectares.toFixed(2)} ha`);
  check('and a cell of edge costs a cell of crew, whatever it grows',
    cooled.metres === MOP_COST_METRES && MOP_COST_METRES === CELL
      && day.labour === LABOUR_START - felled - MOP_COST_METRES,
    `the mop took ${cooled.metres} m; felling the cell beside it cost the same crew ${felled} m`);
  check('cooled ground will not take fire again, which is what holding means',
    fire.ignite(cell, day.table) === false, 'ignite refused on the cooled cell');
  check('and the gesture is reported once, in the order the crew reports it',
    day.reportMop(new Map([[MOP.COOLED, 3], [MOP.TOO_HOT, 5], [MOP.NO_EDGE, 12]]))
      && day.notes[0].text === 'mopping up: 3 cells of edge cooled, 5 cells too hot to stand beside, 12 not on an edge you can work from',
    day.notes[0].text);
  check('a gesture that found nothing alight says so rather than nothing',
    day.reportMop(new Map([[MOP.NOT_ALIGHT, 40]])) && /nothing was alight there/.test(day.notes[0].text),
    day.notes[0].text);
  check('but a mixed gesture leaves the cold ground out of it',
    day.reportMop(new Map([[MOP.COOLED, 1], [MOP.NOT_ALIGHT, 40]]))
      && day.notes[0].text === 'mopping up: 1 cell of edge cooled',
    day.notes[0].text);

  // The card over the map colours itself from the tone, and decides whether to speak at all
  // from `noteSeq`. Both are contracts, not decoration: the log is capped at eight and
  // unshifted, so the app cannot tell a new note from an old one by looking at the array, and
  // a card that shows a refusal in the same colour as work done teaches the player nothing
  // about which of the two just happened.
  const before = day.noteSeq;
  const cleanReport = day.reportMop(new Map([[MOP.COOLED, 2]]));
  check('work done reads as work done, and a refusal reads as a refusal',
    cleanReport && day.notes[0].tone === TONES.INFO
      && day.reportMop(new Map([[MOP.COOLED, 1], [MOP.TOO_HOT, 4]])) && day.notes[0].tone === TONES.WARN
      && day.reportCut(new Map([[CUT.NO_CREW, 1]])) && day.notes[0].tone === TONES.WARN,
    day.notes.map((n) => `${n.tone}: ${n.text}`).join(' | '));
  check('a note said is a note the map can be told about',
    day.noteSeq === before + 3, `seq ${before} -> ${day.noteSeq} over three reports`);
  // Ground that opened is drawn on the map a frame later, and rock is not a refusal -- both
  // are silent by design, and silence has to be provably silent or the card cannot be trusted
  // to mean "something happened".
  check('and a gesture with nothing to say advances nothing',
    day.reportCut(new Map([[CUT.OPENED, 5], [CUT.BARREN, 2]])) === false
      && day.noteSeq === before + 3,
    `seq stayed ${day.noteSeq}`);
}

console.log('');
console.log('the dry afternoon closes the hour the mop can work a fresh cell');
{
  // The same valley, the same fuel, five hours later. This is the pair to the morning check
  // above, and it is the reason the tool does not replace the line: by the time the day has
  // baked the grass down to 6 per cent, a cell lights with a flame four times the hand limit and
  // nothing about it can be worked until its own flame has fallen.
  const { world, day } = freshDay();
  const fire = new Fire(world, { seed: 5 });
  runTo(day, fire, 14);
  // Ground the day has not already eaten. The 10:30 strike has 519 cells alight by fourteen
  // hundred on this valley, and the first grass cell in the scan sits inside that fire: the saw
  // refused its neighbour as alight, `ignite` refused the cell, and the mop answered `no-edge`
  // about a burned-out corner of the map instead of about the hour. The neighbour is opened by
  // the same call the check reports, because a cell with standing fuel all round it is refused
  // for a reason that has nothing to do with the hour either.
  const cell = freshCell(world, fire, FUEL.GRASS);
  const opened = day.cutAt(cell + 1, fire);
  const labour = day.labour;
  const lit = fire.ignite(cell, day.table);
  const flame = fire.flame[cell];
  const refused = day.mopAt(cell, fire);
  check('a grass cell lit at fourteen hundred stands a flame over the limit and is refused',
    opened.metres > 0 && lit && flame > HAND_FLAME_MAX && refused.reason === MOP.TOO_HOT
      && refused.metres === 0 && day.labour === labour,
    `${flame.toFixed(1)} m at ${clock(day.hour)} against ${HAND_FLAME_MAX} m: ${refused.reason}`
      + ` -- cell lit ${lit}, its neighbour opened for ${opened.metres} m`);
}

console.log('');
console.log('a spent crew is refused by the mop as well as by the saw');
{
  const { world, day } = freshDay();
  const fire = new Fire(world, { seed: 5 });
  const cell = middleCell(world, FUEL.GRASS);
  fire.ignite(cell, day.table);
  for (let k = 0; k < 2; k += 1) fire.step(60, day.table);
  day.cutAt(cell + 1, fire);
  day.labour = 0;
  const refused = day.mopAt(cell, fire);
  check('no edge is cooled on credit',
    refused.reason === MOP.NO_CREW && refused.metres === 0 && fire.state[cell] === BURNING,
    `${refused.reason}, the cell still alight`);
}

console.log('');
console.log('a fire is cheap to kill while it is small, and not afterwards');
{
  // The clock the third tool puts on a day, measured rather than declared. An idealised crew --
  // every step, every cell it is allowed, in the order the grid numbers them -- is not a player,
  // it is the best a player could do; what the two runs say is the shape of the window, not its
  // price. Before this, the page's header sentence ("you cannot put a fire out with a hand crew")
  // was contradicted by the mechanics for 255 m of a 520 m shift; now the cheap hour is the damp
  // one, and it closes when the day dries out.
  const season = ({ mopFrom, until = 19 }) => {
    const world = makeWorld(11, 60, 40);
    const fire = new Fire(world, { seed: 7 });
    const day = new Day(world, { seed: 4, strike: { at: 10.3, cell: null } });
    let cooled = 0;
    // Not `runTo`: the idealised crew works between the steps, so this loop has to own them.
    // The `outcome` half of the test is the settle -- a crew that holds the whole day leaves
    // nothing alight, and the clock stops with it.
    while (day.hour < until - 1e-9 && day.outcome === null) {
      advance(day, fire, 60);
      if (day.hour >= mopFrom) {
        for (let i = 0; i < fire.state.length; i += 1) {
          if (day.mopAt(i, fire).reason === MOP.COOLED) cooled += 1;
        }
      }
    }
    return { ha: fire.tally().hectares, alight: fire.tally().alight, cooled, labour: day.labour,
      settled: day.settled };
  };
  const left = season({ mopFrom: 99 });
  const early = season({ mopFrom: 11 });
  const late = season({ mopFrom: 12 });
  check('left alone, the day takes the country', left.ha > 20,
    `${left.ha.toFixed(1)} ha, ${left.alight} cells still alight when the clock stopped at ${clock(left.settled ?? 19)}`);
  check('a crew on the founding fire before the damp burns off keeps almost all of it',
    early.ha < left.ha / 10 && early.cooled > 0 && early.cooled < 40,
    `${early.cooled} cells cooled for ${LABOUR_START - early.labour} m: ${early.ha.toFixed(1)} ha against ${left.ha.toFixed(1)} ha`);
  check('an hour later the same crew cannot touch it, and spends the shift for nothing',
    late.ha > left.ha * 0.95 && late.cooled > 0,
    `${late.cooled} cells cooled for ${LABOUR_START - late.labour} m: ${late.ha.toFixed(1)} ha against ${left.ha.toFixed(1)} ha`);
}

console.log('');
console.log('what the crew cools at dusk is what does not follow them into the morning');
{
  // The payoff on a carried fire, against a control run of the same day: same valley, same seeds,
  // same front, one of them worked with the mop before standing down. Two hours of the next
  // morning says what the difference was worth, and the numbers are quoted rather than hidden
  // because on a big crown fire it is not a large one -- 34 cells is what a shift is.
  const carried = ({ mop }) => {
    const world = makeWorld(20261205, 60, 40);
    const fire = new Fire(world, { seed: 13 });
    const day = new Day(world, { seed: 7, number: 1, strike: { at: 99, cell: null } });
    while (day.hour < 18) {
     advance(day, fire, 60);
    }
    for (let y = 6; y < 19; y += 1) fire.ignite(y * world.cols + 45, day.table);
    while (day.hour < day.endHour) {
     advance(day, fire, 60);
    }
    const atDusk = fire.tally().alight;
    let cooled = 0;
    if (mop) {
      for (let i = 0; i < fire.state.length; i += 1) {
        if (day.mopAt(i, fire).reason === MOP.COOLED) cooled += 1;
      }
    }
    const woke = fire.tally().alight;
    const morning = new Day(world, { seed: 8, number: 2, inherited: woke });
    fire.newDay(14);
    advance(morning, fire, 2 * 3600);
    return { atDusk, cooled, woke, ha: fire.tally().hectares, alight: fire.tally().alight };
  };
  const none = carried({ mop: false });
  const worked = carried({ mop: true });
  check('the shift buys 34 cells of edge and no more, in any fuel',
    worked.cooled === Math.floor(LABOUR_START / MOP_COST_METRES) && worked.cooled > 0,
    `${worked.cooled} cells for ${worked.cooled * MOP_COST_METRES} m`);
  check('and every cell cooled is a cell that is not alight when the day moves on',
    worked.woke === worked.atDusk - worked.cooled && none.woke === none.atDusk,
    `${worked.atDusk} alight at dusk, ${worked.woke} after working the edge; the control kept all ${none.atDusk}`);
  check('two hours later the worked valley has burnt less of the morning than the one that did not',
    worked.ha < none.ha,
    `${worked.ha.toFixed(1)} ha against ${none.ha.toFixed(1)} ha, both carried from the same front`);
}

console.log('');
console.log('the afternoon does not depend on how it was asked for');
{
  // The integrator's one structural promise: elapsed time decides the day, not the size of the
  // calls that asked for that time. This was not true until it was tested -- the shipped valley
  // stepped in calls of sixty seconds lost three buildings and 706.8 ha, and the same valley
  // stepped in calls of ten lost one and 282.9 ha, because each caller put the founding fire on
  // a different slice boundary and this day sits near a divide. `advance` answers to one tick
  // grid and carries the remainder of a request, which makes the three runs below the same
  // arithmetic. The valley here is the test one: the property is the claim, and the browser
  // check holds it on the shipped day, where it is worth something.
  const dusk = (chunkList) => {
    const world = makeWorld(11, 60, 40);
    const fire = new Fire(world, { seed: 7 });
    const day = new Day(world, { seed: 4, strike: { at: 10.3, cell: null } });
    let asked = 0;
    while (day.outcome === null) {
      advance(day, fire, chunkList[asked % chunkList.length]);
      asked += 1;
    }
    return { ha: fire.tally().hectares, saved: day.outcome.saved, of: day.outcome.of, asked };
  };
  const whole = dusk([3600]);
  const steady = dusk([10]);
  const uneven = dusk([7, 13, 41]);
  check('one call an hour, one call a tick, and a caller with no pattern at all end on the same day',
    whole.ha === steady.ha && whole.ha === uneven.ha
      && whole.saved === steady.saved && whole.saved === uneven.saved,
    `${whole.ha.toFixed(2)} ha and ${whole.saved} of ${whole.of} standing, where the steady caller`
      + ` has ${steady.ha.toFixed(2)} ha and the uneven one ${uneven.ha.toFixed(2)} ha`);

  // The other half of the same rule: a request smaller than a tick is carried, not dropped,
  // and not answered by advancing a partial clock.
  const carried = new Day(makeWorld(11, 60, 40), { seed: 4, strike: { at: 10.3, cell: null } });
  const carriedFire = new Fire(carried.world, { seed: 7 });
  const hour0 = carried.hour;
  advance(carried, carriedFire, SIM_TICK_SECONDS - 1);
  const afterShort = carried.hour;
  advance(carried, carriedFire, 1);
  const afterFull = carried.hour;
  check(`a request a second short of the ${SIM_TICK_SECONDS} s tick waits, and the second that completes it fires it`,
    afterShort === hour0 && Math.abs((afterFull - hour0) * 3600 - SIM_TICK_SECONDS) < 1e-6,
    `${((afterFull - hour0) * 3600).toFixed(6)} s of clock after ${SIM_TICK_SECONDS} s of requests`);
}

console.log('');
console.log('the crew an hour had in hand is the crew that hour spent');
{
  const { world, day } = freshDay();
  const cellA = freshCell(world, new Fire(world, { seed: 5 }), FUEL.GRASS);
  day.cutAt(cellA, null);
  const afterFirst = day.labour;
  check('the purse knows the morning before the first line was opened',
    afterFirst < LABOUR_START && day.crewAt(8.999) === LABOUR_START,
    `crew ${Math.round(afterFirst)} m now, ${Math.round(day.crewAt(8.999))} m at the hour before`);
  check('and it keeps that figure for every hour after the spend, to dusk',
    day.crewAt(9) === afterFirst && day.crewAt(11) === afterFirst && day.crewAt(18.75) === afterFirst,
    `10:00, 11:00 and 18:45 all read ${Math.round(day.crewAt(11))} m`);
  const fire = new Fire(world, { seed: 5 });
  runTo(day, fire, 11);
  const cellB = freshCell(world, fire, FUEL.GRASS);
  day.cutAt(cellB, null);
  check('a second spend moves the hours after it and leaves the hours before it alone',
    day.crewAt(10) === afterFirst && day.crewAt(11.5) === day.labour && day.labour < afterFirst,
    `10:00 still ${Math.round(afterFirst)} m, half past eleven ${Math.round(day.labour)} m`);
  check('an hour asked for before the day was struck is the whole day of crew',
    day.crewAt(6) === LABOUR_START, `${Math.round(day.crewAt(6))} m at six in the morning`);
}

console.log('');
console.log('an afternoon read back quotes the air the day was actually given');
{
  const { world, day } = freshDay();
  const fire = new Fire(world, { seed: 4 });
  let compared = 0;
  let worst = null;
  for (let k = 1; k <= 24 && day.outcome === null; k += 1) {
    advance(day, fire, 600);
    const said = day.reading(600 * k).weather;
    const lived = day.weather;
    // The pill's own figures, because that is the promise: what the strip would print at that hour
    // is what the day was driven with. Tolerances are one printed step, not sloppiness -- the two
    // hours are not the same bits. The day *sums* its hundredths of an hour tick by tick; the strip
    // *multiplies* a product back, and a smooth forecast lands on either side of a printed half at
    // a tie. Measured: at +1800 s the day's hour is 9.499999999999998 and the strip's is 9.5, the
    // damp is 19.5 per cent at both, and `Math.round` splits the tie two ways -- 19 against 20. The
    // strip's figure is the exact one; the difference cannot exceed the rounding it comes from.
    const kmh = (w) => Math.round(w.speed * 3.6);
    const fmc = (w) => Math.round(w.fmc * 100);
    compared += 1;
    if (Math.abs(kmh(said) - kmh(lived)) > 1 || Math.abs(fmc(said) - fmc(lived)) > 1
      || Math.abs(said.degrees - lived.degrees) > 0.5) {
      worst = `+${600 * k} s: said ${kmh(said)} km/h at ${fmc(said)}%, lived ${kmh(lived)} km/h at ${fmc(lived)}%`;
      break;
    }
  }
  check('the hour the strip would name has the wind and the damp the fire was given',
    compared >= 12 && worst === null,
    worst ?? `${compared} hours sampled from 09:10 on, each matching the day's own air to the printed figure`);
}

// Where the day begins, in words a player can walk by. The strike note is the first thing the
// page says and the only instruction the day gives, and it used to locate the day's whole
// problem "1545 m east and 2175 m south of the corner of the map": surveyor's coordinates over a
// valley nobody has a plan of, when three places with names on the map are what every other
// sentence of the day is spoken about. The bearing is recomputed here off the cell geometry --
// +x is east, +y is south, which is what makes it a claim about the picture -- rather than by
// calling `metresFrom` again, because the thing under test is that the words agree with the map.
{
  for (const regime of Object.values(REGIMES)) {
    const world = makeWorld(20261205, 220, 150);
    const day = new Day(world, { seed: 7, regime });
    const fire = new Fire(world, { seed: 13 });
    runTo(day, fire, day.strike.at + 0.01);
    const note = day.notes.find((n) => /^lightning /.test(n.text));
    const cell = day.strike.cell;
    const x = cell % world.cols;
    const y = (cell / world.cols) | 0;
    const near = world.homesteads
      .map((p) => ({ ...p, metres: Math.hypot(x - p.x, y - p.y) * CELL }))
      .sort((a, b) => a.metres - b.metres)[0];
    const dx = x - near.x;
    const dy = y - near.y;
    const bearing = Math.abs(dx) > 2 * Math.abs(dy) ? (dx > 0 ? 'east' : 'west')
      : Math.abs(dy) > 2 * Math.abs(dx) ? (dy > 0 ? 'south' : 'north')
      : `${dy < 0 ? 'north' : 'south'}${dx < 0 ? 'west' : 'east'}`;
    const stated = note === undefined ? null
      : note.text.match(/(\d+) m (northeast|northwest|southeast|southwest|north|south|east|west) of (.+?) \u2014/);
    check(`the ${regime} strike note puts the fire somewhere a player can look`,
      note !== undefined && stated !== null && !/corner of the map/.test(note.text)
        && stated[3] === near.name
        && Number(stated[1]) === Math.round(near.metres / 10) * 10
        && stated[2] === bearing,
      `${note?.text ?? 'no lightning note'} -- the nearest place is ${near.name}, `
        + `${Math.round(near.metres / 10) * 10} m ${bearing} of it`);
  }
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
// `exitCode`, not `process.exit()`: the hard exit was measured parking node 24.21.0 after the
// verdict had printed, and it truncated piped stdout. See knowledge/nix-bash.md.
process.exitCode = failures === 0 ? 0 : 1;
