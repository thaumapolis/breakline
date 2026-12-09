/*
 * Drive the built page in a real browser and assert what a visitor would notice.
 *
 * The claims on the screen are the test list: that the valley paints at all from a
 * file:// URL with no origin; that the three places have names on the map; that dragging
 * cuts ground and costs crew; that a crew with nothing left refuses rather than cutting a
 * line it does not have; that lighting a backburn lights it; that the four numbers in the
 * readout are the ones the model computed rather than the ones the dials were set to; and
 * -- the promise the whole page rests on, tested here through the shipped single file
 * rather than in Node against the module -- that a line wide enough to stop the front
 * stops it, that a line a flame can reach across does not, and that doing nothing is a
 * decision with a price on it.
 *
 * Exact colours are the goldens' business. What is measured here is gross on purpose: cells
 * that changed, a count that grew, a number that agrees with the array it was measured from.
 *
 * UPDATE_GOLDEN=1 records frames instead of comparing them; look at every one before
 * accepting it. BROWSER=firefox|chromium picks the engine and the engine is named in every
 * failure, because a frame painted by one engine is not a baseline for the other.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { comparePng, goldenDir, listGoldens, shouldUpdate, writeBaseline } from './golden.mjs';
import { CELL, CONSUMABLE_LOAD, FUEL, FUEL_NAME, visibleMornings } from '../src/world.js';
import { BURNING } from '../src/fire.js';
import { CUT, LABOUR_START } from '../src/day.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(root, process.argv[2] ?? '.tmp/shots');
const pagePath = path.resolve(root, process.env.HTML_OUT ?? 'index.html');
const pageUrl = pathToFileURL(pagePath).href;
const engineName = process.env.BROWSER ?? 'chromium';
mkdirSync(outDir, { recursive: true });

const entry = process.env.PLAYWRIGHT_ENTRY;
const specifier = entry ? (entry.startsWith('/') ? pathToFileURL(entry).href : entry) : 'playwright';
const pkg = await import(specifier);
const engine = pkg[engineName] ?? pkg.default?.[engineName];
if (engine === undefined) throw new Error(`${specifier} exposes no ${engineName}`);

const failures = [];
function check(name, ok, detail = '') {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

// Playwright's own answer wins, because it is the answer that matches the engine this
// repository's baselines were painted with. A registry holding a different build number --
// which is what any machine with more than one Playwright on it looks like -- makes that
// call throw, and only then is the binary the wrapper found used, because not being able to
// look at the page is a worse trade than looking at it in a build whose text metrics are
// not the committed ones. Taking whichever chromium sorts last out of /nix/store and
// handing it over unconditionally was tried first, and it silently re-recorded every frame
// with another build's font fallback: 39% of the arrival baseline moved without the page
// changing at all.
let executablePath;
let engineFrom;
try {
  // `executablePath()` is arithmetic, not a lookup: it names the build the engine wants
  // whether or not it is installed, so existence is the actual question.
  const pinned = engine.executablePath();
  if (existsSync(pinned)) {
    executablePath = pinned;
    engineFrom = 'the build Playwright pins';
  } else {
    throw new Error(`${pinned} is not installed`);
  }
} catch {
  executablePath = process.env.BROWSER_PATH || undefined;
  engineFrom = executablePath ? 'the wrapper' : 'Playwright itself';
}
const browser = await engine.launch({
  executablePath,
  args: engineName === 'chromium'
    ? ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader']
    : [],
});

console.log(`engine: ${engineName} from ${engineFrom} at ${executablePath ?? 'its own default'}`);

// The phone rows are an Android phone, not a shrunken window: 2.75 is the device pixel
// ratio of the class of handset this page has to work on, and a frame painted at dpr 1 is a
// frame where every "is that pixelated?" judgement would be made against a picture no
// handset shows. The painter caps the backing store at 3, so this is inside what it does.
// How long the width fixture runs: 14:30, which is an hour after this day's front finishes
// crossing the forest to the line. Measured, not guessed -- see the comment on the fixture.
const RULE_RUN_SECONDS = 5.5 * 3600;

// The rail, the fold, and which rows the fold crosses -- the same question at every sideways
// size, so it is one function rather than two that drift apart. A row "carries" a control the
// hour is driven by if that control is inside it: those are the rows the check refuses to see
// cut, because a saw with its bottom edge off the screen is still the saw.
const railScan = () => {
  // Declared inside because a page function is handed to the browser as text: nothing outside it
  // is there when it runs, which is how the first version of this scan failed.
  const drives = ['#speed-0', '#speed-4', '#speed-12', '#look-ahead', '#reset',
    '#tool-cut', '#tool-light', '#tool-mop'];
  const fold = window.innerHeight;
  const primary = {};
  for (const [label, sel] of Object.entries({ valley: '#map', pause: '#speed-0', '4x': '#speed-4',
    '12x': '#speed-12', 'look ahead': '#look-ahead', 'next day': '#reset', 'cut a line': '#tool-cut',
    'light a backburn': '#tool-light', 'cool the edge': '#tool-mop' })) {
    const r = document.querySelector(sel).getBoundingClientRect();
    primary[label] = [Math.round(r.top), Math.round(r.bottom)];
  }
  const rows = [...document.querySelectorAll('aside.panel .row, aside.panel h2')]
    .filter((e) => !e.hidden && getComputedStyle(e).display !== 'none')
    .map((e) => {
      const r = e.getBoundingClientRect();
      const top = Math.round(r.top); const bottom = Math.round(r.bottom);
      return { label: e.id || e.textContent.trim().slice(0, 18), top, bottom,
        on: Math.round(Math.max(0, Math.min(fold, bottom) - top)),
        primary: drives.some((sel) => e.contains(document.querySelector(sel))) };
    });
  const bar = document.querySelector('.clockbar').getBoundingClientRect();
  const frame = document.querySelector('.map').getBoundingClientRect();
  const valley = document.getElementById('map').getBoundingClientRect();
  const bandEl = document.getElementById('hour-band');
  const band = bandEl.getBoundingClientRect();
  return { fold, primary, rows,
    cut: rows.filter((r) => r.top < fold && r.bottom > fold),
    clockbar: [Math.round(bar.top), Math.round(bar.bottom)],
    frame: [Math.round(frame.top), Math.round(frame.bottom)],
    aspect: valley.width / valley.height,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    band: { top: Math.round(band.top), bottom: Math.round(band.bottom),
      painted: getComputedStyle(bandEl).display !== 'none' } };
};

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800, touch: false, dpr: 1 },
  { name: 'phone-portrait', width: 390, height: 844, touch: true, dpr: 2.75 },
  { name: 'phone-landscape', width: 844, height: 390, touch: true, dpr: 2.75 },
];

// Frames that have to agree with a committed baseline. `reset()` puts the day back to 09:00
// on the same seeds and `step()` advances it a stated number of simulated seconds, so a
// frame belongs to a state rather than to however fast the machine happened to be.
const FRAMES = [
  // The season's close: the one screen a player works a whole week towards and the only place
  // the verdict is said. Reached by pressing the page's own button, because the close is what
  // the button does, and an idle valley gets there on the third morning. First in the list
  // because it is the only frame that wants a clean slate: the chalk and its magnifier belong
  // to the `marked` frame below, and `reset()` hands the ground back without wiping a player's
  // annotation -- so a close recorded after that frame would carry somebody else's plate.
  { state: 'close', season: true },
  { state: 'arrival', seconds: 0 },
  { state: 'afternoon', seconds: 4.5 * 3600 },
  // The ground one place is asking for, chalked and magnified. This is the only picture in the
  // game whose subject is smaller than a dozen screen pixels -- a two-cell clearance -- so the
  // plate is the only way that decision can be looked at, and a feature nobody can see cannot be
  // asserted by a screenshot either.
  { state: 'marked', seconds: 0, mark: 'the mill' },
];

for (const viewport of VIEWPORTS) {
  const ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.dpr,
    hasTouch: viewport.touch,
    isMobile: viewport.touch,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  console.log(`\n== ${viewport.name} ${viewport.width}x${viewport.height} ==`);

  // Every fixture starts from a reload rather than from `reset()`, which is now also a
  // rewind of the country (see the season checks below, which would go red if it were not).
  // The reload is still the zero, because a fixture touches page state as well as model
  // state -- one of them overwrites the fuel array, several set `day.labour` -- and only a
  // fresh document promises that nothing the previous check wrote is still there.
  const fresh = async () => {
    await page.goto(pageUrl);
    try {
      await page.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
    } catch (e) {
      // A page that never publishes its handle has usually thrown on the way there, and a bare
      // timeout says nothing about what threw. The bundle is one file, so the first console
      // error is the diagnosis: the two that cost an hour each were a module-scope `const` read
      // above its declaration, and an array the painter rendered before the model's first step.
      throw new Error(`${viewport.name}: the page never booted -- `
        + (errors.length > 0 ? errors.join(' | ') : 'the page reported no error at all'));
    }
    await page.evaluate(() => window.breakline.reset());
  };
  await fresh();

  const layout = await page.evaluate(() => {
    const p = window.breakline.painter;
    const r = p.canvas.getBoundingClientRect();
    return {
      css: [Math.round(r.width), Math.round(r.height)],
      exact: [r.width, r.height],
      bitmap: [p.canvas.width, p.canvas.height],
      dpr: p.dpr,
      cells: [window.breakline.world.cols, window.breakline.world.rows],
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      title: document.querySelector('h1').textContent.trim(),
      instruct: document.querySelector('.lede').textContent.includes('Drag on the map'),
      names: [...document.querySelectorAll('#houses .house')].length,
      explains: document.querySelector('details') !== null,
      // Where the page decided the tool box belongs. The DOM answers rather than the media
      // query, so this measures what the player gets instead of restating the stylesheet.
      box: { slot: document.getElementById('tool-slot').childElementCount,
             home: document.getElementById('tool-home').childElementCount,
             paceSlot: document.getElementById('pace-slot').childElementCount,
             paceHome: document.getElementById('pace-home').childElementCount },
      belowFold: (() => {
        const fold = window.innerHeight;
        // The valley means the picture, not its frame: held upright the frame also carries the
        // pace row, the hour's verdict and the verbs, so the frame is taller than any glass by
        // design and the check would be about that instead of about the country.
        const parts = { valley: '#map', pace: '#pace-slot', verdict: '#verdict',
                        'next day': '#reset',
                        'cut a line': '#tool-cut', 'light a backburn': '#tool-light',
                        'cool the edge': '#tool-mop', 'look ahead': '#look-ahead' };
        const out = {};
        for (const [label, sel] of Object.entries(parts)) {
          const bottom = document.querySelector(sel).getBoundingClientRect().bottom;
          if (bottom > fold) out[label] = `${Math.round(bottom)} of ${fold}`;
        }
        return out;
      })(),
      // The two boxes whose order is the layout's whole argument on a wide window: the readout
      // follows the picture it reads, and both have to be on the glass.
      edges: (() => {
        const edge = (sel) => {
          const r = document.querySelector(sel).getBoundingClientRect();
          return [Math.round(r.top), Math.round(r.bottom)];
        };
        return { valley: edge('#map'), verdict: edge('#verdict'), fold: window.innerHeight };
      })(),
    };
  });
  check(`${viewport.name}: the valley paints`, layout.css[0] > 200 && layout.css[1] > 150, `${layout.css.join('x')} css`);
  // The painter's own contract, against the unrounded layout box: a landscape phone gives a
  // fractional width, and comparing a rounded CSS width times a fractional dpr against a
  // rounded bitmap is a test of the rounding rather than of the backing store.
  check(`${viewport.name}: backing store is at device resolution`,
    layout.bitmap[0] === Math.round(layout.exact[0] * layout.dpr)
      && layout.bitmap[1] === Math.round(layout.exact[1] * layout.dpr),
    `dpr ${layout.dpr}, bitmap ${layout.bitmap.join('x')} for a ${layout.exact[0].toFixed(1)}x${layout.exact[1].toFixed(1)} css box`);
  check(`${viewport.name}: nothing hangs off the side`, layout.overflow <= 0, `${layout.overflow} px overflow`);
  // The painter fits the whole valley inside the element, so a canvas box that is wider than
  // the valley does not overflow -- it letterboxes, one axis is always flush, and every other
  // check here stays green while two black bars appear beside the map. That is how a phone
  // held on its side shipped: a 528x246 box, `ox` 54 css px, `oy` 0. The frame has to be the
  // shape of the subject, so this compares the box's own aspect with the valley's.
  const aspect = layout.exact[0] / layout.exact[1];
  const wanted = layout.cells[0] / layout.cells[1];
  check(`${viewport.name}: the map frame is the shape of the valley`,
    Math.abs(aspect / wanted - 1) < 0.02,
    `frame ${aspect.toFixed(2)} against valley ${wanted.toFixed(2)}, ${(100 * (aspect / wanted - 1)).toFixed(0)}% off`);
  check(`${viewport.name}: says what it is and what to do`,
    layout.title.includes('BREAK') && layout.instruct, layout.title);
  check(`${viewport.name}: the three places are listed`, layout.names === 3, `${layout.names} rows`);
  // Held upright the tool box is a card under the valley, because on a portrait phone the rail
  // begins below the bottom of the screen; on its side, and on a desktop, it is back in the rail
  // beside the map. One node moves, so there is one set of buttons either way -- and upright,
  // the hour has to be playable without scrolling: the valley, the hour's verdict, the three
  // verbs, the width, and the crew that pays for them -- the verdict is in the map's frame
  // because the row under the tools put it at y=830 of 844, where it showed 14 px of itself,
  // and it is out of that frame again below 820 px of glass, where the same card would have
  // pushed the verbs off the bottom. The legend may need a swipe; the controls and the readout
  // may not, because a control nobody reaches is not a control.
  const upright = viewport.name === 'phone-portrait';
  // `wanted` is the valley's aspect a few lines above; this one is about where a box belongs.
  const placed = upright ? { in: 1, out: 0 } : { in: 0, out: 1 };
  check(`${viewport.name}: the tool box sits ${upright ? 'under the valley' : 'in the rail'}, and there is one of it`,
    layout.box.slot === placed.in && layout.box.home === placed.out,
    `slot ${layout.box.slot} rail home ${layout.box.home}`);
  check(`${viewport.name}: the pace row sits ${upright ? 'with the clock' : 'in the rail'}, and there is one of it`,
    layout.box.paceSlot === placed.in && layout.box.paceHome === placed.out,
    `frame slot ${layout.box.paceSlot} rail home ${layout.box.paceHome}`);
  if (upright) {
    check(`${viewport.name}: the valley, the verdict and every control fit the first screen`,
      Object.keys(layout.belowFold).length === 0,
      Object.entries(layout.belowFold).map(([k, v]) => `${k} at ${v}`).join(', ') || 'all above the fold');
  } else if (viewport.name === 'desktop') {
    // A wide window spends its fold on the valley: 141 px remain under it, the readout wants
    // 109 of them and the legend wants 110, so only one of the two can be on the glass. The
    // readout wins -- it is rewritten every hour, and the legend's six swatches are repeated in
    // the explainer. This fails if the card ever drops back under the legend, which is where it
    // sat at y=785 of 800: a card that showed 15 px of itself through a whole afternoon.
    check(`${viewport.name}: the hour's verdict is on the glass, under the valley it reads`,
      layout.edges.verdict[0] >= layout.edges.valley[1] - 1
        && layout.edges.verdict[1] <= layout.edges.fold,
      `verdict ${layout.edges.verdict.join('-')}, valley ends ${layout.edges.valley[1]}, fold ${layout.edges.fold}`);
  } else {
    // Sideways the page had no reach check at all, and it showed: `Next day` finished at 406 of a
    // 390 px glass, so ending the afternoon meant scrolling the valley away, and on the smallest
    // common phone the layout did not even engage -- 640x360 grew a 414 px map on a 360 px glass
    // and put the tool box 924 px below the fold. Two rules, both about the hour rather than the
    // whole page: the country and the controls that drive it are on the glass without a scroll,
    // and the fold breaks the rail as little as it can. That second rule is narrower than it
    // sounds, and the arithmetic is why: on a 390 px glass the rail runs 105 to 390, and the pace
    // row plus four control rows -- 44 px of button on a 51 px pitch -- want 255 px of the 285
    // there are. So *some* row is crossed at this shape whatever the page contains, and moving the
    // rail by 6 px only moves which row it is. What can be promised is the thing a player
    // feels: the fold crosses at most one row, and never one carrying a control the hour is
    // driven with. An earlier version also demanded that no more than half of the crossed row be
    // on the glass, and that one is unsatisfiable -- on a 360 px handset the pace row and the verb
    // row are each two lines deep (93 px and 96 px of a 316 px rail), which makes the rail 356 px
    // against 256 px of glass, so *something* is half-on wherever the order puts it. Choosing
    // which row the fold lands in is the entire decision, and it is made by ordering: the two rows
    // this check protects are the ones the hour is driven with.
    const reach = await page.evaluate(railScan);
    const below = Object.entries(reach.primary).filter(([, [, bottom]]) => bottom > reach.fold);
    check(`${viewport.name}: the hour is playable without a scroll`,
      below.length === 0,
      below.map(([label, [top, bottom]]) => `${label} ${top}-${bottom}`).join(', ')
        || `the valley and all eight primary controls above ${reach.fold}`);
    check(`${viewport.name}: and the fold cuts at most one row of the rail, and not a driven one`,
      reach.cut.length <= 1 && reach.cut.every((r) => !r.primary),
      reach.cut.map((r) => `${r.label} ${r.top}-${r.bottom} with ${r.on} px on the glass`
        + `${r.primary ? ', carrying a primary control' : ''}`).join(', ') || 'every row is whole');

    // The hour's verdict, which this shape of glass has no room for under the map: 278 px of frame
    // with its clock pills, 193 px of card, 390 px of glass. It sits at the head of the rail now,
    // and three homes were measured before that one -- pinned under the frame it printed sliced,
    // whole in the rail it landed 843 px down with the valley gone, and over the country it stood
    // on the building labels. So what is asserted is not that a card exists but that this one is
    // readable and free: whole on the glass at rest, the model's own short sentence rather than a
    // caption somebody wrote for the picture, first in the rail, and overlapping no control.
    const band = await page.evaluate(() => {
      const el = document.getElementById('hour-band');
      const box = el.getBoundingClientRect();
      const over = (b) => box.top < b.bottom - 1 && b.top < box.bottom - 1
        && box.left < b.right - 1 && b.left < box.right - 1;
      const advice = window.breakline.day.advisory(window.breakline.fire);
      return { display: getComputedStyle(el).display, text: el.textContent, brief: advice.brief,
        top: Math.round(box.top), bottom: Math.round(box.bottom), fold: window.innerHeight,
        leads: box.bottom <= document.getElementById('pace-row').getBoundingClientRect().top + 1,
        onPace: over(document.getElementById('pace-row').getBoundingClientRect()),
        onVerb: over(document.getElementById('tool-cut').getBoundingClientRect()),
        onValley: over(document.getElementById('map').getBoundingClientRect()) };
    });
    check(`${viewport.name}: the hour's verdict is on the glass at rest, without a scroll`,
      band.display === 'block' && band.text !== '' && band.top >= 0 && band.bottom <= band.fold,
      `${band.top}-${band.bottom} of ${band.fold}: ${band.text}`);
    check(`${viewport.name}: and it is the models own short sentence, not a caption`,
      band.text === band.brief && band.brief !== '', band.text);
    check(`${viewport.name}: it leads the rail and stands on nothing`,
      band.leads && !band.onPace && !band.onVerb && !band.onValley,
      `band ${band.top}-${band.bottom}${band.onValley ? ', over the valley' : ''}${band.onVerb ? ', over a verb' : ''}`);

    // Two smaller handsets on their side: 640x360 is a five-inch phone and 740x360 is the class
    // of handset a finger wider, and they differ in exactly the way this layout turns on -- the
    // rail is 314 px on one and 409 px on the other, so the three verbs wrap on both and neither
    // can also carry the hour's sentence. Both are checked against the same rules as the 844x390
    // above, plus the one thing only they fail: the map frame is sized from the height and its
    // readout row lives under the canvas, so when that row wraps to three lines the frame runs
    // past the glass and the hour, the wind and the damp hang off the bottom of the screen.
    for (const small of [{ width: 640, height: 360 }, { width: 740, height: 360 }]) {
      const where = `${small.width}x${small.height}`;
      const smallCtx = await browser.newContext({ viewport: { width: small.width, height: small.height },
        deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      const smallPage = await smallCtx.newPage();
      await smallPage.goto(pageUrl);
      await smallPage.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const tiny = await smallPage.evaluate(railScan);
      await smallPage.screenshot({ path: path.resolve(outDir, `${viewport.name}-${where}.png`) });
      await smallCtx.close();
      check(`${viewport.name} at ${where}: the valley and its readout row are both on the glass`,
        tiny.frame[0] >= 0 && tiny.frame[1] <= tiny.fold,
        `frame ${tiny.frame.join('-')}, clockbar ${tiny.clockbar.join('-')}, fold ${tiny.fold}`);
      check(`${viewport.name} at ${where}: the pace row and the first verb are reached without a scroll`,
        tiny.primary['4x'][1] <= tiny.fold && tiny.primary['cut a line'][0] < tiny.fold,
        `4x ${tiny.primary['4x'].join('-')}, first verb ${tiny.primary['cut a line'].join('-')}, fold ${tiny.fold}`);
      // The band is switched off here on purpose, and the reason is a measurement: it costs the
      // rail 61 px, and on a rail this narrow the verbs are already two rows deep -- with the band
      // on, `Cool the edge` sat at 346-389 of a 360 px glass. A sentence is not worth a verb, so
      // the card under the map says it instead, one flick down.
      check(`${viewport.name} at ${where}: the short verdict gives way rather than push a verb off`,
        !tiny.band.painted && tiny.primary['cool the edge'][1] <= tiny.fold,
        `band ${tiny.band.top}-${tiny.band.bottom} painted=${tiny.band.painted}, `
        + `Cool the edge ${tiny.primary['cool the edge'].join('-')}, fold ${tiny.fold}`);
      check(`${viewport.name} at ${where}: and the fold still cuts at most one row, never a driven one`,
        tiny.cut.length <= 1 && tiny.cut.every((r) => !r.primary),
        tiny.cut.map((r) => `${r.label} ${r.top}-${r.bottom} with ${r.on} px on the glass`
          + `${r.primary ? ', carrying a primary control' : ''}`).join(', ') || 'every row is whole');
      check(`${viewport.name} at ${where}: the map is still the shape of the valley, and nothing runs off the side`,
        Math.abs(tiny.aspect / (layout.cells[0] / layout.cells[1]) - 1) < 0.02 && tiny.overflow <= 0,
        `aspect ${tiny.aspect.toFixed(3)}, ${tiny.overflow} px overflow`);
    }
  }

  if (viewport.name !== 'phone-landscape') {
    // One sentence, one place. On a laptop and upright the card is already on the glass with its
    // arithmetic shown, and a second copy of it is noise -- so the band is off, and this fails if
    // the sideways query ever leaks into the layout that does not need it.
    const painted = await page.evaluate(() => {
      const el = document.getElementById('hour-band');
      return getComputedStyle(el).display !== 'none';
    });
    check(`${viewport.name}: the short verdict stays off where the card is already on the glass`,
      !painted, 'the band would have said the hour twice');
  }

  // The frames come before the fixtures. The fixtures rewrite the ground -- one of them
  // replaces the fuel with a monoculture to isolate the width rule -- and a baseline belongs
  // to the day as the seeds made it, not to whatever the last check left behind.
for (const frame of FRAMES) {
    await page.evaluate(([seconds, mark, season]) => {
      window.breakline.reset();
      if (season) {
        // Play the season out through the door a player has: the button under the map. It is
        // the button that renames itself when the season ends, so the same read says when to
        // stop -- and stopping *before* the press is what leaves the close on the glass.
        const button = document.getElementById('reset');
        for (let n = 0; n < 12; n += 1) {
          window.breakline.step(24 * 3600);
          if (button.textContent.trim() === 'New season') break;
          button.click();
        }
      } else if (seconds > 0) {
        window.breakline.step(seconds);
      }
      // Draw the plume from zero rather than from wherever the last fixture left it.
      // `spawned` is the smoke's only memory -- each puff's birth cell, size and age come out
      // of hash2 of that counter, and its place from the hour it was born and the hour it is
      // seen at -- and `reset()` clears the puffs but not the count, so the plume in a frame
      // depended on everything the session had burnt before it. Measured on an unchanged
      // build: two runs of the afternoon frame disagreed over 1.75% of the picture, which is
      // 17 times the tolerance, in the sky above the fire.
      const p = window.breakline.painter;
      p.puffs.length = 0;
      p.spawned = 0;
      // The note over the map is a five-second answer to something the player just did, so it
      // is not part of a state a baseline can own: whether it was up would depend on how long
      // this run had taken since the day last spoke, and the afternoon run always says
      // something (the wind comes round at noon). The card is checked where it belongs -- with
      // the gestures, above.
      document.getElementById('note-card').hidden = true;
      // The plate picks a corner by asking what is on the picture, so the note has to be away
      // before it is placed -- and away again after, because marking a place is exactly the kind
      // of thing that makes the page speak. Recorded once, before, the frame would have carried
      // whichever sentence the mark had just said, and that sentence leaves the map on its own
      // clock: the baseline would belong to how fast this machine was, which is the one thing a
      // baseline may never belong to.
      if (mark !== undefined) {
        window.breakline.markPlace(mark);
        document.getElementById('note-card').hidden = true;
      }
    }, [frame.seconds, frame.mark, frame.season === true]);
    // Two frames, not one: the first draws the day the fixture asked for, the second settles
    // the plume that frame spawns. The day is paused at this point, so nothing else moves.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const name = `${viewport.name}-${frame.state}.png`;
    const shot = path.join(outDir, name);
    await page.screenshot({ path: shot });
    if (frame.state === 'close') {
      // The pixels say the close exists; these say it is telling the truth and that it is where
      // the player is looking. The plate's line has to be the model's line, its tint the tint of
      // the outcome it reports, and it has to be on the glass without scrolling -- the first
      // version of this lived in the card under the map and measured 1027 of 800.
      const verdict = await page.evaluate(() => {
        const plate = document.getElementById('season-plate');
        const box = plate === null ? null : plate.getBoundingClientRect();
        return {
          said: plate === null ? null : plate.textContent,
          classes: plate === null ? null : plate.className,
          shown: plate === null ? null : !plate.hidden,
          line: window.breakline.day.verdictLine(),
          outcome: window.breakline.day.seasonOutcome().outcome,
          top: box === null ? null : Math.round(box.top),
          bottom: box === null ? null : Math.round(box.bottom),
          fold: window.innerHeight,
          // The band and the plate share one sentence about the same afternoon, so the close is
          // decided once: `brief` is empty when the season is over and the plate has the edge.
          band: (() => {
            const b = document.getElementById('hour-band');
            return getComputedStyle(b).display !== 'none' && !b.hidden;
          })(),
          rows: document.querySelectorAll('#season p').length,
          // The overlap that a looked-at picture catches and a fold check does not: the verdict
          // is set across the picture, the zoom column is set down its right edge, and on a
          // phone the two used to meet in the middle of a word.
          clash: (() => {
            const a = plate === null ? null : plate.getBoundingClientRect();
            const out = document.getElementById('zoom-out').getBoundingClientRect();
            const fit = document.getElementById('zoom-fit');
            const boxes = [out];
            if (fit !== null && !fit.hidden) boxes.push(fit.getBoundingClientRect());
            return a === null ? null : boxes.some((b) => a.left < b.right && b.left < a.right
              && a.top < b.bottom && b.top < a.bottom);
          })(),
        };
      });
      check(`${viewport.name}: the verdict on the valley is the model's own line, in its own tint`,
        verdict.said !== null && verdict.shown && verdict.said === verdict.line
          && verdict.classes === `seasonplate ${verdict.outcome}`,
        `plate "${verdict.said}" on a season read as ${verdict.outcome}`);
      check(`${viewport.name}: and it is on the glass where the season ends, above the fold`,
        verdict.top !== null && verdict.top >= 0 && verdict.bottom <= verdict.fold,
        `plate spans ${verdict.top}-${verdict.bottom} of ${verdict.fold}`);
      check(`${viewport.name}: and it never runs under the zoom column`,
        verdict.clash === false,
        `plate top ${verdict.top} against the zoom buttons`);
      check(`${viewport.name}: with the day rows still under the map to show the working`,
        verdict.rows >= 4, `${verdict.rows} lines in the close card`);
      check(`${viewport.name}: and the rail's short verdict stands down for the plate`,
        verdict.band === false, verdict.band ? 'both said the close' : 'one sentence about the season');
      // The close is also the one moment the pace row grows: `The mornings` appears in it and the
      // row wraps, moving everything under it by a line. The tools are not checked here -- with
      // nothing alight there is nothing to cut -- but the two buttons the week has been played
      // towards, and the country the walk goes over, have to be on the glass wherever the season
      // ends. Sideways that is where the wrap used to push `New season` off the screen.
      const closeReach = await page.evaluate(() => {
        const fold = window.innerHeight;
        const wanted = { valley: '#map', mornings: '#mornings', 'new season': '#reset' };
        const out = {};
        for (const [label, sel] of Object.entries(wanted)) {
          const e = document.querySelector(sel);
          if (e === null || e.hidden) { out[label] = null; continue; }
          const r = e.getBoundingClientRect();
          out[label] = [Math.round(r.top), Math.round(r.bottom)];
        }
        return { fold, out };
      });
      check(`${viewport.name}: and the close keeps the walk and the way back on the glass`,
        Object.entries(closeReach.out).every(([, box]) => box !== null && box[1] <= closeReach.fold),
        Object.entries(closeReach.out)
          .map(([label, box]) => `${label} ${box === null ? 'absent' : box.join('-')}`).join(', ')
          + ` of ${closeReach.fold}`);
      // The card and the button are one promise, so they are checked against each other rather
      // than against a sentence copied into this file: the close may only tell the player to press
      // the walk when the walk is on the glass, and may not leave it unmentioned when it is. The
      // first version of this lived in `duskLine`, which a valley that burnt itself out -- nearly
      // every season -- never reads.
      const promise = await page.evaluate(() => {
        const button = document.getElementById('mornings');
        return {
          card: document.getElementById('verdict').textContent,
          name: button.textContent.trim(),
          shown: !button.hidden,
        };
      });
      check(`${viewport.name}: the close card names the walk exactly when the walk is on the glass`,
        promise.shown === promise.card.includes(promise.name),
        `button shown ${promise.shown}; card ends "${promise.card.slice(-110)}"`);
      // Which afternoon took which ground. The control is the only way the season's *shape* can
      // be read off the map -- the ledger says 283 ha and 424 ha, the map says nothing about which
      // grey went when -- so it is checked as an interaction: it exists only at the close, it
      // offers exactly the afternoons that took ground, it changes the picture, and putting it
      // away gives back the frame that was there before, pixel for pixel.
      const cycle = await page.evaluate(async () => {
        const button = document.getElementById('mornings');
        const canvas = document.getElementById('map');
        const ctx = canvas.getContext('2d');
        // A stride across the canvas rather than every pixel: the question is whether the picture
        // moved, and 3,400 samples say that with a mean over 765 per sample.
        //
        // The words the map paints are left out of the count, and that is a deliberate change made
        // on 2026-12-09 with the reason measured: walking the mornings leaves a sentence on the
        // glass that was not there to begin with (measured: the card was at 0x0 with nothing
        // hidden before the walk and 430x56 hiding one place after it), and a name under a panel
        // is not painted at all -- `Painter.onGlass`. So what has to come back pixel for pixel is
        // the country: the ground, the front, the ash, the chalk. Whether the words follow the
        // panels rather than the ground is the job of the four label checks below, and the words
        // are held by the frames in tests/golden.
        const ground = () => {
          const p = window.breakline.painter;
          const marks = [...(p.placeBoxes ?? [])];
          if (p.fireBox !== null && p.fireBox !== undefined) marks.push(p.fireBox);
          return marks.map((b) => ({ x0: b.x * p.dpr, x1: (b.x + b.width) * p.dpr,
            y0: b.y * p.dpr, y1: (b.y + b.height) * p.dpr }));
        };
        const look = () => {
          const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const marks = ground();
          let sum = 0;
          let seen = 0;
          for (let o = 0; o < d.length; o += 4 * 97) {
            const n = o / 4;
            const x = n % canvas.width;
            const y = (n - x) / canvas.width;
            if (marks.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) continue;
            sum += d[o] + d[o + 1] + d[o + 2];
            seen += 1;
          }
          return { sum, seen };
        };
        // Settled frames, not the instant after the click: the canvas is painted by the page's
        // own animation loop, so a sample taken on the same task as the click reads the frame
        // before it. That is how the first draft of this check passed its "putting it away is
        // clean" half while its "picking a morning changes the map" half was measuring nothing.
        const settle = () => new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(done));
        });
        const said = () => ({
          card: (() => {
            const r = document.getElementById('note-card').getBoundingClientRect();
            return `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
          })(),
          hidden: (window.breakline.painter.placeBoxes ?? []).filter((x) => x.shown === false)
            .map((x) => x.i).join('+') || 'none',
        });
        const at = { ...look(), ...said() };
        const before = at;
        const labels = [];
        let step = 0;
        let on = null;
        for (; step < 12; step += 1) {
          button.click();
          await settle();
          labels.push(button.textContent.trim());
          if (button.textContent.trim() === 'The mornings') break;
          if (on === null) on = look();
        }
        const after = { ...look(), ...said() };
        document.getElementById('note-card').hidden = true;
        return {
          hidden: button.hidden, labels, shown: window.breakline.painter.morning,
          pressed: button.getAttribute('aria-pressed'),
          plainDelta: Math.abs(after.sum - before.sum) / before.seen,
          samples: after.seen, beforeCard: before.card, afterCard: after.card,
          beforeHidden: before.hidden, afterHidden: after.hidden,
          litDelta: on === null ? null : Math.abs(on.sum - before.sum) / before.seen,
        };
      });
      // The list is computed here, in Node, from the same rule the page calls -- so a control that
      // quietly offered a different set of afternoons than the country contains goes red rather
      // than agreeing with itself.
      const burnt = visibleMornings(await page.evaluate(() => ({
        taken: Uint8Array.from(window.breakline.world.taken),
        cols: window.breakline.world.cols,
        rows: window.breakline.world.rows,
      })));
      check(`${viewport.name}: the close offers the afternoons that took ground, and no others`,
        !cycle.hidden && cycle.labels.length === burnt.length + 1
          && cycle.labels.slice(0, -1).join(',') === burnt.map((d) => `Morning ${d}`).join(','),
        `${burnt.length} afternoons worth showing, cycle read ${cycle.labels.join(' -> ')}`);
      check(`${viewport.name}: picking an afternoon changes the country you are looking at`,
        cycle.litDelta !== null && cycle.litDelta > 10,
        `mean change ${cycle.litDelta === null ? 'none' : cycle.litDelta.toFixed(1)} of 765 per sample`);
      check(`${viewport.name}: and putting it away gives back the frame that was there before`,
        cycle.shown === 0 && cycle.pressed === 'false' && cycle.plainDelta < 0.05,
        `mean ground residue ${cycle.plainDelta.toFixed(3)} with the layer off, over `
        + `${cycle.samples} pixels outside the map's words; the card was at ${cycle.beforeCard} `
        + `hiding ${cycle.beforeHidden} and is at ${cycle.afterCard} hiding ${cycle.afterHidden}`);
      // The button arrives at the close with a name, and `The mornings` is not a label that
      // explains itself. The card that explains it measured 1027 of 800 on this state, so the
      // close has to introduce the walk where the player is already looking -- in the page's own
      // note, above the verdict rather than over it, and spoken by the page's own frame loop
      // rather than by `step`, which is why this waits for two frames the way the settle above
      // does. Sampled after the cycle so it cannot leak its overlay into a canvas reading.
      const hint = await page.evaluate(async () => {
        const b = window.breakline;
        b.reset();
        const button = document.getElementById('reset');
        for (let n = 0; n < 12; n += 1) {
          b.step(24 * 3600);
          if (button.textContent.trim() === 'New season') break;
          button.click();
        }
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const note = document.getElementById('note-card');
        const plate = document.getElementById('season-plate');
        const a = note.getBoundingClientRect();
        const plateBox = plate.getBoundingClientRect();
        const out = {
          up: !note.hidden,
          text: note.textContent,
          name: document.getElementById('mornings').textContent.trim(),
          dayButton: document.getElementById('reset').textContent.trim(),
          over: Math.round(Math.max(0, Math.min(a.right, plateBox.right) - Math.max(a.left, plateBox.left))
            * Math.max(0, Math.min(a.bottom, plateBox.bottom) - Math.max(a.top, plateBox.top))),
          aboveFold: a.bottom <= window.innerHeight,
          walkOffered: !document.getElementById('mornings').hidden,
        };
        note.hidden = true;
        return out;
      });
      check(`${viewport.name}: the close introduces the walk over the map, in the page's own voice`,
        hint.walkOffered && hint.up && hint.text.includes(hint.name)
          && hint.text.includes(hint.dayButton) && hint.over === 0 && hint.aboveFold,
        `note ${hint.up ? 'up' : 'not up'}, ${hint.over} px over the plate, on the glass: `
        + `${hint.aboveFold}, "${hint.text.replace(/\s+/g, ' ').slice(0, 80)}"`);

    }
    const baseline = path.join(goldenDir(root), name);
    if (shouldUpdate()) {
      writeBaseline(goldenDir(root), name, readFileSync(shot));
      console.log(`  recorded ${name}`);
    } else if (!existsSync(baseline)) {
      check(`${viewport.name}: ${frame.state} has a baseline`, false, `no ${name} under tests/golden`);
    } else {
      const difference = await comparePng(page, shot, baseline, { maxDiffFraction: 0.001 });
      check(`${viewport.name}: ${frame.state} matches its baseline`, difference === null,
        difference === null ? '' : `[${engineName}] ${difference}`);
    }
  }

  // The sentence is drawn over the country, and the rule that picks which edge it sits on
  // counted the chalk you are aiming at and the map's own names -- but not the fire. Measured
  // on the shipped page at 13:15 with the look ahead open: the bottom edge put 816 of 1179
  // alight cells behind the panel on a 1280x800 window, where the top edge had none of the
  // front on it, and the card is gone before any golden frame settles, so no picture was ever
  // asked about it. The promise a player can feel is the relative one: the page may cover some
  // of a front that is everywhere, but it may not cover more of it than the edge it did not
  // choose, and it may not bury more than a twentieth of the front when a kinder edge existed.
  await fresh();
  const cardOverFront = await page.evaluate(async () => {
    const b = window.breakline;
    b.step(4.25 * 3600);
    b.lookAhead();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const card = document.getElementById('note-card');
    const scene = card.parentElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const kx = scene.width / b.world.cols;
    const ky = scene.height / b.world.rows;
    const shareOver = (rect) => {
      const lit = b.fire.burningCells;
      if (lit.length === 0) return 0;
      let under = 0;
      for (const i of lit) {
        const x = ((i % b.world.cols) + 0.5) * kx;
        const y = (Math.floor(i / b.world.cols) + 0.5) * ky;
        if (x >= rect.left - scene.left && x <= rect.right - scene.left
          && y >= rect.top - scene.top && y <= rect.bottom - scene.top) under += 1;
      }
      return under / lit.length;
    };
    const chosen = shareOver(box);
    // The edge the page did not take, laid out at the card's own height.
    const other = card.classList.contains('high')
      ? { left: box.left, right: box.right, top: scene.bottom - box.height, bottom: scene.bottom }
      : { left: box.left, right: box.right, top: scene.top, bottom: scene.top + box.height };
    const alt = shareOver(other);
    const spoken = !card.hidden;
    card.hidden = true;
    return { chosen, alt, lit: b.fire.burningCells.length, spoken,
      edge: card.classList.contains('high') ? 'top' : 'bottom' };
  });
  check(`${viewport.name}: the sentence does not stand between the player and the fire`,
    cardOverFront.spoken
      && (cardOverFront.chosen <= 0.05 || cardOverFront.chosen <= cardOverFront.alt),
    `${cardOverFront.edge} edge covers ${(cardOverFront.chosen * 100).toFixed(0)}% of `
    + `${cardOverFront.lit} alight cells, the other edge ${(cardOverFront.alt * 100).toFixed(0)}%`);

    // The fire consumes the fuel, not the valley. Both halves of that were broken once, and
  // both were found by looking rather than by assertion: ash drawn from a per-cell tone
  // alone carries no shading, so the ridge vanishes into a flat sheet, and an ash keyed to
  // the same luminance as the forest it replaced stops reading as aftermath at all.
  //
  // So the two map layers are compared over the same ground: `ashField` is what the valley
  // looks like with its fuel gone, `field` is what it looks like with the fuel standing, and
  // the third sample is the country at large for scale. Comparing the scar against the
  // standing country *in general* would be unfair in the other direction -- the fire ate
  // upland forest and the sunlit grass flats are the brightest thing on the map -- so the
  // "is it legible as aftermath" number is taken against the very cells it burnt.
  await fresh();
  await page.evaluate(() => window.breakline.step(7.5 * 3600));
  const scar = await page.evaluate(() => {
    const p = window.breakline.painter;
    const fire = window.breakline.fire;
    const { cols, rows, fuel } = window.breakline.world;
    const read = (cv) => cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    if (!p.ashField) return null;
    const lit = read(p.field);
    const ash = read(p.ashField);
    const f = p.fieldScale;
    // The ground raster is a window of the valley at the screen's own resolution rather than
    // three samples a cell from the valley's corner -- see `mapWindow` -- so a cell is found by
    // its place in the window. `f` stays the number of samples taken across a cell.
    const win = p.mapWindow;
    const s = p.mapScale;
    const wide = p.field.width;
    // Clamped, because the last cell of the last row samples at the raster's own edge and
    // `round` puts that one pixel past it: an index off the end reads undefined, and one NaN
    // in a mean is a NaN out.
    const at = (cx, cy, dx, dy) => {
      const px = Math.min(wide - 1, Math.max(0, Math.round((cx - win.x + (dx + 0.5) / f) * s)));
      const py = Math.min(p.field.height - 1,
        Math.max(0, Math.round((cy - win.y + (dy + 0.5) / f) * s)));
      return (py * wide + px) * 4;
    };
    const luma = (d, o) => 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
    const spread = (a) => {
      const s = [...a].sort((x, y) => x - y);
      return [s[Math.floor(s.length * 0.1)], s[Math.floor(s.length * 0.9)]];
    };
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const scarred = [];
    const sameGround = [];
    const standing = [];
    // The same three means, kept apart by the fuel the burn came through. One ash tone has
    // to separate from cured gold and from dark forest at once and cannot; see the check.
    const byClass = new Map();
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        // Never taken at fit, where the window is the whole valley; written so the check stays
        // honest if it is ever moved into a fixture that is looking at part of the country.
        if (cx < win.x || cy < win.y || cx >= win.x + win.cols || cy >= win.y + win.rows) continue;
        const isBurnt = fire.state[cy * cols + cx] === 2;
        for (let dy = 0; dy < f; dy += 1) {
          for (let dx = 0; dx < f; dx += 1) {
            const o = at(cx, cy, dx, dy);
            if (isBurnt) {
              const here = luma(ash, o);
              const was = luma(lit, o);
              scarred.push(here);
              sameGround.push(was);
              const type = fuel[cy * cols + cx];
              const c = byClass.get(type) ?? { scar: 0, ground: 0, px: 0 };
              c.scar += here;
              c.ground += was;
              c.px += 1;
              byClass.set(type, c);
            } else {
              standing.push(luma(lit, o));
            }
          }
        }
      }
    }
    const scarRange = spread(scarred);
    // The fair yardstick for "does the ground still read" is the same ground: the standing
    // country at large varies mostly by *fuel*, gold grass against dark forest, and a layer
    // with one surface colour can never match that range and need not.
    const groundRangeFull = spread(sameGround);
    return {
      cells: scarred.length / (f * f),
      scarMean: Math.round(mean(scarred)),
      groundMean: Math.round(mean(sameGround)),
      scarRange: scarRange.map(Math.round),
      groundRange: groundRangeFull.map(Math.round),
      standingRange: spread(standing).map(Math.round),
      classes: [...byClass.entries()].map(([type, c]) => {
        const ratio = c.scar / c.ground;
        return { type, cells: Math.round(c.px / (f * f)), sep: ratio >= 1 ? ratio : 1 / ratio };
      }),
    };
  });
  check(`${viewport.name}: the burnt ground is lit like the ground it is`,
    scar !== null && scar.cells > 500
      // Two claims, both about the layer rather than about where the fire happened to go. The
      // scar must hold relief of its own -- a flat sheet spans nothing -- and it must read
      // *different* from the ground it replaced. The ratio this check used to demand, half the
      // range of the same ground with its fuel on it, measured the fire's route as much as the
      // painter: the places moved and the burn went over flatter country, and a layer with one
      // surface colour was never going to span a sunlit grass flat and a shaded gully at once.
      // Separation by fuel class is measured next to this check, which is where that claim lives.
      && scar.scarRange[1] - scar.scarRange[0] > 40
      && Math.abs(scar.scarMean - scar.groundMean) >= 8,
    scar === null
      ? 'the painter has no ash layer to measure'
      : `${scar.cells} burnt cells span luma ${scar.scarRange.join('-')} where the same ground with its `
        + `fuel on it spans ${scar.groundRange.join('-')}, and the country at large ${scar.standingRange.join('-')}`);
  // Split by fuel class rather than averaged over the burn, because the average is what lied
  // here: the burnt country's own range is mostly a *fuel* range -- cured gold against dark
  // forest -- and a pale ash sitting on gold cancels against it while the same tone on forest
  // sings. Measured on this frame before the split, grass separated by 1.03x, heath 1.23x,
  // forest 1.48x, and the aggregate passed. The bar is the same 1.25x it always was, in either
  // direction, per class the fire actually ate enough of to be worth asking about.
  const crossed = scar === null ? [] : scar.classes.filter((c) => c.cells > 200);
  const fuelName = (type) => Object.keys(FUEL).find((k) => FUEL[k] === type)?.toLowerCase() ?? `fuel ${type}`;
  check(`${viewport.name}: the scar reads as aftermath on every fuel the fire crossed`,
    scar !== null && crossed.length >= 2 && crossed.every((c) => c.sep > 1.25),
    scar === null
      ? 'the painter has no ash layer to measure'
      : `${crossed.map((c) => `${fuelName(c.type)} ${c.sep.toFixed(2)}x over ${c.cells} cells`).join(', ')}`
        + ` -- mean luma ${scar.scarMean} where ${scar.groundMean} was the same ground with its fuel on it`);

  // A column of smoke you cannot see is not a tell, and this one has shipped invisible. At
  // the values it had, the whole plume moved 0.35 per cent of the map by more than eight units
  // of luma; a size later read out of a hash slot that does not exist came back NaN, which
  // canvas answers by drawing nothing and saying nothing. Neither failure shows up as an error
  // and neither shows up as a layout problem, so the smoke is weighed rather than looked at:
  // the frame is painted, painted again with the puff list emptied, and the two are subtracted.
  //
  // The state is made on purpose. The strike lands on the ridge, where the afternoon wind
  // carries the column off the top of the map; a fire in the middle of the valley is the case
  // the tell exists for, and it is the case a player meets as soon as they light a backburn.
  await fresh();
  const plume = await page.evaluate(async () => {
    const b = window.breakline;
    const canvas = document.getElementById('map');
    const g = canvas.getContext('2d');
    b.step(2 * 3600);
    b.ignite(150, 75);
    b.step(90 * 60);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const read = () => g.getImageData(0, 0, canvas.width, canvas.height).data;
    const lit = read();
    const saved = b.painter.puffs.slice();
    b.painter.puffs.length = 0;
    b.painter.render(b.fire, b.day);
    const bare = read();
    b.painter.puffs.push(...saved);
    b.painter.render(b.fire, b.day);
    const luma = (d, o) => 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
    let moved = 0;
    let run = 0;
    for (let o = 0; o < lit.length; o += 4) {
      const d = luma(lit, o) - luma(bare, o);
      run += d;
      if (Math.abs(d) > 8) moved += 1;
    }
    return { puffs: saved.length, burning: b.fire.burningCount,
      pct: (100 * moved) / (lit.length / 4), mean: run / (lit.length / 4) };
  });
  check(`${viewport.name}: the plume is on the map rather than in the model`,
    plume.puffs > 0 && plume.pct > 3 && plume.mean > 0.2,
    `${plume.puffs} parcels over ${plume.burning} alight cells move ${plume.pct.toFixed(1)}% of the `
      + `canvas by more than 8 units of luma, brightening it by ${plume.mean.toFixed(2)} on average`);

  // The gesture is the whole interface, so it is driven through events rather than through
  // the model: press on the map, drag, let go, and ground that was standing is now a line
  // that cost something to cut.
  await fresh();
  const idle = await page.evaluate(() => ({
    metres: window.breakline.day.cutMetres,
    labour: window.breakline.day.labour,
  }));
  const box = await page.locator('#map').boundingBox();
  const from = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.34 };
  const to = { x: box.x + box.width * 0.52, y: box.y + box.height * 0.52 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8);
  }
  await page.mouse.up();
  const gesture = await page.evaluate(() => {
    const w = window.breakline.world;
    let cells = 0;
    for (let i = 0; i < w.cut.length; i += 1) cells += w.cut[i];
    return { cells, metres: window.breakline.day.cutMetres, labour: window.breakline.day.labour };
  });
  check(`${viewport.name}: dragging on the map cuts ground and spends crew`,
    gesture.cells >= 8 && gesture.metres === gesture.cells * CELL && gesture.metres > idle.metres
      && gesture.labour < idle.labour,
    `${gesture.metres} m of line cut for ${Math.round(idle.labour - gesture.labour)} m of crew`);

  // The crew is a budget, not a mood: cutting spends it, and when it is gone the ground
  // stays as it was rather than gaining a line for nothing.
  const budget = await page.evaluate((grass) => {
    const b = window.breakline;
    b.reset();
    const before = Math.round(b.day.labour);
    // A cell of grass, chosen from the grid rather than assumed from where the place happens to
    // sit. The three places are sited for the fuel at their doors, so a fixture that tapped a
    // fixed offset and expected 15 m of line would be paying heath or forest prices and testing
    // a charge the player is never asked for here.
    const { cols, fuel, load } = b.world;
    // Somewhere with a row below it: the second half of this fixture spends the crew and taps the
    // next cell, and an index off the end of the grid is refused as barren ground, which would
    // make the refusal pass for a reason that has nothing to do with the crew being spent.
    let target = -1;
    for (let i = 0; i + cols < load.length; i += 1) {
      if (fuel[i] === grass && load[i] > 0) {
        target = i;
        break;
      }
    }
    b.day.labour = 20;
    const opened = b.day.cutAt(target, b.fire);
    const after = Math.round(b.day.labour);
    b.day.labour = 0;
    const refused = b.day.cutAt(target + cols, b.fire);
    return { before, after, opened, refused };
  }, FUEL.GRASS);
  check(`${viewport.name}: cutting spends crew and a spent crew is refused by name`,
    budget.opened.reason === CUT.OPENED && budget.opened.metres === CELL && budget.after === 5
      && budget.refused.reason === CUT.NO_CREW && budget.refused.metres === 0,
    `20 m of labour bought ${budget.opened.metres} m of grass line and left ${budget.after} m; `
      + `with none left it bought ${budget.refused.metres} m, refused as "${budget.refused.reason}"`);

  // The key under the map is where the price of a line is while you are playing, so it is
  // measured against the charge rather than against the markup: a chip that says 28 m over
  // a cell the crew pays 28.5 m for is a promise the game breaks in the next drag.
  const pricing = await page.evaluate((fuelIds) => {
    const b = window.breakline;
    const rows = [];
    for (const [name, fuel] of Object.entries(fuelIds)) {
      const chip = document.querySelector(`#key span[data-fuel="${name}"]`);
      const match = chip === null ? null : chip.textContent.match(/([\d.]+)\s*m/);
      let index = -1;
      for (let i = 0; i < b.world.fuel.length; i += 1) {
        if (b.world.fuel[i] === fuel && b.world.cut[i] === 0) { index = i; break; }
      }
      // What comes back from `cutAt` is metres of *line*; what leaves the crew is the
      // labour price the key quotes. They are only equal in grass, which is exactly how a
      // check written against the return value would pass on grass and lie about the rest.
      let charged = null;
      if (index >= 0) {
        b.day.labour = 1e6;
        const before = b.day.labour;
        b.day.cutAt(index, b.fire);
        charged = before - b.day.labour;
      }
      rows.push({ name, shown: match === null ? null : Number(match[1]), charged });
    }
    return rows;
  }, { grass: FUEL.GRASS, heath: FUEL.HEATH, forest: FUEL.FOREST });
  check(`${viewport.name}: the key prints what the crew is charged`,
    pricing.length === 3 && pricing.every((row) => row.charged !== null && row.charged > 0
      && row.shown !== null && Math.abs(row.charged - row.shown) < 0.05),
    pricing.map((row) => `${row.name}: key ${row.shown} m, crew ${row.charged} m`).join('; '));

  // `mark it` is the door between "this place wants 200 m felled" and the ground itself, and it
  // has three promises: chalk exactly the cells the rule counts, ask for the money the row said,
  // and put the result somewhere a finger can see. The first two are numbers; the third is a
  // rectangle of pixels that was not there a frame ago, which is measured off the painter's own
  // answer rather than off a guess at where it drew.
  const marked = await page.evaluate(async () => {
    const b = window.breakline;
    b.reset();
    b.speed(0);
    const house = b.day.houses.find((h) => !h.lost);
    const need = b.day.exposure(house);
    const rows = [...document.querySelectorAll('#houses .house')];
    const row = rows.find((r) => r.textContent.includes(house.name));
    const asked = row.innerText.replace(/\s+/g, ' ').trim();
    const canvas = document.getElementById('map');
    const g = canvas.getContext('2d');
    const sum = () => {
      const d = g.getImageData(0, 0, canvas.width, canvas.height).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
      return s;
    };
    const settled = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await settled();
    const bare = sum();
    const chalked = b.markPlace(house.name);
    await settled();
    const plate = sum();
    const rect = b.painter.siteRect;
    const box = canvas.getBoundingClientRect();
    return {
      house: house.name, cells: need.standing, cost: Math.round(need.cost), asked,
      chalked, bare, plate, rect,
      onCanvas: rect !== null && rect.x >= 0 && rect.y >= 0
        && rect.x + rect.width <= box.width + 0.5 && rect.y + rect.height <= box.height + 0.5,
      share: rect === null ? 0 : (rect.width * rect.height) / (box.width * box.height),
      pencil: document.getElementById('try-line').getAttribute('aria-pressed'),
      spend: document.getElementById('try-cut').hidden ? 'hidden' : document.getElementById('try-cut').textContent,
    };
  });
  check(`${viewport.name}: mark it chalks the cells the rule counts and asks the price the row says`,
    marked.chalked.cells === marked.cells && Math.round(marked.chalked.metres) === marked.cost
      && marked.pencil === 'true' && marked.spend === 'Cut it'
      && marked.asked.includes(`${marked.cells} to clear`) && marked.asked.includes(`${marked.cost} m`),
    `${marked.house}: the rule counts ${marked.cells} cells for ${marked.cost} m and the row says `
      + `"${marked.asked}"; the chalk holds ${marked.chalked.cells} cells for `
      + `${Math.round(marked.chalked.metres)} m, and ${marked.spend} is offered`);
  check(`${viewport.name}: the plate lands on the map and changes the picture`,
    marked.onCanvas && marked.share > 0.03 && marked.plate !== marked.bare,
    `plate ${marked.rect === null ? 'nowhere' : `${Math.round(marked.rect.width)} px square at `
      + `${Math.round(marked.rect.x)},${Math.round(marked.rect.y)}`}, `
      + `${(100 * marked.share).toFixed(0)}% of the map, luminance moved `
      + `${Math.abs(marked.plate - marked.bare).toLocaleString('en-GB')} over the frame`);
  const erased = await page.evaluate(() => {
    document.getElementById('try-clear').click();
    return { chalk: window.breakline.chalked.cells, plate: window.breakline.painter.siteRect };
  });
  check(`${viewport.name}: Erase takes the chalk and the plate away together`,
    erased.chalk === 0 && erased.plate === null,
    `${erased.chalk} cells of chalk and a plate at ${JSON.stringify(erased.plate)}`);

  // The plate is drawn over live country, so it owes two things to the picture it lands on. It
  // must not eat another place's name -- that number is the reason the plate exists -- and it
  // must keep a finger off the ground it is hiding. Both are measured off the painter's own
  // rectangles rather than off a screenshot, because the promise is about where a thing is put.
  const plateHome = await page.evaluate(async () => {
    const b = window.breakline;
    b.reset();
    b.speed(0);
    b.markPlace('the mill');
    // The plate picks its position from what is on the picture, and the note is the one box that
    // comes and goes; this is the layout the page spends most of the day in.
    document.getElementById('note-card').hidden = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      subject: b.painter.site.i, rect: b.painter.siteRect,
      places: b.painter.placeBoxes.map((p) => ({ i: p.i, x: p.x, y: p.y, width: p.width,
        height: p.height })),
      chips: b.painter.siteAvoid(),
    };
  });
  const cover = (rect, box) => Math.max(0, Math.min(rect.x + rect.width, box.x + box.width)
    - Math.max(rect.x, box.x)) * Math.max(0, Math.min(rect.y + rect.height, box.y + box.height)
    - Math.max(rect.y, box.y));
  const eaten = plateHome.places.filter((p) => p.i !== plateHome.subject)
    .map((p) => ({ ...p, covered: cover(plateHome.rect, p) }));
  const underChips = plateHome.chips.map((c) => cover(plateHome.rect, c)).reduce((a, b) => a + b, 0);
  check(`${viewport.name}: the plate leaves every other place's name whole`,
    eaten.every((p) => p.covered === 0),
    `plate at ${Math.round(plateHome.rect.x)},${Math.round(plateHome.rect.y)} is `
      + `${Math.round(plateHome.rect.width)} px square; the other two names are at `
      + `${eaten.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' and ')}`
      + `, covered ${eaten.map((p) => p.covered).join(' and ')} px2, and ${Math.round(underChips)}`
      + ` px2 of the chips underneath (a chip is worth stepping back for; a name is not)`);

  // A magnifier owes one thing above everything else: the ground inside it has to be the ground it
  // is a magnifier over. The first plate did not pass this and passed every check above, which is
  // the lesson -- "the picture changed" is not the question "the picture is the place". It took a
  // cell-sized window out of the canvas that is three pixels to a cell, so it painted country a
  // third of the way towards the corner of the map, its own caption claimed 135 m of a 45 m patch,
  // and the ring and the chalk landed on ground they had nothing to do with.
  //
  // The reference is the shaded field canvas the map itself is blitted from, sampled at the same
  // cells -- not the map's pixels. Measured, a cell on a phone map is 4.6 device pixels wide and
  // the browser's filter reaches about 0.7 of a cell past them, so at the edge of a grass patch the
  // map reads 49 units brighter than the ground it was drawn from: comparing a magnifier to a
  // thumbnail measures the thumbnail. Against the field the plate lands at a mean gap of 4.9 units
  // of 255 in all three viewports, where the ground across the same cells spans 32 luma; the ratio
  // is the assertion, because it says how far the plate is from the right ground in units of how
  // much ground there is to get wrong. The threshold is not arbitrary: offsetting the plate's own
  // ground by 1.5 cells while leaving its reported window alone -- the same class of mistake as the
  // original, a mismatch between the marks and what is under them -- puts the mean at 14.6 and the
  // worst cell at 67, and all three viewports go red.
  //
  // The fixture is `reset()` at 09:00 with nothing burnt, so ground and plate differ only by the
  // marks the plate adds, and the sampling stays away from the ring, the place's own glyph and the
  // caption strip. Ash would need a third reference, because the field has none by design.
  const alignedPlate = await page.evaluate(async () => {
    const pt = window.breakline.painter;
    const rect = pt.siteRect;
    const win = pt.siteWindow;
    if (rect === null || win === null || win === undefined) {
      return { error: `the plate reported a rectangle of ${JSON.stringify(rect)} and a window of `
        + `${JSON.stringify(win)}, so there is no way to say which ground it should be holding` };
    }
    const field = pt.fieldCtx;
    const map = document.getElementById('map').getContext('2d');
    const P = Math.round(rect.width * pt.dpr);
    const strip = 19 * pt.dpr;
    const avg = (ctx2d, x, y, r) => {
      const d = ctx2d.getImageData(Math.round(x - r), Math.round(y - r), Math.max(1, Math.round(2 * r)),
        Math.max(1, Math.round(2 * r))).data;
      const rgb = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) {
        rgb[0] += d[i];
        rgb[1] += d[i + 1];
        rgb[2] += d[i + 2];
      }
      return rgb.map((v) => v / (d.length / 4));
    };
    const diff = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]),
      Math.abs(a[2] - b[2]));
    const luma = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    // The two arithmetic that have to agree, at two scales -- which is the promise. A cell's
    // centre is half a cell along its own index in both pictures: the ground is `mapScale`
    // pixels to a cell from the corner of the window it was painted for, and the plate is `P`
    // pixels over `win.cells` cells starting at its own window.
    const painted = pt.mapWindow;
    const onField = (gx, gy) => [(gx - painted.x + 0.5) * pt.mapScale,
      (gy - painted.y + 0.5) * pt.mapScale];
    const onPlate = (gx, gy) => [rect.x * pt.dpr + ((gx - win.x + 0.5) / win.cells) * P,
      rect.y * pt.dpr + ((gy - win.y + 0.5) / win.cells) * P];
    const rField = 0.4 * pt.mapScale;
    const rPlate = 0.4 * (P / win.cells);
    const rows = [];
    for (let gy = Math.ceil(win.y); gy < win.y + win.cells; gy += 1) {
      for (let gx = Math.ceil(win.x); gx < win.x + win.cells; gx += 1) {
        // Away from the ring the plate draws at the day's ask, and from the glyph of the place
        // itself -- both are marks the plate adds, not ground.
        const ring = Math.hypot(gx + 0.5 - (pt.site.x + 0.5), gy + 0.5 - (pt.site.y + 0.5));
        if (ring < pt.site.reachCells + 1.6) continue;
        const [plateX, plateY] = onPlate(gx, gy);
        if (plateX - rPlate < 0 || plateX + rPlate > P) continue;
        if (plateY - rPlate < 0 || plateY + rPlate > P - strip) continue;
        const [fx, fy] = onField(gx, gy);
        const ground = avg(field, fx, fy, rField);
        const plate = avg(map, plateX, plateY, rPlate);
        rows.push({ gap: diff(ground, plate), groundLuma: luma(ground) });
      }
    }
    const mean = (list) => list.reduce((t, v) => t + v, 0) / list.length;
    const spread = (list) => Math.max(...list) - Math.min(...list);
    return { n: rows.length, P, cells: win.cells,
      gap: rows.length === 0 ? null : mean(rows.map((r) => r.gap)),
      spread: rows.length === 0 ? 0 : spread(rows.map((r) => r.groundLuma)) };
  });
  check(`${viewport.name}: the plate shows the ground the place is standing on`,
    alignedPlate.error === undefined && alignedPlate.n >= 4 && alignedPlate.gap !== null
      && alignedPlate.gap <= 12 && alignedPlate.spread >= 12
      && alignedPlate.gap <= 0.4 * alignedPlate.spread,
    alignedPlate.error
      ?? `${alignedPlate.n} cells compared at ${alignedPlate.P} device px for a `
      + `${alignedPlate.cells}-cell window: mean colour gap `
      + `${alignedPlate.gap === null ? 'none' : alignedPlate.gap.toFixed(1)} of 255 against the `
      + `shaded field, where the ground across those cells spans `
      + `${alignedPlate.spread.toFixed(0)} luma (a plate over the wrong country sits at half the `
      + `span or more, and one of a flat colour cannot be close to nineteen cells of hillside)`);

  // The same coordinate twice: once with the plate over it and once without. That is the whole
  // contract in one place -- the plate swallows a tap aimed at it, and the map gets the very
  // next one. The second tap may chalk the cell or explain why it cannot, which is what a live
  // map does; what it may not do is say nothing because a picture is in the way.
  const mapBox = await page.locator('#map').boundingBox();
  const aimed = { x: mapBox.x + plateHome.rect.x + plateHome.rect.width / 2,
    y: mapBox.y + plateHome.rect.y + plateHome.rect.height / 2 };
  const saidBefore = await page.evaluate(() => ({
    chalk: window.breakline.chalked.cells,
    note: document.getElementById('note-card').textContent,
  }));
  await page.mouse.click(aimed.x, aimed.y);
  const onPlate = await page.evaluate(() => ({
    plate: window.breakline.painter.siteRect === null ? 'gone' : 'there',
    chalk: window.breakline.chalked.cells,
    note: document.getElementById('note-card').textContent,
  }));
  await page.mouse.click(aimed.x, aimed.y);
  const offPlate = await page.evaluate(() => ({
    chalk: window.breakline.chalked.cells,
    note: document.getElementById('note-card').textContent,
  }));
  check(`${viewport.name}: a tap on the plate puts it away and the map never sees it`,
    onPlate.plate === 'gone' && onPlate.chalk === saidBefore.chalk && onPlate.note === saidBefore.note
      && (offPlate.chalk !== saidBefore.chalk || offPlate.note !== saidBefore.note),
    `the tap closed the plate (${onPlate.plate}), left ${onPlate.chalk} of ${saidBefore.chalk} `
      + `cells chalked and said nothing new; the same point again, with nothing in the way, `
      + `${offPlate.chalk !== saidBefore.chalk
        ? `chalked ${offPlate.chalk - saidBefore.chalk} more`
        : 'was answered with'}: ${(offPlate.note.split('\n').pop() ?? '').slice(0, 74)}`);

  // -------------------------------------------------------------------------
  // The glass. A 15 m cell is a pixel and a half at fit and four device pixels on a
  // phone, which is the one thing about this picture a visitor is entitled to complain
  // about. So the checks here are not "a zoom number moved": they are that the ground you
  // arrive at is *painted* at the size you are looking at rather than scaled up from a
  // smaller picture, that the cell under a finger is still the cell under that finger, and
  // that the gestures which do it do not steal the verb the map already had.
  const glass = await page.evaluate(() => {
    const b = window.breakline;
    const pt = b.painter;
    b.reset();
    b.step(2.5 * 3600);
    b.speed(0);
    pt.render(b.fire, b.day);
    const box = pt.canvas.getBoundingClientRect();
    const out = { dpr: pt.dpr, fitCellPx: pt.cellPx, fitCols: pt.mapWindow.cols,
      worldCols: b.world.cols, fitScale: pt.mapScale };
    // The ruler is the painter's own law, not a guess about what a sharp picture looks like:
    // at four times the fit the ground is full of 15 m staircases and a sharpness count
    // measures how much country is on the screen rather than how well it is drawn. So the
    // comparison is against the reference. A settled view blits its raster one device pixel to
    // one, so over unmarked ground the canvas *is* that raster; a frame held mid-gesture is the
    // fitted window stretched and cannot be. The second number is the mutation -- the behaviour
    // this change replaced -- measured against the same copied pixels.
    const compare = (ref, refData, origin) => {
      const w = pt.canvas.width;
      const h = pt.canvas.height;
      const A = pt.ctx.getImageData(0, 0, w, h).data;
      const gaps = [];
      for (let y = Math.round(h * 0.25); y < Math.round(h * 0.75); y += 3) {
        for (let x = Math.round(w * 0.25); x < Math.round(w * 0.75); x += 3) {
          const rx = x - origin.x;
          const ry = y - origin.y;
          if (rx < 2 || ry < 2 || rx >= ref.width - 2 || ry >= ref.height - 2) continue;
          const o = (y * w + x) * 4;
          const q = (ry * ref.width + rx) * 4;
          gaps.push(Math.max(Math.abs(A[o] - refData[q]), Math.abs(A[o + 1] - refData[q + 1]),
            Math.abs(A[o + 2] - refData[q + 2])));
        }
      }
      gaps.sort((a, z) => a - z);
      // The median and the ninetieth percentile, because the picture carries marks a player
      // reads -- a place's name, a fuel boundary, the chalk -- and a handful of them is not a
      // ground layer painted wrong.
      return { median: gaps[Math.floor(gaps.length / 2)],
        p90: gaps[Math.floor(gaps.length * 0.9)], n: gaps.length };
    };
    const anchorX = box.left + box.width * 0.6;
    const anchorY = box.top + box.height * 0.4;
    out.underBefore = pt.cellAt(anchorX, anchorY);
    pt.setZoom(4, anchorX, anchorY);
    pt.render(b.fire, b.day);
    const vis = pt.visibleWindow();
    const win = pt.mapWindow;
    out.zoom = pt.zoom;
    out.cellPx = pt.cellPx;
    out.rasterScale = pt.mapScale;
    out.pixelsPerCell = pt.cellPx * pt.dpr;
    out.rasterCols = win.cols;
    out.covers = win.x <= vis.x0 && win.y <= vis.y0
      && win.x + win.cols >= vis.x1 && win.y + win.rows >= vis.y1;
    out.underAfter = pt.cellAt(anchorX, anchorY);
    const ref = document.createElement('canvas');
    ref.width = pt.field.width;
    ref.height = pt.field.height;
    const rctx = ref.getContext('2d');
    rctx.drawImage(pt.field, 0, 0);
    const refData = rctx.getImageData(0, 0, ref.width, ref.height).data;
    const origin = { x: Math.round((pt.ox + win.x * pt.cellPx) * pt.dpr),
      y: Math.round((pt.oy + win.y * pt.cellPx) * pt.dpr) };
    out.settled = compare(ref, refData, origin);
    pt.viewHold = true;
    pt.resetView();
    pt.render(b.fire, b.day);
    pt.setZoom(4, anchorX, anchorY);
    pt.render(b.fire, b.day);
    out.held = compare(ref, refData, origin);
    out.heldScale = pt.mapScale;
    pt.viewHold = false;
    pt.render(b.fire, b.day);
    out.again = compare(ref, refData, origin);
    pt.resetView();
    pt.render(b.fire, b.day);
    return { ...out, canvasBox: { x: box.x, y: box.y, w: box.width, h: box.height } };
  });
  check(`${viewport.name}: the map opens fitted and a cell grows when you ask for it`,
    Math.abs(glass.cellPx / glass.fitCellPx - 4) < 0.01
      && glass.rasterScale >= glass.cellPx * glass.dpr - 1e-6
      && glass.rasterCols < glass.worldCols && glass.covers,
    `${glass.fitCellPx.toFixed(2)} px to a cell fitted against ${glass.cellPx.toFixed(2)} at four `
      + `times, painted at ${glass.rasterScale.toFixed(2)} samples a cell into `
      + `${glass.rasterCols} of ${glass.worldCols} columns, glass covered: ${glass.covers}`);
  // What the change promised, in two halves that leave nothing to eyeballing: the raster under
  // the glass is sampled at or above the glass's own pixel density, and the frame is that raster
  // laid on one device pixel to one -- byte for byte, which is what a median of zero says. Each
  // half fails on its own if the other is quietly dropped: stretch a fitted window into a bigger
  // view and the blit is no longer 1:1, and hold the old three-samples-a-cell field and the
  // density clause goes. A sharpness count was tried first and is not a measure of this at all:
  // zooming in puts *fewer* cells across the glass, so a picture of one hillside scores lower on
  // it than a picture of the whole valley, resolution aside.
  check(`${viewport.name}: the close ground is sampled at the glass's own density and blitted 1:1`,
    glass.settled.median === 0 && glass.settled.p90 <= 6 && glass.again.median === 0
      && glass.rasterScale >= glass.pixelsPerCell - 1e-6,
    `the middle half of the glass sits on the painted ground exactly -- ${glass.settled.median} of `
      + `255 at the median of ${glass.settled.n} points, ${glass.settled.p90} at the ninetieth -- `
      + `for a raster holding ${glass.rasterScale.toFixed(2)} samples across a cell where the `
      + `screen is ${glass.pixelsPerCell.toFixed(2)} device px wide. A frame caught mid-gesture, `
      + `the fitted ${glass.heldScale.toFixed(2)}-sample window stretched to the same view, sits `
      + `${glass.held.median} away from those pixels and is back to ${glass.again.median} once it `
      + `settles`);
  check(`${viewport.name}: the cell under the pointer is the cell the map keeps`,
    glass.underBefore !== null && glass.underAfter !== null
      && glass.underBefore.x === glass.underAfter.x && glass.underBefore.y === glass.underAfter.y,
    `the point at 60% across held cell ${JSON.stringify(glass.underBefore)} through the zoom to `
      + `${JSON.stringify(glass.underAfter)}`);

  const zoomUi = await page.evaluate(async () => {
    const b = window.breakline;
    const pt = b.painter;
    b.reset();
    const read = () => ({ zoom: +pt.zoom.toFixed(4), fitHidden: document.getElementById('zoom-fit').hidden,
      outDisabled: document.getElementById('zoom-out').disabled,
      label: document.getElementById('scale-label').textContent,
      bar: document.getElementById('scale-bar').style.width,
      cls: document.getElementById('zoomer').className });
    const at0 = read();
    document.getElementById('zoom-in').click();
    document.getElementById('zoom-in').click();
    const at2 = read();
    document.getElementById('zoom-fit').click();
    const back = read();
    // Two fingers, synthesized through the page's own pointer handlers: the same events a
    // phone sends, because the only thing that decides a gesture is the pair of pointers.
    const canvas = pt.canvas;
    const box = canvas.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const send = (type, id, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: id, clientX: x, clientY: y, bubbles: true, pointerType: 'touch' }));
    pt.setZoom(3, cx, cy);
    pt.render(b.fire, b.day);
    // Both fingers move together, in steps. A phone never sends a pointer that jumps 60 px
    // while its partner stands still, and a gesture made of jumps asks the painter to read a
    // pinch no hand made -- which is how the first version of this check came to report a pan
    // as a fourfold zoom.
    const beforePan = { x: pt.centre.x, y: pt.centre.y, zoom: pt.zoom };
    send('pointerdown', 11, cx - 40, cy);
    send('pointerdown', 12, cx + 40, cy);
    for (const d of [15, 30, 45, 60]) {
      send('pointermove', 11, cx - 40 + d, cy);
      send('pointermove', 12, cx + 40 + d, cy);
    }
    send('pointerup', 11, cx + 20, cy);
    send('pointerup', 12, cx + 100, cy);
    const afterPan = { x: pt.centre.x, y: pt.centre.y, zoom: pt.zoom, hold: pt.viewHold };
    // A pinch that doubles the span doubles the zoom. Started at two, so that the ceiling at
    // six is a fact reported beside the ratio rather than the reason the ratio came out flat.
    pt.setZoom(2, cx, cy);
    pt.render(b.fire, b.day);
    const z0 = pt.zoom;
    send('pointerdown', 21, cx - 50, cy);
    send('pointerdown', 22, cx + 50, cy);
    for (const d of [10, 25, 50]) {
      send('pointermove', 21, cx - 50 - d, cy);
      send('pointermove', 22, cx + 50 + d, cy);
    }
    send('pointerup', 21, cx - 100, cy);
    send('pointerup', 22, cx + 100, cy);
    const afterPinch = { zoom: pt.zoom, hold: pt.viewHold, ceiling: pt.zoom <= 6 + 1e-9 };
    // Read here, not in the object the block returns: the tests that follow move the glass, and a
    // `pt.zoom` evaluated at the end reports a different view than the one the gesture made.
    const ratio = pt.zoom / z0;
    // And one finger is still the tool: a drag after a gesture moves the country nothing.
    const stillCut = { x: pt.centre.x, y: pt.centre.y };
    const cutBefore = Array.from(b.world.cut);
    send('pointerdown', 31, cx, cy);
    send('pointermove', 31, cx + 30, cy);
    send('pointerup', 31, cx + 30, cy);
    const cutAfter = Array.from(b.world.cut);
    let opened = 0;
    for (let i = 0; i < cutAfter.length; i += 1) opened += cutAfter[i] - cutBefore[i];
    const moved = { dx: +(stillCut.x - pt.centre.x).toFixed(4),
      dy: +(stillCut.y - pt.centre.y).toFixed(4) };

    // Shift is the mouse's half of the two-finger gesture. The claim under test is the pair:
    // the country moves, and no line opens -- a pan that cost crew would be worse than no pan,
    // because it is the thing a player reaches for precisely when they are looking, not working.
    b.reset();
    pt.setZoom(3, cx, cy);
    pt.render(b.fire, b.day);
    const glideBefore = { x: pt.centre.x, y: pt.centre.y };
    const cutBeforeGlide = Array.from(b.world.cut);
    const sendShift = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 41, clientX: x, clientY: y, bubbles: true, pointerType: 'mouse',
      shiftKey: true }));
    sendShift('pointerdown', cx, cy);
    for (const d of [15, 30, 45, 60]) sendShift('pointermove', cx + d, cy);
    sendShift('pointerup', cx + 60, cy);
    const glideAfter = { x: pt.centre.x, y: pt.centre.y, zoom: pt.zoom, hold: pt.viewHold };
    const cutAfterGlide = Array.from(b.world.cut);
    let glideOpened = 0;
    for (let i = 0; i < cutAfterGlide.length; i += 1) {
      glideOpened += cutAfterGlide[i] - cutBeforeGlide[i];
    }

    return { at0, at2, back, beforePan, afterPan, ratio, afterPinch, moved, opened,
      glide: { dx: +(glideAfter.x - glideBefore.x).toFixed(2), zoom: glideAfter.zoom,
        hold: glideAfter.hold, opened: glideOpened } };
  });

  /**
   * Press the zoom chip and read the answer the map gives back, through a real pointer.
   *
   * Real input, not an event built inside the page, because the claim under test is which pointer
   * asked: the sentence follows the `pointerType` the browser put on the press, and a synthetic
   * event would only be testing what the test wrote into it.
   */
  async function pressZoomChip() {
    await page.evaluate(() => window.breakline.reset());
    const seq = await page.evaluate(() => window.breakline.day.noteSeq);
    if (viewport.touch) await page.tap('#zoom-in');
    else await page.click('#zoom-in');
    return page.evaluate((from) => ({
      said: window.breakline.day.noteSeq - from,
      zoom: +window.breakline.painter.zoom.toFixed(4),
      text: document.getElementById('note-card').textContent.trim(),
      coarse: window.matchMedia('(pointer: coarse)').matches,
      touches: navigator.maxTouchPoints,
    }), seq);
  }
  const lesson = await pressZoomChip();
  // No reset between these two presses: handing the valley back hands the lesson back, and what
  // is under test here is that one press within a visit is enough.
  const pressedSeq = await page.evaluate(() => window.breakline.day.noteSeq);
  if (viewport.touch) await page.tap('#zoom-in');
  else await page.click('#zoom-in');
  const repeated = await page.evaluate((from) => window.breakline.day.noteSeq - from, pressedSeq);
  await page.evaluate(() => window.breakline.reset());
  check(`${viewport.name}: the buttons zoom, report it, and give the whole valley back`,
    Math.abs(zoomUi.at2.zoom - 2.25) < 1e-3 && zoomUi.at0.fitHidden && !zoomUi.at2.fitHidden
      && zoomUi.at0.outDisabled && !zoomUi.at2.outDisabled && zoomUi.back.zoom === 1
      && zoomUi.back.fitHidden && zoomUi.back.outDisabled
      && zoomUi.at2.label !== zoomUi.at0.label,
    `two presses took it to ${zoomUi.at2.zoom} (1.5 twice), where the bar reads `
      + `"${zoomUi.at2.label}" against "${zoomUi.at0.label}" fitted and ${zoomUi.at2.bar} wide; `
      + `Fit returns ${zoomUi.back.zoom} and hides itself`);
  check(`${viewport.name}: two fingers move the valley and pinch zooms it`,
    zoomUi.afterPan.x < zoomUi.beforePan.x
      && Math.abs(zoomUi.afterPan.zoom - zoomUi.beforePan.zoom) < 1e-9
      && Math.abs(zoomUi.ratio - 2) < 1e-9 && zoomUi.afterPinch.ceiling
      && !zoomUi.afterPan.hold && !zoomUi.afterPinch.hold,
    `a two-finger drag put ${zoomUi.beforePan.x.toFixed(1)} of the valley behind `
      + `${zoomUi.afterPan.x.toFixed(1)} at a zoom still reading ${zoomUi.afterPan.zoom}, a `
      + `doubled span is exactly ${zoomUi.ratio.toFixed(3)}x, the ceiling of 6 respected: `
      + `${zoomUi.afterPinch.ceiling}, and the held raster let go when the fingers are`);
  check(`${viewport.name}: shift-drag moves the valley the way two fingers do, and fells nothing`,
    zoomUi.glide.dx < -1 && Math.abs(zoomUi.glide.zoom - 3) < 1e-9 && !zoomUi.glide.hold
      && zoomUi.glide.opened === 0,
    `a shift-drag of 60 px moved the country by ${zoomUi.glide.dx} cells at a zoom still reading `
      + `${zoomUi.glide.zoom} and opened ${zoomUi.glide.opened} cells; the held raster let go on `
      + `release: ${!zoomUi.glide.hold}`);
  check(`${viewport.name}: the chip says how to move, to the device that is asking`,
    lesson.said === 1 && lesson.zoom === 1.5
      && lesson.text.includes(viewport.touch ? 'two fingers' : 'shift-drag')
      && !lesson.text.includes(viewport.touch ? 'shift-drag' : 'two fingers')
      && repeated === 0,
    `the press took the glass to ${lesson.zoom} and the card said "${lesson.text}", on a viewport `
      + `reporting ${lesson.touches} touch points and (pointer: coarse) ${lesson.coarse}; a second `
      + `press added ${repeated} sentences`);
  check(`${viewport.name}: a finger after a gesture is still the saw, and the map does not slide`,
    Math.abs(zoomUi.moved.dx) < 1e-6 && Math.abs(zoomUi.moved.dy) < 1e-6,
    `a one-finger drag opened ${zoomUi.opened} cells and moved the glass by `
      + `${zoomUi.moved.dx}, ${zoomUi.moved.dy} cells`);

  // The still day is the day the model refuses to burn, and the page used to spend it warning
  // about lightning and then teaching somebody who had already cut lines how to drag. Both halves
  // of that are now the other way round, so the words themselves are the thing under test -- not
  // as a change detector, but because the promise "air this still will not let it run" is exactly
  // what the card is for, and a card that says the opposite is a page lying about the weather.
  if (viewport.name === 'desktop') {
    const calm = await page.evaluate(async () => {
      const b = window.breakline;
      const card = () => document.getElementById('verdict').innerText.replace(/\s+/g, ' ');
      b.reset();
      b.speed(0);
      const blue = { card: card(), pill: document.getElementById('day-count').textContent };
      b.nextDay();
      const morning = { card: card(), pill: document.getElementById('day-count').textContent };
      b.step(3 * 3600);
      return { blue, morning, after: card(), hour: +b.day.hour.toFixed(2), still: b.day.stillDay,
        ha: +b.fire.tally().hectares.toFixed(1) };
    });
    check(`${viewport.name}: a still morning does not warn about a strike it cannot carry`,
      calm.blue.card.includes('Cut your lines before it')
        && calm.morning.card.includes('will not let it run')
        && !calm.morning.card.includes('Cut your lines before it'),
      `the blue day's card ends "${calm.blue.card.slice(-46)}" and the inversion's reads `
      + `"${calm.morning.card.slice(-58)}" (still: ${calm.still})`);
    check(`${viewport.name}: the hours after a strike that went out are spent on the torch`,
      // Fragments that do not care where in the sentence they sit: "the air never got dry" is
      // the reason, "burn off today" is the instruction, and the absence of the early-dusk
      // framing is the point -- a still afternoon did not finish early.
      calm.after.includes('the air never got dry today')
        && calm.after.includes('burn off today')
        && !calm.after.includes('hours before dusk'),
      `at ${calm.hour.toFixed(2)} with ${calm.ha} ha gone the card reads "${calm.after.slice(-64)}"`);
    check(`${viewport.name}: the day count stops promising days the valley cannot deal`,
      !calm.blue.pill.includes(' of ') && calm.morning.pill.includes('day 2')
        && calm.morning.pill.includes('inversion'),
      `"${calm.blue.pill}" on the first morning and "${calm.morning.pill}" on the second`);
  }

  // The transient answer card picks an edge, and the thing it must not do is stand on the map's
  // own writing. This asks it with the longest sentence the page says -- the look-ahead's -- and
  // counts the place labels underneath, because "09:00 looked ahead... and nothing you hold is
  // reached" over the two places it is talking about is a card hiding its own subject. Measured
  // before the fix: on a 390x844 phone it covered the lower farm and the ridge hut, both of them.
  const noteHome = await page.evaluate(async () => {
    const b = window.breakline;
    b.reset();
    b.speed(0);
    b.lookAhead();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const card = document.getElementById('note-card');
    const chosen = card.classList.contains('high');
    // Both edges are counted, not just the one the page took, because on a map held sideways the
    // cheapest edge still has a name under it and a check that only looked where the card went
    // could not tell "chose the best of two" from "chose badly".
    const at = (high) => {
      card.classList.toggle('high', high);
      card.style.top = '';
      const scene = card.parentElement.getBoundingClientRect();
      const canvas = document.getElementById('map').getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const under = b.painter.placeBoxes.filter((p) => {
        const cx = canvas.left - scene.left + p.x + p.width / 2;
        const cy = canvas.top - scene.top + p.y + p.height / 2;
        return cx >= box.left - scene.left && cx <= box.right - scene.left
          && cy >= box.top - scene.top && cy <= box.bottom - scene.top;
      }).length;
      return { under, height: Math.round(box.height), map: Math.round(scene.height) };
    };
    const low = at(false);
    const high = at(true);
    at(chosen);
    return { hidden: card.hidden, chosen, low, high,
      said: card.textContent.slice(0, 44),
      boxes: (b.painter.placeBoxes ?? []).map((q) => [Math.round(q.x), Math.round(q.y),
        Math.round(q.width), Math.round(q.height)]) };
  });
  const took = noteHome.chosen ? noteHome.high : noteHome.low;
  const other = noteHome.chosen ? noteHome.low : noteHome.high;
  check(`${viewport.name}: the answer card takes the edge with the fewest names under it`,
    !noteHome.hidden && took.under <= other.under && took.under <= 1,
    `the ${took.height} px card of a ${took.map} px map covers ${took.under} of three names on `
    + `the ${noteHome.chosen ? 'top' : 'bottom'} edge where the other covers ${other.under} `
    + `("${noteHome.said}...")`);

  // The third tool, driven the way a finger drives it: press the button, press the ground the
  // fire is on, and that ground stops. The state is built with the page's own doors -- a line cut
  // beside a cell lit with the torch -- because the mop works only from black ground, and a cool
  // empty valley would prove nothing about the one rule that makes it a tool rather than a brush.
  await fresh();
  const mopped = await page.evaluate((fuel) => {
    const b = window.breakline;
    let cell = null;
    for (let y = 6; y < b.world.rows - 6 && cell === null; y += 1) {
      for (let x = 6; x < b.world.cols - 6 && cell === null; x += 1) {
        if (b.world.fuel[y * b.world.cols + x] === fuel && b.world.load[y * b.world.cols + x] > 0) {
          cell = { x, y };
        }
      }
    }
    const index = cell.y * b.world.cols + cell.x;
    b.cut(cell.x + 1, cell.y);
    const lit = b.ignite(cell.x, cell.y);
    const before = {
      alight: b.fire.tally().alight, labour: b.day.labour, flame: b.fire.flame[index],
    };
    document.getElementById('tool-mop').click();
    const pressed = {
      mop: document.getElementById('tool-mop').getAttribute('aria-pressed'),
      cut: document.getElementById('tool-cut').getAttribute('aria-pressed'),
    };
    const verbTopBefore = Math.round(document.getElementById('tool-cut').getBoundingClientRect().top);
    b.mop(cell.x, cell.y);
    const row = document.querySelector('#notes li');
    const card = document.getElementById('note-card');
    return {
      cell, lit, before, pressed,
      // Measured across the moment the card speaks: 76 px of layout used to arrive with it.
      verbTopAfter: Math.round(document.getElementById('tool-cut').getBoundingClientRect().top),
      verbTopBefore,
      after: { alight: b.fire.tally().alight, labour: b.day.labour },
      tool: b.day.tool,
      note: row === null ? null : row.textContent,
      cardShown: !card.hidden,
      cardText: card.textContent,
      cardWarn: /\bwarn\b|\bbad\b/.test(card.className),
      // What the rail offers once the mop is the tool in hand.
      brushHidden: document.getElementById('brush-row').hidden,
      helpers: Array.from(document.querySelectorAll('.toolhelp'))
        .filter((n) => !n.hidden).map((n) => n.dataset.tool),
      steam: b.painter.puffs.filter((p) => p.steam).length,
    };
  }, FUEL.GRASS);
  check(`${viewport.name}: the mop takes the ground the tap lands on, and says so`,
    mopped.lit && mopped.before.alight === 1 && mopped.pressed.mop === 'true'
      && mopped.pressed.cut === 'false' && mopped.tool === 'mop'
      && mopped.after.alight === 0
      && Math.abs(mopped.before.labour - mopped.after.labour - CELL) < 1e-9
      && mopped.note !== null && /mopping up: 1 cell of edge cooled/.test(mopped.note)
      // The answer where the player is looking: the card over the map, in the good tone, plus
      // one puff of ash off the cell that was worked. A tool that only speaks in a log below
      // the fold is a tool the player has not used yet.
      && mopped.cardShown && /mopping up: 1 cell of edge cooled/.test(mopped.cardText)
      && mopped.cardWarn === false
      && mopped.steam === 1
      && mopped.brushHidden === true && String(mopped.helpers) === 'mop',
    `a ${mopped.before.flame?.toFixed(2)} m flame at (${mopped.cell.x},${mopped.cell.y}): ${mopped.before.alight} cell alight then ${mopped.after.alight}, ${(mopped.before.labour - mopped.after.labour).toFixed(0)} m of crew, ${mopped.steam} puff; "${mopped.cardText}"`);

  check(`${viewport.name}: the answer card does not move the controls`,
    mopped.verbTopBefore === mopped.verbTopAfter,
    `the saw button was at ${mopped.verbTopBefore} before the card and ${mopped.verbTopAfter} with it open`);

  // The card is a glance, not a fixture: it gives the map back after a few seconds. It lies over
  // the valley at every shape now, which is what keeps the tools where they were.
  if (viewport.name === 'desktop') {
    const noteOnScreenMs = await page.evaluate(() => window.breakline.noteOnScreenMs);
    await page.waitForTimeout(noteOnScreenMs + 200);
    const cleared = await page.evaluate(() => {
      const card = document.getElementById('note-card');
      return { hidden: card.hidden, text: card.textContent };
    });
    check('desktop: the card gives the map back',
      cleared.hidden === true, `card hidden after ${(noteOnScreenMs / 1000).toFixed(1)} s; the last thing it said was "${cleared.text}"`);
  }

  // And the rule the mop exists to make fair, measured through the same gesture path: dragging
  // the saw through a fire used to be how a day was won. 255 m of a 520 m shift ended the shipped
  // day at 0.0 ha against 25.4 ha left alone. It ends nothing now.
  await fresh();
  const saw = await page.evaluate((fuel) => {
    const b = window.breakline;
    let cell = null;
    for (let y = 6; y < b.world.rows - 6 && cell === null; y += 1) {
      for (let x = 6; x < b.world.cols - 6 && cell === null; x += 1) {
        if (b.world.fuel[y * b.world.cols + x] === fuel && b.world.load[y * b.world.cols + x] > 0) {
          cell = { x, y };
        }
      }
    }
    const lit = b.ignite(cell.x, cell.y);
    const before = { alight: b.fire.tally().alight, labour: b.day.labour, cut: b.day.cutMetres };
    document.getElementById('tool-cut').click();
    b.cut(cell.x, cell.y);
    const row = document.querySelector('#notes li');
    const card = document.getElementById('note-card');
    return {
      lit, before,
      after: { alight: b.fire.tally().alight, labour: b.day.labour, cut: b.day.cutMetres },
      note: row === null ? null : row.textContent,
      cardShown: !card.hidden,
      cardText: card.textContent,
      cardWarn: /\bwarn\b/.test(card.className),
    };
  }, FUEL.GRASS);
  check(`${viewport.name}: dragging the saw through a fire opens nothing and leaves the fire alight`,
    saw.lit && saw.before.alight === 1 && saw.after.alight === 1 && saw.after.cut === saw.before.cut
      && saw.after.labour === saw.before.labour
      && saw.note !== null && /1 cell was alight, and a crew does not fell into a fire/.test(saw.note)
      // Refused, and seen to refuse: the same words on the card over the map, in the warning tone.
      && saw.cardShown && /does not fell into a fire/.test(saw.cardText) && saw.cardWarn === true,
    `${saw.after.alight} cell still alight, ${saw.after.cut} m of line, crew ${saw.after.labour}; "${saw.cardText}"`);

  // The strip now makes a claim about the day -- the hour the damp stops slowing the law --
  // in a marker and in a sentence. Both are filled from the model, so the check walks the
  // fire's own moisture through the seam and asks whether the printed hour is where the grass
  // crosses the law's dry end. 6 per cent is restated here deliberately: the check should
  // fail if `moistureFactor` ever saturates somewhere else than the page says it does.
  await fresh();
  const strip = await page.evaluate(() => {
    const b = window.breakline;
    const text = (id) => document.getElementById(id).textContent;
    const hourOf = (label) => Number(label.slice(0, 2)) + Number(label.slice(3, 5)) / 60;
    const fmcAt = (hour) => {
      b.reset();
      b.step((hour - b.day.startHour) * 3600);
      return b.day.wind.fmc;
    };
    const dry = text('dry-hour');
    const atDry = hourOf(dry);
    return {
      dry,
      from: text('dry-hour-from'),
      early: text('dry-early'),
      strike: text('strike-hour'),
      fmcDry: fmcAt(atDry),
      fmcBefore: fmcAt(atDry - 0.5),
    };
  });
  check(`${viewport.name}: the hour marked on the strip is the hour the grass is dry`,
    /^\d\d:\d\d$/.test(strip.dry) && strip.fmcDry <= 0.0601 && strip.fmcBefore > 0.0601,
    `${strip.dry}: grass ${(strip.fmcDry * 100).toFixed(1)}% there against ${(strip.fmcBefore * 100).toFixed(1)}% half an hour before`);
  check(`${viewport.name}: the sentence under the strip has no blank left in it`,
    strip.from !== '\u2014' && strip.early !== '\u2014' && strip.strike !== '\u2014'
      && /^\d\d:\d\d$/.test(strip.strike) && Number(strip.early) > 0 && Number(strip.early) < 100,
    `dry ${strip.dry}, from ${strip.from}, early ${strip.early}%, strike ${strip.strike}`);

  // Half an hour after the page boots nothing is burning, which is the hour the whole day
  // turns on: the crew is cheapest while the damp holds. The claim is read back off the card
  // the visitor actually sees, not off the number behind it.
  await fresh();
  const calm = await page.evaluate(() => {
    window.breakline.step(30 * 60);
    return {
      verdict: document.getElementById('verdict').textContent,
      needHidden: document.getElementById('line-need').hidden,
      dimmed: ['brush-1', 'brush-2'].filter((id) => document.getElementById(id).classList.contains('dimmed')).length,
    };
  });
  check(`${viewport.name}: the calm morning says what the damp is worth`,
    /per cent of its afternoon speed/.test(calm.verdict), calm.verdict.replace(/\s+/g, ' ').slice(0, 130));
  // While nothing is alight no width is wrong, and a row that judged the player's choice
  // against a fire that does not exist would teach the wrong lesson about the rule.
  check(`${viewport.name}: with nothing alight the width row does not rule on a width`,
    calm.needHidden && calm.dimmed === 0, `amber figure hidden: ${calm.needHidden}; dimmed buttons: ${calm.dimmed}`);

  // The key's promise, measured on the painted canvas. A reader who has memorised the four
  // swatches and nothing else has to be able to say which fuel a patch of the country is, so
  // that reader is the test: samples are assigned to the nearest of the four drawn class means.
  // The shipped palette scores 78 per cent (heath 49); the set it replaced scored 57 (heath 15),
  // because a hillshade spanning 0.41x to 1.53x of a cell's colour is a wider band than the gap
  // between any two fuels -- see `MAP_STYLE` in `src/paint.js`. A floor rather than the number,
  // because this is a claim about a reader and not about four literals.
  //
  // A reader looks at a patch, not at a point, so this samples across the interior of every cell
  // and stops short of the fuel-class ink. Sampling one pixel per cell centre made the ink and
  // the fuel the same measurement: a boundary hairline is not evidence about the colour of a
  // heath band, and the hairline could win the centre of a narrow band outright. That is the
  // right division of labour -- this check rules on whether the four colours are still four
  // colours, and the check under this one rules on how much of a cell the ink is allowed to take.
  const separable = await page.evaluate((names) => {
    const canvas = document.getElementById('map');
    const { cols, rows, fuel } = window.breakline.world;
    const { style } = window.breakline.painter;
    const bits = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    // Device pixels per cell. The two scales are separate because the grid is square only when
    // the frame is the valley's own ratio, and reading one row past the buffer hands back
    // `undefined`, which poisons a class mean with NaN and then *nothing* is nearest
    // anything -- a check that fails as 0 per cent rather than as a suspicious 57.
    const cw = canvas.width / cols;
    const ch = canvas.height / rows;
    // How far from a cell's centre a sample may sit and still clear the boundary hairline, as a
    // fraction of a cell: the stroke is `fuelEdgePx` device pixels wide, centred on the line, and
    // the worst case is a cell with a different class on both sides. Below `fuelEdgeMinCell`
    // device pixels per cell the painter draws no line at all, so nothing has to be kept clear.
    // The narrower of the two cell edges gives the wider band, hence the min. Zero collapses
    // every sample onto the centre, which the ink-area check below refuses rather than this one
    // having to score.
    const inked = Math.min(cw, ch) >= style.fuelEdgeMinCell;
    const halfBand = inked ? style.fuelEdgePx / Math.min(cw, ch) / 2 : 0;
    const inset = Math.max(0, 0.5 - halfBand);
    const offsets = [[0, 0], [inset, 0], [-inset, 0], [0, inset], [0, -inset]];
    const cells = [];
    for (let i = 0; i < cols * rows; i += 1) {
      const x = i % cols;
      const y = (i / cols) | 0;
      for (const [ox, oy] of offsets) {
        const px = Math.min(canvas.width - 1, Math.max(0, Math.round((x + 0.5 + ox) * cw)));
        const py = Math.min(canvas.height - 1, Math.max(0, Math.round((y + 0.5 + oy) * ch)));
        const p = (py * canvas.width + px) * 4;
        cells.push([bits[p], bits[p + 1], bits[p + 2], fuel[i]]);
      }
    }
    const sums = names.map(() => [0, 0, 0, 0]);
    for (const c of cells) {
      const m = sums[c[3]];
      m[0] += c[0]; m[1] += c[1]; m[2] += c[2]; m[3] += 1;
    }
    const means = sums.filter((m) => m[3] > 0).map((m) => [m[0] / m[3], m[1] / m[3], m[2] / m[3]]);
    const right = names.map(() => 0);
    let hits = 0;
    for (const c of cells) {
      let best = -1;
      let bestD = Infinity;
      means.forEach((m, k) => {
        const d = (m[0] - c[0]) ** 2 + (m[1] - c[1]) ** 2 + (m[2] - c[2]) ** 2;
        if (d < bestD) { bestD = d; best = k; }
      });
      if (best === c[3]) { hits += 1; right[c[3]] += 1; }
    }
    return {
      acc: Math.round((hits / cells.length) * 100),
      clear: Math.round(2 * inset * 100),
      per: names.map((n, k) => ({ name: n, pct: Math.round((right[k] / sums[k][3]) * 100) })),
    };
  }, FUEL_NAME);
  check(`${viewport.name}: a reader holding only the key can tell the four fuels apart`,
    separable.acc >= 70 && Math.min(...separable.per.map((p) => p.pct)) >= 30,
    `${separable.acc}% of cells land on their own class mean -- ${separable.per.map((p) => `${p.name} ${p.pct}`).join(', ')}`);

  // The other half of the same promise. The boundary is a hairline struck on a line, not a fill:
  // a cell whose middle is inside the band on both axes has no patch of its own colour left to
  // read, and the fuels that live in one- and two-cell bands -- heath, here -- are exactly the
  // ones a hairline can erase. Half a cell's width clear in each axis is the least a patch can
  // be a patch. The band is now one device pixel wide instead of 1.2 field pixels -- see
  // `MAP_STYLE` -- so the floor has 4 device pixels per cell to live in, and this is the check
  // that says so: on a 390 px phone the cells are 4.6 device pixels, one hairline per edge.
  check(`${viewport.name}: boundary ink leaves the middle of every cell its own colour`,
    separable.clear >= 50,
    `${separable.clear} per cent of a cell's width is clear of the ink band on both axes`);

  // The readout has to be the model, restated rather than re-invented -- and it has to be
  // the model for a fire that is actually burning, so this lights a patch of the valley
  // before it reads the board back off the DOM.
  await fresh();
  const readout = await page.evaluate(() => {
    const b = window.breakline;
    const { cols, rows } = b.world;
    const middleX = Math.round(cols * 0.28);
    const middleY = Math.round(rows * 0.5);
    let lit = 0;
    for (let y = middleY - 2; y <= middleY + 2; y += 1) {
      for (let x = middleX - 2; x <= middleX + 2; x += 1) if (b.ignite(x, y)) lit += 1;
    }
    b.step(1.5 * 3600);
    const t = b.fire.tally();
    const num = (id) => Number(document.getElementById(id).textContent.replace(/,/g, ''));
    return {
      lit, alight: t.alight,
      ros: num('st-ros'), maxRos: b.fire.lastMaxROS * 60,
      ha: num('st-ha'), modelHa: t.hectares,
      flame: num('st-flame'), modelFlame: t.flame,
      need: num('st-need'), modelNeed: 1.5 * t.flame,
      clock: document.getElementById('pill-clock').textContent.trim(),
      verdict: document.getElementById('verdict').textContent.trim(),
      needNote: document.getElementById('line-need').textContent.trim(),
      needHidden: document.getElementById('line-need').hidden,
      buttons: ['brush-1', 'brush-2'].map((id) => ({
        metres: Number(document.getElementById(id).textContent.replace(/\D+/g, '')),
        dimmed: document.getElementById(id).classList.contains('dimmed'),
      })),
    };
  });
  check(`${viewport.name}: a lit patch is a burning fire`, readout.lit > 0 && readout.alight > 0,
    `${readout.lit} cells lit, ${readout.alight} still alight, ${readout.modelHa.toFixed(1)} ha burnt`);
  check(`${viewport.name}: the numbers on the board are the numbers in the arrays`,
    Math.abs(readout.ros - readout.maxRos) <= 0.05 * Math.max(1, readout.maxRos)
      && Math.abs(readout.ha - readout.modelHa) <= 1
      && Math.abs(readout.flame - readout.modelFlame) <= 0.05 * Math.max(1, readout.modelFlame),
    `head ${readout.ros} against ${readout.maxRos.toFixed(1)} m/min, ${readout.ha} against ${readout.modelHa.toFixed(1)} ha`);
  check(`${viewport.name}: the board's width to cut is one and a half flames`,
    Math.abs(readout.need - readout.modelNeed) <= 1,
    `${readout.need} m against ${readout.modelNeed.toFixed(1)} m for a ${readout.flame} m flame`);
  check(`${viewport.name}: the page has something true to say about the hour`,
    readout.verdict.length > 40 && /\d/.test(readout.verdict), readout.verdict.slice(0, 72));

  // The width row repeats the board's number beside the buttons that spend it, because held
  // upright on a phone the board is a screen below the tools. Asserted against the labels the
  // player reads and the figure the board prints -- a check that restated either would pass
  // while the row lay about one of them.
  check(`${viewport.name}: the width row carries the board's figure and judges each label by it`,
    !readout.needHidden && readout.needNote.includes(String(readout.need))
      && readout.buttons.every((b) => b.dimmed === (b.metres < readout.need)),
    `${readout.needNote} -- ${readout.buttons.map((b) => `${b.metres} m ${b.dimmed ? 'under' : 'enough'}`).join(', ')}`
      + ` against ${readout.need} m on the board`);

  // And the comparison has to bite on the day as shipped, not only on a fire the check lit by
  // hand: at 13:30 the strike has the ridge in crowns and the narrow width stops being enough.
  // This is the hour the README's figures are painted at, so the number below is quotable.
  await fresh();
  const crown = await page.evaluate(() => {
    window.breakline.step(4.5 * 3600);
    return {
      need: Number(document.getElementById('st-need').textContent),
      note: document.getElementById('line-need').textContent.trim(),
      hidden: document.getElementById('line-need').hidden,
      buttons: ['brush-1', 'brush-2'].map((id) => ({
        metres: Number(document.getElementById(id).textContent.replace(/\D+/g, '')),
        dimmed: document.getElementById(id).classList.contains('dimmed'),
      })),
    };
  });
  check(`${viewport.name}: on the crown afternoon the narrow width is marked as one that will not hold`,
    !crown.hidden && crown.need > 15 && crown.note.includes(String(crown.need))
      && crown.buttons.every((b) => b.dimmed === (b.metres < crown.need))
      && crown.buttons[0].dimmed && !crown.buttons[1].dimmed,
    `${crown.note} -- ${crown.buttons.map((b) => `${b.metres} m ${b.dimmed ? 'under' : 'enough'}`).join(', ')}`);

  // The width rule, end to end through the bundle. The two runs differ in one thing -- how
  // many cells wide the line is -- so the ground is set to one fuel along the band and labour
  // is plenty, because what is under test is the gap, not the budget.
  //
  // They run to 14:30 rather than a shorter hour on purpose. The flame rule is about how far
  // a flame can throw heat across a gap, and the morning air on this day gives a metre and a
  // half of flame, which any line at all defeats; the afternoon gives twelve, which is the
  // case the page is actually making to the person holding the torch. It is also how long the
  // front needs to cross the 1.1 km of forest in front of the line at all: measured on these
  // seeds the head reaches the gap at about 13:30, having run half a metre a minute for the
  // first hour of damp, so judging the gap at 13:30 judged an empty road. Both widths then
  // reported 0 cells beyond -- the wide line "held" for a reason that had nothing to do with
  // its width, and the narrow line's failure was the fixture's, not the flame's. The arrival
  // guard below is what keeps that from happening quietly again.
  // Brands are switched off inside the fixture: a front held at a line throws embers, and an
  // ember a kilometre ahead is not a front, so leaving them on would test the wind's long arm
  // rather than the width of the gap. They have their own measurement in the model suite.
  const ruleRun = ({ widthCells }) => page.evaluate(({ widthCells, forest, load, seconds }) => {
    const b = window.breakline;
    const { world, day, fire } = b;
    const { cols, rows } = world;
    const line = Math.round(cols * 0.45);
    fire.spotting = false;
    // The day's own ignition is off for the same reason brands are. `Day` brings lightning down
    // at 10.3 h on every day of the season, `pickStrike` puts it on high ground beyond any line
    // the crew could have cut -- measured at x 103, y 145 on this valley, two columns clear of
    // the 45 m line -- and this fixture counts every cell alight past that line. Left in, a line
    // that holds reports 8,752 cells beyond it, and the number reads like a hole in the flame
    // rule when it is a second fire the fixture never asked for.
    day.strike = { at: Number.POSITIVE_INFINITY, cell: null };
    day.labour = 1e6;
    // A wall of forest, not a wall of forest *labels*: the valley's rock outcrops have no
    // stock in them, and painting over the fuel type left them ground with nothing on it, which
    // `isBlack` (and therefore `cutAt`) refuses. 16 cells of the 150 in the narrow line were
    // being charged for cutting air.
    for (let y = 0; y < rows; y += 1) {
      for (let x = 20; x < cols - 20; x += 1) {
        const i = y * cols + x;
        world.fuel[i] = forest;
        world.load[i] = load;
      }
    }
    let cut = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = line; x < line + widthCells; x += 1) cut += day.cutAt(y * cols + x, fire).metres;
    }
    for (let y = 40; y < rows - 40; y += 2) fire.ignite(y * cols + 25, day.table);
    b.step(seconds);
    let beyond = 0;
    // Cells of front standing on the gap: the arrival guard. A width can only be judged
    // against a flame that is actually being held there.
    let atLine = 0;
    for (let i = 0; i < fire.state.length; i += 1) {
      if (fire.state[i] !== 0 && i % cols >= line + widthCells) beyond += 1;
      if (fire.state[i] !== 0 && i % cols === line - 1) atLine += 1;
    }
    return { beyond, atLine, cut, spots: fire.spots, struck: !day.stuck, ha: fire.tally().hectares };
  }, { widthCells, forest: FUEL.FOREST, load: CONSUMABLE_LOAD[FUEL.FOREST], seconds: RULE_RUN_SECONDS });
  await fresh();
  const narrow = await ruleRun({ widthCells: 1 });
  await fresh();
  // Three cells rather than the two this fixture used to cut, so that the pair below is exactly
  // the pair the brush offers the player: 15 m, which the front walks across, and 45 m, which it
  // does not. Measured headless through the shipped page: one cell lets 12,635 cells
  // through and three let nothing through, because the reach of a crowning head -- a flame and a half,
  // 24-28 m at the top of this season's wind band -- is past 15 m and inside 30 m.
  const wide = await ruleRun({ widthCells: 3 });
  // The pair above only means what it says if the cells beyond the line got there across it. The
  // day's lightning comes down at 10.3 h, which is inside the 5.5 h these runs take, and the cell
  // it picks is beyond the line: leaving it in makes a held 45 m line report 8,752 cells alight on
  // its far side. That number was the weather, and it cost a morning.
  check(`${viewport.name}: the width rule was measured with only one fire in the valley`,
    narrow.struck === false && wide.struck === false
      && narrow.spots === 0 && wide.spots === 0,
    `lightning still to come at the end of both runs: ${narrow.struck === false}/${wide.struck === false}, `
      + `brands lifted: ${narrow.spots}/${wide.spots}`);
  check(`${viewport.name}: the front is standing on the gap before its width is judged`,
    narrow.atLine >= 30 && wide.atLine >= 30,
    `${narrow.atLine} and ${wide.atLine} cells of front on the line after ${(RULE_RUN_SECONDS / 3600).toFixed(1)} h; the front is lit at 35 points, so 30 is most of it`);
  check(`${viewport.name}: a flame reaches across one cell of line`,
    narrow.beyond > 0 && narrow.cut === 150 * CELL,
    `${narrow.beyond} cells burnt beyond a ${CELL} m line, ${narrow.cut} m cut, no strike, no embers`);
  check(`${viewport.name}: the same line three cells wide holds the front`,
    wide.beyond === 0 && wide.cut === 450 * CELL,
    `${wide.beyond} cells beyond a ${3 * CELL} m line, ${wide.cut} m cut, no strike, no embers, `
      + `${wide.ha.toFixed(1)} ha burnt up to it`);
  // What the day is worth, on the real valley rather than the monoculture above: the same
  // morning twice, once left alone and once with a line cut across it. Embers are not claimed
  // here: the shipped day lifts 5 brands and 2 of them catch, counted on every commit by
  // `tests/day.test.mjs`, and a fixture over one or two cells could only embarrass the number.
  // `tests/fire.test.mjs` measures the mechanism on a front long enough for it to mean
  // something -- 39 brands and 533 ha in a storm.
  await fresh();
  // How the clock is advanced cannot change where the day gets to. `step(seconds)` used to
  // take its slice count from how fast the fire was when the call started, so a cold morning
  // was stepped in one piece: five hours at once reached 234 ha by 14:00 against 76 ha for
  // the same minute reached in pieces, which is the afternoon the loop animates. A fixture
  // measured through that door measured a day nobody plays. The span has to be long enough
  // for a fire to exist in -- at three hours nothing has grown yet and the two paths agree
  // at zero, which is a check that passes by measuring nothing.
  const coarse = await page.evaluate(() => {
    const b = window.breakline;
    b.step(5 * 3600);
    return b.fire.tally().hectares;
  });
  await fresh();
  const fine = await page.evaluate(() => {
    const b = window.breakline;
    for (let i = 0; i < 25; i += 1) b.step(12 * 60);
    return b.fire.tally().hectares;
  });
  // Twelve per cent, which is what the model's stiffness is rather than a number to pass. The
  // slice rule is `0.4 cells / the fastest rate so far`, so the slice boundaries a call takes
  // depend on where the call began: five hours in one go cuts the morning into 300 s pieces,
  // five hours in twelve-minute calls into 300-300-120. Two different integrations of one stiff
  // front, and the front is stiffer since crowning runs were given their own ceiling -- measured
  // at 89 ha against 81. The bug this check exists for was the harness stepping a cold morning in
  // one piece, which reached 234 ha against 76: three times out, not one tenth.
  check(`${viewport.name}: the day arrives wherever it was asked to be advanced`,
    fine > 1 && Math.abs(coarse - fine) < 0.12 * fine,
    `${coarse.toFixed(0)} ha in one five-hour call against ${fine.toFixed(0)} ha in twenty-five`);
  await fresh();
  const left = await page.evaluate(() => {
    const b = window.breakline;
    b.step(9 * 3600);
    return {
      ha: b.fire.tally().hectares,
      lost: b.day.houses.filter((h) => h.lost).length,
      rows: [...document.querySelectorAll('#houses .house .s')].map((s) => s.textContent),
    };
  });
  await fresh();
  const held = await page.evaluate(() => {
    const b = window.breakline;
    const { world, day, fire } = b;
    const line = Math.round(world.cols * 0.45);
    day.labour = 1e6; // the budget has its own check; this one is about where the line is
    for (let y = 0; y < world.rows; y += 1) {
      for (let x = line; x < line + 2; x += 1) day.cutAt(y * world.cols + x, fire);
    }
    b.step(9 * 3600);
    return { ha: b.fire.tally().hectares, lost: b.day.houses.filter((h) => h.lost).length };
  });
  check(`${viewport.name}: a day you do nothing about costs buildings`,
    left.lost >= 1 && left.rows.filter((r) => r === 'lost').length === left.lost,
    `${left.lost} of ${left.rows.length} gone, ${left.ha.toFixed(0)} ha burnt, the board reads ${left.rows.join('/')}`);
  check(`${viewport.name}: the same ground with a line across it burns less`,
    held.ha < 0.75 * left.ha,
    `${held.ha.toFixed(0)} ha with a ${2 * CELL} m line against ${left.ha.toFixed(0)} ha without, ${held.lost} buildings lost against ${left.lost}`);
  // The last card a day shows is the only one nobody can skip: the clock has stopped, so it
  // is where the price is read. Two ways it used to be wrong, both found by reading it -- the
  // count of buildings took a plural whatever it counted, and it went on explaining the drag
  // to a player who has no moves left.
  await fresh();
  const over = await page.evaluate(() => {
    const b = window.breakline;
    b.step(10.5 * 3600);
    const saved = b.day.houses.filter((h) => !h.lost).length;
    return {
      outcome: b.day.outcome,
      saved,
      verdict: document.getElementById('verdict').textContent,
      // The card names the control, so the contract is that the two agree -- not that the
      // answer is any particular word. A season that ends on day 1, because the last
      // building went up, tells you to start a season; a day that ends says tomorrow.
      button: document.getElementById('reset').textContent,
    };
  });
  const sentence = over === null || over.outcome === null
    ? ''
    : `${over.saved} of ${over.outcome.of} buildings ${over.saved === 1 ? 'is' : 'are'} standing`;
  check(`${viewport.name}: the day's last card says the price and names the button`,
    over.outcome !== null && over.verdict.includes(sentence)
      && over.verdict.includes(over.button) && !/dragging/i.test(over.verdict),
    over.outcome === null ? 'the day never ended, so there is no last card' : `${over.verdict.replace(/\s+/g, ' ').slice(0, 96)} [${over.button}]`);

  // == The season ==
  //
  // Day 2 claims to be the same valley, and that claim is the reason a season exists rather
  // than a new game over. Both directions are checked through the button a player presses:
  // what the country remembers overnight, and what "New season" is allowed to forget.
  await fresh();
  const remember = await page.evaluate((fuel) => {
    const b = window.breakline;
    // The same predicate `Day.burntOutHa` uses, rock included in the exclusion: a cell of
    // bare stone has no stock and no cut flag, so counting it as burnt would put ~35 ha of
    // the valley's geology down as fire damage and fail the reset check for the wrong reason.
    const burnt = () => {
      let cells = 0;
      for (let i = 0; i < b.world.load.length; i += 1) {
        if (b.world.fuel[i] !== fuel.BARREN && b.world.load[i] <= 0 && b.world.cut[i] !== 1) cells += 1;
      }
      return cells;
    };
    // Ash cells on the canvas, read from the mask the painter blits with. `morning()` builds a
    // new Fire, so a mask keyed to what burnt *today* comes back empty every morning and the
    // valley looks untouched at 09:00 on day 2 while the model refuses to burn it again. That
    // was the state of the shipped page: found in a screenshot, by no assertion that existed.
    const ash = () => b.painter.scarPixels.data.reduce((n, a, k) => (k % 4 === 3 && a === 255 ? n + 1 : n), 0);
    b.step(10.5 * 3600);
    const before = {
      number: b.day.number,
      burnt: burnt(),
      ash: ash(),
      lost: b.day.houses.filter((h) => h.lost).map((h) => h.name),
      rows: [...document.querySelectorAll('#houses .house')].map((r) => r.className),
    };
    document.getElementById('reset').click();
    const after = {
      number: b.day.number,
      hour: b.day.hour,
      burnt: burnt(),
      lost: b.day.houses.filter((h) => h.lost).map((h) => h.name),
      rows: [...document.querySelectorAll('#houses .house')].filter((r) => r.classList.contains('lost')).length,
      count: document.getElementById('day-count').textContent,
      verdict: document.getElementById('verdict').textContent,
      alight: b.fire.tally().alight,
      ash: ash(),
    };
    return { before, after };
  }, FUEL);
  check(`${viewport.name}: the next morning is the same country, at 09:00, with nothing alight`,
    remember.after.number === 2 && remember.after.hour === 9 && remember.after.alight === 0
      && remember.after.burnt === remember.before.burnt && remember.before.burnt > 0,
    `day ${remember.before.number} -> ${remember.after.number}: ${remember.before.burnt} burnt cells carried over to ${remember.after.burnt}, clock ${remember.after.hour}, ${remember.after.alight} alight`);
  check(`${viewport.name}: a lost building is lost the next morning, on the map and on the board`,
    remember.before.lost.length >= 1 && remember.after.lost.length === remember.before.lost.length
      && remember.after.rows === remember.before.lost.length,
    `day 1 lost ${remember.before.lost.join(', ') || 'nothing'}; day 2 lists ${remember.after.lost.length} lost, board shows ${remember.after.rows}`);
  check(`${viewport.name}: yesterday's scar is still on the map this morning`,
    remember.before.ash === remember.before.burnt && remember.before.burnt > 1000
      && remember.after.ash >= remember.before.ash,
    `${remember.before.ash} cells masked as ash on the day the fire ran, ${remember.after.ash} the next morning, against ${remember.before.burnt} cells with no stock left`);
  check(`${viewport.name}: the morning card says which day it is and what the valley remembers`,
    // The heading used to be the calendar and nothing else; it now names the air too, so the
    // check asks for both rather than letting the suffix slide through an anchored match.
    // And without a total: "of 7" promised four mornings the shipped valley cannot deal,
    // because the season ends when the country has too little fuel left to burn.
    /^day 2 \u00b7 (a|an) /.test(remember.after.count) && !remember.after.count.includes(' of ')
      && remember.after.verdict.includes('Day 2 of the season')
      && remember.after.verdict.includes('has burnt already'),
    `${remember.after.count}: ${remember.after.verdict.replace(/\s+/g, ' ').slice(0, 100)}`);

  // The other half: a season that runs out has to give the valley back. Played by clicking
  // through the calendar with the clock stopped, so that the only thing that can make it fail
  // is the season itself and not where a fire happened to get to.
  await fresh();
  const cycle = await page.evaluate((fuel) => {
    const b = window.breakline;
    const burnt = () => {
      let cells = 0;
      for (let i = 0; i < b.world.load.length; i += 1) {
        if (b.world.fuel[i] !== fuel.BARREN && b.world.load[i] <= 0 && b.world.cut[i] !== 1) cells += 1;
      }
      return cells;
    };
    // Spend part of a day first, so that a reset which only rewinds the clock is caught.
    b.step(6 * 3600);
    const spent = { burnt: burnt(), cut: b.day.cutAt(b.world.homesteads[0].y * b.world.cols + b.world.homesteads[0].x, b.fire).metres };
    const labels = [];
    for (let i = 0; i < b.SEASON_DAYS; i += 1) {
      labels.push(document.getElementById('reset').textContent);
      document.getElementById('reset').click();
    }
    return {
      labels,
      days: b.SEASON_DAYS,
      spent,
      number: b.day.number,
      burnt: burnt(),
      lostRows: [...document.querySelectorAll('#houses .house')].filter((r) => r.classList.contains('lost')).length,
      count: document.getElementById('day-count').textContent,
    };
  }, FUEL);
  // Pressing Next day in the middle of an afternoon is a normal read of a bad forecast, and it
  // must not be a way to put a fire out by changing the date. The front that is abandoned is
  // the front the player wakes to; only the day's own tally starts again.
  await fresh();
  const abandoned = await page.evaluate(() => {
    const b = window.breakline;
    b.step(4.5 * 3600);
    const before = b.fire.tally();
    document.getElementById('reset').click();
    const after = b.fire.tally();
    return {
      beforeAlight: before.alight,
      beforeHa: before.hectares,
      afterAlight: after.alight,
      afterHa: after.hectares,
      day: b.day.number,
      inherited: b.day.inherited,
      verdict: document.getElementById('verdict').textContent,
    };
  });
  check(`${viewport.name}: abandoning a day mid-afternoon leaves the fire where it was`,
    abandoned.beforeAlight > 0 && abandoned.afterAlight > 0
      && abandoned.day === 2 && abandoned.inherited === abandoned.beforeAlight
      && abandoned.afterHa === 0 && abandoned.beforeHa > 0
      && abandoned.verdict.includes(`You woke to ${abandoned.beforeAlight} cells already alight`),
    `${abandoned.beforeAlight} cells alight at 13:30 against ${abandoned.afterAlight} at 09:00 on day ${abandoned.day}; the day's own tally restarted from ${abandoned.beforeHa.toFixed(1)} ha to ${abandoned.afterHa}`);
  check(`${viewport.name}: the season runs out and hands the valley back`,
    cycle.labels.length === cycle.days
      && cycle.labels.slice(0, -1).every((l) => l === 'Next day')
      && cycle.labels[cycle.labels.length - 1] === 'New season'
      && cycle.number === 1 && cycle.burnt === 0 && cycle.lostRows === 0
      // A new season opens on the shipped day, so the heading is pinned here as well as in the
      // model suite: the browser is where "day 1 is always blue" could be broken by the deal
      // being right and the panel being stale.
      // No total on the count, for the reason above.
      && /^day 1 \u00b7 a blue day$/.test(cycle.count),
    `labels ${cycle.labels.join('/')} for a ${cycle.days}-day season; back at day ${cycle.number} with ${cycle.burnt} burnt cells (the day had spent ${cycle.spent.burnt}) and ${cycle.lostRows} lost rows`);
  // The season's ledger, played out rather than clicked through: every day stepped to dusk,
  // and the close card read before the press that starts a new season. The calendar walk above
  // abandons each day at 15:00, so this is the only fixture where days actually end and the
  // diary fills. Desktop only, because it is the arithmetic that is under test here and each
  // day costs about a hundred thousand model slices to step through.
  if (viewport.name === 'desktop') {
    await fresh();
    const ledger = await page.evaluate((seconds) => {
      const b = window.breakline;
      const absent = document.getElementById('season') === null;
      // Play it as it comes, and stop the morning the button changes its name. A valley left
      // alone loses all three buildings by day 4 and the season ends then, not on day 7 -- so
      // the number of days is a result here, not a constant the fixture may assume.
      let played = 0;
      while (played < b.SEASON_DAYS) {
        b.step(seconds);
        played += 1;
        if (document.getElementById('reset').textContent === 'New season') break;
        document.getElementById('reset').click();
      }
      const verdict = document.getElementById('verdict').textContent.replace(/\s+/g, ' ');
      const rows = [...document.querySelectorAll('#season p:not(.hour)')].map((n) => n.textContent);
      const sentence = verdict.match(/(\d+) ha has burnt in (\d+) days/);
      return {
        absent,
        rows,
        played,
        seasonDays: b.SEASON_DAYS,
        sentenceHa: sentence ? Number(sentence[1]) : null,
        sentenceDays: sentence ? Number(sentence[2]) : null,
        standing: [...document.querySelectorAll('#houses .house')]
          .filter((r) => !r.classList.contains('lost')).length,
      };
    }, 10.5 * 3600);
    const summed = ledger.rows.reduce((sum, row) => sum + Number(/(\d+) ha/.exec(row)[1]), 0);
    const numbered = ledger.rows.every((row, i) => row.startsWith(`day ${i + 1}:`));
    const named = ledger.rows.filter((row) => row.includes('came down')).length;
    check(`${viewport.name}: a finished season keeps a day-by-day ledger`,
      ledger.absent && numbered && ledger.rows.length === ledger.played && ledger.played >= 2
        && ledger.sentenceDays === ledger.played && named >= 1,
      `${ledger.rows.length} rows for ${ledger.played} days played of ${ledger.seasonDays}, `
        + `numbered 1..${ledger.rows.length}, ${named} of them naming what came down, `
        + `${ledger.standing} of 3 buildings left standing`);
    // The two figures the close card prints come from different code -- one sums what each day
    // tallied, the other counts ground in the country with nothing left on it -- and a reader
    // holding both is entitled to arithmetic. The tolerance is a hectare a day for the two
    // definitions of burnt ground not being one definition.
    check(`${viewport.name}: the close card does not contradict itself about the season`,
      ledger.sentenceHa !== null && Math.abs(summed - ledger.sentenceHa) <= ledger.played,
      `rows sum to ${summed} ha against the sentence's ${ledger.sentenceHa} ha (tolerance `
        + `${ledger.played} ha) -- ${ledger.rows.join(' / ')}`);
  }

  // What each place still has to have cleared is the one number on the map that answers a
  // question the player is actually asking, and it comes out of the model rather than off a
  // dial: the list beside the map, the line under the name, and the arithmetic have to be the
  // same fact. Then the two behaviours that make it worth reading: it falls as the crew cuts,
  // and it widens as the afternoon dries the fuel out.
  await fresh();
  const clearance = await page.evaluate(() => {
    const b = window.breakline;
    const w = b.world;
    const read = () => [...document.querySelectorAll('#houses .house')].map((row) => row.querySelector('.s').textContent);
    const model = () => b.day.houses.map((h) => b.day.exposure(h));
    const rows = read();
    const dry = model();
    // The narrowest ask in the valley, ringed to the width it asks for.
    let target = null;
    for (const h of b.day.houses) {
      const need = b.day.exposure(h);
      if (target === null || need.standing < target.need.standing) target = { h, need };
    }
    const before = target.need.standing;
    const opened = [];
    for (let dy = -target.need.cells; dy <= target.need.cells; dy += 1) {
      for (let dx = -target.need.cells; dx <= target.need.cells; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const x = target.h.x + dx;
        const y = target.h.y + dy;
        if (x < 0 || y < 0 || x >= w.cols || y >= w.rows) continue;
        const i = y * w.cols + x;
        if (w.cut[i] === 1 || w.load[i] <= 0 || w.fuel[i] === 0) continue;
        b.cut(x, y);
        if (w.cut[i] === 1) opened.push(i);
      }
    }
    const after = b.day.exposure(target.h);
    const rowsAfter = read();
    b.step(4.5 * 3600);
    const afternoon = b.day.houses.map((h) => b.day.exposure(h).cells);
    return {
      rows, model: dry.map((e) => e.standing), widths: dry.map((e) => e.cells),
      costs: dry.map((e) => Math.round(e.cost)),
      before, opened: opened.length, afterStanding: after.standing,
      rowAfter: rowsAfter[b.day.houses.indexOf(target.h)], name: target.h.name,
      morning: dry.map((e) => e.cells), afternoon,
    };
  });
  const agrees = clearance.rows.every((text, i) => text === (clearance.model[i] === 0
    ? 'bare' : `${clearance.model[i]} to clear \u00b7 ${clearance.costs[i]} m`));
  check(`${viewport.name}: every place's clearance is the model's own count and its own price`,
    agrees && clearance.widths.every((c) => c >= 1)
      && clearance.model.every((n, i) => n === 0 || clearance.costs[i] > 0),
    `${clearance.rows.join(' / ')} against the model's ${clearance.model.join(' / ')} cells at `
      + `${clearance.costs.join(' / ')} m of crew, to widths of ${clearance.widths.join('/')} cells`);
  // `opened >= before`, not equal: the count is the number of cells that can reach the door,
  // and the fixture rings the whole square to the width the number asks for, which includes
  // ground that could not have reached it. What is being held to is that answering the number
  // empties it, and that the number was not zero before the crew turned to.
  check(`${viewport.name}: the count falls as the crew works, and the place reads bare`,
    clearance.before > 0 && clearance.opened >= clearance.before
      && clearance.afterStanding === 0 && clearance.rowAfter === 'bare',
    `${clearance.name}: ${clearance.before} cells asked for, ${clearance.opened} opened, `
      + `${clearance.afterStanding} left, the row says "${clearance.rowAfter}"`);
  // The standard belongs to the day, not to the minute. Measured the other way round once -- the
  // count read off the current hour -- every place in the valley read bare at nine in the morning
  // because the damp was holding the flame under one cell, which is true of 09:00 and worthless
  // as the thing you look at at 09:00 to decide where the crew goes. So the ask is fixed from
  // the forecast, it is already visible at full size in the morning, and it does not creep.
  // The one way it may change on the day: the front eats the very cells that were standing, and
  // the ask falls with them. Measured 2/2/2 at nine against 1/2/2 at half past one, where the
  // fire took a cell that could have reached the lower farm. Equality was the old assertion and
  // it was wrong for the right reason.
  check(`${viewport.name}: the clearance is the day's standard at nine in the morning`,
    clearance.morning.every((c, i) => c >= clearance.afternoon[i])
      && clearance.morning.some((c) => c >= 2) && clearance.model.some((n) => n > 0),
    `morning ${clearance.morning.join('/')} cells against half past one `
      + `${clearance.afternoon.join('/')} -- the ask is set from the forecast, so it can only `
      + `fall as ground burns away and never rise with the hour`);

  // A line is worth what the fire came up to it for, and the close card prints both numbers,
  // so both are tested here. The country makes this awkward on purpose, and the fixture has to
  // be built around it: a hand crew cannot fell into flame, and no cell of standing fuel ever
  // sits beside ground the fire has eaten -- measured at dusk on the season's valley, not one
  // of the 33,000 cell pairs puts burnt next to fuel, because a front takes every cell it can
  // reach and then stops at rock. So a line cannot be opened against a burn that already
  // exists. It has to be opened ahead of one, which is what a crew does anyway: cut at half
  // past one on the leading edge of a live front, where the cell beside the pick is alight now
  // and will be black ground by dusk, and let the evening come up to the line.
  await fresh();
  const defended = await page.evaluate(({ fuel, burning }) => {
    const b = window.breakline;
    b.step(4.5 * 3600);
    const { cols, rows, load, fuel: grid, cut } = b.world;
    const { state } = b.fire;
    const neighbours = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => (y + dy) * cols + (x + dx));
    const picks = [];
    for (let y = 1; y < rows - 1 && picks.length < 6; y += 1) {
      for (let x = 1; x < cols - 1 && picks.length < 6; x += 1) {
        const i = y * cols + x;
        if (cut[i] === 1 || load[i] <= 0 || grid[i] === fuel.BARREN || state[i] === burning) continue;
        if (!neighbours(x, y).some((j) => state[j] === burning)) continue;
        if (picks.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) < 3)) continue;
        picks.push({ x, y });
      }
    }
    let front = 0;
    for (let i = 0; i < cols * rows; i += 1) if (state[i] === burning) front += 1;
    for (const p of picks) b.cut(p.x, p.y);
    const opened = picks.filter((p) => cut[p.y * cols + p.x] === 1).length;
    b.step(6 * 3600);
    const close = b.seasonClose();
    return { opened, front, days: close.rows.length, line: close.line, underFire: close.underFire };
  }, { fuel: FUEL, burning: BURNING });
  check(`${viewport.name}: the ledger counts the line the fire came up to`,
    defended.opened >= 3 && defended.days === 1 && defended.line === defended.opened * CELL
      && defended.underFire >= CELL && defended.underFire <= defended.line,
    `${defended.opened} cells opened on the edge of ${defended.front} alight cells read as `
      + `${defended.line} m of line with ${defended.underFire} m of it under fire, `
      + `in ${defended.days} day row`);

  // The half a dead counter would pass: line opened where the fire never came is not under
  // fire. At dusk the far side of the break carries standing fuel with nothing burnt within
  // seven cells, and a crew opening a line out there has done work this season prices at nil.
  await fresh();
  const quiet = await page.evaluate((fuel) => {
    const b = window.breakline;
    b.step(10.5 * 3600);
    const { cols, rows, load, fuel: grid, cut } = b.world;
    let at = null;
    for (let y = 3; y < rows - 3 && at === null; y += 1) {
      for (let x = 3; x < cols - 3 && at === null; x += 1) {
        const i = y * cols + x;
        if (cut[i] === 1 || load[i] <= 0 || grid[i] === fuel.BARREN) continue;
        const reached = [];
        for (let dy = -3; dy <= 3 && reached.length === 0; dy += 1) {
          for (let dx = -3; dx <= 3; dx += 1) {
            const j = (y + dy) * cols + (x + dx);
            if (load[j] <= 0 && grid[j] !== fuel.BARREN) {
              reached.push(j);
              break;
            }
          }
        }
        if (reached.length === 0) at = { x, y };
      }
    }
    if (at !== null) b.cut(at.x, at.y);
    const close = b.seasonClose();
    return { at, line: close.line, underFire: close.underFire };
  }, FUEL);
  check(`${viewport.name}: line the fire never reached is not under fire`,
    quiet.at !== null && quiet.line === CELL && quiet.underFire === 0,
    `one cell opened at (${quiet.at?.x}, ${quiet.at?.y}) with nothing burnt within seven cells `
      + `reads as ${quiet.line} m of line with ${quiet.underFire} m under fire`);

  check(`${viewport.name}: no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

// The day, walked through three doors on the shipped valley. The claim is structural rather
// than about this afternoon's number: `advance` carries the remainder of every request onto one
// anchored tick grid, so a caller asking for an hour at a time and a caller asking for ten
// seconds arrive at the same dusk. Before that was true, this pair of runs disagreed by 424 ha
// and a building -- sixty-second calls put the founding fire on a different slice boundary from
// ten-second ones, and the day sits near enough to a divide for that to decide the afternoon.
// The unit suite holds the same property on the test valley; this holds it where it is worth
// something, on the map and seeds the reader is given.
{
  const doorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const doorPage = await doorCtx.newPage();
  await doorPage.goto(pageUrl);
  await doorPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  const doors = [];
  for (const chunk of [3600, 60, 10]) {
    doors.push(await doorPage.evaluate((size) => {
      const b = window.breakline;
      b.reset();
      while (b.day.outcome === null) b.step(size);
      return { ha: b.fire.tally().hectares, saved: b.day.outcome.saved, of: b.day.outcome.of };
    }, chunk));
  }
  const [first] = doors;
  check('one afternoon, whoever asks for it',
    doors.every((d) => Math.abs(d.ha - first.ha) < 0.01 && d.saved === first.saved),
    doors.map((d) => `${d.ha.toFixed(2)} ha and ${d.saved} of ${d.of} standing`).join(' | ')
      + ' -- an hour at a time, a minute at a time, and a tick at a time');
  await doorCtx.close();
}

// The afternoon stops when the last flame is down, and the page has to stop with it. Measured
// on the shipped valley: doing nothing, the fire is out at 15:19 with 283 ha gone, and before
// this the clock ran on to 19:00 over country nothing could burn while the card underneath it
// went on telling the player to cut a line. Everything below is read off what the player is
// shown -- the pill, the verdict, the sentence in the log -- rather than off the model's fields.
{
  const settleCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const settlePage = await settleCtx.newPage();
  const settleErrors = [];
  settlePage.on('pageerror', (e) => settleErrors.push(String(e)));
  await settlePage.goto(pageUrl);
  await settlePage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  const done = await settlePage.evaluate(() => {
    const b = window.breakline;
    b.reset();
    // Ask for four in the afternoon. The day gives back the hour it actually has.
    b.step(7 * 3600);
    const shown = document.getElementById('pill-clock').textContent;
    const verdict = document.getElementById('verdict').textContent.replace(/\s+/g, ' ');
    const ha = b.fire.tally().hectares;
    const again = b.step(600);
    const note = b.day.notes.find((n) => /last flame is down/.test(n.text));
    return {
      shown, verdict, ha,
      hour: b.day.hour, settled: b.day.settled, endHour: b.day.endHour,
      afterHour: b.day.hour, afterHa: again.hectares, alight: again.alight,
      note: note === undefined ? null : note.text,
    };
  });
  check('an afternoon asked for after the last flame comes back at the hour the fire ended',
    done.settled !== null && done.settled < done.endHour && Math.abs(done.hour - done.settled) < 1e-9,
    `asked for four in the afternoon, the pill reads ${done.shown} and the day ends there,`
      + ` against a dusk of ${done.endHour}`);
  check('the card under the clock says the fire was done, before dusk, at that hour',
    /The fire was done at/.test(done.verdict) && done.verdict.includes(done.shown)
      && /before dusk/.test(done.verdict) && /Press/.test(done.verdict),
    done.verdict.slice(0, 96));
  check('and it is said once, at the hour it happened',
    done.note !== null && done.note.includes(done.shown), done.note ?? 'the settle went unsaid');
  check('nothing moves after the day has stopped, however long the page is run for',
    done.afterHour === done.hour && Math.abs(done.afterHa - done.ha) < 1e-12 && done.alight === 0,
    `${done.ha.toFixed(1)} ha and 0 cells alight, ten minutes after the settle`);

  // The look-ahead has to distinguish the two ways its copy can come back short, because they
  // are different answers: "to dusk" is the forecast running out, "to the last flame" is the
  // fire having eaten the country. A look at three o'clock on this valley lands in between.
  const look = await settlePage.evaluate(() => {
    const b = window.breakline;
    b.reset();
    b.step(6 * 3600);
    const r = b.lookAhead();
    const said = b.day.notes[0].text;
    b.lookAhead();
    return { minutes: r === null ? null : r.minutes, ended: r === null ? null : r.ended, said };
  });
  check('a look over an afternoon that goes out says the fire, not the clock, ended it',
    look.ended === true && look.minutes !== null && look.minutes < 30
      && /to the last flame/.test(look.said),
    `${look.minutes?.toFixed(1)} min of the 30 asked: ${look.said.slice(0, 110)}`);

  // And once the afternoon is over there is nothing for the look to run, so it says that rather
  // than paint a thirty minutes the day itself refuses to advance.
  const after = await settlePage.evaluate(() => {
    const b = window.breakline;
    b.reset();
    b.step(7 * 3600);
    const r = b.lookAhead();
    return { preview: r, said: b.day.notes[0].text };
  });
  check('with the afternoon over, the look says there is nothing left to look at',
    after.preview === null && /afternoon is over/.test(after.said), after.said.slice(0, 96));
  check('no console errors on the settled afternoon', settleErrors.length === 0,
    settleErrors.slice(0, 3).join(' | '));
  await settleCtx.close();
}

// The afternoon, read back. The claim is the strong one: the map the slider paints at 13:00 is
// the map the fire had actually made by 13:00, not a guess about it. So the check runs an
// afternoon, keeps a hash of the live grid at an hour in the middle of it, lets the day settle,
// drags the review back to that same hour and hashes the grid the painter was handed. Two numbers
// agreeing over 33,000 cells is the whole feature; the rest of this is whether a player can find
// it and tell what they are looking at.
{
  const backCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const backPage = await backCtx.newPage();
  const backErrors = [];
  backPage.on('pageerror', (e) => backErrors.push(String(e)));
  await backPage.goto(pageUrl);
  await backPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  const replay = await backPage.evaluate(() => {
    const b = window.breakline;
    const hash = (array) => {
      let h = 0;
      for (let i = 0; i < array.length; i += 1) h = (h * 31 + array[i]) | 0;
      return h;
    };
    b.reset();
    // About 13:00, an hour with a front in it: 698 cells alight and 123 down on this valley. The
    // hour asked for is the clock's own reading rather than the round number, because the stamps
    // are written on the tick grid and a claim of equality has to be made at the same instant the
    // live grid was copied -- not at a round second a tick either side of it.
    const target = 4 * 3600;
    while (b.fire.clock < target) b.step(60);
    const at = b.fire.clock;
    const live = hash(b.fire.state);
    const alight = b.fire.tally().alight;
    while (b.day.outcome === null) b.step(60);
    const open = b.reviewOpen;
    const atPresent = b.review();
    const back = b.review(at);
    return {
      live, painted: hash(b.painter.shown), alight, open, atPresent, backAt: back,
      burntAtBack: Array.prototype.filter.call(b.painter.shown, (v) => v === 2).length, at,
      hour: document.getElementById('review-hour').textContent,
      line: document.getElementById('review-line').textContent,
    };
  });
  check('the hour the review stops on is the hour the fire was in',
    replay.painted === replay.live && replay.alight > 100 && replay.backAt === replay.at,
    `the grid painted at ${replay.hour} hashes to ${replay.painted}, against ${replay.live} for`
      + ` the live grid at that second, with ${replay.burntAtBack.toLocaleString('en-GB')} cells`
      + ` already in ash and ${replay.alight} alight`);
  check('the day hands the read-back over when it stops, and the present is the end of the slider',
    replay.open === true && replay.atPresent === null && replay.backAt !== null,
    `open ${replay.open}; at the far end the painter holds ${replay.atPresent}, and at four hours it holds ${replay.backAt}`);
  check('and the panel says what the hour cost, in cells and metres',
    /^13:0\d$/.test(replay.hour) && /cells alight/.test(replay.line)
      && / \d+ m from /.test(replay.line),
    `${replay.hour} ${replay.line}`);

  // An eight o'clock of the review has to be an unburnt valley: the same grid the player opened
  // the day on, which is the other half of "this is the past" -- a replay that started already
  // scorched would look convincing on the map and mean nothing.
  const green = await backPage.evaluate(() => {
    const b = window.breakline;
    b.review(0);
    const shown = b.painter.shown;
    let burnt = 0;
    for (let i = 0; i < shown.length; i += 1) if (shown[i] === 2) burnt += 1;
    let dusk = 0;
    for (let i = 0; i < b.fire.state.length; i += 1) if (b.fire.state[i] === 2) dusk += 1;
    b.review();
    return { burnt, dusk, cells: b.fire.tally().hectares };
  });
  check('nine in the morning is the whole valley still standing',
    green.burnt === 0 && green.dusk > 5000,
    `${green.burnt} cells read as burnt at the start of the slider against ${green.dusk}`
      + ` at dusk, where the card says ${Math.round(green.cells)} ha`);

  const wash = await backPage.evaluate(() => {
    const b = window.breakline;
    const p = b.painter;
    const shot = () => {
      const d = p.ctx.getImageData(0, 0, p.canvas.width, p.canvas.height).data;
      let h = 0;
      for (let i = 0; i < d.length; i += 4 * 977) h = (h * 33 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0;
      return h;
    };
    b.review(0);
    const start = shot();
    b.review(Math.round(b.fire.clock * 0.62));
    const middle = shot();
    b.review();
    return { start, middle };
  });
  check('dragging the afternoon moves the map it is showing',
    wash.start !== wash.middle,
    `nine in the morning against twenty-five minutes past two hashes ${wash.start} vs ${wash.middle}`);
  // The API reaching the present is not the same claim as the *control* reaching it. A range
  // input can only stop on `min + n x step` and `max` is not automatically one of those stops, so
  // a settled day ending at 22,730 s on a 30 s step gives a track whose far end is 22,710 -- a
  // thumb against the right-hand edge, twenty seconds in the past, with the map still replaying.
  // Drive the element and read what the painter believes.
  const driven = await backPage.evaluate(() => {
    const b = window.breakline;
    const slider = document.getElementById('review-slider');
    const move = (v) => {
      slider.value = String(v);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return { at: b.painter.reviewAt, line: document.getElementById('review-line').textContent };
    };
    const max = Number(slider.max);
    const step = Number(slider.step);
    const far = move(max);
    const middle = move(Math.round(max * 0.6 / step) * step);
    const back = move(max);
    return { max, step, far, middle, back, remainder: max % step };
  });
  check('the far end of the strip is the present, and coming back along it is the way out',
    driven.remainder === 0 && driven.far.at === null && /^now/.test(driven.far.line)
      && driven.middle.at !== null && driven.back.at === null && /^now/.test(driven.back.line),
    `max ${driven.max} on a step of ${driven.step} (remainder ${driven.remainder}): the far end hands`
      + ` the painter ${JSON.stringify(driven.far.at)} and says "${driven.far.line}", two thirds out`
      + ` holds ${driven.middle.at}, and the far end again says "${driven.back.line}"`);

  // The instruments over the map have to stop at the hour the map stops at. A pill reading 15:19
  // above a valley standing at 13:55 is the page contradicting itself in the two places a player
  // looks first, and the figures are all recoverable: the air is a function of the hour the fire
  // was driven with, and the purse knows what the crew held.
  const readout = await backPage.evaluate(() => {
    const b = window.breakline;
    const slider = document.getElementById('review-slider');
    const text = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
    const at = (seconds) => {
      slider.value = String(seconds);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return { strip: text('review-hour'), hour: text('pill-clock'), wind: text('pill-wind'),
        crew: text('pill-labour'), ha: text('st-ha') };
    };
    return { early: at(3600), late: at(17700), now: at(Number(slider.max)) };
  });
  check('the pills stop at the hour being read, and the board counts what had gone by then',
    readout.early.hour === readout.early.strip && readout.late.hour === readout.late.strip
      && readout.early.wind !== readout.late.wind && readout.late.ha !== readout.now.ha
      && Number(readout.late.ha) < Number(readout.now.ha),
    `${readout.early.hour}: ${readout.early.wind}, ${readout.early.ha} ha -- ${readout.late.hour}:`
      + ` ${readout.late.wind}, ${readout.late.ha} ha -- present ${readout.now.ha} ha`);

  // And the crew is the figure with the most tempting lie available: the day knows only what is
  // left *now*. Spend the crew in two lots, an hour and a half apart, then ask the strip what the
  // crew had between them.
  const purse = await backPage.evaluate(() => {
    const b = window.breakline;
    b.reset();
    const openFive = () => {
      let opened = 0;
      for (let i = 0; i < b.world.fuel.length && opened < 5; i += 1) {
        if (b.day.cutAt(i, b.fire).metres > 0) opened += 1;
      }
      return opened;
    };
    const morning = openFive();
    const labourA = Math.round(b.day.labour);
    b.step(5400);
    const afternoon = openFive();
    const labourB = Math.round(b.day.labour);
    while (b.day.outcome === null) b.step(60);
    const slider = document.getElementById('review-slider');
    const ask = (seconds) => {
      slider.value = String(seconds);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return document.getElementById('pill-labour').textContent.replace(/\s+/g, ' ').trim();
    };
    // Both lots are spent *at* an hour -- 09:00 and 10:30 -- so the asks step round them: 09:10
    // and 10:28 sit between the two, and 13:55 and dusk sit after the second.
    const said = { early: ask(4200), middle: ask(5300), late: ask(17700), now: ask(Number(slider.max)) };
    return { morning, afternoon, labourA, labourB, said };
  });
  check('a read-back says what the crew had in hand then, not what is left now',
    purse.morning === 5 && purse.afternoon === 5 && purse.labourB < purse.labourA
      && purse.labourA < LABOUR_START
      && purse.said.early === `crew ${purse.labourA} m of line left`
      && purse.said.middle === `crew ${purse.labourA} m of line left`
      && purse.said.late === `crew ${purse.labourB} m of line left`
      && purse.said.now === `crew ${purse.labourB} m of line left`,
    `5 cells opened at 09:00 left ${purse.labourA} m and 5 more at 10:30 left ${purse.labourB} m,`
      + ` of the ${LABOUR_START} m the shift starts with; the pill reads "${purse.said.early}" at`
      + ` 09:10, "${purse.said.middle}" at 10:28, "${purse.said.late}" at 13:55 and`
      + ` "${purse.said.now}" at the present`);

  // The strip is the one control on the page whose effect is a picture, so what is worth a check
  // is not that it exists but that a thumb can reach it while the eye can still see the valley.
  // As a row after the map's frame it measured 786-902 of 844 held upright -- in the DOM, off the
  // screen -- and every assertion above stayed green the whole time.
  {
    const tall = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: true, deviceScaleFactor: 2.75 });
    const tallPage = await tall.newPage();
    await tallPage.goto(pageUrl);
    await tallPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
    const reach = await tallPage.evaluate(() => {
      const b = window.breakline;
      b.reset();
      while (b.day.outcome === null) b.step(60);
      const box = (sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return [Math.round(r.top), Math.round(r.bottom)];
      };
      return { fold: window.innerHeight, strip: box('#review'), slider: box('#review-slider'),
               valley: box('#map'), next: box('#reset') };
    });
    check('held upright, the read-back sits on the valley\'s edge and both fit the first screen',
      reach.valley[1] <= reach.fold && reach.strip[0] >= reach.valley[1] - 1
        && reach.strip[1] <= reach.fold && reach.next[1] <= reach.fold
        && reach.slider[1] - reach.slider[0] >= 30,
      `valley ${reach.valley.join('-')}, strip ${reach.strip.join('-')}, slider`
        + ` ${reach.slider.join('-')} (26 px of knob in a 34 px row), Next day`
        + ` ${reach.next.join('-')}, of a fold at ${reach.fold}`);
    await tall.close();
  }

  check('no console errors on the read-back', backErrors.length === 0,
    backErrors.slice(0, 3).join(' | '));
  await backCtx.close();
}

// The look-ahead, driven the way a thumb drives it. The model suite proves the copy of the
// afternoon is the afternoon, cell for cell; this proves the *button* is the door to it -- that
// it stops the clock while it looks, paints cold cyan over the ground the copy takes, says a
// sentence with a number in it, explains the cyan in the key, and goes away the moment the
// player does something. A forecast still on the map after a cut is a lie about a future that
// has already changed, so the second half of this is the more important half.
{
  const lookCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const lookPage = await lookCtx.newPage();
  const lookErrors = [];
  lookPage.on('pageerror', (e) => lookErrors.push(String(e)));
  await lookPage.goto(pageUrl);
  await lookPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  await lookPage.evaluate(() => {
    const b = window.breakline;
    // `reset()` before `step()`, because the animation clock starts when the page boots: a
    // fixture that only steps arrives at 13:30 plus however long the machine took to get there.
    // Measured on this one, that drift was 0.14 ha and 5 m of threat distance -- small, and
    // exactly the two figures the page's own prose quotes (535 m, 73 ha), which is why every
    // block that prints a number takes the pinned zero rather than the boot one.
    b.reset();
    b.speed(0);
    b.step(4.5 * 3600);
  });
  // What the forecast did to the map, measured rather than named. The day is paused, so the
  // canvas is a function of the state and the hour and nothing else: any pixel that moves
  // between two frames moved because the look went on or came off. Classifying the colour
  // instead was tried first and read zero, because a 21 per cent wash over gold ground is
  // still a warm pixel -- it is the *change* that is the forecast.
  const holdFrame = () => lookPage.evaluate(() => {
    const canvas = document.getElementById('map');
    window.__bare = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  });
  const pixelsMoved = () => lookPage.evaluate(() => {
    const canvas = document.getElementById('map');
    const now = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const was = window.__bare.data;
    let n = 0;
    for (let i = 0; i < now.length; i += 4) {
      if (Math.abs(now[i] - was[i]) + Math.abs(now[i + 1] - was[i + 1])
          + Math.abs(now[i + 2] - was[i + 2]) > 30) n += 1;
    }
    return { moved: n, of: now.length / 4 };
  });
  const keySaysForecast = () => lookPage.evaluate(() => [...document.querySelectorAll('#key span')]
    .some((s) => s.textContent.includes('looked ahead')));
  // The front band's colour, and nothing else on this map: smoke is grey (so its blue does
  // not clear its red) and flame is white-hot (so blue is its *lowest* channel). Used where a
  // whole-frame diff is not available -- after the clock resumes, or after a cut has
  // legitimately repainted ground.
  const forecastPixels = () => lookPage.evaluate(() => {
    const canvas = document.getElementById('map');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 2] > 200 && d[i + 2] - d[i] > 20 && d[i + 1] - d[i] > 20) n += 1;
    }
    return n;
  });

  await holdFrame();
  const bare = await pixelsMoved();
  await lookPage.click('#look-ahead');
  const on = await lookPage.evaluate(() => ({
    paused: document.getElementById('speed-0').getAttribute('aria-pressed') === 'true',
    pressed: document.getElementById('look-ahead').getAttribute('aria-pressed') === 'true',
    minutes: window.breakline.preview?.minutes ?? null,
    logged: document.getElementById('notes').textContent.includes('looked ahead'),
  }));
  const painted = await pixelsMoved();
  const chipOn = await keySaysForecast();
  check('look ahead stops the day, paints where it gets to, and says so',
    on.paused && on.pressed && on.minutes === 30 && on.logged && chipOn
      && painted.moved > painted.of * 0.02 && bare.moved === 0,
    `${painted.moved.toLocaleString()} of ${painted.of.toLocaleString()} canvas pixels drawn `
      + `differ with the look on, against ${bare.moved} for a second paused frame; `
      + `${on.minutes} min looked, clock paused ${on.paused}, key explains ${chipOn}, logged ${on.logged}`);

  await lookPage.click('#look-ahead');
  const off = await lookPage.evaluate(() => ({
    preview: window.breakline.preview,
    stillPaused: document.getElementById('speed-0').getAttribute('aria-pressed') === 'true',
  }));
  // Not a frame diff: the clock is the player's own again, and this one was paused before
  // the look, so the honest claim is that the look's cyan is gone and the pause they made is
  // the pause they get back.
  const left = await forecastPixels();
  check('and pressing it again takes the forecast off and gives back the clock as you left it',
    off.preview === null && off.stillPaused && !(await keySaysForecast()) && left === 0,
    `${left} forecast pixels left, key chip gone ${!(await keySaysForecast())}, `
      + `still paused ${off.stillPaused}`);

  // The other half of the same promise, from the state a player is usually in: watching at
  // 4x. The look borrows the pause, so coming out of it has to hand 4x back, and `Space` --
  // the key for "stop" -- has to take the picture off rather than start time under it.
  await lookPage.click('#speed-4');
  await lookPage.click('#look-ahead');
  const at4 = await lookPage.evaluate(() => ({
    paused: document.getElementById('speed-0').getAttribute('aria-pressed') === 'true',
    preview: window.breakline.preview?.minutes ?? null,
  }));
  await lookPage.keyboard.press('Space');
  const back = await lookPage.evaluate(() => ({
    preview: window.breakline.preview,
    four: document.getElementById('speed-4').getAttribute('aria-pressed') === 'true',
    paused: document.getElementById('speed-0').getAttribute('aria-pressed') === 'true',
  }));
  check('a look pauses whatever speed you were watching at, and Space hands that speed back',
    at4.paused && at4.preview === 30 && back.preview === null && back.four && !back.paused,
    `watching 4x: look paused the day ${at4.paused} for ${at4.preview} min; after Space the `
      + `look is gone ${back.preview === null}, 4x is pressed ${back.four}, pause is not ${!back.paused}`);
  await lookPage.evaluate(() => window.breakline.speed(0));

  // Cutting is the answer changing, so the look has to end with the stroke rather than
  // disagree with the ground it is drawn on.
  await lookPage.click('#look-ahead');
  const looked = await lookPage.evaluate(() => window.breakline.preview !== null);
  await lookPage.evaluate(() => {
    const b = window.breakline;
    b.cut(Math.round(b.world.cols * 0.5), Math.round(b.world.rows * 0.5));
  });
  const afterCut = await lookPage.evaluate(() => window.breakline.preview);
  // The frame cannot be diffed here the way it was above: cutting ground repaints ground, so
  // some pixels are *supposed* to have moved. This asks the narrower question instead.
  const forecastLeft = await forecastPixels();
  check('a cut ends the look, because the cut changed what it said',
    looked && afterCut === null && forecastLeft === 0,
    `looked ${looked}, preview after the cut ${afterCut}, ${forecastLeft} forecast pixels left`);
  check('no console errors from the look-ahead', lookErrors.length === 0, lookErrors.join(' | '));
  await lookCtx.close();
}

// The season's air, driven the way a thumb drives it. The model file owns the curves and their
// numbers; this owns what the page does with them -- that the day panel names the air it is
// giving you, that the deal alternates, that the strip and the dashed dry-hour marker follow the
// regime rather than the default, and above all that choosing tomorrow's air cannot reach into
// the afternoon already on the map.
{
  const airCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const airPage = await airCtx.newPage();
  const airErrors = [];
  airPage.on('pageerror', (e) => airErrors.push(String(e)));
  await airPage.goto(pageUrl);
  await airPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });

  const air = await airPage.evaluate(() => {
    const b = window.breakline;
    const text = (id) => document.getElementById(id).textContent;
    const pressed = () => ['air-mixed', 'air-blue', 'air-norse', 'air-inversion']
      .filter((id) => document.getElementById(id).getAttribute('aria-pressed') === 'true');
    // The dry hour read the way a visitor reads it: innerText follows the layout, so the branch
    // the page has hidden is not in it. A hidden <span> still answers textContent, and a check
    // written against that would pass on a page that showed the wrong sentence.
    const gloss = () => document.getElementById('forecast-gloss').innerText;
    const noDryLine = () => gloss().includes('There is no dashed line');
    const stripPill = () => {
      if (noDryLine()) return 'never';
      const hour = /dashed blue line is (\d\d:\d\d)/.exec(gloss());
      return hour === null ? `no hour in the sentence: ${gloss().slice(0, 40)}` : hour[1];
    };

    // The morning the page opens on, in the words the page says out loud.
    const opening = { regime: b.airToday, heading: text('day-count'), note: text('air-note'),
      pressed: pressed() };

    // Seven mornings under the default deal.
    const week = [];
    for (let n = 1; n <= 7; n += 1) {
      week.push({ regime: b.airToday, dry: stripPill(), noLine: noDryLine(),
        // "per cent of that speed" is a comparison, and a comparison needs the dry hour the
        // first branch defines. On an afternoon with no dry hour the sentence must not lean on it.
        refersToSpeed: gloss().includes('per cent of that speed') });
      b.nextDay();
    }

    // The invariant: a choice about tomorrow must not touch the day already running. Read the
    // wind the fire is being driven with, choose, read it again, then cross the morning.
    b.chooseAir('mixed');
    b.nextDay();
    const beforePick = { regime: b.airToday, wind: b.day.weather.speed, dry: stripPill() };
    document.getElementById('air-inversion').click();
    const afterPick = { regime: b.airToday, wind: b.day.weather.speed, dry: stripPill(),
      kind: b.seasonKind, pressed: pressed() };
    b.nextDay();
    const nextMorning = { regime: b.airToday };

    return { opening, week, beforePick, afterPick, nextMorning };
  });

  check('the day panel says which air today is made of',
    air.opening.regime === 'blue' && air.opening.heading.includes('a blue day'),
    air.opening.heading);
  check('and the note says what it is and what the choice does, in one sentence',
    air.opening.note.includes('today is a blue day') && air.opening.note.includes('tomorrow morning'),
    air.opening.note.slice(0, 58) + '...');
  check('the deal is on the button, and it is on it by default',
    air.opening.pressed.length === 1 && air.opening.pressed[0] === 'air-mixed',
    air.opening.pressed.join(', ') || 'nothing pressed');

  const dealt = air.week.map((d) => d.regime);
  check('day 1 is the shipped day whatever the season would otherwise deal',
    dealt[0] === 'blue', `day 1 gets ${dealt[0]}`);
  check('and the week then alternates slow after hard, with no two hard days together',
    dealt.slice(1).every((r, i) => r === (i % 2 === 0 ? 'inversion' : 'norsequaller'))
    && dealt.every((r) => r !== undefined),
    dealt.join(' '));

  check('the strip follows the air: an afternoon that never dries has no dashed hour',
    air.week.some((d) => d.regime === 'inversion' && d.dry === 'never')
    && air.week.some((d) => d.regime === 'norsequaller' && d.dry === '12:00')
    && air.week.some((d) => d.regime === 'blue' && d.dry === '14:00'),
    `inversion ${air.week.find((d) => d.regime === 'inversion')?.dry}, `
    + `norsequaller ${air.week.find((d) => d.regime === 'norsequaller')?.dry}, `
    + `blue ${air.week.find((d) => d.regime === 'blue')?.dry}`);

  check('choosing tomorrow\u2019s air cannot reach into the afternoon already running',
    air.afterPick.regime === air.beforePick.regime
    && air.afterPick.wind === air.beforePick.wind && air.afterPick.dry === air.beforePick.dry
    && air.afterPick.kind === 'inversion' && air.afterPick.pressed.includes('air-inversion')
    && air.nextMorning.regime === 'inversion',
    `today stayed ${air.afterPick.regime} at ${(air.afterPick.wind * 3.6).toFixed(1)} km/h and `
    + `tomorrow came up ${air.nextMorning.regime}`);

  // The third afternoon has no dry hour, and the sentence under the strip used to print the
  // word "never" into a clause that goes on to say "that speed" -- a referent that stopped
  // existing. The page now swaps the sentence instead, so both halves are asserted here.
  check('an afternoon with no dry hour gets a sentence that does not lean on one',
    air.week.every((d) => (d.regime === 'inversion') === d.noLine)
      && air.week.every((d) => d.refersToSpeed !== (d.regime === 'inversion')),
    air.week.map((d) => `${d.regime} ${d.noLine ? 'no line' : d.dry}`).join(', '));
  // Two paths the note fell into, both of which looked like a wording problem from outside the
  // page: `.toolhelp` is rotated against the tool the player has chosen, and the phone peek
  // switches `.toolhelp` off altogether. The note borrows neither class now, and these fail if it
  // ever does again.
  const survived = await airPage.evaluate(() => {
    const note = document.getElementById('air-note');
    const seen = [];
    for (const id of ['tool-light', 'tool-mop', 'tool-cut']) {
      document.getElementById(id).click();
      seen.push(note.hidden === false && note.innerText.trim().length > 0);
    }
    const box = document.getElementById('air-row').getBoundingClientRect();
    const strip = document.getElementById('strip').getBoundingClientRect();
    return { seen, chips: Math.round(box.bottom), strip: Math.round(strip.bottom),
      inner: window.innerHeight };
  });
  check('the air note survives pressing every tool', survived.seen.every(Boolean),
    survived.seen.join('/'));
  // The fold is a real budget at 1280x800 and the card cannot pay for the row (96 px of two
  // wrapped lines), its note (54 px of three) and the strip: the control and the picture take it,
  // the prose goes below. Both numbers are asserted so a future re-order has to notice which.
  check('the chips are above the fold on a laptop window, where they used to sit at y=799 of 800',
    survived.chips <= survived.inner, `chips end ${survived.chips} px of ${survived.inner}`);
  check('and the forecast strip is still wholly above that fold',
    survived.strip <= survived.inner, `strip ends ${survived.strip} px of ${survived.inner}`);

  // The phone peek is where the note went to die once: the media query that hides the per-tool
  // sentence hid it too, because it shared the class.
  {
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2.75, hasTouch: true, isMobile: true });
    const phone = await phoneCtx.newPage();
    await phone.goto(pageUrl);
    await phone.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
    const peek = await phone.evaluate(() => {
      const note = document.getElementById('air-note');
      const chips = document.getElementById('air-row');
      return { notePainted: getComputedStyle(note).display !== 'none' && note.innerText.includes('today is'),
        chipCount: chips.querySelectorAll('button').length,
        tapable: [...chips.querySelectorAll('button')].every((b) => {
          const r = b.getBoundingClientRect();
          return r.width >= 44 && r.height >= 40;
        }) };
    });
    check('the phone peek keeps the note painted and every chip tapable',
      peek.notePainted && peek.chipCount === 4 && peek.tapable,
      `note ${peek.notePainted}, ${peek.chipCount} chips, all at least 44x40 ${peek.tapable}`);
    await phoneCtx.close();
  }

  check('no console errors from the season\u2019s air', airErrors.length === 0,
    airErrors.slice(0, 3).join(' | '));
  await airCtx.close();
}

// The wind read off the ground, driven the way a thumb drives it. The model suite holds the
// number to the front it describes, and holds the shipped valley's two sides and the trade behind
// the change; this proves the *layer* -- that it is off until asked, that asking changes the
// ground and un-asking gives back the identical frame, that it draws both of its halves rather
// than one, that the halves trade places behind the change, and that a read-back shows the hour it
// is stopped at rather than the hour the day reached.
{
  const windCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const windPage = await windCtx.newPage();
  const windErrors = [];
  windPage.on('pageerror', (e) => windErrors.push(String(e)));
  await windPage.goto(pageUrl);
  await windPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });

  const layer = await windPage.evaluate(() => {
    const b = window.breakline;
    const p = b.painter;
    const luma = (d, o) => 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
    // The valley's own rectangle, because the layer is drawn inside the frame and nothing
    // outside it is meant to move.
    const rect = () => [Math.round(p.ox * p.dpr), Math.round(p.oy * p.dpr),
      Math.round(b.world.cols * p.cellPx * p.dpr), Math.round(b.world.rows * p.cellPx * p.dpr)];
    const grab = () => {
      const [x, y, w, h] = rect();
      return p.ctx.getImageData(x, y, w, h).data;
    };
    const at = (minutes) => {
      b.reset();
      b.speed(0);
      b.step(minutes * 60);
    };

    const bootOff = p.assist === null;
    at(210);
    const off = grab();
    const shown = b.groundWind(true);
    const on = grab();
    b.groundWind(false);
    const restored = grab();
    let moved = 0;
    let bright = 0;
    let dark = 0;
    let untouched = 0;
    // The sign of the change, hour against hour: the fire is in both frames of a pair, so the
    // difference between them is the layer and nothing else.
    const signAt = (minutes) => {
      at(minutes);
      const before = grab();
      b.groundWind(true);
      const after = grab();
      const signs = new Int8Array(before.length / 4);
      for (let i = 0, j = 0; i < before.length; i += 4, j += 1) {
        const d = luma(after, i) - luma(before, i);
        signs[j] = d > 2 ? 1 : d < -2 ? -1 : 0;
      }
      b.groundWind(false);
      return signs;
    };
    for (let i = 0, j = 0; i < on.length; i += 4, j += 1) {
      if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 4) {
        moved += 1;
      }
      const d = luma(on, i) - luma(off, i);
      if (d > 2) bright += 1;
      else if (d < -2) dark += 1;
      if (restored[i] !== off[i]) untouched += 1;
    }
    const morning = signAt(210);
    const afternoon = signAt(330);
    let litThen = 0;
    let traded = 0;
    for (let j = 0; j < morning.length; j += 1) {
      if (morning[j] === 0) continue;
      litThen += 1;
      if (afternoon[j] === -morning[j]) traded += 1;
    }
    // The read-back has to show the hour it is stopped at. The day is run out to its ending
    // first, so the only way to be at half past twelve again is the slider.
    at(600);
    while (b.day.outcome === null) b.step(60);
    b.groundWind(true);
    const hash = () => {
      p.render(b.fire, b.day);
      let h = 2166136261;
      const field = p.assist;
      for (let i = 0; i < field.length; i += 1) {
        h = Math.imul(h ^ (Math.round(field[i] * 1e4) & 255), 16777619) >>> 0;
        h = Math.imul(h ^ (Math.round(field[i] * 1e4) % 256), 16777619) >>> 0;
      }
      return h >>> 0;
    };
    at(210);
    const live1230 = hash();
    at(600);
    while (b.day.outcome === null) b.step(60);
    b.review(3.5 * 3600);
    const back1230 = hash();
    b.review(5.5 * 3600);
    const back1430 = hash();
    b.review();

    const frames = (times) => {
      const t0 = performance.now();
      for (let n = 0; n < times; n += 1) p.render(b.fire, b.day);
      return (performance.now() - t0) / times;
    };
    b.groundWind(false);
    const bare = frames(20);
    b.groundWind(true);
    const withLayer = frames(20);

    return { bootOff, shown, pixels: on.length / 4, moved, bright, dark,
      restoredIdentical: untouched === 0,
      litThen, traded, live1230, back1230, back1430, bare, withLayer,
      pressed: document.getElementById('wind-ground').getAttribute('aria-pressed'),
      keyWhenOn: document.getElementById('key').textContent };
  });

  check('the wind layer is off until it is asked for, and the button says when it is not',
    layer.bootOff && layer.shown && layer.pressed === 'true',
    `null on boot: ${layer.bootOff}; ${layer.moved > 0 ? (layer.moved / layer.pixels * 100).toFixed(1)
      : '0'} per cent of the valley repainted on the first press`);
  check('turning the wind layer off gives back the identical frame', layer.restoredIdentical,
    layer.restoredIdentical ? '' : 'the map did not come back pixel for pixel');
  check('the layer draws both of its halves: ground helped and ground hindered',
    layer.bright / layer.pixels > 0.03 && layer.dark / layer.pixels > 0.03,
    `${(layer.bright / layer.pixels * 100).toFixed(1)} per cent lit and `
      + `${(layer.dark / layer.pixels * 100).toFixed(1)} per cent shaded at 12:30`);
  check('behind the change the picture trades sides', layer.traded / Math.max(1, layer.litThen) > 0.5,
    `${(layer.traded / Math.max(1, layer.litThen) * 100).toFixed(0)} per cent of the ground the layer `
      + `painted at 12:30 is painted the other way at 14:30`);
  check('a read-back shows the hour it is stopped at, not the hour the day reached',
    layer.back1230 === layer.live1230 && layer.back1430 !== layer.back1230,
    `12:30 read back ${layer.back1230 === layer.live1230 ? 'matches' : 'DIFFERS from'} the live 12:30, `
      + `14:30 reads ${layer.back1430 === layer.back1230 ? 'the same, which is wrong' : 'differently'}`);
  check('the key says what the two tones are while they are on the map',
    layer.keyWhenOn.includes('wind helps') && layer.keyWhenOn.includes('wind hinders'),
    layer.keyWhenOn.slice(0, 40));
  check('the layer costs less than a tenth of a frame at 1280x800', layer.withLayer - layer.bare < 4,
    `${layer.bare.toFixed(2)} ms without it, ${layer.withLayer.toFixed(2)} ms with it`);

  // The key, on the same door as the button -- the pairing is the explanation, and a reading of
  // the map a keyboard player has to hunt for is a reading they will not use.
  await windPage.keyboard.press('w');
  const afterW = await windPage.evaluate(() => ({
    on: window.breakline.groundWindOn,
    pressed: document.getElementById('wind-ground').getAttribute('aria-pressed'),
  }));
  check('w puts the wind on the ground and takes it off again', afterW.on === false && afterW.pressed === 'false',
    `after w: on=${afterW.on} aria-pressed=${afterW.pressed}`);

  check('no console errors on the wind layer', windErrors.length === 0, windErrors.slice(0, 3).join(' | '));
  await windCtx.close();
}

// The pencil, driven the way a thumb drives it. The model suite proves the copy takes a
// proposal and that the valley it was drawn over pays nothing; this proves the *controls* are the
// door to it -- that chalk appears where the drag went, that the three verbs go inert while
// somebody is planning so a drag cannot mean two things, that the answer is the comparison rather
// than the plain forecast, and that `Cut it` spends exactly the metres the chalk offered. That
// last pair is the feature: a price quoted and the same price charged, with the model's own
// verdict on the line in between.
{
  const tryCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tryPage = await tryCtx.newPage();
  const tryErrors = [];
  tryPage.on('pageerror', (e) => tryErrors.push(String(e)));
  await tryPage.goto(pageUrl);
  await tryPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  await tryPage.evaluate(() => {
    const b = window.breakline;
    b.reset(); // the pinned zero, for the reason given above the look block
    b.speed(0);
    b.step(4.5 * 3600);
  });
  // Standing ground with no fire on it, in one column and of one fuel: the pencil's own
  // subject, chosen off the map rather than hard-coded, so a different valley cannot quietly
  // turn this into a test of refusals. One fuel keeps the price a single number, which is what
  // makes "quoted and charged" checkable below.
  const run = await tryPage.evaluate(() => {
    const b = window.breakline;
    const w = b.world;
    const x = Math.round(w.cols * 0.5);
    const cells = [];
    let fuel = null;
    for (let y = Math.round(w.rows * 0.16); cells.length < 30 && y < w.rows * 0.6; y += 1) {
      const i = y * w.cols + x;
      if (w.cut[i] !== 0 || w.load[i] <= 0 || b.fire.state[i] !== 0) continue;
      if (fuel === null) fuel = w.fuel[i];
      if (w.fuel[i] !== fuel) continue;
      cells.push({ x, y });
    }
    return cells;
  });
  const heldBefore = await tryPage.evaluate(() => {
    const canvas = document.getElementById('map');
    window.__plain = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return document.querySelectorAll('.toolhelp:not([hidden])').length;
  });
  const inert = await tryPage.evaluate(() => {
    window.breakline.tryLine();
    return {
      pressed: document.getElementById('try-line').getAttribute('aria-pressed') === 'true',
      verbsDisabled: ['tool-cut', 'tool-light', 'tool-mop']
        .every((id) => document.getElementById(id).disabled),
      helper: document.querySelector('.toolhelp[data-tool="try"]:not([hidden])') !== null,
      // What the button means, said on screen rather than in a `title`: with nothing chalked
      // yet, this is the only place the pencil explains itself to a thumb.
      gloss: !document.getElementById('try-gloss').hidden,
    };
  });
  // One cell first, to read the price off the page rather than from a copy of the price list,
  // then as many more as the shift could actually afford.
  const chalked = await tryPage.evaluate((cells) => {
    const b = window.breakline;
    b.chalk(cells[0].x, cells[0].y);
    const price = b.chalked.metres;
    const room = Math.max(1, Math.min(cells.length, Math.floor(b.day.labour / price)));
    for (let k = 1; k < room; k += 1) b.chalk(cells[k].x, cells[k].y);
    return {
      ...b.chalked,
      room,
      ask: document.getElementById('try-ask').textContent,
      glossGone: document.getElementById('try-gloss').hidden,
    };
  }, run);
  const painted = await tryPage.evaluate(() => {
    const canvas = document.getElementById('map');
    const now = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const was = window.__plain.data;
    let n = 0;
    for (let i = 0; i < now.length; i += 4) {
      if (Math.abs(now[i] - was[i]) + Math.abs(now[i + 1] - was[i + 1])
          + Math.abs(now[i + 2] - was[i + 2]) > 30) n += 1;
    }
    return n;
  });
  check('the pencil says what it is, marks the cells it was dragged over, offers a price, '
    + 'and takes the verbs away',
    inert.pressed && inert.verbsDisabled && inert.helper && inert.gloss
      && chalked.cells === chalked.room && chalked.metres > 0
      && painted > 200 && heldBefore === 1 && chalked.glossGone,
    `${chalked.cells} cells chalked for "${chalked.ask}", ${painted.toLocaleString()} canvas pixels `
      + `drawn against the same paused minute; verbs inert ${inert.verbsDisabled}, helper `
      + `swapped ${inert.helper}, gloss handed the row to the price ${chalked.glossGone}`);

  // The refusal has to be visible too: a pencil that marked a burning cell would be promising a
  // cell the crew would decline to fell into.
  const refused = await tryPage.evaluate(() => {
    const b = window.breakline;
    const alight = b.fire.burningCells[0];
    const before = b.chalked.cells;
    b.chalk(alight % b.world.cols, Math.floor(alight / b.world.cols));
    return {
      added: b.chalked.cells - before,
      said: document.getElementById('notes').textContent.includes('trying'),
    };
  });
  check('and it will not mark ground a crew would not fell into, and says why',
    refused.added === 0 && refused.said,
    `${refused.added} cells added by chalking a burning one, refusal said ${refused.said}`);

  const look = await tryPage.evaluate(() => {
    const r = window.breakline.lookAhead();
    return {
      tried: r?.tried ?? null,
      crossed: r?.crossed ?? null,
      // The card over the map, not the hour's verdict: the look answers a question, and the
      // answer is said where every other tool answer is said.
      sentence: document.getElementById('note-card').textContent.replace(/\s+/g, ' '),
      keySaysChalk: [...document.querySelectorAll('#key span')]
        .some((s) => s.textContent.includes('tried, not cut')),
    };
  });
  // The comparison has two honest forms, and which one a given minute gets is a fact about the
  // map, not a choice the page gets to make: a line the fire never reaches changes nothing in
  // the half hour and must be said as "either way" rather than with a difference invented for
  // it. This fixture chalks a forest column a kilometre from where the afternoon is actually
  // going, so the form it must produce is the flat one -- and the flatness is the answer the
  // player needed, which is the point of the button.
  check('looked ahead over chalk, the answer is a comparison, and an honest one about this line',
    look.tried === chalked.room && look.crossed === 0 && look.sentence.includes('tried')
      && /instead of|either way/.test(look.sentence) && look.keySaysChalk,
    `${look.tried} cells tried, front crossing ${look.crossed}: ${look.sentence.slice(0, 140)}`);

  // The price offered and the price charged, read off the page's own two numbers.
  //
  // First the reading budget: this is the longest sentence the page says, so the card has to
  // stay up for a real share of it, and then give the map back with the plan still drawn on it.
  const windowMs = await tryPage.evaluate(() => window.breakline.noteOnScreenMs);
  await tryPage.waitForTimeout(windowMs + 400);
  const afterReading = await tryPage.evaluate(() => ({
    hidden: document.getElementById('note-card').hidden,
    chalked: window.breakline.chalked.cells,
    stillDrawn: window.breakline.painter.tried !== null,
  }));
  check('the longest answer stays up long enough to read, then gives the map back with the chalk on it',
    windowMs > 5000 && windowMs <= 14500 && afterReading.hidden
      && afterReading.chalked === chalked.cells && afterReading.stillDrawn,
    `${(windowMs / 1000).toFixed(1)} s for the comparison against 5 s for a refusal; card gone `
      + `${afterReading.hidden}, ${afterReading.chalked} chalked cells still marked `
      + `${afterReading.stillDrawn}`);

  const spent = await tryPage.evaluate(() => {
    const b = window.breakline;
    const asked = b.chalked.metres;
    const marked = b.chalked.cells;
    const labour = b.day.labour;
    const opened = b.cutChalk();
    return {
      asked, marked, opened, spent: labour - b.day.labour,
      chalked: b.chalked.cells,
      off: document.getElementById('try-line').getAttribute('aria-pressed') === 'false',
      live: ['tool-cut', 'tool-light', 'tool-mop'].every((id) => !document.getElementById(id).disabled),
      glossBack: !document.getElementById('try-gloss').hidden,
    };
  });
  check('Cut it spends exactly what the chalk offered, and gives the valley and the verbs back',
    spent.spent === spent.asked && spent.opened === spent.marked && spent.chalked === 0
      && spent.off && spent.live && spent.glossBack,
    `${spent.asked} m offered, ${spent.spent} m spent, ${spent.opened} cells opened for real; `
      + `chalk gone ${spent.chalked === 0}, pencil off ${spent.off}, verbs back ${spent.live}`);
  check('no console errors from the pencil', tryErrors.length === 0, tryErrors.join(' | '));
  // The key, pressed rather than called: the pairing with `L` is most of the pencil's
  // explanation on a keyboard, and a handler nobody wired to a keypress would otherwise ship
  // claiming one.
  await tryPage.keyboard.press('t');
  const keyed = await tryPage.evaluate(() => ({
    on: document.getElementById('try-line').getAttribute('aria-pressed') === 'true',
    inert: document.getElementById('tool-cut').disabled,
  }));
  await tryPage.keyboard.press('t');
  const keyedOff = await tryPage.evaluate(() =>
    document.getElementById('try-line').getAttribute('aria-pressed') === 'false');
  check('T is the pencil\'s key, and it toggles both ways',
    keyed.on && keyed.inert && keyedOff,
    `t pressed the pencil ${keyed.on} and took the saw's click ${keyed.inert}; a second press `
      + `let it go ${keyedOff}`);
  await tryCtx.close();
}

