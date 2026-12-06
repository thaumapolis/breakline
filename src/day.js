/*
 * The game, which is mostly arithmetic about the fire rather than rules of its own.
 *
 * A day is a forecast you can read and an hour of calm before it arrives. There is no
 * score for putting a fire out -- you cannot, not with a hand crew and no water -- so
 * the decision the whole page turns on is where the line goes and when you start
 * cutting it. Every number the interface shows is measured out of `fire.js` and the
 * weather, and every sentence is built from those numbers, so the page cannot say
 * something the simulation is not doing.
 */

import { CELL, FUEL } from './world.js';
import { BREAK_FLAME_LENGTHS, BURNT, BURNING, FMC_DRIEST, buildTable, metresPerMinute, moistureFactor } from './fire.js';
import { clock, dayMoisture, weatherAt } from './weather.js';

export const TOOLS = { CUT: 'cut', LIGHT: 'light' };

/** What a hand crew costs, per metre of line, in each fuel. The numbers are the ratio
 *  of the work: grass is a swathe, heath is a machete, forest is a chain and a day. */
const CUT_COST = { 0: 0.35, 1: 1, 2: 1.9, 3: 3.4 };

/** What one 15 m cell of this fuel costs the crew, in metres of line.
 *
 * Exported because the key under the map prints the same list, and a price the player is
 * charged must not be restated somewhere else -- `MAP_COLOURS` in `paint.js` exists for
 * the same reason about colours.
 */
export function cutCostMetres(fuelType) {
  return CUT_COST[fuelType] * CELL;
}

/** How far ahead of the reach a ring appears, as a multiple of that reach. Twenty is the
 *  distance the front can cross in the time it takes a crew to finish a line: at the top
 *  of the range the fire moves 24 m a minute and the reach is about 18 m, so the ring
 *  shows a house roughly 40 minutes before it burns and a crew about one line's work. */
const THREAT_LOOKAHEAD = 20;

/** What the crew can cut in a day, in metres of line.
 *
 *  There is no second wind in this number and no accrual while you wait, and that is the
 *  decision the game turns on: 520 m is enough to clear two of the three places properly,
 *  or to hold one of them for a long time with a wide line, and it is not enough to wall a
 *  3 km valley. A crew that spends it on the wrong hillside has nothing left at four
 *  o'clock, which is what a real crew has. */
export const LABOUR_START = 520;

/** How close a brand has to come down to a building for the building to take fire.
 *
 *  Sixty metres, which is much further than the flame reaches and much closer than a brand
 *  can fly. The gap is the point: a house does not burn because radiant heat arrived across
 *  ground you cleared -- it burns because embers collect in a gutter, a verandah or a pile
 *  of bark beside the fence, and a crowning fire in a north-westerly delivers them over the
 *  top of any line you can cut by hand. Clearing still matters, because it is what keeps
 *  the flame itself off the building; it is not a guarantee, and a game in which it were
 *  would be a game in which the fire was never the thing you had to answer. */
export const EMBER_RADIUS_METRES = 60;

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

