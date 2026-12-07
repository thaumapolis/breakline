/*
 * The look-ahead is only worth having if it is the same afternoon.
 *
 * `Foresight` runs the shipped model on a copy of the valley, so its promise is not "an
 * estimate, within a margin" -- it is "this is where the fire gets to, if you do nothing".
 * That is a testable identity rather than a claim of faith: run the copy thirty minutes, run
 * the real day the same thirty minutes, and the two must be standing on the same cells. If
 * the shadow's forecast, ember draw or sub-slicing ever drifts from the live afternoon's,
 * this goes red at the first differing cell instead of quietly showing a player a future that
 * was never theirs.
 */
import { CELL, CONSUMABLE_LOAD, FUEL, cutCostMetres, makeWorld } from '../src/world.js';
import { advance, BURNING, BURNT, Fire } from '../src/fire.js';
import { Day, LABOUR_START } from '../src/day.js';
import { Foresight, LOOK_AHEAD_MINUTES } from '../src/foresight.js';

let failures = 0;
let checks = 0;

function check(name, ok, detail) {
  checks += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`);
  if (!ok) failures += 1;
}

/** The shipped valley, the shipped day, run to the hour the page's figures are quoted at. */
const shipped = (toSeconds) => {
  const world = makeWorld(20261205, 220, 150);
  const day = new Day(world, { seed: 7 });
  const fire = new Fire(world, { seed: 13 });
  advance(day, fire, toSeconds);
  return { world, day, fire };
};

const count = (array, value) => array.reduce((n, v) => n + (v === value ? 1 : 0), 0);

console.log('');
console.log('the look-ahead is the afternoon, run early');
{
  const live = shipped(4.5 * 3600);
  const foresight = new Foresight(live.world, { fireSeed: 13 });
  foresight.take(live.world, live.day, live.fire);
  const said = foresight.project(LOOK_AHEAD_MINUTES);
  const fore = foresight.front;

  advance(live.day, live.fire, LOOK_AHEAD_MINUTES * 60);
  const real = live.fire.state;

  let first = -1;
  let differing = 0;
  for (let i = 0; i < real.length; i += 1) {
    const a = real[i] === BURNING ? 1 : 0;
    if (a !== fore[i]) {
      differing += 1;
      if (first < 0) first = i;
    }
  }
  check('the front the look painted is the front the day arrives at, cell for cell',
    differing === 0,
    `${count(fore, 1)} cells projected, ${count(real, BURNING)} alight after the same `
      + `${LOOK_AHEAD_MINUTES} min, ${differing} disagreeing`
      + (first < 0 ? '' : ` (first at x ${first % live.world.cols}, y ${(first / live.world.cols) | 0})`));
  check('and it counted the same ground, to the hectare it prints',
    Math.abs(foresight.fire.burntArea - live.fire.burntArea) < 1,
    `${foresight.fire.burntArea.toFixed(1)} ha in the copy against ${live.fire.burntArea.toFixed(1)} ha in the day`);
  check('and the look said how much of that was still standing when it was made',
    said.extraHa > 0 && said.minutes === LOOK_AHEAD_MINUTES,
    `${said.extraHa.toFixed(1)} ha more, over ${said.minutes} min`);
  check('and a look taken after the strike does not strike a second time',
    said.struck === null, `struck reports ${said.struck}`);
}

console.log('');
console.log('looking ahead cannot burn anything');
{
  const live = shipped(4.5 * 3600);
  const beforeState = live.fire.state.slice();
  const beforeFuel = live.world.fuel.slice();
  const beforeHa = live.fire.burntArea;
  const beforeHour = live.day.hour;
  const foresight = new Foresight(live.world, { fireSeed: 13 });
  foresight.take(live.world, live.day, live.fire);
  foresight.project(LOOK_AHEAD_MINUTES);
  let stateMoved = 0;
  for (let i = 0; i < beforeState.length; i += 1) {
    if (beforeState[i] !== live.fire.state[i]) stateMoved += 1;
  }
  let fuelMoved = 0;
  for (let i = 0; i < beforeFuel.length; i += 1) {
    if (beforeFuel[i] !== live.world.fuel[i]) fuelMoved += 1;
  }
  check('the live fire is where it was, cell for cell',
    stateMoved === 0 && live.fire.burntArea === beforeHa,
    `${stateMoved} cells moved and ${(live.fire.burntArea - beforeHa).toFixed(2)} ha added by a look`);
  check('the ground it looked at is untouched, and the clock did not move',
    fuelMoved === 0 && live.day.hour === beforeHour,
    `${fuelMoved} cells of fuel changed; hour ${live.day.hour.toFixed(3)} against ${beforeHour.toFixed(3)}`);
}

console.log('');
console.log('a look taken before the lightning falls takes the lightning with it');
{
  // 09:50 plus a half hour straddles the strike at 10:18, which is the one window where the
  // copy has to do something the live valley has not done yet. Miss it and the page says
  // "nothing new burns" about an afternoon that is on the point of starting, and paints a
  // front nobody lit without saying where it came from.
  const live = shipped(50 * 60);
  check('the fixture is where it says it is: the day has still to be struck',
    live.day.stuck && live.fire.burningCells.length === 0,
    `hour ${live.day.hour.toFixed(2)}, lightning expected at ${live.day.strike.at}, `
      + `${live.fire.burningCells.length} cells alight`);
  const foresight = new Foresight(live.world, { fireSeed: 13 });
  foresight.take(live.world, live.day, live.fire);
  const said = foresight.project(LOOK_AHEAD_MINUTES);
  advance(live.day, live.fire, LOOK_AHEAD_MINUTES * 60);
  const real = live.fire.state;
  let differing = 0;
  for (let i = 0; i < real.length; i += 1) {
    if ((real[i] === BURNING ? 1 : 0) !== foresight.front[i]) differing += 1;
  }
  check('the copy is struck in the same cell, and the two fronts still agree',
    said.struck !== null && said.struck === live.day.strike.cell
      && count(real, BURNING) > 0 && differing === 0,
    `${count(foresight.front, 1)} cells projected against ${count(real, BURNING)} alight, `
      + `${differing} disagreeing; the copy was struck at cell ${said.struck}, the day at `
      + `${live.day.strike.cell}`);
}

console.log('');
console.log('a line you have already cut is in the look');
{
  const LINE = 25;
  // A wall of forest with a front running at it, and the same moment looked at twice: once
  // with a break cut across it, once without. The claim is the one the button is for -- you
  // can see a line hold before you spend the crew on it -- so the two runs have to differ
  // exactly where the line is.
  const build = (breakLine) => {
    const world = makeWorld(11, 60, 40);
    for (let i = 0; i < world.count; i += 1) {
      world.fuel[i] = FUEL.FOREST;
      world.load[i] = CONSUMABLE_LOAD[FUEL.FOREST];
    }
    const day = new Day(world, { seed: 7, strike: { at: 99, cell: null } });
    const fire = new Fire(world, { seed: 13 });
    for (let y = 4; y < 36; y += 1) fire.ignite(y * world.cols + 3, day.table);
    advance(day, fire, 2 * 3600);
    if (breakLine) {
      // Three columns of the crew's own width, and a crew that can afford them: the shift
      // budget is a decision the player makes, not a reason for a fixture to report that a
      // break did not hold.
      day.labour = 1e6;
      for (let y = 0; y < world.rows; y += 1) {
        for (let x = LINE; x < LINE + 3; x += 1) day.cutAt(y * world.cols + x, fire);
      }
    }
    const foresight = new Foresight(world, { fireSeed: 13 });
    foresight.take(world, day, fire);
    const said = foresight.project(LOOK_AHEAD_MINUTES);
    let beyond = 0;
    let farthest = 0;
    for (let y = 0; y < world.rows; y += 1) {
      for (let x = LINE + 3; x < world.cols; x += 1) {
        const i = y * world.cols + x;
        if (foresight.wash[i] === 1 || foresight.front[i] === 1) beyond += 1;
      }
    }
    for (let i = 0; i < foresight.front.length; i += 1) {
      if (foresight.front[i] === 1) farthest = Math.max(farthest, i % world.cols);
    }
    return { said, beyond, farthest, opened: 1e6 - day.labour };
  };
  const open = build(false);
  const cut = build(true);
  check('with nothing cut, the look takes ground past where the line would be',
    open.beyond > 0 && open.farthest >= LINE + 3,
    `${open.beyond} cells of forecast ground east of x ${LINE + 2}, front at x ${open.farthest}, `
      + `${open.said.extraHa.toFixed(1)} ha`);
  check('with three cells opened across it, the look stops at the break',
    cut.beyond === 0 && cut.farthest < LINE,
    `${cut.beyond} cells east of the break, front at x ${cut.farthest}, `
      + `${cut.said.extraHa.toFixed(1)} ha, ${cut.opened} m of crew -- the same minute, `
      + 'one line different');
}

console.log('');
console.log('a chalked line is cut in the copy, and nowhere else');
{
  // The same forest wall the pencil exists for: the question is "would a line here hold", so
  // one minute has to answer twice -- the copy with the proposal in it, the copy without -- and
  // the difference between the two answers has to be the line and nothing else. The proposal is
  // three columns, which is the width the page offers, across the front.
  const X = 25;
  const build = (proposal) => {
    const world = makeWorld(11, 60, 40);
    for (let i = 0; i < world.count; i += 1) {
      world.fuel[i] = FUEL.FOREST;
      world.load[i] = CONSUMABLE_LOAD[FUEL.FOREST];
    }
    const day = new Day(world, { seed: 7, strike: { at: 99, cell: null } });
    const fire = new Fire(world, { seed: 13 });
    for (let y = 4; y < 36; y += 1) fire.ignite(y * world.cols + 3, day.table);
    advance(day, fire, 2 * 3600);
    const cells = [];
    for (let y = 4; y < 36; y += 1) {
      for (let x = X; x < X + 3; x += 1) cells.push(y * world.cols + x);
    }
    const foresight = new Foresight(world, { fireSeed: 13 });
    foresight.take(world, day, fire);
    const put = proposal ? foresight.propose(cells) : { cells: [], metres: 0 };
    const said = foresight.project(LOOK_AHEAD_MINUTES);
    // The forecast's own picture east of the line: ground the copy takes (the wash) and the
    // front standing on it, since a projection that ends with its head on a cell has still
    // reached that cell.
    let east = 0;
    for (let y = 0; y < world.rows; y += 1) {
      for (let x = X + 3; x < world.cols; x += 1) {
        const i = y * world.cols + x;
        if (foresight.wash[i] === 1 || foresight.front[i] === 1) east += 1;
      }
    }
    return { day, world, put, said, east, ask: cells.length * cutCostMetres(FUEL.FOREST) };
  };
  const none = build(false);
  const line = build(true);
  check('the copy takes the proposal whole and prices it off the crew\'s own list',
    line.put.cells.length === 96 && line.put.metres === line.ask,
    `${line.put.cells.length} cells taken, ${line.put.metres} m against ${line.ask} m `
      + `at the forest price of ${cutCostMetres(FUEL.FOREST)} m a cell`);
  check('and the pencil spends nothing on the valley it was drawn over',
    line.day.labour === LABOUR_START && line.world.cut[line.put.cells[0]] === 0
      && line.day.cutMetres === 0,
    `crew ${line.day.labour} of ${LABOUR_START} left, ${line.day.cutMetres / CELL} m of line opened `
      + `on the live day, first chalked cell cut=${line.world.cut[line.put.cells[0]]}`);
  check('with the line in the copy the front crosses none of it, and none of the ground east of it goes',
    line.said.crossed === 0 && line.said.proposed === 96 && line.east === 0 && none.east > 0,
    `${line.said.crossed} of ${line.said.proposed} chalked cells crossed, ${line.east} forecast `
      + `cells reached east of the line against ${none.east} with nothing cut, `
      + `${line.said.extraHa.toFixed(1)} ha against ${none.said.extraHa.toFixed(1)} ha`);
  check('and a look with no chalk says nothing about a line it was never given',
    none.said.crossed === null && none.said.proposed === null,
    `crossed ${none.said.crossed}, proposed ${none.said.proposed}`);
}

console.log('');
console.log('the look stops when the afternoon it copied stops');
{
  // Two ways a copied afternoon comes back short of the horizon it was asked for. Dusk, because
  // the forecast stops there; and the last flame coming down, which is what a day does now that
  // it has burnt through what it had (see `Day#settle`). The page reads `ended` to tell the two
  // apart -- "to dusk, 12 min" against "to the last flame, 19 min" -- so both are measured here
  // rather than worded.
  const near = new Day(makeWorld(20261205, 220, 150), { seed: 7, startHour: 18.75 });
  const nearFire = new Fire(near.world, { seed: 13 });
  // Three minutes on the clock, which is the day's own lightning coming down on an afternoon
  // with a quarter of an hour left in it: the fixture needs a front, and it needs it running.
  advance(near, nearFire, 3 * 60);
  const daylight = (near.endHour - near.hour) * 60;
  const nearLook = new Foresight(near.world, { fireSeed: 13 });
  nearLook.take(near.world, near, nearFire);
  const toDusk = nearLook.project(LOOK_AHEAD_MINUTES);
  check('an hour asked for twelve minutes before dusk is the twelve minutes the day has left',
    toDusk.minutes > 0 && toDusk.minutes < LOOK_AHEAD_MINUTES
      && Math.abs(toDusk.minutes - daylight) < 0.05,
    `${toDusk.minutes.toFixed(2)} min looked against ${daylight.toFixed(2)} min of daylight`);
  check('and a look that ran out into the open sky does not report a fire that went out',
    toDusk.ended === false && nearFire.tally().alight > 0,
    `ended ${toDusk.ended} with ${nearFire.tally().alight} cells alight at ${near.hour.toFixed(2)}`);

  // The same afternoon at three o'clock, when the shipped day has an hour and a half of burning
  // left in it and no more daylight to burn it under: the look has to come back with the number
  // of minutes it actually ran and the honesty that the fire, not the clock, ended the question.
  const mid = new Day(makeWorld(20261205, 220, 150), { seed: 7 });
  const midFire = new Fire(mid.world, { seed: 13 });
  advance(mid, midFire, 6 * 3600);
  const midLook = new Foresight(mid.world, { fireSeed: 13 });
  midLook.take(mid.world, mid, midFire);
  const out = midLook.project(LOOK_AHEAD_MINUTES);
  check('a look over an afternoon that goes out says the fire ended it, not the clock',
    out.ended === true && out.minutes > 0 && out.minutes < LOOK_AHEAD_MINUTES,
    `${out.minutes.toFixed(1)} min of the ${LOOK_AHEAD_MINUTES} asked, on a day that was `
      + `${midFire.tally().alight} cells alight when the look started`);
  check('and the short answer is still an answer: ground went inside those minutes',
    out.extraHa > 0, `${out.extraHa.toFixed(1)} ha more goes before the last flame is down`);
}

console.log('');
console.log(`${checks - failures}/${checks} checks passed`);
process.exitCode = failures === 0 ? 0 : 1;
