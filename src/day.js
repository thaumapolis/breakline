/*
 * The game, which is mostly arithmetic about the fire rather than rules of its own.
 *
 * A day is a forecast you can read and an hour of calm before it arrives. The decision the whole
 * page turns on is where the line goes and when you start cutting it; the second is what the crew
 * does once the fire is on the ground. A hand crew with no water cannot put an afternoon fire out,
 * and can put out a small one in the damp of the morning if it is standing next to it -- which is
 * the same fact about the morning that makes cutting cheap then, and is measured in
 * `tests/day.test.mjs` rather than declared here. Every number the interface shows is measured out of `fire.js` and the
 * weather, and every sentence is built from those numbers, so the page cannot say
 * something the simulation is not doing.
 */

import { CELL, CONSUMABLE_LOAD, FUEL, FUEL_NAME, countryStanding, cutCostMetres, walkableMornings } from './world.js';
import { BREAK_FLAME_LENGTHS, BURNING, FMC_DRIEST, buildTable, isBlack, metresPerMinute, moistureFactor } from './fire.js';
import { clock, dayMoisture, REGIMES, weatherAt } from './weather.js';

export const TOOLS = { CUT: 'cut', LIGHT: 'light', MOP: 'mop' };

/**
 * How a note should read.
 *
 * Three answers, so it is an enum rather than a string, and the map card colours its edge
 * straight from it: `info` takes the ember, `warn` the flame, `bad` the loss colour. Nothing
 * else reads it -- the log under the map is the same grey whatever was said.
 */
export const TONES = { INFO: 'info', WARN: 'warn', BAD: 'bad' };

/**
 * Metres of opened line with ground the fire has eaten right up against it.
 *
 * The season close uses this to say what the line was *for*: a ledger of hectares and hours
 * records only what was lost, and the one thing a player cannot reconstruct afterwards is
 * whether the break they cut mattered. This is not a claim that it held the front -- a segment
 * can sit beside a burn the fire went round -- it is the line you can point at on the map and
 * say the fire came up to here and did not come through.
 *
 * In metres of break, one cell each, not in the crew's metres: `cutAt` prices a forest cell at
 * 51 m of the day for a 15 m line, and after it has cut, the cell's fuel is gone, so the price
 * cannot be recovered from the grid. Comparing the two would be comparing a distance with an
 * effort, and the ledger would read as though half the line had been cut for nothing.
 *
 * One test on the neighbours, not two. The first version also asked for standing fuel on the
 * other side, and it counted nothing anywhere: measured on the season's valley at dusk, no
 * cell of standing fuel touches ground the fire has eaten -- a front takes every cell it can
 * reach and stops at rock, so the only fuel beside a burn is fuel that is still alight. And
 * behind a break wide enough to hold, the ground it saved is not a neighbour of the cells
 * that stopped the fire either. The second term therefore excluded exactly the segments the
 * sentence is about, which left the tally able only to understate the case.
 */
export function lineMetresUnderFire(world) {
  const { cols, rows, cut, load, fuel } = world;
  let cells = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      if (cut[i] !== 1) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const j = ny * cols + nx;
        if (cut[j] === 1 || fuel[j] === FUEL.BARREN) continue;
        if (load[j] <= 0) {
          cells += 1;
          break;
        }
      }
    }
  }
  return cells * CELL;
}

/** Cells around a building that are asked about when its clearance is worked out.
 *
 *  Four, which is sixty metres -- the same distance the ember rule uses, and deliberately so:
 *  the ground that decides what a place needs is the ground a fire could be standing on when it
 *  is close enough to matter to that place. Wider, and a place on the edge of the forest would
 *  ask for a line no hand crew could ever afford, which the model already says in the price.
 */
/** How far from a door the day looks for fuel that could reach it, in cells. Sixty metres,
 *  which is comfortably beyond the longest reach this model produces (a crowning forest front
 *  throws 27.6 m at the top of the wind band), so the look-out is a window rather than a
 *  limit: nothing outside it can touch the building, and the count below is not a guess at
 *  how far a fire might get to. */
const CLEARANCE_LOOKOUT = 4;

/** How far ahead of the clearance a ring appears, as a multiple of that clearance. Twenty is
 *  about the distance the front can cross in the time it takes a crew to finish a line: at
 *  the top of the range the fire moves 24 m a minute and the clearance asked for runs
 *  15-60 m, so the ring shows a house between ten and forty minutes ahead, and a crew about
 *  one line's work. */
const THREAT_LOOKAHEAD = 20;

/** What the crew can cut in a day, in metres of line.
 *
 *  There is no second wind in this number and no accrual while you wait, and that is the
 *  decision the game turns on: 520 m is enough to clear two of the three places properly,
 *  or to hold one of them for a long time with a wide line, and it is not enough to wall a
 *  3 km valley. A crew that spends it on the wrong hillside has nothing left at four
 *  o'clock, which is what a real crew has. */
/** Days of fire weather a season gets before it is tallied and starts again. */
export const SEASON_DAYS = 7;

/**
 * What kind of air a season is made of.
 *
 * `MIXED` is the game: a different afternoon each day, dealt from the day's number rather than
 * drawn, so a season is the same season for everybody and a player who has learned one day can
 * predict the next. The other three hold the whole week in one shape, which is what you choose
 * when you want to get good at a particular afternoon rather than be surprise by one.
 */
export const SEASONS = { MIXED: 'mixed', BLUE: 'blue', NORSEQUALLER: 'norsequaller', INVERSION: 'inversion' };

/**
 * The air of day `number` in a season of kind `kind`.
 *
 * Day 1 is always the blue day, whatever the kind. It is the day every figure in the README was
 * measured on, the day the page teaches on, and the one the goldens are baselined against; a
 * season that could open with a norsequaller would make every published number conditional on a
 * choice the reader may not have made.
 *
 * Under `MIXED` the week then runs slow, hard, slow, hard: an inversion on day 2 lands on a
 * valley that has just been burnt over by the day you were taught on, which is when a crew has
 * the time to backburn the ground the norsequaller arrives for on day 3. Two hard days never
 * follow each other, because the second would be played on ground the first had already spent.
 */
export function seasonRegime(kind, number) {
  if (number <= 1) return REGIMES.BLUE;
  const kinded = { [SEASONS.BLUE]: REGIMES.BLUE, [SEASONS.NORSEQUALLER]: REGIMES.NORSEQUALLER,
    [SEASONS.INVERSION]: REGIMES.INVERSION };
  if (kinded[kind] !== undefined) return kinded[kind];
  if (kind !== SEASONS.MIXED) throw new Error(`no such season: ${String(kind)}`);
  return (number % 2 === 0 ? REGIMES.INVERSION : REGIMES.NORSEQUALLER);
}

/** Share of the valley's fuel that ends the season when the country falls below it. */
const COUNTRY_SPENT_FRACTION = 0.08;

/** Whether a measured country share is low enough that no afternoon of fire is left. */
const isSpent = (country) => country.burnable > 0 && country.fraction < COUNTRY_SPENT_FRACTION;

/**
 * How the close of a season is tinted.
 *
 * Three readings rather than three medals, because the season's own arithmetic has already said
 * what is winnable: felling all three places bare before the lightning costs 405 m of a 520 m
 * shift, which is this project's own number for why somebody is given up on day one. A card that
 * reserved its best word for "every building standing" would be holding a word the shipped valley
 * cannot pay for -- measured over eighteen played seasons here, no policy got past one building
 * and nine per cent of the country. So these say what is left and no more: whether doors stand,
 * and whether there is still country able to carry a fire.
 */
export const OUTCOME = { HOLD: 'hold', THIN: 'thin', GONE: 'gone' };

/** The close's own control, by the name it wears on the page. `Day.closeControls` points at it,
 *  so the sentence and the button are one string and cannot drift apart; `app.js` writes it into
 *  the button and back again when the cycle is put away. */
export const MORNINGS_LABEL = 'The mornings';

export const LABOUR_START = 520;

