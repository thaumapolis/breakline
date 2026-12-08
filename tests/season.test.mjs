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
import { CONSUMABLE_LOAD, FUEL, countryStanding, makeWorld, takenByDay, takenSpan,
  visibleMornings, walkableMornings } from '../src/world.js';
import { REGIMES } from '../src/weather.js';
import { advance, Fire } from '../src/fire.js';
import { Day, MORNINGS_LABEL, OUTCOME, dryHour } from '../src/day.js';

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

// ---------------------------------------------------------------------------
// Which morning took the ground. The close tints its ash by this and puts a chip beside it for
// every morning that burnt, so the stamp has to be the burn's own -- written where the stock
// actually goes to zero, in `Fire.cool` -- and it has to survive the morning after, because a
// day-1 scar repainted as day 3 would tell the reader the week ran the other way round.
{
  const world = makeWorld(20261205, 220, 150);
  const fire = new Fire(world, 13);
  const clean = takenByDay(world);
  check('a country nobody has burnt carries no mornings',
    takenSpan(world).first === 0 && takenSpan(world).last === 0
      && clean.length === 1 && clean[0] === world.count,
    `${clean.length} entry, ${clean[0]} cells, span `
      + `${takenSpan(world).first}-${takenSpan(world).last}`);

  afternoon(world, fire, { number: 1, regime: REGIMES.BLUE });
  let missed = 0;
  let stamped = 0;
  let stray = 0;
  const dayOne = [];
  for (let i = 0; i < world.count; i += 1) {
    if (world.taken[i] > 0) {
      stamped += 1;
      dayOne.push(i);
    }
    if (world.load[i] > 0 && world.taken[i] !== 0) stray += 1;
    if (CONSUMABLE_LOAD[world.fuel[i]] > 0 && world.load[i] <= 0 && world.cut[i] !== 1
      && world.taken[i] === 0) missed += 1;
  }
  const one = takenSpan(world);
  check('the first afternoon stamps every cell it took, and nothing it left standing',
    missed === 0 && stray === 0 && one.first === 1 && one.last === 1 && stamped > 1000,
    `${stamped} cells stamped 1, ${missed} taken and unstamped, ${stray} stamped with stock left`);

  // A second morning on the same country. Day one takes nearly the whole valley on this fixture,
  // so the pair is built small and deliberately: two patches at opposite ends of the map, each
  // burnt out under its own morning, because the only question is whether ground spent today
  // rewrites the morning written on ground spent yesterday.
  {
    const patch = (w, fire, from, day, want = 4) => {
      let lit = 0;
      for (let i = from; i < w.count && lit < want; i += 1) {
        if (CONSUMABLE_LOAD[w.fuel[i]] > 0 && w.load[i] > 0 && fire.ignite(i, day.table)) lit += 1;
      }
      for (let h = 0; h < 8 && fire.tally().alight > 0; h += 1) advance(day, fire, 3600);
      return lit;
    };
    const strip = makeWorld(20261205, 220, 150);
    const stripFire = new Fire(strip, 13);
    const litFirst = patch(strip, stripFire, 0, new Day(strip, { seed: 41, number: 1 }), 60);
    const morningOne = [];
    for (let i = 0; i < strip.count; i += 1) if (strip.taken[i] === 1) morningOne.push(i);
    const litSecond = patch(strip, stripFire, strip.count >> 1,
      new Day(strip, { seed: 42, number: 2 }), 60);
    let rewritten = 0;
    for (const i of morningOne) if (strip.taken[i] !== 1) rewritten += 1;
    const two = takenByDay(strip);
    check('and the next morning stamps its own ground without touching yesterday\u2019s',
      litFirst > 0 && litSecond > 0 && rewritten === 0 && two.length === 3 && two[2] > 0
        && takenSpan(strip).first === 1 && takenSpan(strip).last === 2,
      `${two[1]} cells on morning 1 (${rewritten} rewritten), ${two[2]} on morning 2, `
        + `span ${takenSpan(strip).first}-${takenSpan(strip).last}`);

    // The close's sentence and the close's button, checked against each other. The card is the
    // only place the season's last line is said, so if it tells the player to press something the
    // page has decided not to show -- a season one afternoon long, or one whose second afternoon
    // took two cells and so hides the control -- the game is pointing at a button that is not
    // there. Stamping by a real front is measured above; a front on this valley runs away and
    // takes everything, so here the pair varies only what the close reads: the morning stamps, and
    // a country spent beneath them.
    const spentAfternoons = (sizes) => {
      const w = makeWorld(20261205, 220, 150);
      w.load.fill(0);
      let i = 0;
      for (const [morning, size] of sizes.entries()) {
        for (let n = 0; n < size; n += 1, i += 1) w.taken[i] = morning + 1;
      }
      return w;
    };
    const twoUp = spentAfternoons([60, 60]);
    const overTwo = new Day(twoUp, { seed: 43, number: 3 });
    const saidTwo = overTwo.duskLine(new Fire(twoUp, 13));
    check('the close points at the afternoon walk when there are two afternoons to walk',
      overTwo.seasonOver() && walkableMornings(twoUp).length === 2
        && saidTwo.includes(MORNINGS_LABEL) && saidTwo.includes('New season'),
      saidTwo);

    // The other close card, which is the one a finished season nearly always shows: `advisory`
    // reaches for `seasonSentence` the moment the valley has burnt itself out, and only reads
    // `duskLine`'s season-over line to somebody holding a front at 19:00. Both have to make the
    // promise, and make it in the same words, which is what `closeControls` is for.
    const toldTwo = overTwo.seasonSentence();
    check('and the card for a valley that burned itself out closes with the same words',
      toldTwo.endsWith(saidTwo.slice(saidTwo.indexOf('Press '))),
      `season card: ${toldTwo}`);

    const oneUp = spentAfternoons([60]);
    const overOne = new Day(oneUp, { seed: 44, number: 2 });
    const saidOne = overOne.duskLine(new Fire(oneUp, 13));
    check('and neither card says a word about it when one afternoon took everything',
      overOne.seasonOver() && walkableMornings(oneUp).length === 0
        && !saidOne.includes(MORNINGS_LABEL) && !overOne.seasonSentence().includes(MORNINGS_LABEL),
      `${saidOne} / ${overOne.seasonSentence()}`);

    // The floor itself, from the same arithmetic the ledger prints: 0.49 ha is a day the close
    // calls nought, so it gets no step and no sentence.
    const thin = spentAfternoons([60, 21]);
    check('an afternoon under the ledger\u2019s rounding gets neither the step nor the promise',
      visibleMornings(thin).length === 1,
      `${takenByDay(thin)[2]} cells on morning 2 = `
        + `${(takenByDay(thin)[2] * 225 / 10000).toFixed(2)} ha`);
  }

  world.reset();
  check('a new season puts the mornings away with the fuel',
    takenSpan(world).first === 0 && takenSpan(world).last === 0 && world.day === 1
      && takenByDay(world).length === 1,
    `span ${takenSpan(world).first}-${takenSpan(world).last}, world.day ${world.day}`);
}

console.log(`${checks - failures}/${checks} season checks passed`);
process.exit(failures === 0 ? 0 : 1);