/** How many of the valley's buildings are still standing, said so that one of them is one. */
export function standingSentence(saved, of) {
  return `${saved} of ${of} buildings ${saved === 1 ? 'is' : 'are'} standing`;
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
export function dryHour(startHour, endHour) {
  for (let hour = startHour; hour <= endHour; hour += 5 / 60) {
    if (moistureFactor(dayMoisture(hour)) >= 1) return hour;
  }
  return null;
}

/** The damp factor below which the slowness is worth a sentence, on both the calm card and
 *  the burning one. Above three quarters the day has taken back enough speed that the line
 *  stops being about the fire in front of the player; at 0.99 it was reporting the weather
 *  as news. */
const DAMP_IS_NEWS = 0.75;

export class Day {
  constructor(world, { seed = 4, startHour = 9, endHour = 19, strike = { at: 10.3, cell: null } } = {}) {
    this.world = world;
    this.seed = seed;
    this.startHour = startHour;
    this.endHour = endHour;
    this.hour = startHour;
    this.weather = weatherAt(startHour, seed);
    this.dryAt = dryHour(startHour, endHour);
    this.table = buildTable(this.weather.fmc, this.weather);
    this.houses = world.homesteads.map((h) => ({
      ...h, lost: false, threat: false, flameMetres: null,
    }));
    this.labour = LABOUR_START;
    this.cutMetres = 0;
    this.tool = TOOLS.CUT;
    this.brush = 1;
    this.strike = strike;
    this.stuck = strike.cell === null;
    this.notes = [];
    this.outcome = null;
    this.fire = null;
  }

  get wind() {
    return this.weather;
  }

  say(hour, text) {
    this.notes.unshift({ hour, text });
    if (this.notes.length > 8) this.notes.pop();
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
    this.weather = weatherAt(Math.min(this.hour, this.endHour + 0.5), this.seed);
    this.table = buildTable(this.weather.fmc, this.weather);

    if (this.stuck && this.hour >= this.strike.at) {
      this.stuck = false;
      const cell = this.strike.cell === null ? pickStrike(this.world) : this.strike.cell;
      this.strike.cell = cell;
      if (fire.ignite(cell, this.table)) {
        this.say(this.hour, `lightning ${metresFrom(cell, this.world)} -- the day starts`);
      }
    }

    this.#houses(fire);

    for (const [a, b] of [[12, 13], [15, 16]]) {
      if (before < a && this.hour >= a) this.say(this.hour, crossingWind(this.world, this.weather));
      void b;
    }

    if (this.hour >= this.endHour) {
      const saved = this.houses.filter((h) => !h.lost).length;
      this.outcome = { saved, of: this.houses.length, hectares: fire.tally().hectares };
    }
  }

  /**
   * Which buildings are gone, and which are about to be, and which of the two ways it
   * happens.
   *
   * A place is lost to the flame -- a burning cell inside the radiant reach, which is the
   * published break width and can be answered with a line -- or to an ember that came down
   * on it, which cannot. The two are said differently on the page, because the advice that
   * goes with them is different: one is a question of how wide your line is, and the other
   * is a question of how far away you got the fire.
   *
   * `threat` is the same pair at a distance, and the painter draws an amber ring for it.
   * It lives here rather than in the painter so the ring can never mean something looser
   * than the rule that actually burns the place down.
   */
  #houses(fire) {
    const w = this.world;
    const reach = radiantReach(fire, this.table);
    const watch = Math.max(1, Math.ceil((reach * THREAT_LOOKAHEAD) / CELL));
    for (const house of this.houses) {
      let nearest = Infinity;
      for (let dy = -watch; dy <= watch; dy += 1) {
        for (let dx = -watch; dx <= watch; dx += 1) {
          const x = house.x + dx;
          const y = house.y + dy;
          if (x < 0 || y < 0 || x >= w.cols || y >= w.rows) continue;
          if (fire.state[y * w.cols + x] !== BURNING) continue;
          const metres = Math.hypot(dx, dy) * CELL;
          if (metres < nearest) nearest = metres;
        }
      }
      let embers = Infinity;
      for (const j of fire.brandLands) {
        const metres = Math.hypot((j % w.cols) - house.x, ((j / w.cols) | 0) - house.y) * CELL;
        if (metres < embers) embers = metres;
      }
      house.flameMetres = nearest === Infinity ? null : Math.round(nearest);
      house.threat = !house.lost
        && (nearest <= reach * THREAT_LOOKAHEAD || embers < EMBER_RADIUS_METRES * THREAT_LOOKAHEAD);
      if (house.lost) continue;
      if (nearest <= reach) {
        house.lost = true;
        house.threat = false;
        this.say(this.hour, `${house.name} is alight -- the flame reached it across ${Math.round(nearest)} m of ground`);
      } else if (embers <= EMBER_RADIUS_METRES) {
        house.lost = true;
        house.threat = false;
        this.say(this.hour, `${house.name} is alight -- a brand came down ${Math.round(embers)} m away, over the top of your line`);
      }
    }
  }

  /**
   * Open ground in a disc around a cell.
   *
   * Returns the metres charged, or 0 when the crew cannot afford it or the ground was
   * already bare. Cutting is the only thing the player can do to the ground, and the
   * labour line is the only thing that says no.
   */
  cutAt(index, fire) {
    const w = this.world;
    const cost = cutCostMetres(w.fuel[index]);
    // An index that is not a cell, or a fuel the price list has no entry for, prices out
    // as NaN -- and every comparison with NaN is false, so the affordability test below
    // would pass and then subtract NaN from the crew, which is the one number the whole
    // day is measured in. Refuse it as the unaffordable ground it is.
    if (!Number.isFinite(cost) || w.fuel[index] === FUEL.BARREN || w.cut[index] === 1
      || cost > this.labour) return 0;
    w.cut[index] = 1;
    w.fuel[index] = FUEL.BARREN;
    // The crop goes with it: a line is ground with nothing on it to carry a fire, which is
    // the same reason a burn scar stops one, and the model says so in one place (`load`).
    w.load[index] = 0;
    this.labour -= cost;
    this.cutMetres += CELL;
    if (fire && fire.state[index] === BURNING) {
      fire.state[index] = BURNT;
      fire.flame[index] = 0;
    }
    return CELL;
  }

  /** Light it: the other tool, and the one that can win the day or lose the farm. */
  igniteAt(index, fire) {
    return fire.ignite(index, this.table);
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
        lines: [
          // The hour before the strike is the only one the crew can spend without a fire
          // running, and the page used to mark it with a time and nothing else. The damp is
          // why it is cheap, and the number is the law's own.
          `Nothing is alight. The air is ${windText} and the dead grass is at ${moisture} per cent${hold > 0 && hold < DAMP_IS_NEWS ? `, which holds a fire to about ${Math.round(hold * 100)} per cent of its afternoon speed` : ''}.`,
          // The day is over is not the hour to explain the drag. Two things are true on that
          // card: what it cost, which the card under this one says in numbers, and that the
          // button is still live, which is the only move left.
          this.outcome !== null
            ? 'The fire is done for today. Press New day for another forecast over the same valley.'
            : this.hour < this.strike.at
              ? `Lightning is expected on the high ground around ${clock(this.strike.at)}. Cut your lines before it.`
              : 'Cut a line by dragging on the map. Light a backburn by tapping with the torch.',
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
        lines: [
          `The fire is burning out: ${t.alight} cells are still alight and none of them has a flame to throw.`,
          `${t.hectares.toFixed(0)} hectares have burnt, and ${standingSentence(this.houses.filter((h) => !h.lost).length, this.houses.length)}.`,
        ],
      };
    }
    const threat = nearestThreat(fire, this);
    const lines = [];
    lines.push(`The head of the fire is running at ${ros.toFixed(0)} m/min with a ${flame.toFixed(0)} m flame${t.crowning ? ', in the crowns' : ''}.`);
    lines.push(`A line has to be ${need.toFixed(0)} m wide to hold it${need > 2 * CELL ? ' -- more than one cell of the map' : '. You have ' + Math.round(this.labour) + ' m of crew left today.'}`);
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
    return { hour: clock(this.hour), tone: t.crowning ? 'bad' : ros > 10 ? 'warn' : 'ok', lines };
  }
}

/** The furthest a flame anywhere in the fire can throw ignition heat. */
function radiantReach(fire, table) {
  void table;
  let biggest = 0;
  for (const f of fire.flame) if (f > biggest) biggest = f;
  return BREAK_FLAME_LENGTHS * biggest;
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
function nearestThreat(fire, day) {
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

function metresFrom(cell, world) {
  const x = cell % world.cols;
  const y = (cell / world.cols) | 0;
  return `on the ${world.fuel[cell] === FUEL.FOREST ? 'forest' : 'grass'} at ${Math.round(world.elev[cell])} m, ${Math.round(x * CELL)} m east and ${Math.round(y * CELL)} m south of the corner of the map`;
}

/**
 * Where the lightning comes down.
 *
 * High ground, forest if there is any, far enough from the buildings that the crew has an
 * hour rather than a minute, and on the side the afternoon wind will blow from. That last
 * condition is the game: a strike the wind carries away from every farm is a day with
 * nothing in it, and a strike on top of a farm is not a decision.
 */
function pickStrike(world) {
  const afternoon = weatherAt(16, 1);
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
