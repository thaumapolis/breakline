#!/usr/bin/env node
/*
 * Whether the season has a shape the interface is allowed to talk about.
 *
 * The card on a still morning used to say "Lightning is expected on the high ground around
 * 10:18. Cut your lines before it." Measured on the shipped valley, that strike takes 0.0 ha,
 * peaks at one cell alight, and is down at 10:58 -- so the page spent a whole warning telling
 * the player to be afraid of a thing the air cannot do, and then spent the remaining eight
 * hours telling them how to drag a line, which is copy they had outgrown on day one.
 *
 * Both halves of that are the model's, not the page's, so both are measured here rather than
 * argued: `dryAt` is the hour the damp gets low enough for moisture to stop slowing spread,
 * and a day with no such hour cannot carry a fire. And the thing a still day is *for* --
 * lighting ground yourself while it cannot run -- is worth measuring too, because a sentence
 * about burning off is a promise about tomorrow: the same engine, run twice over the same
 * country, once with an afternoon of torching and once without.
 *
 *   node tests/season.test.mjs
 */
import { FUEL, countryStanding, makeWorld } from '../src/world.js';
import { REGIMES } from '../src/weather.js';
import { advance, Fire } from '../src/fire.js';
import { Day, OUTCOME, dryHour } from '../src/day.js';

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
 * One afternoon, played the way the page plays it: a fresh day on the same country, the fire
 * carried over rather than rebuilt, and the clock moved by `advance` until the day stops.
 *
 * With `torch` set, a finger sweeps the valley once a simulated hour and lights every cell with
 * stock in it -- the most a player can do with the free tool, which is why it is the number to
 * compare against doing nothing.
 */
function afternoon(world, fire, { number, regime, torch = false }) {
  const day = new Day(world, { seed: 40 + number, number, inherited: fire.tally().alight, regime });
  fire.newDay(90 + number);
  let lit = 0;
  for (let hour = 0; hour < 24 && day.outcome === null; hour += 1) {
    advance(day, fire, 3600);
    if (!torch) continue;
    for (let y = 2; y < world.rows - 2; y += 6) {
      for (let x = 2; x < world.cols - 2; x += 6) {
        const i = y * world.cols + x;
        if (world.load[i] > 0 && fire.ignite(i, day.table)) lit += 1;
      }
    }
  }
  return { day, hectares: fire.tally().hectares, lit,
    saved: day.houses.filter((h) => !h.lost).length, left: countryStanding(world).fraction };
}

// The predicate the copy hangs off has to be the law's own reading, not the weather's name:
// a day the damp never stops slowing is exactly a day with no dry hour.
const dry = Object.fromEntries(Object.entries(REGIMES).map(([k, r]) => [k, dryHour(9, 19, r)]));
check('the still day is the day with no dry hour',
  dry.INVERSION === null && dry.BLUE !== null && dry.NORSEQUALLER !== null,
  `dry hour: blue ${dry.BLUE === null ? 'never' : dry.BLUE.toFixed(1)}, norsequaller `
  + `${dry.NORSEQUALLER === null ? 'never' : dry.NORSEQUALLER.toFixed(1)}, inversion `
  + `${dry.INVERSION === null ? 'never' : dry.INVERSION.toFixed(1)}`);

const named = new Day(makeWorld(20261206, 220, 150), { seed: 4, regime: REGIMES.INVERSION });
const windy = new Day(makeWorld(20261206, 220, 150), { seed: 4, regime: REGIMES.NORSEQUALLER });
check('and the day says so', named.stillDay && !windy.stillDay,
  `inversion ${named.stillDay}, norsequaller ${windy.stillDay}`);

// Doing nothing on a still afternoon: the whole point is that there is nothing to do about the
// fire, so the measurement has to come out near zero or the copy is wrong the other way.
{
  const world = makeWorld(20261206, 220, 150);
  const fire = new Fire(world, { seed: 3 });
  const idle = afternoon(world, fire, { number: 2, regime: REGIMES.INVERSION });
  check('a still afternoon takes almost nothing and stops before midday',
    idle.hectares < 1 && idle.day.settled !== null && idle.day.settled < 12
      && idle.day.outcome !== null,
    `${idle.hectares.toFixed(1)} ha, last flame at `
    + `${idle.day.settled === null ? 'dusk' : idle.day.settled.toFixed(2)}, `
    + `${idle.saved} of ${idle.day.houses.length} standing`);
}