// Four claims about the words painted on the map. Every one of them is a claim about the picture,
// and each was wrong in a way no screenshot of a desktop frame could show -- the desktop map is
// 499 px tall and there is room for everything, while a phone lying on its side gives the valley
// 221 px for three places, a fire and a sentence at once.
//
//  - A place's box covers the roof and both lines painted under it. It used to be a guess from
//    the cell, with its height in device pixels while its x, y and width were CSS pixels, so on a
//    phone at 2.75 it stood 28 px under the name it claimed to describe.
//  - Words under something opaque stop being painted. The panel is not transparent, so the words
//    were unreadable anyway -- what they did instead was half-read: measured at 10:20 on a phone
//    on its side the note card cut `the mill` away from `7 to clear -- 200 m`, and at 13:30 on one
//    held upright it took the name and left the price stranded below it with nothing over it.
//  - Nothing is hidden for no reason: a label is off the picture only when a box really is on it.
//  - The map's names do not print on top of each other. `the fire -- small enough to put out`
//    was measured straight through the ridge hut and its price on both phone shapes. The boxes
//    carry the roof and 6 px of halo, so a few pixels of shared padding is not two words over
//    each other; the ceiling below is twice the worst seen after the fix (88 px squared, on a
//    phone on its side, where the fire's label ends a hand's width from the hut's price) and the
//    frames were looked at.
{
  for (const vp of VIEWPORTS) {
    const boxCtx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr,
      hasTouch: vp.touch, isMobile: vp.touch,
    });
    const boxPage = await boxCtx.newPage();
    await boxPage.goto(pageUrl);
    await boxPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
    const marks = await boxPage.evaluate(async () => {
      const b = window.breakline;
      b.reset();
      b.speed(0);
      b.step(4800);
      // The card is placed after the frame that asks for it and coverage is read from the live
      // panel, so a read taken too early is a picture of the panel in motion.
      const card = document.getElementById('note-card');
      let last = '';
      for (let i = 0; i < 90; i += 1) {
        await new Promise((r) => requestAnimationFrame(r));
        const r = card.getBoundingClientRect();
        const key = [r.left, r.top, r.width, r.height].map((v) => Math.round(v)).join(',');
        if (key === last && i > 6) break;
        last = key;
      }
      for (let i = 0; i < 4; i += 1) await new Promise((r) => requestAnimationFrame(r));
      const overlap = (p, q) => Math.max(0, Math.min(p.x + p.width, q.x + q.width)
        - Math.max(p.x, q.x))
        * Math.max(0, Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y));
      const glass = b.painter.overlay ?? [];
      // The boxes and the panels are both in the map's own CSS pixels, so this needs no DOM math
      // at all -- which is the point of asking the painter rather than the page.
      const boxes = [...(b.painter.placeBoxes ?? [])];
      if (b.painter.fireBox !== null && b.painter.fireBox !== undefined) boxes.push(b.painter.fireBox);
      const shown = boxes.filter((p) => p.shown !== false);
      const hidden = boxes.filter((p) => p.shown === false);
      const onGlass = (p) => glass.reduce((sum, r) => Math.max(sum, overlap(p, r)), 0);
      const cellCentre = (i) => ({ x: b.painter.ox + ((i % b.world.cols) + 0.5) * b.painter.cellPx,
        y: b.painter.oy + (Math.floor(i / b.world.cols) + 0.5) * b.painter.cellPx });
      const places = (b.painter.placeBoxes ?? []).map((p) => {
        const at = cellCentre(p.i);
        return { xOff: Math.abs(at.x - (p.x + p.width / 2)),
          roof: at.y >= p.y && at.y <= p.y + p.height };
      });
      let worstPair = 0;
      for (let i = 0; i < shown.length; i += 1) {
        for (let j = i + 1; j < shown.length; j += 1) {
          worstPair = Math.max(worstPair, overlap(shown[i], shown[j]));
        }
      }
      return {
        places: places.length,
        worstXOff: places.length === 0 ? 1e3 : Math.max(...places.map((p) => p.xOff)),
        roofs: places.filter((p) => p.roof).length,
        painted: shown.length,
        hidden: hidden.length,
        worstPaintedOnGlass: Math.max(0, ...shown.map(onGlass)),
        worstHiddenClear: Math.max(0, ...hidden.map((p) => -onGlass(p))),
        worstPair,
        glass: glass.length,
      };
    });
    check(`${vp.name}: a place's box holds the roof and the words painted under it`,
      marks.worstXOff < 2 && marks.roofs === marks.places && marks.places === 3,
      `the furthest box centre sits ${marks.worstXOff.toFixed(1)} px off its place sideways and `
        + `${marks.roofs} of ${marks.places} boxes hold the roof they name`);
    check(`${vp.name}: nothing the map paints stands under a panel`,
      marks.worstPaintedOnGlass === 0,
      `${marks.painted} label(s) painted with ${marks.glass} panel(s) over the map, the worst `
        + `standing ${marks.worstPaintedOnGlass.toFixed(0)} px squared under one`);
    check(`${vp.name}: a label is hidden only when something is standing on it`,
      marks.worstHiddenClear === 0,
      `${marks.hidden} label(s) off the picture; the clearest of them is `
        + `${(-marks.worstHiddenClear).toFixed(0)} px squared away from any panel`);
    check(`${vp.name}: no two things the map names are printed over each other`,
      marks.worstPair < 140,
      `the worst pair of painted labels share ${marks.worstPair.toFixed(0)} px squared, counted `
        + `including the roof and the 6 px of halo each box carries`);
    await boxCtx.close();
  }
}