/**
 * The flame below which an alight cell is smothering rather than burning.
 *
 * A cell keeps its BURNING state for the whole of its burn time while its flame follows a
 * profile that ends at nothing, so late in a big burn there are hundreds of cells alight
 * with no flame to throw. The board and the sentence have to agree about what that is --
 * "the head is running at 25 m/min with a 0 m flame" is the page contradicting itself, and
 * it is what a reader saw at 15:30 -- so the test lives here, once.
 */
export const SMOTHERING_FLAME = 0.5;

/**
 * The flame a crew can stand beside with hand tools: four feet.
 *
 * The only threshold in this game that is about a body rather than about fuel. The US wildland
 * fire service puts the suppression limit there -- at four feet the radiation is enough to injure
 * a person in the open, and the tactics guide's own limitations chart turns on it ("4 feet are too
 * intense for direct attack on the head by persons using hand tools"); Scottish FIRESC field
 * guidance splits the same range at 0.5 m for low and 1.5 m for low/medium, so four feet sits
 * inside the practice band rather than at one end of it.
 *
 *   https://npshistory.com/publications/fire/wildland-fire-suppression-tactics-ref-guide-1996.pdf
 *   https://www.nifc.gov/sites/default/files/redbook/archive/2000redbook.pdf
 *
 * It is the reason the third tool cannot simply be pressed on whatever the player likes: a
 * crowning forest head stands 12 m, and you may as well try to stand in it.
 */
export const HAND_FLAME_MAX = 1.22;

/**
 * What cutting a cell did, by name, for the same reason `MOP` exists: a refusal the player
 * cannot see has to be a refusal the player is told, and a number cannot be repeated back to
 * them in the day's own words.
 */
export const CUT = {
  OPENED: 'opened',
  BARREN: 'barren',
  ON_FIRE: 'on-fire',
  NO_CREW: 'no-crew',
};

/**
 * Why a crew could not open this cell with the saw, or `null` when it could.
 *
 * The ground half of `cutAt`'s refusals, in one place, because the page has to answer the
 * same question *before* it spends anything: the "try a line" pencil marks only ground a
 * crew would actually open, and a pencil that drew a cell the saw then declined to cut
 * would be selling a line the model refuses. `NO_CREW` deliberately stays in `cutAt` --
 * that is a fact about the shift, not about the ground, and a proposal is priced rather
 * than afforded.
 *
 * An index that is not a cell, or a fuel the price list has no entry for, prices out as
 * NaN -- and every comparison with NaN is false, so an affordability test alone would
 * pass and then subtract NaN from the crew, which is the one number the whole day is
 * measured in. Refuse it as the unaffordable ground it is.
 */
export function cutRefusal(world, fire, index) {
  const cost = cutCostMetres(world.fuel[index]);
  if (!Number.isFinite(cost) || isBlack(world, index)) return CUT.BARREN;
  if (fire && fire.state[index] === BURNING) return CUT.ON_FIRE;
  return null;
}

/**
 * What one cell of cooled edge costs the crew, in metres of line.
 *
 * Flat, and deliberately not `cutCostMetres`: that price list is the price of *felling* -- grass
 * a swathe, heath a machete, forest a chain and a day -- and the mop fells nothing. A cell of
 * edge is a cell of walking and swatting whatever it grows, in grass or in forest, and putting
 * the felling price on it made the tool unusable in exactly the fuel where lines fail: a dusk
 * scan of a crowning front found 106 cells cool enough and close enough to work, and the shift
 * could pay for 10 of them at 51 m a cell.
 */
export const MOP_COST_METRES = CELL;

/**
 * What the mop was asked to do, and what the model said.
 *
 * A finite choice with five answers, so it is an enum rather than a string: `app.js` counts
 * occurrences of these while a gesture is running and hands the tally to `Day.reportMop`, which
 * is the only place the words live.
 */
export const MOP = {
  COOLED: 'cooled',
  NOT_ALIGHT: 'not-alight',
  NO_EDGE: 'no-edge',
  TOO_HOT: 'too-hot',
  NO_CREW: 'no-crew',
};

/** How many of the valley's buildings are still standing, said so that one of them is one. */
export function standingSentence(saved, of) {
  return `${saved} of ${of} buildings ${saved === 1 ? 'is' : 'are'} standing`;
}

/**
 * Which the player has to be told, because before this morning's lightning there is only one
 * fire and it is not this morning's: it came through the night with them. Said about the hour
 * rather than the count, because both cards already give the count.
 */
/** Ground rounded to whole hectares, with the verb that agrees: "1 hectare has", not "have". */
function phrase(hectares) {
  const ha = hectares.toFixed(0);
  return ha === '1' ? '1 hectare has' : `${ha} hectares have`;
}

function woke(day) {
  return day.inherited > 0 && day.stuck
    ? [`You woke to ${day.inherited} ${day.inherited === 1 ? 'cell' : 'cells'} already alight from yesterday.`]
    : [];
}