// The promise the card now makes: ground you burn off today is ground tomorrow's wind finds
// nothing in. Two identical valleys, same seeds, one of them worked and one of them watched.
{
  const run = (torch) => {
    const world = makeWorld(20261206, 220, 150);
    const fire = new Fire(world, { seed: 3 });
    const still = afternoon(world, fire, { number: 2, regime: REGIMES.INVERSION, torch });
    const gale = afternoon(world, fire, { number: 3, regime: REGIMES.NORSEQUALLER });
    return { still, gale };
  };
  const idle = run(false);
  const worked = run(true);
  const savedHa = idle.gale.hectares - worked.gale.hectares;
  check('a day of torching on the still day takes ground off the afternoon that follows',
    worked.still.lit > 100 && worked.still.left < idle.still.left - 0.1
      && savedHa > 100 && worked.gale.saved >= idle.gale.saved,
    `the still day took ${worked.still.hectares.toFixed(1)} ha from ${worked.still.lit} ignitions `
    + `and left ${(100 * worked.still.left).toFixed(0)}% of the country standing against `
    + `${(100 * idle.still.left).toFixed(0)}%; the norsequaller then took `
    + `${worked.gale.hectares.toFixed(1)} ha with ${worked.gale.saved} standing, against `
    + `${idle.gale.hectares.toFixed(1)} ha with ${idle.gale.saved} -- ${savedHa.toFixed(1)} ha `
    + 'of ground that was not there for it to take');
}

// The line the season's close lays over the valley. Two axes -- the doors and the country -- and
// every figure in it read off numbers the model already keeps. What is under test is that the
// close cannot flatter a run the valley disputes, and cannot promise a summit the game has
// already said is unaffordable: no prize word, just what stands and what is left to burn.
{
  const fresh = new Day(makeWorld(20261206, 220, 150), { seed: 7, number: 1 });
  const start = fresh.seasonOutcome();
  check('an unplayed season reads as holding, with the whole country in front of it',
    start.outcome === OUTCOME.HOLD && start.kept === start.houses && !start.spent
      && start.country.fraction === 1,
    fresh.verdictLine());

  const valley = makeWorld(20261206, 220, 150);
  valley.homesteads[0].lost = true;
  const oneDown = new Day(valley, { seed: 7, number: 3 });
  check('two of three over a living country still holds, and says which two',
    oneDown.seasonOutcome().outcome === OUTCOME.HOLD
      && oneDown.verdictLine().includes('2 of 3 places')
      && oneDown.verdictLine().includes('100% of the country'),
    oneDown.verdictLine());

  for (const h of valley.homesteads) h.lost = true;
  const noneLeft = new Day(valley, { seed: 7, number: 3 });
  check('nothing standing is gone even with the whole country unburnt',
    noneLeft.seasonOutcome().outcome === OUTCOME.GONE
      && noneLeft.seasonOutcome().country.fraction === 1
      && noneLeft.verdictLine().includes('Nothing left standing')
      && noneLeft.verdictLine().includes('100% of the country'),
    noneLeft.verdictLine());

  // The other axis: doors standing over a country burnt down to patches. Nineteen cells in
  // twenty of the stock taken out leaves five per cent, under the eight the season calls spent.
  const stripped = makeWorld(20261206, 220, 150);
  let burnable = 0;
  for (let i = 0; i < stripped.load.length; i += 1) {
    if (stripped.fuel[i] === FUEL.BARREN) continue;
    burnable += 1;
    if (burnable % 20 !== 0) stripped.load[i] = 0;
  }
  const parched = new Day(stripped, { seed: 7, number: 3 });
  const dry = parched.seasonOutcome();
  check('and a country down to patches is thin rather than holding, every door and all',
    Math.round(100 * dry.country.fraction) === 5
      && parched.standing() === dry.houses && dry.spent && parched.countrySpent()
      && dry.outcome === OUTCOME.THIN
      && parched.verdictLine().includes('the country is spent'),
    `${dry.kept} of ${dry.houses} on ${Math.round(100 * dry.country.fraction)}%: `
      + parched.verdictLine());

  // Both axes empty at once. A sentence that printed "0% of the country still carries fuel" here
  // would be quoting a stock that does not exist, which is the one thing the line may do wrong.
  const emptied = makeWorld(20261206, 220, 150);
  emptied.load.fill(0);
  for (const h of emptied.homesteads) h.lost = true;
  const both = new Day(emptied, { seed: 7, number: 3 });
  check('and with nothing standing and nothing to burn it says exactly that',
    both.seasonOutcome().outcome === OUTCOME.GONE
      && both.verdictLine() === 'Nothing left standing, and nothing left to burn.',
    both.verdictLine());
}

console.log(`${checks - failures}/${checks} season checks passed`);
process.exit(failures === 0 ? 0 : 1);