// The first sentence the day says, on the screen. The model suite pins the words and recomputes
// their bearing from the cell geometry; that only proves a function agrees with itself about a
// sentence the page might never draw, so this drives the clock over the strike hour and asks the
// log. The claim a player can check with their eyes: the line that opens the day names one of the
// three places drawn on the map, and does not locate the fire by the corner of the map, which is
// where it used to say "1545 m east and 2175 m south" of -- numbers nobody can read off a picture.
for (const vp of VIEWPORTS) {
  const strikeCtx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr,
    hasTouch: vp.touch, isMobile: vp.touch,
  });
  const strikePage = await strikeCtx.newPage();
  await strikePage.goto(pageUrl);
  await strikePage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  // One evaluate, and no wait: measured 2026-12-09, a page stepped 4800 s shows the line without
  // needing another painted frame. The hour and the note count come back with it so that a failure
  // says where the day got to rather than only that the page was quiet. The line begins with the
  // hour it was said at -- `textContent` runs the <time> and the sentence together, which is why
  // this asks for the word rather than matching it at a word boundary.
  const said = await strikePage.evaluate(() => {
    const b = window.breakline;
    b.reset();
    b.speed(0);
    b.step(4800);
    return {
      strike: [...document.querySelectorAll('#notes li')]
        .map((li) => li.textContent).find((t) => t.includes('lightning')) ?? null,
      hour: b.day.hour,
      notes: b.day.notes.length,
      names: b.world.homesteads.map((h) => h.name),
    };
  });
  check(`${vp.name}: the strike line on the screen puts the fire by a place that is drawn there`,
    said.strike !== null && !/corner of the map/.test(said.strike)
      && said.names.some((name) => said.strike.includes(name)),
    said.strike ?? `hour ${said.hour.toFixed(2)} with ${said.notes} notes, none of them the lightning`);
  await strikeCtx.close();
}