/** Names in English: two take an "and", three take a comma and one. */
function named(list) {
  if (list.length <= 2) return list.join(' and ');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/**
 * The hour the day first gets dry enough for moisture to stop slowing the law at all.
 *
 * `moistureFactor` saturates once the fuel is at FMC_DRIEST, so the morning's slowness ends
 * at a time rather than fading out on a slope, and the time is the fact a player can act on:
 * cutting is cheap while the damp holds and the fire is fast afterwards. Walked off the
 * published curve at five-minute steps rather than written down, so a change to
 * `dayMoisture` moves every sentence and marker that quotes it. `null` when the day never
 * gets there -- a morning that stays damp has no such hour and the page must not invent one.
 */
export function dryHour(startHour, endHour, regime) {
  for (let hour = startHour; hour <= endHour; hour += 5 / 60) {
    if (moistureFactor(dayMoisture(hour, regime)) >= 1) return hour;
  }
  return null;
}

/** The damp factor below which the slowness is worth a sentence, on both the calm card and
 *  the burning one. Above three quarters the day has taken back enough speed that the line
 *  stops being about the fire in front of the player; at 0.99 it was reporting the weather
 *  as news. */
const DAMP_IS_NEWS = 0.75;

export class Day {
  constructor(world, { seed = 4, number = 1, seasonDays = SEASON_DAYS, inherited = 0, startHour = 9, endHour = 19, strike = { at: 10.3, cell: null }, regime = REGIMES.BLUE } = {}) {
    this.world = world;
    this.seed = seed;
    // Which kind of air the day is made of. It is held here rather than passed to each call
    // because the day is the thing that owns the weather: the pill, the strip, the plume, the
    // hour the damp lifts and the side of the valley the lightning lands on all have to be the
    // same regime, and a Day that carried two would print both.
    this.regime = regime;
    // Which day of the season this is. 1 is the day the page opens on, and every
    // sentence and seed in the game is chosen so that day 1 is the same day for everyone.
    this.number = number;
    // ...and the country is told, because the fire writes the stamp where it spends a cell
    // (`Fire.cool`) and it holds the world rather than the day. This is the only writer, so a
    // morning cannot run with the calendar still set to the one before it, which is what would
    // make the close's ash tint say the wrong thing about which afternoon took the ground.
    world.day = number;
    this.seasonDays = seasonDays;
    this.startHour = startHour;
    this.endHour = endHour;
    this.hour = startHour;
    this.weather = weatherAt(startHour, regime, seed);
    this.dryAt = dryHour(startHour, endHour, regime);
    this.table = buildTable(this.weather.fmc, this.weather);
    // A place that burned down yesterday is still down. The building belongs to the
    // valley (`world.homesteads`) and the day only borrows it: `lost` is read from the
    // record and written back to it, while `threat` and `flameMetres` are today's weather
    // about today's fire and start again every morning.
    this.houses = world.homesteads.map((h) => ({
      ...h, lost: h.lost, record: h, threat: false, flameMetres: null,
      // The hour it came down *today*, or null for a place that was already down when the
      // morning started. `lostHour` is what lets a read-back of an earlier hour draw the mill
      // standing at one o'clock and gone at four, which is the difference between a replay and a
      // picture of the present with a date stamped on it.
      lostHour: null,
    }));
    this.labour = LABOUR_START;
    // The crew's own history, and all the game needs of it: one entry every time the number
    // changes, so an hour that has gone by can be asked what the crew had in hand. `labour` alone
    // knows the end of the day, and reading the afternoon back without this would mean either
    // quoting the present at a past hour or keeping a recording of every tick for one figure.
    this.purse = [{ hour: startHour, labour: LABOUR_START }];
    this.cutMetres = 0;
    // Metres of crew spent cooling an edge rather than cutting one. Kept apart because the two
    // are different work on the ground: the line you cut is still there tomorrow, the cooled cell
    // is only not burning.
    this.moppedMetres = 0;
    this.tool = TOOLS.CUT;
    this.brush = 1;
    this.strike = strike;
    this.stuck = strike.cell === null;
    // Cells that were already alight when this morning began, which is what a fire carried
    // over from yesterday measures. Zero on day 1 and on any morning the front burnt itself
    // out by dusk; the card says which of the two the player is looking at.
    this.inherited = inherited;
    this.notes = [];
    // One step per note ever said, day after day. `app.js` shows the newest note on the map and
    // has to know when there is a *new* one: `notes` is capped at eight and unshifted, so its
    // length stops moving while the day keeps talking, and its order is newest-first.
    this.noteSeq = 0;
    this.outcome = null;
    // The hour the day stopped at, or null while it runs. A day stops for one of two reasons
    // and the difference is the afternoon's score: dusk arrives with a front still running, or
    // the last flame comes down early and the rest of the day is a walk across a decided map.
    // See `#settle`.
    this.settled = null;
    this.fire = null;
  }

  get wind() {
    return this.weather;
  }

  /** Spend the crew, and write down the hour it was spent at. */
  #spend(metres) {
    this.labour -= metres;
    this.purse.push({ hour: this.hour, labour: this.labour });
  }

  /** What the crew had in hand at `hour`. The purse is written at every spend and read backwards,
   *  so the answer is the number that stood from the last one until the next -- not an estimate of
   *  it, and not the present quoted at a past hour. */
  crewAt(hour) {
    for (let i = this.purse.length - 1; i >= 0; i -= 1) {
      if (this.purse[i].hour <= hour) return this.purse[i].labour;
    }
    return LABOUR_START;
  }

  /** The instruments `at` seconds into this morning: the hour, the air the day was given then, and
   *  the crew it had. The weather comes from the same `weatherAt` the day steps through, clamped
   *  the same way, so an afternoon read back is quoting the afternoon rather than a guess at it.
   *  What is *not* here is the flame: the model measures it while a cell burns and drops it when
   *  the cell cools, so an hour's flame length is gone and no reader here can bring it back. */
  reading(at) {
    const hour = this.startHour + at / 3600;
    return {
      hour,
      weather: weatherAt(Math.min(hour, this.endHour + 0.5), this.regime, this.seed),
      labour: this.crewAt(hour),
    };
  }

  /**
   * What one place has to have cleared around it today, and how much of that is still standing.
   *
   * This is the question the map cannot answer by looking at it, and it is the question a crew
   * has to answer before it spends anything. The standard is one rule, read from the same
   * arithmetic that decides whether the place burns: a cell of ground is a problem if the flame
   * its own fuel could carry in today's air, at a flame length and a half, reaches further than
   * the distance it would have to throw it. `standing` counts those cells; `cells` is the widest
   * such reach in whole cells, which is the figure the brush widths are compared against.
   *
   * Each offender is measured against its own fuel, at that fuel's full crop rather than what
   * is left of it, because a measure that read what remains would fall every time you cut. And
   * the count is honest in both directions in a way the earlier version was not: a place in the
   * middle of a cured paddock asks for nothing, because grass this side of four metres of flame
   * cannot reach a wall from one cell away, and a place with a block of heath against the fence
   * asks for exactly the trees that can. Nothing to fell reads **bare**, and bare is a proof
   * rather than a hope -- with no fuel inside reach there is no flame that can arrive.
   *
   * It is still a statement about ground, not a guarantee: a brand can come down on the section
   * itself, which is the one loss a clearance cannot answer, and the log says so when it does.
   */
  exposure(house) {
    return this.#clearanceFor(house);
  }

  /** `exposure`'s width, recomputed when the hour moves. */
  clearanceCells(house) {
    return this.#clearanceFor(house).cells;
  }

  /**
   * The air a clearance has to answer: the worst hour of this day's own forecast.
   *
   * The obligation is measured against the afternoon, not against the minute you look at. At
   * nine in the morning the damp holds a heath flame under one cell and every place in the
   * valley reads bare, which is perfectly true of 09:00 and useless as advice, because the
   * front that comes round at three will not be burning in nine o'clock air and the cutting has
   * to be done before you can see it. So the standard is set once, from the forecast the strip
   * under the map is drawn from, and it is the same number all day -- which is what makes it
   * something a crew can plan a day of work around.
   *
   * The fire itself is not measured this way. Whether a place is lost is decided against the
   * air at the moment the flame arrives, so a front that reaches a door in the damp of the
   * morning is answered by the damp, and one that arrives at four is answered by the four.
   */
  peakTable() {
    if (this.peak !== undefined) return this.peak;
    let worst = this.table;
    let top = -1;
    for (let hour = this.startHour; hour <= this.endHour + 0.5; hour += 0.25) {
      const w = weatherAt(hour, this.regime, this.seed);
      const table = buildTable(w.fmc, w);
      let biggest = 0;
      for (let k = 0; k < table.flame.length; k += 1) if (table.flame[k] > biggest) biggest = table.flame[k];
      if (biggest > top) {
        top = biggest;
        worst = table;
      }
    }
    this.peak = worst;
    return worst;
  }

  /**
   * One computation behind both of the two readers.
   *
   * Not cached. The wind half of the answer belongs to the day and is settled by `peakTable`,
   * so all that is left is a walk over the ground -- eighty-one cells of it -- and a count that
   * lags the crew's own stroke by a simulated minute is a worse readout than eighty-one table
   * lookups are an expense.
   */
  #clearanceFor(house) {
    const w = this.world;
    const offenders = [];
    let widest = 0;
    let cost = 0;
    for (let dy = -CLEARANCE_LOOKOUT; dy <= CLEARANCE_LOOKOUT; dy += 1) {
      for (let dx = -CLEARANCE_LOOKOUT; dx <= CLEARANCE_LOOKOUT; dx += 1) {
        // The building's own yard is not fuel anybody can fell. It is also now genuinely bare
        // ground in the world, which `makeWorld` arranges; this skip is the same statement
        // made in the arithmetic rather than a dependency on the grid's contents.
        if (dx === 0 && dy === 0) continue;
        const x = house.x + dx;
        const y = house.y + dy;
        if (x < 0 || y < 0 || x >= w.cols || y >= w.rows) continue;
        const j = y * w.cols + x;
        if (w.fuel[j] === FUEL.BARREN || w.load[j] <= 0) continue;
        const reach = BREAK_FLAME_LENGTHS
          * this.peakTable().at(w.fuel[j], w.site[j], CONSUMABLE_LOAD[w.fuel[j]]).flame;
        if (reach < Math.hypot(dx, dy) * CELL) continue;
        offenders.push(j);
        if (reach > widest) widest = reach;
        // What felling this cell costs, added up: the row under a name is worth reading
        // against the crew pill only if it is priced in the crew's own units. Two places can
        // both ask for eight cells and one of them can be grass and the other forest, and the
        // difference is the difference between an hour and a season.
        cost += cutCostMetres(w.fuel[j]);
      }
    }
    // `offenders` is the same list `standing` counts, in the order the walk finds it. The row
    // beside the map used to stop at the count, which left the player to find seven cells of
    // heath inside a ring drawn six pixels across; the rule already knows which cells they are,
    // so the count is now a list and the page can put it under a finger.
    return { cells: Math.max(1, Math.ceil(widest / CELL)), standing: offenders.length, cost, offenders };
  }

  say(hour, text, tone = TONES.INFO) {
    this.notes.unshift({ hour, text, tone });
    if (this.notes.length > 8) this.notes.pop();
    this.noteSeq += 1;
  }

  /**
   * Advance the day by `dt` seconds, with the fire stepping alongside.
   *
   * The weather is re-read from the same functions the forecast strip is drawn from, so
   * a gust the forecast promised is a gust the fire gets.
   */
  step(dt, fire) {
    this.fire = fire;
    const before = this.hour;
    this.hour += dt / 3600;
    this.weather = weatherAt(Math.min(this.hour, this.endHour + 0.5), this.regime, this.seed);
    this.table = buildTable(this.weather.fmc, this.weather);

    if (this.stuck && this.hour >= this.strike.at) {
      this.stuck = false;
      const cell = this.strike.cell === null ? pickStrike(this.world, this.regime) : this.strike.cell;
      this.strike.cell = cell;
      if (fire.ignite(cell, this.table)) {
        this.say(this.hour, `lightning ${metresFrom(cell, this.world)} \u2014 the day starts`, TONES.WARN);
      } else {
        // The only honest thing a strike can do on ground with nothing left to burn: go
        // out. It is worth saying, because on a later day of the season it is the reward
        // for having burnt the country out in front of the fire yesterday.
        this.say(this.hour, `lightning ${metresFrom(cell, this.world)} \u2014 and went out, with nothing on the ground to catch it`);
      }
    }

    this.#houses(fire);

    for (const [a, b] of [[12, 13], [15, 16]]) {
      if (before < a && this.hour >= a) this.say(this.hour, crossingWind(this.world, this.weather));
      void b;
    }

    this.#settle(fire);
  }

  /**
   * Which buildings are gone, and which are about to be.
   *
   * One rule, and it is the same arithmetic the width readout prints: the place is lost when
   * some alight cell near it stands on fuel that could carry a flame which, at a flame length
   * and a half, reaches the door. Read off that cell's own fuel rather than off the biggest
   * flame anywhere in the valley -- a crown fire two kilometres away is not what burns a
   * kitchen down, and a width that a burning cell two fields over can defeat is not a width,
   * it is a lottery. The number under a name on the map is now the same number that decides
   * whether the place stands, which is the only way the page can tell a crew to cut it and
   * mean it.
   *
   * Brands need no rule of their own. An ember that lands on ground you have cut goes out,
   * which is what clearing to the door is for; an ember that lands on fuel catches it, and
   * that cell is then an alight cell inside your line, which this rule answers on its own
   * terms -- and `fire.caught` says which death was that one, so the log can name it.
   */
  #houses(fire) {
    const w = this.world;
    for (const house of this.houses) {
      // Metres, at this door, in today's air: `exposure`'s width, so the amber ring and the
      // figure under the name are one quantity and can never drift apart.
      const clearance = this.clearanceCells(house) * CELL;
      const watch = Math.max(1, Math.ceil((clearance * THREAT_LOOKAHEAD) / CELL));
      let nearest = Infinity;
      let reached = null;
      for (let dy = -watch; dy <= watch; dy += 1) {
        for (let dx = -watch; dx <= watch; dx += 1) {
          const x = house.x + dx;
          const y = house.y + dy;
          if (x < 0 || y < 0 || x >= w.cols || y >= w.rows) continue;
          const j = y * w.cols + x;
          if (fire.state[j] !== BURNING) continue;
          const metres = Math.hypot(dx, dy) * CELL;
          if (metres < nearest) nearest = metres;
          // The flame standing at the edge of a gap is the fuel's own, held for the whole of
          // that fuel's burn -- `fire.flame[j]` has already fallen on a cell that lit an hour
          // ago. The front's own gap rule uses this same term, which is the point: a line that
          // stops the front also keeps the flame off the house, by one arithmetic.
          const reach = BREAK_FLAME_LENGTHS * this.table.at(w.fuel[j], w.site[j], w.load[j]).flame;
          if (metres <= reach && (reached === null || reach - metres > reached.margin)) {
            reached = { metres, margin: reach - metres, brand: fire.caught[j] === 1 };
          }
        }
      }
      house.flameMetres = nearest === Infinity ? null : Math.round(nearest);
      house.threat = !house.lost && nearest <= clearance * THREAT_LOOKAHEAD;
      if (house.lost) continue;
      // Ember attack on the building itself. The section is a yard, so no front can cross it
      // and no strike can light it; what can still arrive is a brand falling on the house --
      // gutters, a verandah, bark stacked against the fence -- and no width you can cut
      // answers that. It is rare because the target is one cell, not because the model looks
      // the other way: every brand the front lifts is recorded where it came down.
      let direct = false;
      const section = house.y * w.cols + house.x;
      for (const j of fire.brandLands) {
        if (j === section) {
          direct = true;
          break;
        }
      }
      if (direct) {
        this.#loseHouse(house, 'a brand came down on the section itself and the house took it');
      } else if (reached !== null) {
        this.#loseHouse(house, reached.brand
          ? `a brand came down ${Math.round(reached.metres)} m away, inside your line, and took hold`
          : `the flame reached it across ${Math.round(reached.metres)} m of ground`);
      }
    }
  }

  /**
   * Buildings the valley still has.
   *
   * Read off today's copy of the record, which carries yesterday's losses: `houses` is the
   * valley's buildings for the whole season, and only `threat` and `flameMetres` are fresh
   * each morning.
   */
  standing() {
    let count = 0;
    for (const h of this.houses) {
      if (!h.lost) count += 1;
    }
    return count;
  }

  /**
   * Whether the only move left is to start the country again.
   *
   * Three ways: the season has run its days, nothing is left that a crew could defend, or the
   * country itself has gone past the point where a fire could run in it. The last two end it
   * early because four more mornings of an empty valley are not a losing position, they are an
   * absent one -- and the measurement is the shipped valley left alone, where one afternoon
   * takes 707 ha of 742. Days three to seven of that calendar have a paddock to work with.
   */
  seasonOver() {
    return this.number >= this.seasonDays || this.standing() === 0 || this.countrySpent();
  }

  /**
   * Whether there is enough left standing for an afternoon of fire.
   *
   * Eight per cent is the line, and it is a statement about fragmentation rather than about
   * scarcity: below it the remaining fuel is scattered in patches too small and too broken to
   * give a crew something to answer, which is the difference between a bad day and no day.
   */
  countrySpent() {
    // A full pass of the grid, once per call and twice a frame at most, which is 33,000
    // comparisons: cheap next to the fire's own eight-neighbour exchange.
    return isSpent(countryStanding(this.world));
  }

  /**
   * What the button that moves the season on has to be called, in the day's own words.
   *
   * The card under the map tells the player to press it, so the two cannot disagree about
   * its name -- which is also why the label lives here rather than in the click handler.
   *
   * One label whether or not the clock is still running, because one press does one thing: it
   * moves on. Pressing mid-day abandons a day that is going badly, which is what a bad
   * forecast is for, so the button must not claim that only finished days count.
   */
  nextLabel() {
    return this.seasonOver() ? 'New season' : 'Next day';
  }

  /**
   * The band's line for the hours after a day has stopped, and `''` when the season is closed.
   *
   * Empty is a real answer: the close puts its own sentence over the valley in the plate, so the
   * band stands down rather than competing with it for the same edge. One place writes the
   * sentence, because three cards used to be able to say three things about the same afternoon.
   */
  get bandOver() {
    return this.seasonOver() ? '' : `The afternoon is over \u2014 press ${this.nextLabel()}.`;
  }

  /**
   * Hectares the valley has already been through this season.
   *
   * Ground with no stock left that nobody cut. It is a count rather than a tally, because
   * the tally belongs to one fire and this belongs to the country: the front that made the
   * scar may have been yesterday's, and the line that stops the next one may be its edge.
   */
  burntOutHa() {
    const { fuel, load, cut } = this.world;
    let cells = 0;
    for (let i = 0; i < load.length; i += 1) {
      // Bare rock has no stock either, and never had any: the sentence this feeds is about
      // ground that *used to carry a fire*, so the valley's rock has to be asked separately.
      // Measured on the shipped day: including it, a one-day season reported 743 ha -- the
      // whole map, to the hectare -- against the 694 the fire actually took.
      if (fuel[i] !== FUEL.BARREN && load[i] <= 0 && cut[i] !== 1) cells += 1;
    }
    return (cells * CELL * CELL) / 10000;
  }

  /**
   * The morning sentence on day 2 and later: what the country remembers.
   *
   * Both halves come out of the valley rather than out of today's fire -- hectares of ground
   * with no stock left that nobody cut, and the buildings the record says are down -- so the
   * page cannot promise a fresh start the model has not given. Day 1 has nothing to remember
   * and the caller does not ask.
   */
  memoryLine() {
    const gone = this.houses.filter((h) => h.lost).map((h) => h.name);
    const loss = gone.length === 0
      ? 'every building is still standing'
      : `${named(gone)} ${gone.length === 1 ? 'is' : 'are'} still down`;
    return `Day ${this.number} of the season: ${this.burntOutHa().toFixed(0)} ha has burnt already, and ${loss}.`;
  }

  /**
   * Stop the afternoon when there is no afternoon left in it.
   *
   * Two ways a day ends. Dusk is the one the clock knows about. The other is the one the clock
   * used to ignore: on the shipped valley, doing nothing, the last flame is down at about
   * 15:04 with 283 ha gone, and the page then ran four more hours over country nothing could
   * burn -- while the card under the clock spent them telling the player to cut a line, because
   * the hour had not reached 19:00 and so the day was nominally still in hand.
   *
   * The condition is the model's own, not a timer: the lightning has found the ridge (`stuck`
   * is false once it has -- and a strike onto spent ground that goes out at once is a settled
   * day too, which is the reward for burning the country out in front of the fire yesterday),
   * and nothing is alight. A fire that is out cannot lift a brand, and brands are the only way
   * a cell lights from here, so this is not a pause. What the crew can still do after it is
   * prepare tomorrow, exactly as it can at dusk.
   */
  #settle(fire) {
    if (this.outcome !== null) return;
    const done = !this.stuck && fire.tally().alight === 0;
    if (!done && this.hour < this.endHour) return;
    if (done && this.hour < this.endHour) {
      this.say(this.hour, `the last flame is down at ${clock(this.hour)} \u2014 the afternoon is over`);
    }
    this.settled = this.hour;
    const saved = this.houses.filter((h) => !h.lost).length;
    this.outcome = { saved, of: this.houses.length, hectares: fire.tally().hectares };
  }

  /**
   * What a stopped clock means, in the words both dusk cards can use.
   *
   * Which card the player is reading at 19:00 depends on whether the fire happens to be
   * flaming, and the same two facts have to reach them either way: what the button is called,
   * and whether the fire comes into tomorrow with them. It is not a thing this game can be
   * coy about -- leaving a front alight at dusk is a decision, and pressing Next day mid-
   * afternoon is a way of making one without saying so.
   */
  duskLine(fire) {
    if (this.seasonOver()) return `The season is over.${this.closeControls()}`;
    const alight = fire.tally().alight;
    if (alight > 0) {
      return `Still alight on ${alight} ${alight === 1 ? 'cell' : 'cells'} at dusk. Press ${this.nextLabel()} and it will be burning at 09:00.`;
    }
    // Said at the hour it happened, because the hour is the news. Finishing at a quarter past
    // three is what holding the valley looks like, and a card that only ever says "today"
    // leaves the player wondering whether the afternoon was won or merely ran out.
    if (this.settled !== null && this.settled < this.endHour) {
      // A still afternoon is not an afternoon that finished early. "Done at 10:58, about 8 hours
      // before dusk" invites somebody to wait for a second fire the air will not raise, and
      // leaves a whole shift with nothing to think about. What those hours are worth is
      // measured in `tests/season.test.mjs`: a day of torching took 240 ha off the afternoon
      // that followed it, which is the largest lever in the season and was never mentioned.
      if (this.stillDay) {
        return `Nothing is coming behind that: the air never got dry today. A still afternoon is the one you can use \u2014 light what you want gone with the torch and it creeps instead of running, with the mop behind it. Ground you burn off today is ground tomorrow's wind has nothing to take. Press ${this.nextLabel()} for another forecast over the same valley.`;
      }
      const spare = this.endHour - this.settled;
      const early = spare >= 1 ? `about ${Math.round(spare)} hours before dusk` : 'just before dusk';
      return `The fire was done at ${clock(this.settled)}, ${early}. Press ${this.nextLabel()} for another forecast over the same valley.`;
    }
    return `The fire is done for today. Press ${this.nextLabel()} for another forecast over the same valley.`;
  }

  /**
   * Whether today's air can carry a fire at all.
   *
   * Not a nickname for one of the three weathers but a reading off the law: `dryAt` is the hour
   * the damp gets low enough for moisture to stop slowing spread, and an afternoon that never
   * reaches it never gets a fire that runs. Measured on the shipped valley, doing nothing: the
   * inversion takes **0.0 ha**, peaks at one cell alight and is down at 10:58 -- eight hours of
   * clock over a map with nothing on it -- where the blue day takes 283 ha and the norsequaller
   * 424. Every sentence about what to do with a still day hangs off this one number.
   */
  get stillDay() {
    return this.dryAt === null;
  }

  /** How a closed season ends its sentence: the controls it needs named, in the words they wear.
   *
   *  Two sentences close a season and the player cannot choose which one they get -- it depends
   *  on whether the fire happens to be flaming at 19:00 -- so both end here. The card is the only
   *  place the season's last line is said, and a control nobody is told about is a control nobody
   *  presses: the walk is named only when `walkableMornings` would have drawn the button, which is
   *  the same rule `app.js` uses to draw it.
   */
  closeControls() {
    const walk = walkableMornings(this.world).length > 0
      ? ` Press ${MORNINGS_LABEL} to see which afternoon took which ground.`
      : '';
    return `${walk} Press ${this.nextLabel()} to start the valley again.`;
  }

  /**
   * What a finished season is worth, in the two numbers the country keeps.
   *
   * The days counted are the days played, not `seasonDays`: a season that ended with the last
   * building down on day 4 was four days long, and saying seven would round away the
   * player's own defeat.
   */
  seasonSentence() {
    // The building count belongs to the line under this one, which the readout writes from
    // the day's own outcome; repeating it here would be the same number in two voices.
    const why = this.standing() === 0
      ? 'Nothing in the valley is left to defend.'
      : this.countrySpent()
        ? 'The country is spent. There is not enough fuel left standing for another afternoon of fire.'
        : `Day ${this.number} is the last of the season.`;
    // On a one-day season the season total and the day total are the same measurement, and
    // saying it twice reads as two facts. It is worth its own clause from day 2 onward.
    const total = this.number > 1
      ? ` ${this.burntOutHa().toFixed(0)} ha has burnt in ${this.number} ${this.number === 1 ? 'day' : 'days'}.`
      : '';
    return `${why}${total}${this.closeControls()}`;
  }

  /**
   * What the season left, from one pass over the country.
   *
   * Two axes, because a season can fail on either: the doors and the country. `HOLD` is the valley
   * still being a valley -- something on its legs, and stock enough for a front to run in. `THIN`
   * is doors over a country burnt down to patches, which is the ending `seasonOver` calls empty.
   * `GONE` is no door left whatever the country holds, since a valley with nothing to defend has
   * ended however much grass is standing.
   *
   * Both tests are the model's own numbers -- the buildings on their legs, and the spent threshold
   * that already ends the season -- so there is no score to tune here and no way for the card to
   * praise a run the valley disputes. Meaningful at the close only: mid-season every door is up
   * and the country is above the line, and the page asks inside `seasonOver`.
   */
  seasonOutcome() {
    const country = countryStanding(this.world);
    const kept = this.standing();
    const spent = isSpent(country);
    const outcome = kept === 0 ? OUTCOME.GONE : spent ? OUTCOME.THIN : OUTCOME.HOLD;
    return { outcome, kept, houses: this.houses.length, country, spent };
  }

  /**
   * The close in one line: what is still standing, and what is still left to burn.
   *
   * Four shapes rather than one template, because either half can be the news and the sentence has
   * to lead with the true one: doors over a spent country is not the position doors over a living
   * one describes, and at nought per cent there is no stock left to quote, so "0% still carries
   * fuel" would be reading out a store that is not there. The door count belongs here even though
   * the day's own line counts doors, because they are two measurements -- that one is how the last
   * afternoon ended, this one is the season's, and on a season cut short they differ by whatever
   * the final day took. The country share is new to the close either way: the ledger counts what
   * each day cost and never what the valley still holds.
   */
  verdictLine() {
    const { kept, houses, country, spent } = this.seasonOutcome();
    const perCent = Math.round(100 * country.fraction);
    if (kept === 0) {
      return spent
        ? 'Nothing left standing, and nothing left to burn.'
        : `Nothing left standing, and ${perCent}% of the country still carries fuel.`;
    }
    return spent
      ? `${kept} of ${houses} places still standing, and the country is spent — `
        + `${perCent}% left to carry a fire.`
      : `${kept} of ${houses} places still standing, and ${perCent}% of the country `
        + 'still carries fuel.';
  }

  /** Burn a building down, in the valley as well as in the day. */
  #loseHouse(house, how) {
    house.lost = true;
    house.lostHour = this.hour;
    house.record.lost = true;
    house.threat = false;
    this.say(this.hour, `${house.name} is alight \u2014 ${how}`, TONES.BAD);
  }

  /**
   * Fell one cell of line.
   *
   * Returns what it charged -- metres of line, which is what the readout counts -- and the
   * reason it refused when it charged nothing. Cutting is the thing the player does most, and
   * the labour line used to be the only thing that said no. Now there are three, and the one
   * that matters is `ON_FIRE`.
   *
   * A crew cannot fell into a flame, and a line cut under a fire is not a line: the crowns
   * reach over it, the ground beside it is already alight, and the trees were standing to
   * shade the mineral soil rather than to burn in place. Before this rule the shipped page
   * let a drag through a young fire put the fire out -- measured on the valley as it ships,
   * an idealised crew cutting every alight cell from 11:00 spent 255 m of a 520 m shift and
   * the day ended at 0.0 ha where the same day left alone ends at 25.4 ha. That is not the
   * game this page says it is, and the sentence in the header of this file -- you cannot put a
   * fire out with a hand crew -- was the sentence the mechanics contradicted. The mop is what
   * the crew can do to ground that is alight, and only once that ground has flame down.
   */
  cutAt(index, fire) {
    const w = this.world;
    const refusal = cutRefusal(w, fire, index);
    if (refusal !== null) return { reason: refusal, metres: 0 };
    const cost = cutCostMetres(w.fuel[index]);
    if (cost > this.labour) return { reason: CUT.NO_CREW, metres: 0 };
    w.cut[index] = 1;
    w.fuel[index] = FUEL.BARREN;
    // The crop goes with it: a line is ground with nothing on it to carry a fire, which is
    // the same reason a burn scar stops one, and the model says so in one place (`load`).
    w.load[index] = 0;
    this.#spend(cost);
    this.cutMetres += CELL;
    return { reason: CUT.OPENED, metres: CELL };
  }

  /** Light it: the other tool, and the one that can win the day or lose the farm. */
  igniteAt(index, fire) {
    return fire.ignite(index, this.table);
  }

  /**
   * Cool one cell of an edge the crew is standing next to.
   *
   * Mopping up -- the third thing you can do to this valley, and the only one that does not
   * change what the ground is. A cell that is alight beside black ground is finishing anyway;
   * the swatter takes the last minutes off it, so it stops lighting the ground next to it and is
   * not still alight when you wake up tomorrow. It costs `MOP_COST_METRES` a cell, and that is
   * the decision the tool exists to make: a cell cooled is a cell of line not cut.
   *
   * Four refusals, each one something a crew boss says out loud:
   *   `NOT_ALIGHT` -- there is nothing down there to cool;
   *   `NO_EDGE` -- it does not touch black ground, and you work a mop from the line or from the
   *     scar, never from the middle of standing fuel;
   *   `TOO_HOT` -- the flame it is standing is over `HAND_FLAME_MAX`, and you would be burned;
   *   `NO_CREW` -- the shift is spent.
   *
   * The two refusals that shape the tool are the last two, and both are the reason it is not a
   * way to win: you cannot mop a head fire (its own flame is over the limit, and a crowning
   * forest stands 12 m), and you cannot mop the leading edge of one at all, because the ground
   * in front of it is standing fuel and there is nowhere to stand. What the mop is good for is
   * ground that has already been through -- the strip along the inside of your line, the flank
   * where the front has come round to the black -- and the damp of the morning, when even a
   * fresh grass cell stands a flame under the limit and an hour with the swatter buys ground the
   * same hour with a saw cannot reach.
   *
   * Note what is NOT a reason: brands. `fire.js` lifts them from a cell with an 8 m flame, which
   * is above `HAND_FLAME_MAX`, so no cell this tool will touch was ever going to throw one.
   */
  mopAt(index, fire) {
    // An index that is not a cell looks up `undefined` in the state array, which is not BURNING,
    // so the bogus index is refused by the first test here. `cutAt` cannot borrow that trick: it
    // is the price list it has to guard, and every comparison with the NaN a bad lookup returns
    // is false, which is how it once charged a crew for ground nobody opened.
    if (!fire || fire.state[index] !== BURNING) return { reason: MOP.NOT_ALIGHT, metres: 0 };
    const flame = fire.flame[index];
    // Refused before the edge is even looked at: a crew walked up to a 12 m flame to discover it
    // is not on an edge has still been walked up to a 12 m flame.
    if (flame > HAND_FLAME_MAX) return { reason: MOP.TOO_HOT, metres: 0, flame };
    if (!onBlackEdge(fire, this.world, index)) return { reason: MOP.NO_EDGE, metres: 0, flame };
    if (MOP_COST_METRES > this.labour) return { reason: MOP.NO_CREW, metres: 0, flame };
    this.#spend(MOP_COST_METRES);
    this.moppedMetres += MOP_COST_METRES;
    fire.cool(index);
    return { reason: MOP.COOLED, metres: MOP_COST_METRES, flame };
  }

  /**
   * What a drag with the saw was told, once per gesture rather than once per cell.
   *
   * Only the refusals come here: a line that opened is drawn on the map a frame later, and a
   * note about ground that visibly changed is noise. `BARREN` is not reported either -- dragging
   * across the rock outcrops and back over yesterday's line is something a player does while
   * thinking, and the last thing that needs doing is telling them about it.
   */
  reportCut(counts, label = 'cutting') {
    const parts = [];
    const hot = counts.get(CUT.ON_FIRE) ?? 0;
    if (hot > 0) parts.push(`${hot} ${hot === 1 ? 'cell was' : 'cells were'} alight, and a crew does not fell into a fire`);
    if ((counts.get(CUT.NO_CREW) ?? 0) > 0) parts.push('the crew has nothing left today');
    if (parts.length === 0) return false;
    this.say(this.hour, `${label}: ${parts.join('; ')}`, TONES.WARN);
    return true;
  }

  /**
   * What one gesture with the mop did, said once rather than once per cell.
   *
   * A drag samples every cell it crosses and the brush is a disc, so the pass that cools three
   * cells can also be refused on eleven. One line for one gesture, in the order a crew boss
   * reports it: what got done, then why the rest did not. The refusals are said because a tool
   * that does nothing silently is indistinguishable from a broken tool, which is the failure this
   * page can most easily fall into; the `NOT_ALIGHT` count is left out of a mixed report, where
   * tapping the edge of the fire necessarily grazes cold ground, and said on its own when it is
   * the whole of the gesture.
   */
  reportMop(counts) {
    const cooled = counts.get(MOP.COOLED) ?? 0;
    const parts = [];
    if (cooled > 0) parts.push(`${cooled} ${cooled === 1 ? 'cell' : 'cells'} of edge cooled`);
    const hot = counts.get(MOP.TOO_HOT) ?? 0;
    if (hot > 0) parts.push(`${hot} ${hot === 1 ? 'cell too' : 'cells too'} hot to stand beside`);
    const noEdge = counts.get(MOP.NO_EDGE) ?? 0;
    if (noEdge > 0) parts.push(`${noEdge} not on an edge you can work from`);
    const noCrew = counts.get(MOP.NO_CREW) ?? 0;
    if (noCrew > 0) parts.push(`${noCrew} beyond what the crew has left`);
    if (parts.length === 0 && (counts.get(MOP.NOT_ALIGHT) ?? 0) > 0) parts.push('nothing was alight there');
    if (parts.length === 0) return false;
    // Work done and nothing refused is the one good answer in this set, and it reads like one.
    const clean = cooled > 0 && parts.length === 1;
    this.say(this.hour, `mopping up: ${parts.join(', ')}`,
      clean ? TONES.INFO : TONES.WARN);
    return true;
  }

  /**
   * The sentence at the foot of the map.
   *
   * Built from the numbers the model is using at this instant, in the order a reader
   * needs them: what the air is doing, what the fire is therefore doing, and what that
   * means for the buildings.
   */
  advisory(fire) {
    const w = this.world;
    const t = fire.tally();
    const windKmh = this.weather.speed * 3.6;
    const windText = `${windNameOf(this.weather.degrees)} at ${Math.round(windKmh)} km/h`;
    const moisture = Math.round(this.weather.fmc * 100);
    // How much of its dry-ground speed this moisture leaves a fire. One number, read twice:
    // the calm card says it about the ground, the burning card about the fire in front.
    const hold = moistureFactor(this.weather.fmc);
    if (t.alight === 0) {
      return {
        hour: clock(this.hour),
        tone: 'calm',
        // The same three decisions as the line below, in about a fifth of the words, for the band
        // that sits on the country when the glass is too short for this card. Truncating the card
        // would print half a claim, so the short form is written here rather than cut later;
        // `tests/day.test.mjs` walks every hour of a day and asserts the two agree about which of
        // these cases is the news.
        brief: this.outcome !== null
          ? this.bandOver
          : this.hour < this.strike.at
            ? (this.stillDay
              ? `Lightning around ${clock(this.strike.at)} \u2014 air this still will not let it run.`
              : `Lightning on the high ground around ${clock(this.strike.at)} \u2014 cut your lines before it.`)
            : 'Drag to cut a line, torch to burn one back, mop from the black.',
        lines: [
          // Day 1 is the same day for everyone, so only later mornings have anything to
          // report about the season: what the last fire left, and the fact that the crew
          // arrives again regardless.
          ...(this.number > 1 ? [this.memoryLine()] : []),
          // The hour before the strike is the only one the crew can spend without a fire
          // running, and the page used to mark it with a time and nothing else. The damp is
          // why it is cheap, and the number is the law's own.
          `Nothing is alight. The air is ${windText} and the dead grass is at ${moisture} per cent${hold > 0 && hold < DAMP_IS_NEWS ? `, which holds a fire to about ${Math.round(hold * 100)} per cent of its afternoon speed` : ''}.`,
          // The day is over is not the hour to explain the drag. Two things are true on that
          // card: what it cost, which the card under this one says in numbers, and that the
          // button is still live, which is the only move left.
          this.outcome !== null
            ? (this.seasonOver() ? this.seasonSentence() : this.duskLine(fire))
            : this.hour < this.strike.at
              // The shipped card said "cut your lines before it" on a morning where the strike
              // was going to take 0.0 ha, which is a warning about a thing the air will not
              // permit. The strike is still the news -- it is the hour the day turns on -- but
              // what the player has to know is that it will not run.
              ? (this.stillDay
                ? `Lightning is expected around ${clock(this.strike.at)}, and air this still will not let it run: a strike lights, creeps, and is down inside the hour.`
                : `Lightning is expected on the high ground around ${clock(this.strike.at)}. Cut your lines before it.`)
              // The still day reaches this line for forty minutes and then settles, so the words
              // about what a still day is *for* live on the settled card instead -- see
              // `duskLine`, and `tests/season.test.mjs` for what those hours are worth.
              : 'Cut a line by dragging on the map. Light a backburn by tapping with the torch. Cool an edge with the mop, from the black.',
        ],
      };
    }
    const ros = metresPerMinute(fire.lastMaxROS);
    const flame = t.flame;
    const need = BREAK_FLAME_LENGTHS * flame;
    if (flame < SMOTHERING_FLAME) {
      // Alight, and going out where it stands. `lastMaxROS` is what the spread law gives
      // for the fuel that is alight, which is a statement about a fire with a flame; quoting
      // it here would put a number on the board that the map contradicts.
      return {
        hour: clock(this.hour),
        tone: 'ok',
        // Out where the fire is dying on its feet, the band's job is to say the ground is safe to
        // walk up to -- which is the difference between mopping and cutting -- and once the day
        // has stopped, to say where the next morning is.
        brief: this.outcome !== null ? this.bandOver
          : `${t.alight} ${t.alight === 1 ? 'cell is' : 'cells are'} still alight with no flame \u2014 cool enough to mop.`,
        lines: [
          ...woke(this),
          // The clause about lighting the ground beside it is not decoration. `flame[i]` is the
          // column a cell stands, and it is gone a tenth of the way through a grass cell's burn;
          // the cell keeps its BURNING state and goes on spreading at the rate its fuel gives for
          // the rest of it. Saying only "no flame" tells the player the fire is finished with that
          // ground, which is the opposite of what the board is about to do.
          // One cell is still a fire, out there on the map, more often than this sentence thinks.
          `The fire is burning out: ${t.alight} ${t.alight === 1 ? 'cell is' : 'cells are'} still alight with no flame standing. Ground like that still lights the ground next to it, and it is cool enough to work with the mop.`,
          `${phrase(t.hectares)} burnt, and ${standingSentence(this.houses.filter((h) => !h.lost).length, this.houses.length)}.`,
          ...(this.outcome !== null ? [this.duskLine(fire)] : []),
        ],
      };
    }
    const threat = nearestThreat(fire, this);
    const lines = woke(this);
    lines.push(`The head of the fire is running at ${ros.toFixed(0)} m/min with a ${flame.toFixed(0)} m flame${t.crowning ? ', in the crowns' : ''}.`);
    lines.push(`A line has to be ${need.toFixed(0)} m wide to hold it${need > 2 * CELL ? ' \u2014 more than one cell of the map' : '. You have ' + Math.round(this.labour) + ' m of crew left today.'}`);
    // The one sentence in this card about the hour rather than the front. The whole day is
    // shaped by it -- `weather.js` has always said the morning is the hour for cutting -- and
    // a player who does not know that spends the cheap hours watching. `hold > 0` because a
    // factor of nil asks for a ratio, and a fire with no rate is not slow, it is stopped.
    if (hold > 0 && hold < DAMP_IS_NEWS) {
      lines.push(`The damp in this ground holds it back: the same fuel at ${Math.round(FMC_DRIEST * 100)} per cent would carry it about ${Math.round(1 / hold)} times faster.`);
    }
    if (threat !== null) {
      // A head with a flame and no rate yet has no arrival time, and dividing by it printed
      // "about Infinity hours away" for the first minutes after every strike.
      lines.push(`${threat.house.name} is ${Math.round(threat.metres)} m downwind${!Number.isFinite(threat.minutes) ? ', and the head is not gaining on it yet' : threat.metres / 1000 > 0.15 ? `, about ${minutes(threat.minutes)} away at this rate` : ' and is in the fire now'}.`);
    } else {
      lines.push('Nothing worth saving is downwind of it.');
    }
    if (this.outcome !== null) lines.push(this.duskLine(fire));
    return { hour: clock(this.hour), tone: t.crowning ? 'bad' : ros > 10 ? 'warn' : 'ok', lines,
      // Width and a clock, in that order: the width is what a line has to be and the clock is
      // how long the nearest door has. Both numbers are the ones the card above is built from.
      brief: this.outcome !== null
        ? (this.seasonOver() ? '' : `Still alight \u2014 press ${this.nextLabel()} and it burns on.`)
        : threat === null ? `A ${need.toFixed(0)} m line would hold a ${flame.toFixed(0)} m flame.`
          : !Number.isFinite(threat.minutes)
            ? `${threat.house.name} is ${Math.round(threat.metres)} m downwind and not gaining yet.`
            : threat.metres / 1000 > 0.15
              ? `${threat.house.name} is about ${minutes(threat.minutes)} away \u2014 a ${need.toFixed(0)} m line would hold it.`
              : `${threat.house.name} is in the fire now \u2014 a ${need.toFixed(0)} m line would hold it.` };
  }
}

