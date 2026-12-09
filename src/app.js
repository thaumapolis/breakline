/*
 * The wiring: a loop that keeps the fire honest about its own timestep, one gesture
 * vocabulary that works with a finger or a mouse, and a readout built out of the same
 * numbers the model is using.
 *
 * The loop is the part worth reading. Rate of spread here reaches 25 m/min, which is
 * 0.42 m per second of fire time; twelve times faster than a real afternoon, sixty times
 * a second, is 0.08 m per frame against a 15 m cell, and that is fine. What is not fine
 * is a resized window or a backgrounded tab, where the browser hands back a second or
 * more in one go and the front would then walk straight through a break it should have
 * been stopped by. So the step is chopped up against the fastest front in the grid, and
 * the fire is told how fast it was going as it goes.
 */

import { CELL, FUEL, cutCostMetres, makeWorld, morningHectares, takenByDay, walkableMornings } from './world.js';
import { Fire, advance, moistureFactor } from './fire.js';
import { Day, MORNINGS_LABEL, MOP, SEASONS, SEASON_DAYS, SMOTHERING_FLAME, TOOLS, TONES, cutRefusal, lineMetresUnderFire, seasonRegime, standingSentence } from './day.js';
import { Foresight, LOOK_AHEAD_MINUTES } from './foresight.js';
import { readBack } from './readback.js';
import { MAP_COLOURS, Painter } from './paint.js';
import { clock, dayMoisture, forecast, regimeCard, regimeName, windName } from './weather.js';

const WORLD_SEED = 20261205;
const DAY_SEED = 7;
const FIRE_SEED = 13;
const COLS = 220;
const ROWS = 150;

/** Fire-seconds per real second at 1x: ten hours of afternoon in six and a half minutes. */
const SIM_PER_SECOND = 90;

const el = (id) => document.getElementById(id);

/**
 * How long the map keeps the newest note up, and how that long is chosen.
 *
 * One constant used to cover a four-word refusal and the pencil's thirty-five-word comparison
 * alike. The corpus was measured out of the page's own log rather than imagined: thirteen
 * distinct sentences over a played afternoon, median **14 words**, longest **35**. At 2.4 words
 * a second -- about 145 a minute, deliberately slow, because these sentences are full of figures
 * and the eye keeps going back to the map to check them -- the median wants 5.8 s and the
 * longest wants 14.6 s, so a flat 5 s was short for the median and less than a third of what
 * the pencil's answer asks for.
 *
 * The floor stays where it was; the ceiling is 14 s, and what it costs the valley is the same
 * quarter of its height it always cost, but only at the moments that can afford it: every long
 * sentence here is said by **Look ahead** or by the pencil, and both stop the afternoon to say
 * it, so nothing is being hidden from a moving fire. A short refusal during a running day still
 * gives the map back in 5 s. And nothing is lost when the card goes: the log under the map
 * keeps the last eight things the day said.
 */
const NOTE_FLOOR_SECONDS = 5;
const NOTE_CEILING_SECONDS = 14;
const NOTE_WORDS_PER_SECOND = 2.4;
const noteSeconds = (text) => Math.min(NOTE_CEILING_SECONDS,
  Math.max(NOTE_FLOOR_SECONDS, text.split(/\s+/).length / NOTE_WORDS_PER_SECOND));

/** The two widths the saw offers, in metres, keyed by the button that chooses them.
 *
 *  A brush of radius r opens (2r - 1) cells across, because `applyAt` keeps the cells whose
 *  centre lies under the disc. The button labels are these numbers and nothing else derives
 *  them, so `tools/browser-check.mjs` holds label and geometry together -- a width row whose
 *  printed metres had drifted from the line it cuts would be the one place this page lies
 *  about width, which is the whole subject.
 */
const BRUSH_WIDTHS = new Map([['brush-1', CELL], ['brush-2', 3 * CELL]]);
/** The rungs the map's scale bar is labelled with, in metres. The bar shows the largest one
 *  that still fits in 96 CSS px, so it never has to say a number its own length denies. */
const SCALE_BARS = [25, 50, 100, 200, 500, 1000, 2000];
/** How much one wheel notch is worth. A trackpad's pinch arrives as ctrl+wheel in the same
 *  units as a mouse wheel, and 0.01 of an exponent makes one notch about a tenth. */
const WHEEL_ZOOM = 0.01;
/** One press of the zoom buttons. Two presses is a quarter more country in or out, which is
 *  enough to be worth a thumb and small enough not to lose the hill you were reading. */
const ZOOM_BUTTON = 1.5;
/** How long a wheel has to be quiet before the glass is repainted at the resolution it settled
 *  at. Longer than the gap between two notches of a fast scroll, shorter than a pause a reader
 *  would notice. */
const WHEEL_SETTLE_MS = 140;

// Which note the map has already spoken. A wall-clock expiry needs a timer of its own because
// the day is pauseable: a refusal that vanished when the clock stopped is no answer at all.
let surfacedSeq = 0;
let noteTimer = 0;
// Whether this season's close has already introduced the afternoon walk. One introduction per
// closed season: the readout runs every frame, and a note that re-armed itself would sit over
// the verdict until the player left the screen.
let closeHinted = false;
// How long the note now on the map is being kept up, in milliseconds: the same number the
// timeout was given, so a check that waits the card out is waiting this page's arithmetic and
// not a copy of it that can drift.
let noteUpForMs = NOTE_FLOOR_SECONDS * 1000;

/** A count of cells, said out loud. The strip reads two of them aloud every time the thumb moves,
 *  and the first hour after the strike has exactly one of each: "1 cells alight" is the kind of
 *  thing a page says once, in the one sentence nobody re-reads. */
const cellCount = (n) => `${n.toLocaleString('en-GB')} cell${n === 1 ? '' : 's'}`;

/** The strip's smallest stop, in seconds. Thirty is fine granularity for a hand and coarse
 * enough that a whole afternoon is a few hundred stops; the end of the day is floored onto it --
 * see `reviewEnd`. */
const REVIEW_STEP = 30;