// Where the answer sits. The pencil's comparison is the longest thing the page says and it is
// about chalk on the map, so a card pinned to the bottom of the picture spent fourteen seconds
// on a phone covering the very line it was describing -- the answer hid its own subject. The
// rule is that the card takes the edge that hides fewer chalked cells, and these three screens
// are the three ways that can go wrong: upright, where the card is half the valley; sideways;
// and wide, where the hour bar floats over the top edge the card would move to.
{
  for (const vp of VIEWPORTS) {
    const placeCtx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr,
      hasTouch: vp.touch, isMobile: vp.touch,
    });
    const placePage = await placeCtx.newPage();
    await placePage.goto(pageUrl);
    await placePage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
    const place = await placePage.evaluate(() => {
      const b = window.breakline;
      const w = b.world;
      b.reset();
      b.speed(0);
      b.step(4.5 * 3600);
      b.tryLine();
      // A level line low on the map: the shape a player chalks along a front. The lowest row
      // in the bottom half that will hold fourteen cells, so this is the placement's hardest
      // case on whatever valley the seeds made, not a row chosen by eye.
      let best = [];
      for (let y = Math.round(w.rows * 0.9); y >= Math.round(w.rows * 0.5) && best.length < 14; y -= 1) {
        const row = [];
        for (let x = Math.round(w.cols * 0.05); row.length < 16 && x < w.cols * 0.45; x += 1) {
          const i = y * w.cols + x;
          if (w.cut[i] !== 0 || w.load[i] <= 0 || b.fire.state[i] !== 0) continue;
          row.push([x, y]);
        }
        if (row.length > best.length) best = row;
      }
      for (const [x, y] of best) b.chalk(x, y);
      b.lookAhead();
      const card = document.getElementById('note-card');
      const scene = card.parentElement.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const bar = document.querySelector('.clockbar').getBoundingClientRect();
      const cv = document.getElementById('map').getBoundingClientRect();
      const kx = cv.width / w.cols;
      const ky = cv.height / w.rows;
      const inX = best.filter(([x]) => cv.left + (x + 1) * kx > box.left
        && cv.left + x * kx < box.right).length;
      const under = best.filter(([x, y]) => cv.left + (x + 1) * kx > box.left
        && cv.left + x * kx < box.right && cv.top + (y + 1) * ky > box.top
        && cv.top + y * ky < box.bottom).length;
      return {
        cells: best.length, row: best.length > 0 ? best[0][1] : -1,
        visible: !card.hidden,
        text: card.textContent.replace(/\s+/g, ' ').slice(0, 60),
        inX, under,
        edge: box.top - scene.top < scene.bottom - box.bottom ? 'high' : 'low',
        barOverlap: Math.round(Math.max(0, Math.min(box.bottom, bar.bottom) - Math.max(box.top, bar.top))
          * Math.max(0, Math.min(box.right, bar.right) - Math.max(box.left, bar.left))),
        inside: box.left >= scene.left - 1 && box.right <= scene.right + 1
          && box.top >= scene.top - 1 && box.bottom <= scene.bottom + 1,
      };
    });
    check(`the answer leaves the chalk it is talking about in sight (${vp.name})`,
      place.cells >= 14 && place.visible && place.inX === place.cells && place.under === 0
        && place.edge === 'high' && place.barOverlap === 0 && place.inside
        && /tried/.test(place.text),
      `${place.cells} cells along row ${place.row}, all ${place.inX} of them in the card's own `
        + `column: card ${place.edge}, ${place.under} of them under it, hour bar overlap `
        + `${place.barOverlap} px squared, inside the picture ${place.inside}, "${place.text}"`);
    await placeCtx.close();
  }
}