/**
 * Is this cell on an edge a crew can work from?
 *
 * Black is `isBlack` -- a line, a scar with its stock gone, bare rock. You mop from the black,
 * walking the line with the flame at your feet, so a cell ringed by standing fuel is not an edge
 * however small its flame is. Eight neighbours rather than four, because a crew on a line can
 * reach the corner of the cell beyond it.
 */
function onBlackEdge(fire, w, index) {
  const x = index % w.cols;
  const y = (index / w.cols) | 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w.cols || ny >= w.rows) continue;
      // The off-map edge is not black: the map is a window on a country, and fire at its edge
      // is not a fire anybody has contained.
      if (isBlack(w, ny * w.cols + nx)) return true;
    }
  }
  return false;
}

function minutes(seconds) {
  const m = seconds / 60;
  return m >= 90 ? `${(m / 60).toFixed(1)} hours` : `${Math.round(m)} min`;
}

/**
 * The building most likely to be lost, and how long the fire gives the crew.
 *
 * Straight-line distance along the wind from the nearest alight cell, which is what a
 * brigade on a radio actually says. It is not a prediction of the route: a fire bends
 * round a ridge, and the page says `at this rate` for exactly that reason.
 */
export function nearestThreat(fire, day) {
  const w = day.world;
  let best = null;
  for (const house of day.houses) {
    if (house.lost) continue;
    let nearest = Infinity;
    for (let i = 0; i < fire.state.length; i += 1) {
      if (fire.state[i] !== BURNING) continue;
      const dx = (i % w.cols) - house.x;
      const dy = ((i / w.cols) | 0) - house.y;
      const d = Math.hypot(dx, dy) * CELL;
      if (d < nearest) nearest = d;
      void dx;
      void dy;
    }
    // Only a fire upwind of the house is a threat to it.
    const downwind = downwindDistance(fire, house, day);
    if (downwind === null) continue;
    const eta = fire.lastMaxROS > 0 ? downwind / fire.lastMaxROS : Infinity;
    if (best === null || eta < best.minutes) best = { house, metres: downwind, minutes: eta, nearest };
  }
  return best;
}

