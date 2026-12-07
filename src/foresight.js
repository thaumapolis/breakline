/*
 * What happens if you do nothing, run rather than guessed.
 *
 * The page can tell you what the front is doing now. The question you are actually asking is
 * where it will be in half an hour, and whether the line you are about to cut is ahead of it.
 * An estimate would be a second model with its own set of lies, so this runs the model the
 * valley already has -- same spread law, same forecast, same ember draw -- on a copy of the
 * country, and hands back where the copy got to.
 *
 * That is only worth the bytes if the copy cannot drift from the afternoon it came from, so
 * the claim is pinned by a test in `tests/foresight.test.mjs`: run the shadow thirty minutes,
 * run the real day the same thirty minutes, and the two fronts are the same cells.
 */
import { makeWorld } from './world.js';
import { advance, BURNT, BURNING, Fire } from './fire.js';
import { Day, nearestThreat } from './day.js';

/** How far one press looks, in minutes of fire time. */
export const LOOK_AHEAD_MINUTES = 30;

export class Foresight {
  /**
   * The shadow valley is regenerated from the live valley's own seed rather than copied
   * field by field: the terrain is whatever the generator makes, so re-deriving it is both
   * cheaper and more obviously the same ground than trusting a list of array names. Only the
   * three arrays the day writes are copied over, plus what fell down.
   */
  constructor(world, { fireSeed }) {
    this.world = makeWorld(world.seed, world.cols, world.rows);
    this.fire = new Fire(this.world, { seed: fireSeed });
    this.day = null;
    this.cols = world.cols;
    this.count = world.count;
    // Ground the shadow takes that was not already burnt or alight when the copy was made,
    // and the front standing where the run ends. These two are what the painter draws.
    this.wash = new Uint8Array(this.count);
    this.front = new Uint8Array(this.count);
    this.already = new Uint8Array(this.count);
    this.result = null;
    // Whether the lightning still had to come down when the copy was made, so the run can
    // say if it came down *inside* the picture rather than before it.
    this.strikePending = false;
  }

  /** Copy the live afternoon across: the ground, the fire, the clock, and the ember draw. */
  take(world, day, fire) {
    const w = this.world;
    w.fuel.set(world.fuel);
    w.load.set(world.load);
    w.cut.set(world.cut);
    for (let i = 0; i < w.homesteads.length; i += 1) {
      w.homesteads[i].lost = world.homesteads[i].lost;
    }

    const f = this.fire;
    f.state.set(fire.state);
    f.pre.set(fire.pre);
    f.age.set(fire.age);
    f.flame.set(fire.flame);
    f.crown.set(fire.crown);
    f.caught.fill(0);
    f.justLit.length = 0;
    f.burningCells.length = 0;
    f.brandLands.length = 0;
    f.burntArea = fire.burntArea;
    f.burningCount = fire.burningCount;
    f.lastMaxROS = fire.lastMaxROS;
    f.tickCarry = fire.tickCarry;
    f.spots = fire.spots;
    f.holds = fire.holds;
    f.spotting = fire.spotting;
    f.rng.setState(fire.rng.state());

    // A Day of the same seed and number replays the same forecast hour for hour, so the
    // shadow's weather is the live day's own future rather than a second forecast invented
    // for the picture. `stuck` and the strike cell carry across: lightning that has already
    // fallen must not fall again inside the preview.
    this.day = new Day(w, {
      seed: day.seed,
      number: day.number,
      seasonDays: day.seasonDays,
      startHour: day.startHour,
      endHour: day.endHour,
      inherited: day.inherited,
      strike: { at: day.strike.at, cell: day.strike.cell },
    });
    this.day.hour = day.hour;
    this.day.weather = day.weather;
    this.day.table = day.table;
    this.day.stuck = day.stuck;
    this.day.labour = day.labour;

    // What is already lost is not something the preview can offer you, and neither is the
    // ground already on fire: the picture is about what the next half hour *adds*.
    for (let i = 0; i < this.count; i += 1) {
      this.already[i] = fire.state[i] === BURNT || fire.state[i] === BURNING ? 1 : 0;
    }
    this.strikePending = day.stuck;
    this.stoodAt = this.day.houses.filter((h) => !h.lost).map((h) => h.name);
    this.haAt = fire.burntArea / 10000;
    return this;
  }

  /**
   * Run the copy `minutes` ahead and say what it cost.
   *
   * The horizon is clamped to dusk, because the forecast clamps there too and a projection
   * into the night would be a picture of a model this page does not have.
   *
   * A look taken before the strike carries the strike with it: `Day.step` is inside `advance`,
   * the copy's `stuck` and forecast are the live day's own, and the strike cell is chosen by
   * a scan of ground the copy has too -- so lightning that falls in the next half hour falls
   * inside the picture. `struck` names it when that happens, because without the clause the
   * page paints a front nobody lit and says nothing new burned.
   */
  project(minutes = LOOK_AHEAD_MINUTES) {
    const day = this.day;
    if (day === null) {
      throw new Error('Foresight.project before Foresight.take: there is no copied afternoon to run');
    }
    const span = Math.max(0, Math.min(minutes * 60, (day.endHour - day.hour) * 3600));
    advance(day, this.fire, span);

    const state = this.fire.state;
    for (let i = 0; i < this.count; i += 1) {
      this.wash[i] = state[i] === BURNT && this.already[i] === 0 ? 1 : 0;
      this.front[i] = state[i] === BURNING ? 1 : 0;
    }
    this.result = {
      minutes: span / 60,
      extraHa: this.fire.tally().hectares - this.haAt,
      lost: this.stoodAt.filter((name) => day.houses.some((h) => h.name === name && h.lost)),
      threat: nearestThreat(this.fire, day),
      crowning: this.fire.tally().crowning,
      struck: this.strikePending && day.stuck === false ? day.strike.cell : null,
    };
    this.day = null;
    return this.result;
  }
}