// The fire's own light on the ground. The painter used to draw the flames and nothing else:
// the grass one cell from a 16 m crown run was exactly as dark as the grass on the far side of
// the valley. The claim being pinned here is not "there is a glow" -- it is that the glow is
// the flame the model computed, in three parts: a big flame lifts the ground beside it, a small
// one does not, and the lift has a reach, so it stops rather than washing the map. All three
// are measured by putting the light out and taking the same minute again.
{
  const lightCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const lightPage = await lightCtx.newPage();
  const lightErrors = [];
  lightPage.on('pageerror', (e) => lightErrors.push(String(e)));
  await lightPage.goto(pageUrl);
  await lightPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  const light = await lightPage.evaluate(() => {
    const b = window.breakline; const w = b.world; const f = b.fire; const pt = b.painter;
    b.reset();
    b.speed(0);
    b.step(5 * 3600); // 14:00: 4,041 cells alight, mean flame 15.1 m, the crown head running
    const cv = document.getElementById('map');
    const grab = () => cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const luma = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const lit = grab();
    const gain = pt.firelight.gain;
    pt.firelight.gain = 0;
    pt.render(f, b.day);
    const dark = grab();
    pt.firelight.gain = gain;
    pt.render(f, b.day);
    const { cols, rows } = w;
    const liftAt = (x, y) => {
      const py = Math.min(cv.height - 1, Math.round((y + 0.5) * (cv.height / rows)));
      const px = Math.min(cv.width - 1, Math.round((x + 0.5) * (cv.width / cols)));
      const i = (py * cv.width + px) * 4;
      return luma(lit, i) - luma(dark, i);
    };
    // Every unburnt cell within 45 m of a flame, sorted by the biggest flame in reach and by
    // its distance, plus a control population that no flame reaches at all.
    const group = {};
    const push = (k, v) => { (group[k] ??= []).push(v); };
    for (let y = 4; y < rows - 4; y += 1) {
      for (let x = 4; x < cols - 4; x += 1) {
        if (f.state[y * cols + x] !== 0) continue;
        let near = 4;
        let hi = -1;
        for (let dy = -3; dy <= 3; dy += 1) {
          for (let dx = -3; dx <= 3; dx += 1) {
            if (f.state[(y + dy) * cols + (x + dx)] !== 1) continue;
            const d = Math.max(Math.abs(dx), Math.abs(dy));
            if (d < near) near = d;
            hi = Math.max(hi, f.flame[(y + dy) * cols + (x + dx)]);
          }
        }
        const lift = liftAt(x, y);
        if (near > 3) { push('none', lift); continue; }
        if (hi >= 13) push(`crown${near}`, lift);
        else if (hi <= 6) push(`grass${near}`, lift);
      }
    }
    const median = (k) => {
      const a = (group[k] ?? []).slice().sort((m, n) => m - n);
      return { n: a.length, v: a.length ? +a[Math.floor(a.length / 2)].toFixed(1) : null };
    };
    return {
      alight: f.burningCells.length, flame: +f.tally().flame.toFixed(1), gain,
      crown1: median('crown1'), crown2: median('crown2'), crown3: median('crown3'),
      grass1: median('grass1'), none: median('none'),
    };
  });
  check('the front lights the ground beside it, and only beside it',
    light.crown1.v >= 8 && light.crown2.v > 0 && light.crown2.v < light.crown1.v
      && light.crown3.v <= 2 && light.none.v !== null && Math.abs(light.none.v) <= 0.5,
    `a crown run lifts unburnt ground ${light.crown1.v} luma at 15 m (n=${light.crown1.n}), `
      + `${light.crown2.v} at 30 m and ${light.crown3.v} at 45 m, while the country no flame `
      + `reaches moves ${light.none.v} (n=${light.none.n}) -- the light has a reach and does `
      + `not wash the map`);
  check('the light is the flame the model computed, not a band painted on the front',
    light.grass1.v <= 4 && light.crown1.v >= 3 * Math.max(light.grass1.v, 0.3),
    `${light.alight} cells alight at a mean flame of ${light.flame} m: ground next to a flame `
      + `under 6 m moves ${light.grass1.v} luma (n=${light.grass1.n}) against `
      + `${light.crown1.v} next to one over 13 m, because the light is summed from `
      + `fire.flame and nothing else`);
  check('no console errors from the light', lightErrors.length === 0, lightErrors.join(' | '));
  await lightCtx.close();
}