export function boot() {
  const world = makeWorld(WORLD_SEED, COLS, ROWS);
  // The season: seven hot days over one valley. A day is `Day` plus `Fire`; the season is
  // the world they leave behind -- the fuel the front did not burn, the lines that are
  // still on the ground, and the buildings that are not.
  let seasonDay = 1;
  // Which kind of air the season is dealing. Read when a morning starts and never while one is
  // running: the weather is what a player is playing *against*, and a control that could change
  // it at half past two would make the afternoon unreadable. So choosing it takes effect
  // tomorrow, and the chips under the forecast say exactly that.
  let seasonKind = SEASONS.MIXED;
  let day = new Day(world, { seed: DAY_SEED, number: seasonDay,
    regime: seasonRegime(seasonKind, seasonDay) });
  /**
   * One row per day this season has left behind, oldest first.
   *
   * The close of a season reads this rather than rebuilding a history out of the valley,
   * because a day's own tally is gone by the next morning -- `fire.newDay` restarts it -- and
   * what survives is only the country. Writing the row at the moment the day is left is what
   * lets the close say which afternoon cost the farm, instead of one figure for the week.
   */
  const diary = [];
  const fire = new Fire(world, { seed: FIRE_SEED });
  // The look-ahead. Built once: its valley is the same ground, and a press copies the live
  // afternoon into it rather than rebuilding the world every time somebody wonders what
  // happens next.
  const foresight = new Foresight(world, { fireSeed: FIRE_SEED });
  const painter = new Painter(el('map'), world);
  const strip = el('strip');

  let speed = 1;
  let last = performance.now();
  let hudNext = 0;

  function resize() {
    const canvas = painter.canvas;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (rect.width < 2 || rect.height < 2) return;
    painter.resize(rect.width, rect.height, dpr);
    drawStrip();
    // A resize moves the glass rather than the country. The painter works out on the next frame
    // whether the window of ground under it is still the one it painted -- a wider window is
    // not, a phone turned in the hand may be -- and this render is what asks it.
    painter.render(fire, day);
    zoomHud();
  }

  /**
   * The map's own readout of how close you are: a scale bar, and the button that undoes it.
   *
   * The bar is the part that teaches. A zoom control alone says nothing about what a 15 m cell
   * is on this screen, which is the whole reason to want one; a rule labelled with the ground it
   * spans says it in the units the rest of the page uses, and it grows as you zoom, which is
   * what tells a first-time player that the picture has a size at all.
   */
  function zoomHud() {
    const pxPerMetre = painter.cellPx / CELL;
    let metres = SCALE_BARS[0];
    for (const m of SCALE_BARS) {
      if (m * pxPerMetre <= 96) metres = m;
    }
    el('scale-bar').style.width = `${Math.max(8, Math.round(metres * pxPerMetre))}px`;
    el('scale-label').textContent = metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
    el('zoom-fit').hidden = !painter.zoomed;
    el('zoom-out').disabled = !painter.zoomed;
    // Held upright the map is 266 px of picture and the answer card is nearly as wide, so the
    // scale bar only takes its place when there is a zoom to report. The buttons are the
    // affordance; the bar is the measurement.
    el('zoomer').classList.toggle('zoomed', painter.zoomed);
  }

  /** The forecast, drawn once and marked where the day has got to. */
  function drawStrip() {
    const rect = strip.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    strip.width = Math.max(1, Math.round(rect.width * dpr));
    strip.height = Math.max(1, Math.round(rect.height * dpr));
    const g = strip.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    g.clearRect(0, 0, w, h);
    const samples = forecast(day.regime, DAY_SEED);
    const at = (i) => (i / (samples.length - 1)) * w;

    g.beginPath();
    samples.forEach((s, i) => {
      const y = h - 6 - (s.speed / 12) * (h - 16);
      if (i === 0) g.moveTo(at(i), y);
      else g.lineTo(at(i), y);
    });
    g.strokeStyle = '#e8a13c';
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.fillStyle = 'rgba(232,161,60,0.16)';
    g.fill();

    g.beginPath();
    samples.forEach((s, i) => {
      const y = 8 + ((s.degrees % 360) / 360) * (h - 16);
      if (i === 0) g.moveTo(at(i), y);
      else g.lineTo(at(i), y);
    });
    g.strokeStyle = 'rgba(241,231,214,0.72)';
    g.lineWidth = 1.2;
    g.stroke();

    g.beginPath();
    samples.forEach((s, i) => {
      const y = h - 6 - (s.fmc / 0.32) * (h - 16);
      if (i === 0) g.moveTo(at(i), y);
      else g.lineTo(at(i), y);
    });
    g.strokeStyle = 'rgba(120,168,214,0.9)';
    g.lineWidth = 1.6;
    g.stroke();

    // Where the dry-hour word ends up, so the hour row can avoid it. Null on a day that never
    // gets dry enough for the law to stop being slowed, which is a day with no marker to make.
    let dryBox = null;
    // The hour the damp stops mattering, marked on the curve it is read from. Drawn before
    // the "now" line so the cursor stays the topmost vertical, and in the blue of the moisture
    // trace rather than a colour of its own, because it *is* the moisture trace read against
    // the law. `day.dryAt` walks `dayMoisture` against `moistureFactor`, so this line and the
    // sentence under the strip move with the weather file instead of being written here too.
    if (day.dryAt !== null) {
      const x = ((day.dryAt - day.startHour) / (day.endHour - day.startHour)) * w;
      g.save();
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(120,168,214,0.8)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
      g.restore();
      const label = `dry ${clock(day.dryAt)}`;
      g.font = '10px ui-sans-serif, system-ui, sans-serif';
      const width = g.measureText(label).width;
      // The word goes on a chip of its own now. Outlining it was the first answer, and it is
      // not enough: the label lands exactly where the moisture trace bottoms out, one row
      // above the hour labels, and on a landscape phone -- where the strip is drawn at about
      // half the height it gets on a desktop -- the curve crosses the letters and the hour row
      // closes up on them. A chip says which of the three lines this word belongs to.
      const left = x + 4 + width + 3 < w ? x + 4 : x - 4 - width;
      g.fillStyle = 'rgba(16,13,11,0.85)';
      g.fillRect(left - 3, h - 23, width + 6, 13);
      dryBox = { x0: left - 3, x1: left + width + 3 };
      g.fillStyle = 'rgba(154,192,228,0.95)';
      g.fillText(label, left, h - 13);
    }

    // The cursor marks the hour in view, which is the day's hour until the strip takes the map
    // back -- and then it has to go with the map, or the forecast is drawn with a line through the
    // wrong afternoon while the pill beside it names the hour being read.
    const seen = reviewState === null ? day.hour : reviewState.hour;
    const cursor = Math.max(0, Math.min(1, (seen - day.startHour) / (day.endHour - day.startHour)));
    g.strokeStyle = 'rgba(241,231,214,0.95)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cursor * w, 0);
    g.lineTo(cursor * w, h);
    g.stroke();

    g.fillStyle = 'rgba(147,133,111,0.95)';
    g.font = '10px ui-sans-serif, system-ui, sans-serif';
    for (const hour of [9, 12, 15, 18]) {
      const x = ((hour - day.startHour) / (day.endHour - day.startHour)) * w;
      // 26 px is the width of an hour label at this font, the same figure the clamp below
      // already uses to keep one off the right edge.
      const tx = Math.min(w - 26, Math.max(2, x - 12));
      // Dropped rather than shoved: two times printed into each other read as neither, and the
      // hour the damp gives out is the more interesting of the two, which is why it has the
      // chip and this one gives way.
      if (dryBox !== null && tx < dryBox.x1 + 3 && tx + 26 > dryBox.x0 - 3) continue;
      g.fillText(clock(hour), tx, h - 1);
    }
  }

  /**
   * The numbers in the sentence under the strip, filled from the day rather than typed.
   *
   * They were typed: the caption said "around 10:18" while the strike is an hour the Day
   * holds, which agreed only for as long as nobody moved it.
   */
  function forecastNotes() {
    // The afternoon either has a dry hour or it has not, and the sentence has to change with it
    // rather than read the word "never" into the middle of a clause about an hour.
    const dry = day.dryAt === null;
    el('dry-some').hidden = dry;
    el('dry-none').hidden = !dry;
    // Written every day, hidden or not: a value left behind by yesterday's afternoon sits in the
    // markup where the next reader of it -- a check, a scraper, the next refactor -- finds a dry
    // hour on a day that has none. The em dash is what the page printed before the day existed.
    el('dry-hour').textContent = dry ? '\u2014' : clock(day.dryAt);
    el('dry-hour-from').textContent = clock(day.startHour);
    el('dry-early').textContent = Math.round(moistureFactor(dayMoisture(day.startHour, day.regime)) * 100);
    el('strike-hour').textContent = clock(day.strike.at);
  }

  const houseRows = new Map();
  function buildHouses() {
    const box = el('houses');
    box.textContent = '';
    houseRows.clear();
    for (const house of day.houses) {
      const row = document.createElement('div');
      row.className = 'house';
      const name = document.createElement('span');
      name.textContent = house.name;
      const status = document.createElement('span');
      status.className = 's';
      // The verb beside the price. The row has always said *how much* ground a place wants and
      // never said *which*, and the seven cells it is asking for are sitting inside a ring six
      // pixels across on a phone. This hands the same list to the chalk, which shows both the
      // ground and its price, and spends nothing until `Cut it` is pressed.
      const mark = document.createElement('button');
      mark.className = 'mark';
      mark.textContent = 'mark it';
      mark.title = 'Chalk the ground this place is asking for, so you can see it and what it '
        + 'costs before the crew spends anything.';
      mark.addEventListener('click', () => markClearance(house));
      // Honest on the first paint: on day 3 the row for a building lost on day 1 is built
      // here, and a list that said "standing" for one frame before the readout corrected it
      // would be the board disagreeing with itself about a fact the valley already knows.
      status.textContent = house.lost ? 'lost' : 'standing';
      if (house.lost) row.className = 'house lost';
      row.append(name, status, mark);
      box.append(row);
      houseRows.set(house, { row, status, mark });
    }
  }

  /**
   * The key under the map: which colour is which fuel, and what clearing one of it costs.
   *
   * Both halves come out of the model -- the swatch from the array the painter paints with,
   * the price from the function `cutAt` charges -- because what a visitor is checking is
   * whether the map and the crew bar agree about the same cell. A key with the numbers
   * typed into the markup can only ever assert that they do.
   */
  function buildKey() {
    const box = el('key');
    box.textContent = '';
    const chip = (colour, name, cost = null, note = null, id = null) => {
      const span = document.createElement('span');
      // `data-fuel` is here for the check that reads the printed price back against the
      // metres `cutAt` actually charges; it names what the swatch is a swatch of.
      if (id !== null) span.dataset.fuel = id;
      const swatch = document.createElement('i');
      swatch.style.background = colour;
      span.append(swatch, document.createTextNode(name));
      if (cost !== null) {
        const value = document.createElement('b');
        value.textContent = cost;
        span.append(document.createTextNode(' '), value);
      }
      if (note !== null) {
        // Plain, not bold: the price is the number you plan with, and a note in the same
        // weight as a price is six more numbers to compare.
        const aside = document.createElement('em');
        aside.textContent = note;
        span.append(document.createTextNode(' '), aside);
      }
      box.append(span);
    };
    const lead = document.createElement('span');
    lead.className = 'lead';
    lead.textContent = 'Colour is fuel; the number is the crew a cell costs.';
    box.append(lead);
    // The charge as it is actually levied, which for heath is 28.5 m and not the 29 a
    // `Math.round` would print: a key that overstates a price by half a metre of crew is
    // still a lie, and 28 would be the other kind.
    const price = (fuel) => {
      const tenths = Math.round(cutCostMetres(fuel) * 10) / 10;
      return `${tenths % 1 === 0 ? tenths : tenths.toFixed(1)} m`;
    };
    chip(MAP_COLOURS.grass, 'grass', price(FUEL.GRASS), null, 'grass');
    chip(MAP_COLOURS.heath, 'heath', price(FUEL.HEATH), null, 'heath');
    chip(MAP_COLOURS.forest, 'forest', price(FUEL.FOREST), null, 'forest');
    chip(MAP_COLOURS.barren, 'bare rock', null, 'burns nothing');
    chip(MAP_COLOURS.creek, 'creek', null, 'already a line');
    chip(MAP_COLOURS.cut, 'your line');
    // Not a fuel and not a colour of the ground: a state the crew can act on. The mop only
    // works below the flame limit, so this swatch is the whole of the tool's target list.
    chip(MAP_COLOURS.ember, 'alight', null, 'with the flame down, the mop can work it');
    // The chalk of the pencil, for the same reason: it is only ever on the map while somebody
    // is planning, and it is one shade away from the line it is asking for.
    if (chalkCells.length > 0) {
      chip(MAP_COLOURS.tried, 'tried, not cut', null, 'chalk from the pencil; nothing spent yet');
    }
    // A colour that is only ever on the map while the look-ahead is, so the key says what it
    // means exactly when it means something -- and does not cost a seventh row on a phone.
    if (preview !== null) {
      chip(MAP_COLOURS.forecast, 'looked ahead', null, 'where a copy of this afternoon gets to');
    }
    // Both halves of the wind layer, and only while it is up: two colours that trade places at
    // the change are the one claim on this map that a reader cannot recover from the picture
    // alone, because a warm face at ten o'clock is a cold face at three.
    if (groundWind) {
      chip(MAP_COLOURS.assist, 'wind helps', null, 'driving a fire up this face');
      chip(MAP_COLOURS.assistSlow, 'wind hinders', null, 'driving a fire down it');
    }
    const tail = document.createElement('span');
    tail.className = 'tail';
    // Three facts and two lines at 1280x800: the tail used to end 23 px clear of the fold, and
    // the first version of the light sentence put a third line 2 px from it. The graded version
    // -- crown run versus grass fire, with the metres -- is in the explainer below the map.
    tail.textContent = 'Shading is the ground itself, lit from the north-west; thin lines are contours every 20 m. '
      + 'Smoke leans the way the air is moving, thickest over the head. '
      + 'The warm ground is the fire\u2019s own light.';
    box.append(tail);
  }

  /** The afternoons this season is worth stepping through: the ones that took ground the ledger
   *  can print, in order. An afternoon that inherited a couple of cells going out at nine has
   *  nothing for the map to pick out, and `walkableMornings` is the rule that says so -- the same
   *  rounding the ledger beside it uses, so the highlight and the number cannot disagree, and the
   *  two-afternoon floor below which there is no walk to take at all. */
  function seasonMornings() {
    return { days: walkableMornings(world), counts: takenByDay(world) };
  }

  /** Step through the season's afternoons, one highlighted on the map at a time.
   *
   *  Tapping cycles morning by morning and then back to the plain map, because the reading the
   *  screen can carry is "this shape is the second afternoon" -- the burnt country at a phone's
   *  two and a half pixels a cell cannot carry three tints and a key as well, and the key took
   *  half the picture it was explaining. Each step says what it is showing and what it did, which
   *  is the part no colour can state: the hectares went into the ledger on the day and stay there. */
  function cycleMornings() {
    const { days, counts } = seasonMornings();
    if (days.length === 0) return;
    const at = days.indexOf(painter.morning);
    const next = at === -1 ? days[0] : (at === days.length - 1 ? 0 : days[at + 1]);
    painter.morning = next;
    const button = el('mornings');
    button.setAttribute('aria-pressed', next === 0 ? 'false' : 'true');
    button.textContent = next === 0 ? MORNINGS_LABEL : `Morning ${next}`;
    if (next === 0) {
      showNote(`Back to one colour. ${days.length} afternoons took ground: `
        + `${days.map((d) => `${morningHectares(counts, d)} ha`).join(', ')}.`);
      return;
    }
    // Short on purpose: the card is a five-second answer that sits over the country it is
    // describing, and on a portrait phone every line of it is a line of map the player cannot see.
    const last = next === days[days.length - 1];
    showNote(`Morning ${next} took ${morningHectares(counts, next)} ha. Its ground is picked out, the other afternoons`
      + ` held back.${last ? ' Tap to clear.' : ''}`);
  }

  /**
   * The morning of day `number`: a fresh crew, a fresh forecast, and the same country.
   *
   * Nothing here touches `world`, because what the valley remembers is the whole point of
   * day 2. The seeds move with the day so the gusts differ, and the strike is chosen again
   * from what is left to burn.
   */
  function morning(number) {
    // A new morning has no past on this clock, so the read-back goes with the day that made it.
    painter.reviewAt = null;
    // ...and neither does the close's afternoon highlight, which is a reading of a finished week
    // and has nothing to say about the next one. The button's own label goes back with it, so it
    // cannot come round offering "Morning 3" over a valley that has not burnt yet.
    painter.morning = 0;
    el('mornings').textContent = MORNINGS_LABEL;
    el('mornings').setAttribute('aria-pressed', 'false');
    reviewState = null;
    // A fresh morning has not closed yet, so its close will be allowed to speak once.
    closeHinted = false;
    // Counted before anything is reset, because it is the measure of what the player is
    // bringing with them: a front left alight at dusk, or abandoned mid-afternoon.
    const inherited = fire.tally().alight;
    day = new Day(world, { seed: DAY_SEED + number - 1, number, inherited,
      regime: seasonRegime(seasonKind, number) });
    // The new day's log starts empty, so the number this app has already spoken has to start
    // again with it; left counting the old day's notes, the map would stay shut-mouthed all
    // morning and never say where the lightning landed.
    surfacedSeq = 0;
    // The fire is not rebuilt, because it is the country's: whatever is still alight at dusk
    // is alight at 09:00, and pressing Next day mid-afternoon is a decision to leave it, not
    // an excuse for it to have gone out. `newDay` starts the day's own bookkeeping again --
    // the hectares the card quotes, the ember list, the random stream.
    fire.newDay(FIRE_SEED + number - 1);
    painter.puffs.length = 0;
    painter.terrainDirty = true;
    painter.stateDirty = true;
    // The day arrives with the default tool and the buttons are still showing the one the
    // player pressed yesterday, which would highlight a mop while the map cut.
    selectTool(TOOLS.CUT);
    buildHouses();
    hud();
    drawStrip();
    forecastNotes();
  }

  /**
   * On to the next day, or back to day 1 when the season is over.
   *
   * The button is pressed mid-day as often as not -- the forecast is bad and the day is
   * lost -- so this abandons rather than waits, and a burned-down building is not restored
   * by impatience. Only the end of the season puts the valley back as it was made, and the
   * day, not the calendar, decides when that is: `seasonOver` also fires the morning after
   * the last building goes up.
   */
  function nextDay() {
    endPreview();
    // Tomorrow's country is not the country the chalk was drawn on: the fire has eaten across
    // some of it and the crew has a new shift. A plan carried over would be a promise about
    // ground that no longer exists. Turning the pencil off takes the chalk with it and gives
    // the verbs back their click.
    selectTrying(false);
    closeDay();
    if (day.seasonOver()) {
      world.reset();
      fire.extinguish();
      seasonDay = 1;
      diary.length = 0;
    } else {
      seasonDay += 1;
    }
    morning(seasonDay);
  }

  /** What today has cost, in the shape the diary keeps. Read twice: once to write the row
   *  when a day is left, once to show the day still in hand on the season's last card. */
  function todayRow() {
    const already = new Set(diary.flatMap((row) => row.lost));
    return {
      number: day.number,
      hour: day.hour,
      hectares: fire.tally().hectares,
      line: day.cutMetres,
      ended: day.outcome !== null,
      // The hour the afternoon came down on, and only when that is news: a day walked to dusk
      // has the same hour as every other day walked to dusk, and one that stopped at a quarter
      // past three is the shape of a valley somebody held.
      doneAt: day.settled !== null && day.settled < day.endHour ? day.settled : null,
      lost: day.houses.filter((h) => h.lost && !already.has(h.name)).map((h) => h.name),
    };
  }

  /** Everything the season's close card says, in one call: the day rows, the line the season
   *  opened, and how much of that line the fire came up to. Rendered by `seasonLedger` and
   *  read directly by the browser check, so the two cannot drift apart. */
  function seasonClose() {
    const rows = diary.concat([todayRow()]);
    return {
      rows,
      line: rows.reduce((sum, row) => sum + row.line, 0),
      underFire: lineMetresUnderFire(world),
    };
  }

  function closeDay() {
    diary.push(todayRow());
  }

  /** "a", "a and b", "a, b and c". */
  function listNames(names) {
    if (names.length < 3) return names.join(' and ');
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }

  /**
   * The season's ledger, appended to the card that says the season is over.
   *
   * The sentence above it is one figure for the whole season; this is the shape behind the
   * figure -- what each day cost, how much line went into it, what came down -- so the week
   * ends with something a player can act on next time rather than a number they cannot place.
   * Every row is the model's own arithmetic; nothing here is estimated after the fact.
   *
   * The day in hand is included because the season ends at dusk, before the press that would
   * write it into the diary, and a close missing its last day would not add up.
   */
  function seasonLedger() {
    const box = document.createElement('div');
    box.className = 'season';
    box.id = 'season';
    const lead = document.createElement('p');
    lead.className = 'hour';
    lead.textContent = 'the season, day by day';
    box.append(lead);
    const close = seasonClose();
    for (const row of close.rows) {
      const p = document.createElement('p');
      const cost = row.doneAt !== null
        ? `${row.hectares.toFixed(0)} ha, down at ${clock(row.doneAt)}`
        : `${row.hectares.toFixed(0)} ha${row.ended ? '' : ` by ${clock(row.hour)}`}`;
      const line = row.line > 0 ? `${Math.round(row.line)} m of line` : 'no line cut';
      const came = row.lost.length > 0 ? ` -- ${listNames(row.lost)} came down` : '';
      p.textContent = `day ${row.number}: ${cost}, ${line}${came}`;
      box.append(p);
    }
    if (close.line > 0) {
      const p = document.createElement('p');
      p.className = 'tally';
      const reached = close.underFire > 0
        ? `, ${Math.round(close.underFire)} m of it with the fire against it`
        : ', and nothing came up to any of it';
      p.textContent = `${Math.round(close.line)} m of line opened across the season${reached}.`;
      box.append(p);
    }
    return box;
  }

  /**
   * Reading the afternoon back.
   *
   * A settled day has hours left on its face and nothing left to do with them, and the map is
   * holding the shape of a cost the card has only given a number for. The fire keeps when every
   * cell caught and when its flame came down, so any hour of the afternoon can be stood back up
   * exactly; this chooses the hour, paints it, and says what had happened by then.
   *
   * The right-hand end of the slider *is* the present: at that end the map is the live one, so
   * the review has no mode to be lost in and no way to be mistaken for what is happening now.
   */
  const reviewScratch = new Uint8Array(world.count);
  /** What the strip is holding: the hour it stopped on, that hour's air and crew, and what the
   *  ground had cost by then. Null is the present.
   *
   *  It is computed when the hour changes rather than in `hud`, because a read-back is a pass over
   *  every cell and `hud` runs six times a second whatever the thumb is doing. */
  let reviewState = null;

  /** The hour's news, in the two figures the drag is really after: how much had gone, and how
   *  near the closest door the fire had come. */
  function reviewSentence(r) {
    const ground = `${cellCount(r.cells)} down (${Math.round(r.hectares)} ha)`;
    let near = null;
    for (const p of r.places) {
      if (p.metres !== null && (near === null || p.metres < near.metres)) near = p;
    }
    if (r.cells === 0 && r.alight === 0) return 'nothing had caught yet';
    const where = near === null
      ? ''
      : r.alight > 0
        ? `, the front ${Math.round(near.metres)} m from ${near.name}`
        : `, the burn had come within ${Math.round(near.metres)} m of ${near.name}`;
    if (r.alight === 0) return `the fire was out by then \u2014 ${ground}${where}`;
    return `${cellCount(r.alight)} alight \u2014 ${ground}${where}`;
  }

  /** The last stop of the strip, which is the present.
   *
   *  A range input can only stop on `min + n x step`, and `max` is not automatically one of those
   *  stops. This afternoon settles at 22,730 s, which is not a multiple of 30, so a strip told
   *  `max = 22730, step = 30` ends its track at 22,710: a thumb hard against the right-hand edge
   *  -- tapped, dragged, or left there by the keyboard -- is still twenty seconds in the past, and
   *  the map never comes back to now. The strip's one promise is that the far end *is* the present
   *  and the way out of the past is the way you came in, so the end gets floored onto the step
   *  grid rather than the thumb being asked to miss it. What is given up is under half a minute,
   *  which a minute-rounded clock cannot show and a settled fire cannot spend.
   */
  function reviewEnd() {
    return Math.max(REVIEW_STEP, Math.floor(fire.clock / REVIEW_STEP) * REVIEW_STEP);
  }

  /** Stop the map at `seconds` into the afternoon, or hand it back to the present. */
  function setReview(seconds) {
    const end = reviewEnd();
    const at = Math.max(0, Math.min(seconds, end));
    painter.reviewAt = at >= end ? null : at;
    reviewState = painter.reviewAt === null
      ? null
      : { ...day.reading(painter.reviewAt),
          read: readBack(world, fire, painter.reviewAt, reviewScratch) };
    el('review-slider').value = String(at);
    el('review-hour').textContent = clock(day.startHour + at / 3600);
    el('review-line').textContent = reviewState === null
      ? 'now \u2014 the afternoon as it stands'
      : reviewSentence(reviewState.read);
    painter.render(fire, day);
    // The readout follows the thumb in the same breath -- `hud` otherwise runs on a fifth of a
    // second, long enough for the hour under the map to have moved on while the pills beside it
    // still said fifteen nineteen -- and so does the forecast strip, whose cursor is the same hour.
    hud();
    drawStrip();
  }

  /** Open or close the panel as the day stops or starts. Called from `hud`, which is the one
   *  place that already runs on both edges of that change. */
  function reviewPanel() {
    const panel = el('review');
    const ended = day.outcome !== null;
    if (ended && panel.hidden) {
      const end = reviewEnd();
      const slider = el('review-slider');
      slider.max = String(end);
      slider.step = String(REVIEW_STEP);
      el('review-from').textContent = clock(day.startHour);
      panel.hidden = false;
      setReview(end);
    } else if (!ended && !panel.hidden) {
      panel.hidden = true;
      painter.reviewAt = null;
      reviewState = null;
    }
  }

  function hud() {
    const advice = day.advisory(fire);
    const verdict = el('verdict');
    verdict.className = `verdict ${advice.tone === 'calm' ? '' : advice.tone}`;
    verdict.textContent = '';
    const hour = document.createElement('p');
    hour.className = 'hour';
    hour.textContent = advice.hour;
    verdict.append(hour);
    for (const line of advice.lines) {
      const p = document.createElement('p');
      p.textContent = line;
      verdict.append(p);
    }
    if (day.outcome !== null) {
      const p = document.createElement('p');
      // The card above has just said the fire is done; this line is only the price, and it
      // says it in the same words the burning-out card uses. "Today" is load-bearing once a
      // season exists: the card above it quotes a cumulative figure for the country, and two
      // hectare numbers on one card that mean different periods read as a disagreement.
      p.textContent = `${standingSentence(day.outcome.saved, day.outcome.of)}, and ${day.outcome.hectares.toFixed(0)} hectares burnt today.`;
      verdict.append(p);
    }
    // One read of the clock, because the season's end is two decisions and they must be the
    // same one: the ledger goes under the verdict, and the verdict goes on the country.
    const over = day.seasonOver();
    if (over) verdict.append(seasonLedger());

    // The grade itself sits on the picture of the valley it judges. Measured on the shipped
    // page at 1280x800, the card under the map ends 227 px below the fold once a season's rows
    // and the read-back strip are up -- the close of a week was the one screen in the game you
    // had to go looking for. The valley behind the words is the evidence for them, and it is
    // already on the glass at every size of window, which the card below is not.
    const plate = el('season-plate');
    if (over) {
      plate.textContent = day.verdictLine();
      plate.className = `seasonplate ${day.seasonOutcome().outcome}`;
    }
    plate.hidden = !over;
    // The season is the only place "which afternoon took this?" is a question with an answer, so
    // the control exists for as long as the season is closed -- and not one afternoon longer than
    // a walk it can actually take. A season that ended with a single afternoon's burn behind it
    // has one shape to show and the plain map already shows it, so the button used to appear,
    // and tapping it did nothing at all: `cycleMornings` refused below two. Same rule, one place.
    const walk = over ? walkableMornings(world) : [];
    el('mornings').hidden = walk.length === 0;
    // The band is the same hour's news at the length a sideways glass can hold. It stands down
    // when the season closes -- `advice.brief` is empty then, which is how the plate keeps the
    // edge to itself -- and the stylesheet decides whether it paints at all.
    const band = el('hour-band');
    const shown = `${advice.tone}\u0000${advice.brief}`;
    if (band.dataset.shown !== shown) {
      band.dataset.shown = shown;
      band.textContent = advice.brief;
      band.className = `hourband ${advice.tone === 'calm' ? '' : advice.tone}`;
      band.hidden = advice.brief === '';
    }
    // The frame carries the same fact, because the note card has to know to step above the
    // verdict while it is up -- and both are decided here, so the two cannot disagree about
    // whether the season is closed.
    el('scene').classList.toggle('season-closed', over);

    // Not "of 7". The season ends when the last building comes down or the country has too
    // little fuel left for an afternoon of fire, which on the shipped valley is the third
    // morning -- and a calendar that promised four more days was promising a game the model
    // cannot deal. The cap is still `SEASON_DAYS`; it is just not something a player can count
    // down to, so it is not printed as if it were.
    el('day-count').textContent = `day ${seasonDay} \u00b7 ${regimeName(day.regime)}`;
    airChips();
    // The card under the map tells the player to press this button by name, so the name is
    // the day's answer rather than a string in two places.
    el('reset').textContent = day.nextLabel();
    reviewPanel();

    // A read-back stops the map at an hour, and the instruments over it have to stop with it:
    // the pill saying 15:19 above a valley standing at 13:55 is the page contradicting itself in
    // the two places a player looks first. All three figures are recoverable exactly -- the air is
    // a function of the hour the fire was driven with, and the purse knows what the crew held --
    // so this is the afternoon's own readout rather than the present wearing a past date. The
    // figures that cannot be recovered (head fire, flame length) stay with the present and say so
    // by being the live model's; see the read-back's limit in the README.
    const read = reviewState;
    const wind = read === null ? day.wind : read.weather;
    const crew = read === null ? day.labour : read.labour;
    const clockPill = el('pill-clock');
    clockPill.textContent = read === null ? advice.hour : clock(read.hour);
    const windKmh = Math.round(wind.speed * 3.6);
    el('pill-wind').innerHTML = `wind <b>${windKmh}</b> km/h, grass at <b>${Math.round(wind.fmc * 100)}</b>%`;
    el('pill-labour').innerHTML = `crew <b>${Math.round(crew)}</b> m of line left`;

    const t = fire.tally();
    // The same test the sentence under the map uses, so the board cannot report a head fire
    // that the sentence says is going out.
    const flaming = t.alight > 0 && t.flame >= SMOTHERING_FLAME;
    el('st-ros').textContent = flaming ? (fire.lastMaxROS * 60).toFixed(1) : '\u2014';
    el('st-flame').textContent = flaming ? t.flame.toFixed(1) : '\u2014';
    const need = 1.5 * t.flame;
    el('st-need').textContent = flaming ? need.toFixed(0) : '\u2014';
    // The same figure at the point of choice. Held upright on a phone the board is a screen
    // below the tools, and a number the player has to carry across a scroll is a number the
    // decision never gets. A width short of the flame is dimmed, not locked, because a line
    // the crew can only half afford is still worth more than the line it cannot afford at all.
    const needNote = el('line-need');
    needNote.hidden = !flaming;
    if (flaming) needNote.textContent = `this flame needs ${need.toFixed(0)} m`;
    for (const [id, metres] of BRUSH_WIDTHS) {
      el(id).classList.toggle('dimmed', flaming && metres < need);
    }
    // Ground gone is the one board figure the replay is entitled to give: the read-back counts the
    // same population the day's tally counts at dusk, only stopped at an hour.
    el('st-ha').textContent = (read === null ? t.hectares : read.read.hectares).toFixed(0);

    for (const house of day.houses) {
      const row = houseRows.get(house);
      if (row === undefined) continue;
      row.row.className = `house ${house.lost ? 'lost' : ''}`;
      if (house.lost) {
        row.status.textContent = 'lost';
        row.status.removeAttribute('title');
        row.mark.hidden = true;
        continue;
      }
      // Not "standing", which is a fact the player already has, and not a forecast, which the
      // model cannot give. What the row answers is the next question: is this place's ground
      // bare to the width today's air asks for, and if not, how much of it is left to fell.
      const need = day.exposure(house);
      const metres = need.cells * CELL;
      // The count on its own cannot be weighed against the crew: eight cells of grass is a
      // quarter of the shift and eight cells of forest is more than all of it. So the row
      // carries the price, out of the same fuel table the saw charges from.
      const price = Math.round(need.cost);
      row.status.textContent = need.standing === 0 ? 'bare' : `${need.standing} to clear \u00b7 ${price} m`;
      // Nothing to fell is nothing to mark. A verb that does nothing is how a page teaches
      // people to press things that are not there.
      row.mark.hidden = need.standing === 0;
      row.status.title = need.standing === 0
        ? `nothing living within ${metres} m of ${house.name}`
        : `${need.standing} ${need.standing === 1 ? 'cell' : 'cells'} of fuel still standing within `
          + `${metres} m of ${house.name}, which the saw prices at ${price} m of the `
          + `${Math.round(day.labour)} m the crew has left today`;
    }

    const notes = el('notes');
    notes.textContent = '';
    for (const note of day.notes) {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = clock(note.hour);
      li.append(time, document.createTextNode(note.text));
      notes.append(li);
    }
    surfaceNote();
    // And say it once, where the player is actually looking -- last in the readout, after
    // `surfaceNote` and after the frame has been told the season is shut, because both of
    // those decide what this card says and where it lands. The sentence under the map names
    // this control too, but that card measured 1027 of 800 at the close, so on every viewport
    // tested the button arrived with a name and no explanation: `The mornings` is not a label
    // that explains itself. The note is the page's own five-second voice, it steps above the
    // verdict plate, and it costs the picture nothing once it has been read.
    if (walk.length > 0 && !closeHinted) {
      closeHinted = true;
      const counts = takenByDay(world);
      // "Beside New season", read off that button rather than written here, because on a phone in
      // landscape the whole rail -- this control and the day button alike -- sits below the fold,
      // and a sentence that points at a name the player cannot see needs to say what to look for.
      showNote(`Tap ${MORNINGS_LABEL}, beside ${el('reset').textContent}, to see which afternoon `
        + `took which ground: ${walk.map((d) => `${morningHectares(counts, d)} ha`).join(', ')}.`);
    }
  }

  /**
   * How many chalked cells the answer card, as it is laid out right now, would be covering.
   *
   *  Both counts and both positions are measured off boxes the page has really laid out, so no
   *  inset, card height or bar height is copied out of the stylesheet to live here as a number
   *  that can disagree with it. A hidden card has no box and covers nothing, which is the right
   *  answer for the many notes said with no chalk on the map.
   */
  function chalkUnderCard(card) {
    if (chalkCells.length === 0 || card.hidden) return 0;
    const scene = card.parentElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const kx = scene.width / world.cols;
    const ky = scene.height / world.rows;
    let under = 0;
    for (const i of chalkCells) {
      const x = i % world.cols;
      const y = (i - x) / world.cols;
      const cx = (x + 0.5) * kx;
      const cy = (y + 0.5) * ky;
      if (cx >= box.left - scene.left && cx <= box.right - scene.left
        && cy >= box.top - scene.top && cy <= box.bottom - scene.top) under += 1;
    }
    return under;
  }

  /**
   * Push a card sitting on the top edge clear of the hour bar.
   *
   *  On a wide window the bar floats over the picture; on a phone it has gone below it. The
   *  stylesheet already says which of the two it is doing -- `absolute` there, `static` here --
   *  so that is what this reads, instead of a second copy of the breakpoint that would have to
   *  be kept in step with the first.
   */
  function clearHourBar(card) {
    const bar = document.querySelector('.clockbar');
    if (getComputedStyle(bar).position !== 'absolute') return;
    const cardBox = card.getBoundingClientRect();
    const barBox = bar.getBoundingClientRect();
    if (cardBox.bottom <= barBox.top) return;
    card.style.top = `${card.offsetTop + Math.round(barBox.bottom - cardBox.top)}px`;
  }

  /**
   * How much of the country a card would sit on: chalk you are aiming at counts double, a word
   * the map painted once -- a place's name and price, or the fire's own label -- and the front
   * three.
   *
   *  Measured on a phone held upright, where the valley is about 250 px tall and a two-line card
   *  is a third of it: with nothing chalked the card went to the bottom edge and put itself over
   *  the lower farm and the ridge hut -- the two places the sentence was about. Counting only
   *  the chalk made that possible, because the chalk is not the only thing on the picture worth
   *  looking at. The places come from `painter.placeBoxes`, which is where the label pass writes
   *  what it drew, so this cannot drift from the map's own idea of where a name is.
   *
   *  The front was the third thing, and it was missing until it was measured: on a laptop window
   *  the fire spends the afternoon in the bottom third of the valley while all three names sit
   *  above it, so the bottom edge won on writing every time and stood in front of the thing the
   *  sentence was describing -- 816 of 1179 alight cells at 13:15, with the top edge offering
   *  none of them. Weighted above every name on the map together, because a name tells you where
   *  a place is and the front tells you where the fire is.
   */
  function underCard(card) {
    return 2 * chalkUnderCard(card) + mapTextUnderCard(card) + 3 * frontUnderCard(card);
  }

  /**
   * What share of the burning front the card, as it is laid out right now, would hide.
   *
   *  A share and not a count: the front is two cells at 10:15 and four thousand by mid-afternoon,
   *  and hiding the only flame on the map is the worst thing a sentence can do to the picture,
   *  not the least. Cells go through the painter's own transform -- the same one the labels use
   *  -- so the count stays right after the valley has been dragged or pinched, where a ratio of
   *  the box to the grid would not.
   */
  function frontUnderCard(card) {
    if (card.hidden) return 0;
    const lit = fire.burningCells;
    if (lit.length === 0) return 0;
    const scene = card.parentElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const canvas = painter.canvas.getBoundingClientRect();
    let under = 0;
    for (const i of lit) {
      const cx = canvas.left - scene.left + painter.ox + ((i % world.cols) + 0.5) * painter.cellPx;
      const cy = canvas.top - scene.top + painter.oy
        + (Math.floor(i / world.cols) + 0.5) * painter.cellPx;
      if (cx >= box.left - scene.left && cx <= box.right - scene.left
        && cy >= box.top - scene.top && cy <= box.bottom - scene.top) under += 1;
    }
    return under / lit.length;
  }

  function mapTextUnderCard(card) {
    if (card.hidden) return 0;
    const scene = card.parentElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const canvas = painter.canvas.getBoundingClientRect();
    const boxes = [...(painter.placeBoxes ?? [])];
    // The fire's label is a name too, and the card was measured standing on it: at 10:20 on a
    // laptop the note took the bottom edge and covered `the fire -- small enough to put out`,
    // leaving `out` outside on the right. The sentence was describing the fire from on top of
    // the only words on the map that say where it is.
    if (painter.fireBox !== null && painter.fireBox !== undefined) boxes.push(painter.fireBox);
    const cardLeft = box.left - scene.left;
    const cardTop = box.top - scene.top;
    const cardRight = box.right - scene.left;
    const cardBottom = box.bottom - scene.top;
    let under = 0;
    for (const p of boxes) {
      const left = canvas.left - scene.left + p.x;
      const top = canvas.top - scene.top + p.y;
      const cross = Math.max(0, Math.min(cardRight, left + p.width) - Math.max(cardLeft, left));
      const down = Math.max(0, Math.min(cardBottom, top + p.height) - Math.max(cardTop, top));
      if (cross === 0 || down === 0) continue;
      // Whatever the card touches stops being painted at all -- `Painter.onGlass` -- so the
      // count here is the count of labels this edge swallows, whole or in part, and the edge
      // that swallows the fewest is the one taken.
      under += 1;
    }
    return under;
  }

  /**
   * Put the answer on the edge of the country that leaves the most of it in sight.
   *
   *  The pencil's comparison is the longest sentence the page says, and on a phone held upright
   *  the card is about half the height of the valley: pinned to the bottom it covered the very
   *  line it was describing. So both edges are laid out and counted and the better one kept,
   *  with the bottom winning a tie -- a card that changed sides for no reason would cost more
   *  than one that covers a little of a plan you can already see the ends of.
   */
  function placeNoteCard(card) {
    const settle = (high) => {
      card.classList.toggle('high', high);
      card.style.top = '';
      if (high) clearHourBar(card);
    };
    settle(false);
    const coveredLow = underCard(card);
    settle(true);
    settle(underCard(card) < coveredLow);
  }

  /**
   * Put the newest thing the day said on the map, on the edge of the country that leaves your chalk in sight.
   *
   * The log holds it either way, but the log is below the map on a phone and below the fold in
   * the rail on a laptop, so on the machine with the least spare height the player never sees
   * why the tool did nothing. `noteSeq` is what makes "newest" mean new: the log is capped and
   * unshifted, so a length comparison stops working the moment the day has said eight things.
   */
  function surfaceNote() {
    if (day.noteSeq === surfacedSeq) return;
    surfacedSeq = day.noteSeq;
    const note = day.notes[0];
    showNote(note.text, note.tone, note.hour);
  }

  /** Put one sentence on the map for as long as it takes to read.
   *
   *  The day's own notes and the close's morning cycle both end up here, because the card's
   *  placement, its reading-time timer and the fact that it must not swallow the drag it is
   *  describing are one mechanism and not two. */
  function showNote(text, tone = TONES.INFO, hour = day.hour) {
    const card = el('note-card');
    card.className = `notecard ${tone === TONES.INFO ? '' : tone}`;
    card.textContent = '';
    const time = document.createElement('time');
    time.textContent = clock(hour);
    card.append(time, document.createTextNode(text));
    card.hidden = false;
    placeNoteCard(card);
    clearTimeout(noteTimer);
    noteUpForMs = Math.round(noteSeconds(text) * 1000);
    noteTimer = setTimeout(() => { card.hidden = true; }, noteUpForMs);
  }

  /**
   * One frame. `dtReal` is capped, and the seconds it contributes are spent on the tick grid
   * rather than in a slice of their own, so a 60 Hz machine and a 144 Hz one watch the same
   * afternoon. See `SIM_TICK_SECONDS`.
   */
  function frame(now) {
    const dtReal = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    const simSeconds = speed * SIM_PER_SECOND * dtReal;
    if (simSeconds > 0 && day.outcome === null) {
      advance(day, fire, simSeconds);
      painter.stateDirty = true;
    }
    // A look left up while the clock ran is a picture of what happens if nobody does anything,
    // and it goes stale the moment the afternoon settles: the wash is ground that has since
    // burnt and gone. Taking it off costs nothing, because the clock had already stopped.
    if (preview !== null && day.outcome !== null) endPreview();
    painter.render(fire, day);
    if (now >= hudNext) {
      hudNext = now + 200;
      hud();
      drawStrip();
    }
    requestAnimationFrame(frame);
  }

  /**
   * The pencil: chalk on the map, no crew spent.
   *
   * The one question the valley could not answer was whether a line you have not cut would
   * hold, and the only way to find out was to spend a third of the shift finding out. The copy
   * the look-ahead already runs can be given a line before it runs, so the page can show the
   * answer first. This holds the cells the saw *would* open, asked of `cutRefusal` -- the same
   * predicate `cutAt` refuses on, so the chalk can never promise ground the crew would decline
   * to fell -- and the look then runs both futures over it.
   *
   * The three verbs are disabled while it is up, because a drag has to mean one thing: with
   * the chalk on the map and the saw live, the difference between "planning this" and "cutting
   * this" would be a rule nobody could see. Turning it off takes the chalk with it -- the plan
   * has either been spent with `Cut it` or thrown away with `Erase`, and neither leaves a
   * reason to keep drawing over the valley.
   */
  const chalkMask = new Uint8Array(world.count);
  let chalkCells = [];
  let trying = false;
  // Whether the map is currently reading the wind off the ground, and whether that has been
  // explained over the map yet. The explanation is once a session: the card is the answer to a
  // question somebody just asked, and a layer they have already been told about does not ask
  // again on every press.
  let groundWind = false;
  let groundWindSaid = false;
  let strokeMarked = 0;
  const chalkAsk = () => chalkCells.reduce((m, i) => m + cutCostMetres(world.fuel[i]), 0);
  const showAsk = () => {
    const has = chalkCells.length > 0;
    const ask = el('try-ask');
    ask.hidden = !has;
    el('try-gloss').hidden = has;
    if (has) {
      const askMetres = chalkAsk();
      // Say so when the plan is bigger than the shift. The chalk is the one place the page
      // quotes a price before it is paid, and a quote the crew cannot meet has to read as one
      // rather than waiting to be refused cell by cell.
      ask.textContent = `${chalkCells.length} ${chalkCells.length === 1 ? 'cell' : 'cells'}`
        + ` · ${askMetres} m${askMetres > day.labour ? ` of ${day.labour} m` : ''}`;
    }
    el('try-cut').hidden = !has;
    el('try-clear').hidden = !has;
  };
  const clearChalk = () => {
    for (const i of chalkCells) chalkMask[i] = 0;
    chalkCells = [];
    strokeMarked = 0;
    painter.hideProposal();
    showAsk();
  };
  const selectTrying = (on) => {
    trying = on;
    press('try-line', on);
    for (const value of Object.values(TOOLS)) el(`tool-${value}`).disabled = on;
    // The pencil draws the saw's line at the saw's width, so the width row it is drawing with
    // has to be the width row that is showing.
    if (on && day.tool !== TOOLS.CUT) selectTool(TOOLS.CUT);
    for (const node of document.querySelectorAll('.toolhelp')) {
      node.hidden = node.dataset.tool !== (on ? 'try' : day.tool);
    }
    if (!on) clearChalk();
    buildKey();
  };

  /**
   * Chalk one place's clearance, through the pencil's own door.
   *
   * The pencil already owns this vocabulary: it marks the cells a saw would open, `chalkAsk`
   * prices them out of the same fuel table the saw charges from, and `Cut it` spends the crew
   * on the mark. What the pencil cannot do is *find* the ground -- a finger has to know where
   * to drag -- and the rule that decides whether a place burns knows exactly which cells they
   * are. So this feeds that list through the pencil's refusals and leaves the chalk, the price,
   * and the two verbs that spend or wipe it up to the machinery that was built for them.
   *
   * The refusals are counted rather than skipped in silence: a marked cell that has since
   * caught is invisible under the chalk, and a plan that quietly lost a cell would be quoting
   * a price the saw cannot honour.
   */
  // What the plate may not sit on: the card the page is speaking through, and the chips that
  // live on the picture when the window is wide. Both are measured, never copied -- the note
  // card is not on screen most of the day, and the chips move between the map and its flow.
  painter.siteAvoid = () => {
    const boxes = [];
    for (const id of ['note-card', 'pill-clock', 'pill-wind', 'pill-labour', 'review', 'zoomer']) {
      const node = el(id);
      if (node.hidden) continue;
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const map = canvas.getBoundingClientRect();
      boxes.push({ x: box.x - map.x, y: box.y - map.y, width: box.width, height: box.height });
    }
    return boxes;
  };

  const markClearance = (house) => {
    if (house.lost) return { cells: 0, metres: 0 };
    if (!trying) selectTrying(true);
    clearChalk();
    const need = day.exposure(house);
    // The plate opens with the chalk. Seven cells of heath inside two cells of a farmhouse is
    // not a shape this map can show at one pixel and a half a cell, and the mark is worthless
    // if the player cannot see what it cost them.
    painter.showSite(house, need.cells);
    for (const i of need.offenders) {
      const refusal = cutRefusal(world, fire, i);
      if (refusal !== null) {
        countReason(refusal);
        continue;
      }
      if (chalkMask[i] === 1) continue;
      chalkMask[i] = 1;
      chalkCells.push(i);
    }
    painter.showProposal(chalkMask);
    showAsk();
    if (chalkCells.length > 0) {
      // The sentence carries the two things the chalk cannot: that the price is inside the
      // shift, and that the answer card next door can run the afternoon over this plan first.
      const cutLabel = el('try-cut').textContent;
      const lookLabel = el('look-ahead').textContent;
      day.say(day.hour, `${house.name}: ${chalkCells.length} ${chalkCells.length === 1 ? 'cell' : 'cells'}`
        + ` to fell, ${chalkAsk()} m of the ${Math.round(day.labour)} m the crew has left. `
        + `Press ${cutLabel} to spend them, or ${lookLabel} to see what the afternoon does `
        + `instead. Tap the plate to put it away.`,
      TONES.INFO);
    }
    flushGesture();
    return { cells: chalkCells.length, metres: chalkAsk() };
  };

  /**
   * The season's air, and the choice of what tomorrow gets.
   *
   * Two facts on one row: what today *is*, in the words the regime was authored with, and what
   * pressing one of these does -- which is nothing at all to the afternoon on the screen. A
   * control that silently re-winds the day you are playing would be the worst kind: the whole
   * page is built on the afternoon being the weather it was given.
   */
  const AIR_BUTTONS = [[SEASONS.MIXED, 'air-mixed'], [SEASONS.BLUE, 'air-blue'],
    [SEASONS.NORSEQUALLER, 'air-norse'], [SEASONS.INVERSION, 'air-inversion']];
  const airChips = () => {
    for (const [kind, id] of AIR_BUTTONS) press(id, kind === seasonKind);
    el('air-note').textContent = `today is ${regimeName(day.regime)} \u2014 ${regimeCard(day.regime)}. `
      + 'Choosing changes tomorrow morning, not the afternoon on the map.';
  };
  const chooseAir = (kind) => {
    seasonKind = kind;
    airChips();
  };

  /**
   * Read the wind off the ground.
   *
   * One term out of the spread law, asked of the terrain instead of the sky: the layer shows
   * `slopeFactor` at the wind's own bearing for every cell, which is how much faster a fire
   * driven onto that ground runs than the same fire would run over the same fuel on level
   * ground at the same hour. It is not a second model and it cannot disagree with the first,
   * because it is the multiplier the front itself uses -- which is also why the country's two
   * halves trade places the moment the forecast's direction curve crosses the change.
   *
   * Off until asked. The key under the map says colour is fuel, and a valley-wide second field
   * on screen all day stops reading as a second reading and starts reading as the map.
   */
  const showGroundWind = (on) => {
    groundWind = on;
    press('wind-ground', on);
    if (on) painter.showAssist();
    else painter.hideAssist();
    if (on && !groundWindSaid) {
      groundWindSaid = true;
      // Fifteen words rather than twenty-four: the speed is already in the pill above the
      // valley, and on a phone held upright this card lies across the country it is describing,
      // so every word is a second the picture is hidden. The key under the map carries the
      // longer wording.
      day.say(day.hour, `the wind is ${windName(day.wind.degrees)}: lit faces drive a fire up, `
        + 'shaded faces hold it back', TONES.INFO);
    }
    buildKey();
    painter.render(fire, day);
  };

  /**
   * Spend the crew on the chalk.
   *
   * Every cell goes through `cutAt`, the door a drag goes through, so the price is the price
   * list, ground the fire has reached in the meantime is refused, and a plan the shift cannot
   * afford is refused in the crew's own words. The chalk is what the model agreed to open, not
   * only what was asked for: `Foresight.propose` ran the same rules before the picture was
   * drawn, and what it declined was never painted.
   */
  const cutChalk = () => {
    const cells = chalkCells.slice();
    const labour = day.labour;
    const counts = new Map();
    let opened = 0;
    for (const i of cells) {
      const r = day.cutAt(i, fire);
      if (r.metres > 0) opened += 1;
      else counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
    }
    clearChalk();
    selectTrying(false);
    endPreview();
    if (opened > 0) {
      painter.terrainDirty = true;
      painter.stateDirty = true;
      const spent = Math.round((labour - day.labour) * 10) / 10;
      day.say(day.hour, `cut the chalk: ${opened} ${opened === 1 ? 'cell' : 'cells'} opened, ${spent} m of crew spent`, TONES.INFO);
    }
    day.reportCut(counts);
    hud();
    return opened;
  };

  /**
   * Run a copy of this afternoon `LOOK_AHEAD_MINUTES` ahead and draw where it gets to.
   *
   * The day pauses while the picture is up, because a projection is a statement about the
   * minute it was made from, and then it is restored: the pause is the page's need, not a
   * decision the player made. Anything they do with a tool ends the look, since the answer
   * has just changed.
   */
  let preview = null;
  let speedBefore = 1;
  const endPreview = () => {
    if (preview === null) return;
    preview = null;
    painter.hideProjection();
    press('look-ahead', false);
    buildKey();
    // Exactly what the player had, including a pause they made on purpose: the look's own
    // pause belongs to the page, so it must not leak into the clock it hands back.
    speed = speedBefore;
    for (const o of [0, 1, 4, 12]) press(`speed-${o}`, o === speed);
    hud();
  };
  const lookAhead = () => {
    if (preview !== null) {
      endPreview();
      return null;
    }
    // Nothing to run. The afternoon is over and the clock is stopped, so the only honest
    // picture is the one already on the screen; a copy would answer with a flat "nothing new
    // burns" for a thirty minutes the day itself refuses to run.
    if (day.outcome !== null) {
      day.say(day.hour, 'the afternoon is over \u2014 there is nothing left to look ahead at', TONES.INFO);
      hud();
      return null;
    }
    speedBefore = speed;
    speed = 0;
    for (const o of [0, 1, 4, 12]) press(`speed-${o}`, o === 0);
    foresight.take(world, day, fire);
    const alone = foresight.project(LOOK_AHEAD_MINUTES);
    // With chalk on the map the player is not asking what the fire does; they are asking what
    // their line does. That is two runs over the same country -- the same model, the same
    // thirty minutes, once with the line and once without -- and the only place on this page
    // entitled to the word "instead".
    let withLine = null;
    if (chalkCells.length > 0) {
      foresight.take(world, day, fire);
      const put = foresight.propose(chalkCells);
      if (put.cells.length > 0) {
        withLine = { ...foresight.project(LOOK_AHEAD_MINUTES), tried: put.cells.length, ask: put.metres };
      }
    }
    preview = withLine ?? alone;
    painter.showProjection(foresight);
    press('look-ahead', true);
    buildKey();
    day.say(day.hour, withLine === null ? previewSentence(alone) : trySentence(withLine, alone), TONES.INFO);
    hud();
    return preview;
  };

  /**
   * How far the look actually ran, in the words a player is deciding on.
   *
   * The third branch is the one that used to be a lie: a run that came back short could only
   * ever have been stopped by dusk, so that is what it said. Since a day now ends when its last
   * flame is down, an afternoon you have already held can stop the look by going out, and
   * "to dusk" would be a different answer from the one the copy has.
   */
  const lookedWhen = (r) => (r.ended
    ? `to the last flame, ${Math.round(r.minutes)} min`
    : r.minutes >= LOOK_AHEAD_MINUTES
      ? `in ${Math.round(r.minutes)} min`
      : `to dusk, ${Math.round(r.minutes)} min`);
  /** Ground, at the precision the figure is worth: a tenth of a hectare is a cell. */
  const lookedHa = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ha`;
  /** What the run did to the places, which is the part a player is defending against. */
  const lookedTail = (r) => (r.lost.length > 0
    ? `${r.lost.join(' and ')} ${r.lost.length > 1 ? 'come' : 'comes'} down`
    : r.threat === null
      ? 'nothing you hold is reached'
      : `the head stands ${Math.round(r.threat.metres)} m from ${r.threat.house.name}`);

  /**
   * What the look says, in the two numbers a player is deciding on: ground, and minutes.
   *
   * The lightning gets a clause of its own when it comes down inside the looked-ahead time:
   * that picture contains a front the player never lit, which "nothing new burns" would
   * otherwise leave them to explain to themselves.
   */
  const previewSentence = (r) => {
    const parts = [r.extraHa < 0.05 ? 'nothing new burns' : `${lookedHa(r.extraHa)} more goes`];
    if (r.struck !== null) parts.push('the lightning comes down in that time');
    parts.push(lookedTail(r));
    return `looked ahead ${lookedWhen(r)} with nothing changed: ${parts.slice(0, -1).join(', ')}, `
      + `and ${parts[parts.length - 1]}`;
  };

  /**
   * What the chalked line did. Both halves are the same model over the same country, so the
   * comparison is a measurement rather than a promise -- and "the front crosses none of them"
   * is the model's own cell set, not a verdict this page is entitled to reach on its own.
   */
  const trySentence = (withLine, alone) => {
    // The two runs are the same fire over the same country, so their difference *is* the
    // line's contribution -- and when it is nothing, the sentence has to say that rather than
    // print the same figure twice and let the player hunt for the difference.
    const ground = alone.extraHa - withLine.extraHa < 0.05
      ? `${lookedHa(withLine.extraHa)} more goes either way`
      : `${lookedHa(withLine.extraHa)} more goes instead of ${lookedHa(alone.extraHa)}`;
    return `tried ${withLine.tried} cells of line (${Math.round(withLine.ask)} m) and looked `
      + `ahead ${lookedWhen(withLine)}: the front crosses ${withLine.crossed === 0
        ? 'none of them'
        : `${withLine.crossed} of them`}, ${ground}, and ${lookedTail(withLine)}`;
  };

  // One pointer vocabulary for a finger and a mouse. Dragging cuts; tapping with the
  // torch lights. Cells between one sample and the next are filled in, because a fast
  // drag samples at 60 Hz and a 15 m cell is smaller than the distance a finger travels
  // between two of them -- without the fill, a drag draws a dotted line, and a dotted
  // line is not a firebreak.
  let down = false;
  let previous = null;
  // What the tool was told during the stroke in progress. A drag crosses dozens of cells and the
  // brush is a disc, so the reasons are counted here and spoken once, when the finger comes up.
  // Both tools refuse ground for reasons the map does not show -- a cell that is alight looks
  // like a cell that is alight, whether or not a person can stand beside it -- and a tool that
  // does nothing silently is indistinguishable from a broken one.
  const gestureCounts = new Map();
  const countReason = (reason) => {
    gestureCounts.set(reason, (gestureCounts.get(reason) ?? 0) + 1);
  };
  const flushGesture = () => {
    if (strokeMarked > 0) {
      // The chalk is its own feedback, so the sentence is for the one thing the map cannot
      // show: what the whole plan would cost, and that it has not been charged yet.
      day.say(day.hour, `trying: ${chalkCells.length} ${chalkCells.length === 1 ? 'cell' : 'cells'} of chalk, ${chalkAsk()} m to cut for real — nothing spent`, TONES.INFO);
      strokeMarked = 0;
    }
    if (gestureCounts.size > 0) {
      // The pencil's refusals are the saw's refusals, in the saw's words -- the reason not to
      // write a second sentence about a crew that does not fell into a fire.
      if (trying) day.reportCut(gestureCounts, 'trying');
      else if (day.tool === TOOLS.CUT) day.reportCut(gestureCounts);
      else if (day.tool === TOOLS.MOP) day.reportMop(gestureCounts);
    }
    gestureCounts.clear();
    // Now, rather than on the next simulated frame: the clock is pauseable, and a refusal that
    // only appears once the day starts moving again is a refusal the player never sees.
    hud();
  };
  const applyAt = (cell) => {
    if (cell === null) return;
    // Whatever the copy said was true of a future this stroke has just cancelled.
    endPreview();
    const r = day.brush;
    let metres = 0;
    for (let dy = -r + 1; dy < r; dy += 1) {
      for (let dx = -r + 1; dx < r; dx += 1) {
        if (Math.hypot(dx, dy) > r - 0.1) continue;
        const x = cell.x + dx;
        const y = cell.y + dy;
        if (x < 0 || y < 0 || x >= world.cols || y >= world.rows) continue;
        const i = y * world.cols + x;
        if (trying) {
          // `cutRefusal` is the predicate `cutAt` refuses on, so the chalk cannot promise a
          // cell the crew would decline to open. A drag that marks nothing still says why,
          // through `flushGesture`, for the same reason the saw does.
          const refusal = cutRefusal(world, fire, i);
          if (refusal === null && chalkMask[i] === 0) {
            chalkMask[i] = 1;
            chalkCells.push(i);
            strokeMarked += 1;
            painter.showProposal(chalkMask);
            showAsk();
          } else if (refusal !== null) {
            countReason(refusal);
          }
          continue;
        }
        if (day.tool === TOOLS.CUT) {
          const r = day.cutAt(i, fire);
          countReason(r.reason);
          metres += r.metres;
        } else if (day.tool === TOOLS.LIGHT) {
          fire.ignite(i, day.table);
        } else {
          const r = day.mopAt(i, fire);
          countReason(r.reason);
          if (r.reason === MOP.COOLED) painter.steam(x, y, day.hour);
        }
      }
    }
    // Cutting is the only thing the player can do that changes the look of the ground
    // itself, so it is the only thing that has to repaint the shaded layer -- and only the band
    // of cells the brush opened, which at six times the fit is the difference between repainting
    // a screen of ground and repainting a handful of cells of it.
    if (metres > 0) painter.dirtyGround(cell.x - r + 1, cell.y - r + 1, cell.x + r, cell.y + r);
    painter.stateDirty = true;
  };
  const applyStroke = (cell) => {
    if (cell === null) return;
    if (previous !== null) {
      const dx = cell.x - previous.x;
      const dy = cell.y - previous.y;
      const n = Math.max(Math.abs(dx), Math.abs(dy));
      for (let k = 0; k <= n; k += 1) {
        applyAt({ x: Math.round(previous.x + (dx * k) / (n || 1)), y: Math.round(previous.y + (dy * k) / (n || 1)) });
      }
    } else applyAt(cell);
    previous = cell;
  };
  /** One cell, one tool, and the report a gesture ends with: what the map does when the button
   *  has already been pressed and the finger has already come up. */
  const useTool = (tool, cellX, cellY) => {
    day.brush = 1;
    selectTool(tool);
    applyAt({ x: cellX, y: cellY });
    flushGesture();
  };

  const canvas = painter.canvas;
  /**
   * The first time the country is brought closer, name the gesture that moves it.
   *
   * Zoom is the one gesture on this map with a wrong answer: once you are in close, a one-finger
   * drag is still the saw, so a player who wants to look at the rest of the hillside they have
   * just zoomed into pays crew for the privilege. The lede says the pair out loud on a wide
   * window; on a phone it cannot, because a third sentence there pushes the three verbs under the
   * fold -- which is where this one was first put, and `tools/browser-check.mjs` measured the
   * cost. So it arrives with the zoom that makes it matter, and it names the alternative for the
   * input that asked: a finger has two more of them, a mouse has shift. Through the day's own
   * note, so the log keeps it and the card sizes itself like any other answer, and once until the
   * valley is handed back.
   */
  let lessonSaid = false;
  function teachLooking() {
    if (lessonSaid || !painter.zoomed) return;
    lessonSaid = true;
    // The words follow the pointing device, not the event that happened to arrive: a phone's
    // mouse is an artefact of whoever is driving it, and a laptop with a touchscreen is being
    // used with the trackpad. `(pointer: coarse)` is the browser's own answer to "is this a
    // finger", and it is the same question the stylesheet already asks for 44 px buttons.
    day.say(day.hour, window.matchMedia('(pointer: coarse)').matches
      ? 'two fingers move the valley \u2014 one finger still cuts, and costs crew'
      : 'shift-drag moves the valley \u2014 drag alone still cuts, and costs crew');
  }

  /**
   * The glass's own gestures, which have to share a map with a saw.
   *
   * One finger is the tool and two fingers are the map: a second finger arriving on the picture
   * is a change of subject rather than a second crew, so it ends the stroke in progress --
   * reporting what the saw had already opened, rather than dropping it -- and takes the gesture
   * from there. Dragging with two moves the valley and pinching zooms it about the middle of
   * the two fingers, which is the pair every map on a phone already uses and the only pair that
   * does not have to be argued about against `drag to cut`.
   */
  const fingers = new Map();
  let pinch = null;
  let glide = false;
  let wheelSettle = null;
  canvas.addEventListener('pointerdown', (e) => {
    // A finger on the plate is looking at a picture of ground, not at ground: it puts the plate
    // away and stops there, rather than chalking cells the plate is hiding.
    if (painter.hidesPoint(e.clientX, e.clientY)) {
      painter.hideSite();
      return;
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a promise about a pointer that is still here. A finger that was already
      // up when this ran -- which a fast flick does -- would otherwise take the whole
      // gesture down with it, and the map would look frozen rather than flicked.
    }
    // Shift-drag is the mouse's half of the two-finger gesture: a pointer that arrives with the
    // modifier is asking to move the country, not to fell it. Without it `panByPx` was only ever
    // reachable from a second finger, so a player on a laptop could close in on one corner of the
    // valley and then could not look at the rest of it.
    if (e.shiftKey && e.pointerType !== 'touch' && fingers.size === 1) {
      glide = true;
      painter.viewHold = true;
      return;
    }
    if (fingers.size >= 2) {
      if (down) {
        down = false;
        previous = null;
        flushGesture();
      }
      glide = false;
      painter.viewHold = true;
      // Measured from where the two fingers landed, not accumulated from their moves: what a
      // gesture asks for is a ratio, and a ratio rebuilt from each pair of samples drifts -- the
      // first version of this read a two-finger pan as a 23 per cent zoom, because the two
      // pointers of one frame do not arrive in the same event.
      const [first, second] = [...fingers.values()];
      pinch = { span: Math.hypot(first.x - second.x, first.y - second.y), zoom: painter.zoom,
        mid: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } };
      return;
    }
    down = true;
    previous = null;
    applyStroke(painter.cellAt(e.clientX, e.clientY));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const was = fingers.get(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (glide) {
      painter.panByPx(e.clientX - was.x, e.clientY - was.y);
      return;
    }
    if (fingers.size >= 2) {
      const [a, b] = [...fingers.values()];
      const span = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinch === null) pinch = { span, zoom: painter.zoom, mid };
      const box = canvas.getBoundingClientRect();
      // Pan first, then scale about where the fingers now are: in the other order the valley
      // slides sideways under the pinch, because the anchor is a point in the view the pan has
      // not been applied to yet.
      painter.panByPx(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
      if (pinch.span > 4) {
        painter.setZoom(pinch.zoom * (span / pinch.span), mid.x + box.left, mid.y + box.top);
      }
      pinch = { ...pinch, mid };
      zoomHud();
      return;
    }
    if (down) applyStroke(painter.cellAt(e.clientX, e.clientY));
  });
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, (e) => {
      fingers.delete(e.pointerId);
      if (fingers.size >= 2) return;
      painter.viewHold = false;
      pinch = null;
      glide = false;
      // One finger left on the glass is the end of a pinch, not the start of a cut: it has to
      // come up and come back down to spend the tool again, or every two-finger drag would open
      // a line the moment the second finger lifted.
      if (fingers.size === 1) return;
      down = false;
      previous = null;
      flushGesture();
    });
  }
  /**
   * Ctrl+wheel, and a trackpad pinch, which the browser sends the same way.
   *
   * A plain wheel is left to the page. The valley is a picture in a column of prose and a
   * reader whose pointer happens to be over it must still be able to scroll; taking the wheel
   * outright is the mistake every embedded map makes once and then lives with.
   */
  canvas.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    teachLooking();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    // A burst of notches is one gesture. Held, it moves the pixels it already has and paints the
    // crisp window when the wheel falls silent; unheld, three notches a second pay for a ground
    // rebuild each, which is the difference between a map that keeps up and one that stutters.
    painter.viewHold = true;
    painter.setZoom(painter.zoom * Math.exp(-e.deltaY * unit * WHEEL_ZOOM), e.clientX, e.clientY);
    zoomHud();
    clearTimeout(wheelSettle);
    wheelSettle = setTimeout(() => { painter.viewHold = false; }, WHEEL_SETTLE_MS);
  }, { passive: false });
  el('zoom-in').addEventListener('click', () => {
    painter.setZoom(painter.zoom * ZOOM_BUTTON, null, null);
    zoomHud();
    teachLooking();
  });
  el('zoom-out').addEventListener('click', () => {
    painter.setZoom(painter.zoom / ZOOM_BUTTON, null, null);
    zoomHud();
  });
  el('zoom-fit').addEventListener('click', () => {
    painter.resetView();
    zoomHud();
  });

  const press = (id, on) => {
    el(id).setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  /**
   * Choose the tool, in the day and on the buttons, together.
   *
   * One function because the two are not allowed to disagree: a highlighted mop that cuts is the
   * kind of thing a player blames their own aim for. Declared as a function so `morning` can
   * re-sync a new day's tool without depending on where in this scope the definition sits.
   */
  function selectTool(tool) {
    day.tool = tool;
    for (const value of Object.values(TOOLS)) press(`tool-${value}`, value === tool);
    // One helper per tool, and the width row only for the tool that spends it. The mop cools a
    // cell at a flat price and has no width, so a highlighted 45 m chip next to it is a promise
    // the model does not keep.
    for (const node of document.querySelectorAll('.toolhelp')) node.hidden = node.dataset.tool !== tool;
    el('brush-row').hidden = tool === TOOLS.MOP;
  }
  for (const tool of Object.values(TOOLS)) {
    el(`tool-${tool}`).addEventListener('click', () => {
      selectTool(tool);
      // The plate is an answer about one place, held open because the chalk is still on the
      // map. A finger that has moved to the torch or the mop has changed the subject.
      painter.hideSite();
    });
  }

  /**
   * Where the two controls that want to be near the valley are, on this shape of window.
   *
   * In the rail is right beside the valley on a laptop and on a phone held sideways. Held
   * upright, the rail is a screen below the valley, and the things a player reaches for dozens
   * of times a day are then off the screen while the fire is on it. Measured before any of this
   * moved: `Cool the edge` sat 177 px below the fold at 390x844 and 361 px at 360x640, and the
   * pace row 335 px below -- so the only way to stop waiting out a 6.7-minute afternoon at 1x
   * was to scroll the valley away to find the 4x button.
   *
   * Each node moves between two parents by asking the stylesheet, through `--place-in`, which
   * end is which -- so the breakpoint is written once, and the media query that knows about
   * `orientation` is the same fact the DOM obeys. One node per control means one set of buttons,
   * one `aria-pressed` state, one `selectTool`; turning the phone puts both back in the rail.
   */
  // The node, the harbour it wants when it is near the valley, and the place it came from. The
  // two must differ: the first pass tried to append the pace harbour into itself on a wide
  // window, which is the one thing `append` refuses to do.
  const MOVE = [['tool-box', 'tool-slot', 'tool-home'], ['pace-row', 'pace-slot', 'pace-home'],
    ['verdict', 'verdict-slot', 'verdict-home']];
  const placeControls = () => {
    for (const [node, slot, home] of MOVE) {
      const near = getComputedStyle(el(slot)).getPropertyValue('--place-in').trim() === 'stage';
      (near ? el(slot) : el(home)).append(el(node));
    }
  };
  placeControls();
  // Each node is the only copy and each candidate parent holds nothing else, so re-running this
  // with the answer unchanged is a no-op -- which is why a plain resize listener is enough and
  // no edge detection is needed.
  window.addEventListener('resize', placeControls);
  el('brush-1').addEventListener('click', () => {
    day.brush = 1;
    press('brush-1', true);
    press('brush-2', false);
  });
  el('brush-2').addEventListener('click', () => {
    day.brush = 2;
    press('brush-1', false);
    press('brush-2', true);
  });
  for (const s of [0, 1, 4, 12]) {
    el(`speed-${s}`).addEventListener('click', () => {
      speed = s;
      for (const o of [0, 1, 4, 12]) press(`speed-${o}`, o === s);
    });
  }
  el('reset').addEventListener('click', nextDay);
  el('mornings').addEventListener('click', cycleMornings);
  el('look-ahead').addEventListener('click', () => { lookAhead(); });
  el('review-slider').addEventListener('input', (event) => { setReview(Number(event.target.value)); });
  el('try-line').addEventListener('click', () => {
    const on = !trying;
    selectTrying(on);
    if (!on) painter.hideSite();
  });
  el('wind-ground').addEventListener('click', () => { showGroundWind(!groundWind); });
  for (const [kind, id] of AIR_BUTTONS) {
    el(id).addEventListener('click', () => { chooseAir(kind); });
  }
  el('try-cut').addEventListener('click', cutChalk);
  el('try-clear').addEventListener('click', () => {
    clearChalk();
    painter.hideSite();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      lookAhead();
      return;
    }
    if (e.key === 'w' || e.key === 'W') {
      // The wind layer's own key, for the same reason the pencil has one: it is a reading of the
      // map, and a player comparing two hours wants it up and down without leaving the keyboard.
      e.preventDefault();
      showGroundWind(!groundWind);
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      // The pencil's own key, because the two belong together and the pairing is the
      // explanation: mark, then ask. Touch does not need it -- the button is on the card --
      // but a keyboard player who has learned `L` should not have to hunt for the other half.
      e.preventDefault();
      selectTrying(!trying);
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      // Time does not start up underneath a forecast: the pause key takes the picture off
      // first, and a second press does what the player asked for.
      if (preview !== null) {
        endPreview();
        return;
      }
      speed = speed === 0 ? 1 : 0;
      for (const o of [0, 1, 4, 12]) press(`speed-${o}`, o === speed);
    }
  });

  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  resize();
  buildHouses();
  buildKey();
  hud();
  forecastNotes();
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });

  /**
   * The seam the browser checks and the goldens drive. Steps are driven explicitly in fire
   * time, so a screenshot is a state rather than a race against the wall clock.
   *
   * `day` and `fire` are read through getters on purpose. They are replaced by `reset()`,
   * and a handle that kept pointing at the objects the page booted with would leave a check
   * measuring a day the screen is no longer showing -- which reads as a broken model when it
   * is only a stale pointer.
   */
  window.breakline = {
    world, painter,
    // The card's own lifetime, so a check that waits it out is waiting the page's number and
    // not a second copy of it.
    /** How long the note currently on the map is being kept up, in milliseconds. */
    get noteOnScreenMs() { return noteUpForMs; },
    SEASON_DAYS,
    get seasonDay() { return seasonDay; },
    nextDay,
    get day() { return day; },
    get fire() { return fire; },
    speed: (s) => { speed = s; },
    /** The look-ahead button, through the same handler the button uses. */
    lookAhead,
    /** The pencil, on or off, through the same handler its button uses. */
    tryLine(on = true) { selectTrying(on); },
    /** The wind read off the ground, on or off, through the same handler its button uses. */
    groundWind(on = true) { showGroundWind(on); return painter.assist !== null; },
    /** Whether that layer is on the map right now. */
    get groundWindOn() { return groundWind; },
    /** What tomorrow's air will be, through the same handler the chips use. */
    chooseAir(kind = SEASONS.MIXED) { chooseAir(kind); return seasonKind; },
    /** The air today's day was given, and the one the season would deal it anyway. */
    get airToday() { return day.regime; },
    get seasonKind() { return seasonKind; },
    /** One chalk stroke at a cell, through the door a pointer goes through. */
    chalk(cellX, cellY) {
      day.brush = 1;
      applyAt({ x: cellX, y: cellY });
      flushGesture();
    },
    /** What the chalk holds: the cells marked, and the metres the price list would ask. */
    get chalked() { return { cells: chalkCells.length, metres: chalkAsk() }; },
    /** Spend the crew on the chalk, through the same door a drag goes through. */
    cutChalk,
    /**
     * The row's `mark it`, through the same door a tap goes through. With no name it takes the
     * first place still standing, which is the cheapest thing a check could want to know.
     */
    markPlace(name = null) {
      const house = name === null
        ? day.houses.find((h) => !h.lost)
        : day.houses.find((h) => h.name === name);
      if (house === undefined) return null;
      const chalked = markClearance(house);
      return { ...chalked, asked: day.exposure(house).standing, place: house.name };
    },
    /** What the current look says, or null when there is no look on the map. */
    get preview() { return preview; },
    /** Stop the map at `seconds` into the afternoon, or hand it back with no argument. The
     *  painter's own hour, which is null on the present. */
    review(seconds = Number.POSITIVE_INFINITY) { setReview(seconds); return painter.reviewAt; },
    /** Whether the panel a thumb needs is on the screen at all. */
    get reviewOpen() { return !el('review').hidden; },
    /**
     * Back to 09:00 on day 1, on the valley as it was made.
     *
     * The ground goes back with the clock, because a season has to be able to hand the
     * country back: `world.reset()` restores fuel, lines and buildings. A baseline belongs to
     * the day the seeds made, and the season checks below depend on there being a door to it.
     *
     * The animation clock starts the moment the page boots, so a screenshot taken a beat
     * later is a beat of simulated time further in. Everything visual here is reproducible
     * from (world, day, fire) and a number of simulated seconds, and this is the door that
     * lets a pixel baseline be pinned to those instead of to how fast the machine was. The
     * glass goes back with the country: a baseline, and a first look, both belong fitted rather
     * than somewhere inside a zoom somebody left open.
     */
    reset() {
      world.reset();
      fire.extinguish();
      painter.resetView();
      zoomHud();
      // A fresh valley is a first look at it, lesson included: the goldens and the season's
      // restarts both come through here, and each of them should be able to teach again.
      lessonSaid = false;
      seasonDay = 1;
      diary.length = 0;
      morning(1);
      endPreview();
      selectTrying(false);
      speed = 0;
      painter.render(fire, day);
    },
    step(seconds) {
      // One door, one clock: `advance` carries whatever of this request is smaller than a tick
      // and advances on the anchored grid, so the afternoon depends on how much time has gone
      // through it and not on the size of the calls that asked for it. See `SIM_TICK_SECONDS`
      // for what this replaces -- a day whose outcome moved with the caller's step length.
      advance(day, fire, seconds);
      painter.stateDirty = true;
      painter.render(fire, day);
      hud();
      return fire.tally();
    },
    // The tools go through `selectTool` rather than writing `day.tool`, so that a check drives
    // the same path a finger does -- button state included -- instead of a private shortcut the
    // page never takes.
    /** Look at the valley at `zoom`, about a point given as a fraction of the glass, and take
     *  the readout with it. A figure of this has to be painted through a door a reader can go
     *  through, or it shows a zoom the page can never be in. */
    zoom(zoom, fx, fy) {
      const box = painter.canvas.getBoundingClientRect();
      painter.setZoom(zoom, box.left + box.width * fx, box.top + box.height * fy);
      zoomHud();
      painter.render(fire, day);
    },
    /** What the scale bar says, for the caption that quotes it. */
    get scaleBar() {
      return { metres: el('scale-label').textContent, px: el('scale-bar').style.width,
        cellPx: +(painter.cellPx * painter.dpr).toFixed(2) };
    },
    cut(cellX, cellY) { useTool(TOOLS.CUT, cellX, cellY); },
    /** What the season's close card will say. Read by the close card itself. */
    seasonClose,
    mop(cellX, cellY) { useTool(TOOLS.MOP, cellX, cellY); },
    ignite(cellX, cellY) { return fire.ignite(cellY * world.cols + cellX, day.table); },
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