function downwindDistance(fire, house, day) {
  const w = day.world;
  const wind = day.weather;
  let best = null;
  for (let i = 0; i < fire.state.length; i += 1) {
    if (fire.state[i] !== BURNING) continue;
    const x = i % w.cols;
    const y = (i / w.cols) | 0;
    const dx = house.x - x;
    const dy = house.y - y;
    const along = dx * wind.x + dy * wind.y;
    if (along <= 0) continue;
    const d = Math.hypot(dx, dy) * CELL;
    if (best === null || d < best) best = d;
  }
  return best;
}

/**
 * Where the strike came down, in the units a player is actually holding: what it landed on, how
 * high, and how far from the nearest place with a name on it.
 *
 * The valley is 3.3 km across and nobody playing it has a plan of the valley, which is what the
 * first version of this sentence assumed: "1545 m east and 2175 m south of the corner of the
 * map" gave the day's whole problem as two numbers nobody can read off a picture, while the three
 * places the day is really about are drawn on the map and named on it. Distance is rounded to
 * 10 m and the bearing to eight points because a cell is 15 m: anything finer is not a fact about
 * the ground. `tests/day.test.mjs` recomputes both from the cell geometry, so the words have to
 * agree with the map rather than with this function.
 */
function metresFrom(cell, world) {
  const x = cell % world.cols;
  const y = (cell / world.cols) | 0;
  let near = null;
  for (const place of world.homesteads) {
    const d = Math.hypot(x - place.x, y - place.y) * CELL;
    if (near === null || d < near.d) near = { place, d };
  }
  // +x is east and +y is south, so the eight-point reading is a claim about the picture.
  const dx = x - near.place.x;
  const dy = y - near.place.y;
  const bearing = Math.abs(dx) > 2 * Math.abs(dy) ? (dx > 0 ? 'east' : 'west')
    : Math.abs(dy) > 2 * Math.abs(dx) ? (dy > 0 ? 'south' : 'north')
    : `${dy < 0 ? 'north' : 'south'}${dx < 0 ? 'west' : 'east'}`;
  return `on the ${FUEL_NAME[world.fuel[cell]]} at ${Math.round(world.elev[cell])} m, `
    + `${Math.round(near.d / 10) * 10} m ${bearing} of ${near.place.name}`;
}