// The narrowest phone the page promises to work on, measured for the one thing its layout
// trades away: room above the fold. Six buttons do not share 322 px at 13 px mono, so the
// pace row here is deliberately two lines -- 465-558, measured -- and what has to survive is
// the reachability of everything a thumb needs mid-afternoon: the three verbs, the look and
// `Next day`. Moving `Next day` out of the row to buy a line back was tried and put the day
// button below the fold, which is the worse trade. The tool card's width row has always hung
// a few pixels over 640, so the claim is about the controls, with one button height of slack
// on the last verb rather than about a pixel-perfect fold.
{
  const narrowCtx = await browser.newContext({
    viewport: { width: 360, height: 640 }, deviceScaleFactor: 2.75, hasTouch: true, isMobile: true,
  });
  const narrowPage = await narrowCtx.newPage();
  await narrowPage.goto(pageUrl);
  await narrowPage.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  const narrow = await narrowPage.evaluate(() => {
    const fold = window.innerHeight;
    const edge = (sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
    };
    return {
      fold,
      pace: edge('#pace-row'),
      cut: edge('#tool-cut'),
      look: edge('#look-ahead'),
      next: edge('#reset'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
        ? `${document.documentElement.scrollWidth} of ${document.documentElement.clientWidth}` : null,
    };
  });
  check('the narrowest phone keeps every verb, the look and the day button above the fold',
    narrow.pace.bottom - narrow.pace.top <= 100 && narrow.cut.top < narrow.fold
      && narrow.cut.bottom < narrow.fold + 44 && narrow.look.bottom < narrow.fold
      && narrow.next.bottom < narrow.fold && narrow.overflow === null,
    `pace row ${narrow.pace.top}-${narrow.pace.bottom} of ${narrow.fold} (two lines is 93), `
      + `cut button ${narrow.cut.top}-${narrow.cut.bottom}, look ahead ends ${narrow.look.bottom}, `
      + `next day ends ${narrow.next.bottom}, horizontal overflow ${narrow.overflow ?? 'none'}`);
  await narrowCtx.close();
}

await browser.close();

const committed = listGoldens(goldenDir(root));
if (!shouldUpdate() && committed.length < VIEWPORTS.length * FRAMES.length) {
  check('baselines are committed', false,
    `${committed.length} of ${VIEWPORTS.length * FRAMES.length} golden frames under ${goldenDir(root)}`);
}

if (failures.length > 0) {
  console.log(`\n${failures.length} browser check(s) FAILED`);
  process.exit(1);
}
console.log('\nbrowser checks passed');