/**
 * Where the lightning comes down.
 *
 * High ground, forest if there is any, far enough from the buildings that the crew has an
 * hour rather than a minute, and on the side the afternoon wind will blow from. That last
 * condition is the game: a strike the wind carries away from every farm is a day with
 * nothing in it, and a strike on top of a farm is not a decision.
 */
function pickStrike(world, regime) {
  // The afternoon wind of *this* regime: a strike chosen against a blue day's southwesterly
  // would sit on the wrong shoulder of the valley on a norsequaller, which is the one condition
  // the placement exists to satisfy.
  const afternoon = weatherAt(16, regime, 1);
  let best = null;
  for (let y = 4; y < world.rows - 4; y += 1) {
    for (let x = 4; x < world.cols - 4; x += 1) {
      const i = y * world.cols + x;
      // A strike onto last week's burn usually goes out: there is nothing down there to
      // catch, and the model refuses the ignition for the same reason. Choosing it anyway
      // would hand the player a day with no fire as if it were luck.
      if (world.fuel[i] === FUEL.BARREN || world.load[i] <= 0) continue;
      let nearest = Infinity;
      for (const h of world.homesteads) {
        // Only ground the wind blows *from* counts: the projection of the house off the
        // cell along the wind has to be positive for that house to be a target.
        const dx = h.x - x;
        const dy = h.y - y;
        if (dx * afternoon.x + dy * afternoon.y <= 18) continue;
        nearest = Math.min(nearest, Math.hypot(dx, dy));
      }
      if (nearest === Infinity || nearest < 30) continue;
      const score = world.elev[i] / 500 + (world.fuel[i] === FUEL.FOREST ? 0.8 : 0)
        - Math.abs(nearest - 60) / 90;
      if (best === null || score > best.score) best = { i, score };
    }
  }
  return best === null ? Math.floor((world.rows / 2) * world.cols + world.cols * 0.2) : best.i;
}

function crossingWind(world, weather) {
  void world;
  return `the wind has come round to ${windNameOf(weather.degrees)} at ${Math.round(weather.speed * 3.6)} km/h, and the grass is down to ${Math.round(weather.fmc * 100)} per cent`;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

function windNameOf(degrees) {
  const d = ((degrees % 360) + 360) % 360;
  return `a ${POINTS[Math.round(d / 22.5) % 16]}`;
}
