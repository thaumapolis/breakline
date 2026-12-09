/*
 * The figures the README publishes, painted from the page's own state seam.
 *
 *   node tools/capture-docs.mjs        # docs/page.jpg, shot-phone.jpg, shot-landscape.jpg,
                                      # docs/answer.jpg, docs/try.jpg, thumb.png
 *   CAPTURE_ONLY=landscape node tools/capture-docs.mjs   # one figure, so the other nine
                                      # keep the bytes they were committed with
 *
 * Two figures are the map alone, captured by asking for the canvas element rather than the
 * page, so they are the map and nothing else: `docs/thumb.png`, the picture this repository
 * nominates for the organisation's front page, and `docs/plume.jpg`, the README's figure for
 * the smoke. Both are painted at two device pixels apiece, because the card is cut to 1162 px
 * wide and a thumbnail that had to be upscaled is the blur a visitor notices first.
 *
 * Three framings of one minute -- a desktop, a phone held up, a phone held on its side, because
 * the sideways one is where a layout like this one fails quietly -- and the README's claim about
 * the three is that the desktop and the phone are showing one day, not two convenient ones. The
 * minute comes from `breakline.step`, the same door the golden frames use, so a figure is a fact
 * about the code rather than about when somebody pressed a button, and re-running this after a
 * change is what keeps the README from describing a page that no longer exists.
 *
 * Every figure prints the readout the page is showing at that moment, so a caption's numbers
 * are quoted from the run that painted the picture rather than remembered by whoever wrote the
 * prose.
 *
 * A figure's bytes follow its extension. JPEG at quality 80 for the `.jpg` figures, because
 * these are photographs of a map and not diagrams: the same frame as a PNG is four times the
 * bytes for nothing a reader would notice, and a README figure is fetched by everyone who
 * opens the repository. PNG for `docs/thumb.png`, because the wall re-encodes that one into
 * WebP and a lossy round trip before the second encoder costs about 5 KB of the budget.
 */
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pageUrl = pathToFileURL(path.resolve(root, process.env.HTML_OUT ?? 'index.html')).href;

const entry = process.env.PLAYWRIGHT_ENTRY;
const specifier = entry ? (entry.startsWith('/') ? pathToFileURL(entry).href : entry) : 'playwright';
const pkg = await import(specifier);
const engineName = process.env.BROWSER ?? 'chromium';
const engine = pkg[engineName] ?? pkg.default?.[engineName];
if (engine === undefined) throw new Error(`${specifier} exposes no ${engineName}`);

/** 13:30 on the shipped seeds: 14 ha burnt, a 16 m flame, and the lower farm ringed. */
const MINUTE = 4.5 * 3600;

/** A fire the player lit rather than the one the sky lit, and the hour it was lit at.
 *
 *  The founding fire reaches the west edge of the valley by noon, and from there the wind
 *  carries its column off the map, so no minute of the day the seeds make shows the smoke for
 *  what it is. A torch in the middle of the valley does -- which is exactly what a player does
 *  with the second tool, and the figure's caption says so. */
const LIT_AT = 2 * 3600;
const LIT_CELL = [150, 75];

/** The two figures of that fire, in seconds from 09:00.
 *
 *  `CARD_MINUTE` -- 12:30, 26 ha -- is the card, and it is not the most dramatic minute
 *  available. The front page embeds its cards and caps one at 56,000 B, a budget the wall's
 *  own cutter enforces on every build (this frame: 52,684 B at 1162x581 WebP, q80, method 6),
 *  so the minute here is not a budget lever. It was priced as one on 2026-12-06, when the
 *  whole day came out within about 1.7 KB of the shipped frame and the encoder turned out to
 *  charge for the ground rather than for the fire; the cap moved that day rather than the map
 *  getting worse, for the reasons recorded in the wall's `tools/make_thumbs.py`. 12:30 stays
 *  because it is the fullest picture: a burnt block, a crown fire running, its column lying
 *  down the valley, all three named places on the map.
 *
 *  A tighter card was priced on 2026-12-06, before the fuel-class edges and the ash were
 *  changed, and measured out: cropping the map to the wall's 2:1 panel -- full width, 73 per
 *  cent of the height, so the country is drawn 1.37x larger -- reads better at the 581 CSS px a
 *  reader gets, but it cost 49,238 B at 12:30 where the whole valley cost 42,838 B. The ground
 *  is what the encoder charges for, and it gets dearer the larger it is drawn; the whole valley
 *  and its letterbox stay.
 *
 *  `PLUME_MINUTE` -- 13:00, 63 ha -- is an hour later, because that is when the fire has a
 *  column worth a figure: it lies along the north flank of the burn, still inside the map, and
 *  it is over ground that has already burnt. Painted at the card's two device pixels because
 *  the README shows it close to that width, where 1.6 was a slight upscale. */
const CARD_MINUTE = 3.5 * 3600;
const PLUME_MINUTE = 4.0 * 3600;

/** The chalk figure's drag: 34 cells of grass along row 96, the run the pencil's own check
 *  measures. Hard numbers rather than a search, so the figure cannot quietly become a
 *  different experiment every time it is repainted. */
const CHALK_ROW = 96;
const CHALK_CELLS = 34;

// `note` is what each figure does with the answer line over the map.
//
// The documentary three and the thumbnail are `quiet`: that line is a timed answer to a
// gesture nobody made in a figure, so leaving it up would make the picture a fact about how
// long the run had taken since the day last spoke. `refusal` is the opposite -- the answer is
// the subject -- and it is the one gesture the page refuses in front of you, because the
// refusal is the sentence a newcomer most needs to see.
// `chalk` leaves the answer up too, for the same reason: the pencil is worth nothing without
// the sentence it earns, and the honest sentence here is the flat one.
const FIGURES = [
  { file: 'docs/page.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'quiet' },
  { file: 'docs/shot-phone.jpg', width: 390, height: 844, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/shot-landscape.jpg', width: 844, height: 390, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/thumb.png', width: 1520, height: 900, dpr: 2, touch: false, element: '#map',
    note: 'quiet', seconds: CARD_MINUTE, lit: true },
  { file: 'docs/answer.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'refusal' },
  // A chalk line across the grass belt -- 34 cells, 510 m of the 520 m shift -- and the look
  // run over it. The front never reaches the line, so the model says so and says the half hour
  // comes out the same either way. That is the pencil's best argument, not a flattering one:
  // it is the answer that would have cost a shift to learn the other way round.
  //
  // Two device pixels where the documentary three get one, because the subject here is a mark
  // 15 m across: at dpr 1 on this framing a chalked cell is three pixels and the line reads as
  // a smudge, which is the difference between a picture of the feature and a picture of a bug.
  { file: 'docs/try.jpg', width: 1600, height: 800, dpr: 2, touch: false, note: 'chalk' },
  // The ground one place is asking for, chalked and magnified, map alone. This is the figure the
  // feature needs rather than another paragraph: a two-cell clearance is 3.4 CSS px per cell on
  // a laptop and 1.6 on a phone, so every description of it in prose is a description of
  // something the reader cannot check. 09:00, nothing alight, nothing spent -- and two device
  // pixels for the same reason `try.jpg` takes them.
  { file: 'docs/plate.jpg', width: 1280, height: 800, dpr: 2, touch: false, element: '#map',
    note: 'quiet', mark: 'the mill', seconds: 0, lit: null },
  // The zoom and its units in one frame: the same country at three and a half times the fit,
  // where a 15 m cell is 22.6 device pixels, a contour is a hairline rather than a band, and the
  // bar in the corner says what the ground has become. Framed on the creek and the lower farm
  // rather than on open grass, because the staircase along a watercourse is the grid making a
  // claim about a real feature, while grass at that scale is only colour -- and a figure that is
  // only colour is the pixelation a reader would rightly hold against us. Shot as the canvas
  // element, which carries the chips and the bar drawn over it: a figure of a zoom that cannot
  // show its own scale is a figure of a texture pack. 09:00, nothing alight, nothing spent.
  { file: 'docs/zoom.jpg', width: 1280, height: 800, dpr: 2, touch: false, element: '#map',
    note: 'quiet', seconds: 0, lit: null, zoom: { at: 3.4, fx: 0.24, fy: 0.72 } },
  // The map alone, because what it shows is a column of smoke and the page around it would
  // only say "a browser window". Same fire as the card, an hour later, for the reason on
  // `PLUME_MINUTE`; the two of them are the only figures that are not 13:30.
  { file: 'docs/plume.jpg', width: 1280, height: 800, dpr: 2, touch: false, note: 'quiet',
    element: '#map', seconds: PLUME_MINUTE, lit: true },
  // The morning the season ends, with its third afternoon picked out. The wall and the figures
  // above both show a valley on fire, which is the game's loudest minute and not its arc: the
  // thing a player works a week towards is the close, and the close's own claim -- that the
  // afternoons are different grounds rather than one grey -- cannot be read off a frame that
  // shows them merged. So this is the page whole, at the fold a laptop gets, with the verdict on
  // the country and the button that says which one it is talking about.
  { file: 'docs/season.jpg', width: 1280, height: 800, dpr: 2, touch: false, note: 'quiet',
    season: 3 },
];

const browser = await engine.launch({
  args: engineName === 'chromium' ? ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] : [],
});
// `CAPTURE_ONLY` is a substring of one figure's path. Every figure costs a fresh page, a run
// of the afternoon and a re-encode, and a JPEG re-encode moves bytes even when the frame it
// paints is the frame already committed -- so refreshing one figure after one layout change
// should not put nine untouched pictures in the diff. The whole list stays the default.
const only = process.env.CAPTURE_ONLY ?? '';
const picked = only === '' ? FIGURES : FIGURES.filter((f) => f.file.includes(only));
if (picked.length === 0) throw new Error(`CAPTURE_ONLY="${only}" matches no figure`);
for (const figure of picked) {
  const context = await browser.newContext({
    viewport: { width: figure.width, height: figure.height },
    deviceScaleFactor: figure.dpr,
    hasTouch: figure.touch,
    isMobile: figure.touch,
  });
  const page = await context.newPage();
  await page.goto(pageUrl);
  await page.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  await page.evaluate(({ seconds, note, lit, chalk, mark, zoom, season }) => {
    const b = window.breakline;
    b.reset();
    if (season !== null) {
      // The season played out through the door a player uses -- the button under the map, which
      // is also the thing that renames itself when the week is over.
      const button = document.getElementById('reset');
      for (let n = 0; n < 12; n += 1) {
        b.step(24 * 3600);
        if (button.textContent.trim() === 'New season') break;
        button.click();
      }
      // ...and the afternoon asked for with the page's own control, so the label, the sentence it
      // says and the layer on the map are the ones a player meets rather than a re-implementation
      // of them. Failing loudly if it cannot be reached: a figure of the wrong afternoon is a
      // false caption, not a nearly-right picture.
      const want = `Morning ${season}`;
      for (let n = 0; n < 10; n += 1) {
        if (document.getElementById('mornings').textContent.trim() === want) return;
        document.getElementById('mornings').click();
      }
      throw new Error(`the close never offered ${want}`);
    }
    if (lit !== null) {
      b.step(lit.at);
      b.ignite(lit.cell[0], lit.cell[1]);
      b.step(seconds - lit.at);
    } else {
      b.step(seconds);
    }
    if (note === 'refusal') {
      // The middle of the front, one cell of saw: the rule in the act of refusing.
      const lit = b.fire.burningCells;
      const i = lit[Math.floor(lit.length / 2)];
      b.cut(i % b.world.cols, Math.floor(i / b.world.cols));
    }
    if (note === 'chalk') {
      // The pencil across the belt, then the look over it: the mark, the price, the answer.
      const w = b.world;
      b.tryLine(true);
      let marked = 0;
      for (let x = Math.round(w.cols * 0.18); x < w.cols * 0.85 && marked < chalk.cells; x += 1) {
        const i = chalk.row * w.cols + x;
        if (w.cut[i] !== 0 || w.load[i] <= 0 || b.fire.state[i] !== 0) continue;
        b.chalk(x, chalk.row);
        marked += 1;
      }
      b.lookAhead();
    }
    // The row's own verb, on the place the figure is about. It makes the page speak, which is
    // why this runs before the `quiet` line below takes the sentence away again: a plate whose
    // figure also carries a transient answer is a picture of when the run happened.
    if (mark !== null) b.markPlace(mark);
    if (note === 'quiet') document.getElementById('note-card').hidden = true;
    // After the quiet line: the zoom does not make the page speak, and going through
    // `breakline.zoom` rather than the painter is what keeps the scale bar honest about it.
    if (zoom !== null) b.zoom(zoom.at, zoom.fx, zoom.fy);
  // `LIT_AT` and `LIT_CELL` are this file's constants; the page has never heard of them, so
  // the whole instruction travels in the argument rather than being read off the scope. The
  // chalk figure learned this the hard way: an evaluate that names a module constant throws
  // `ReferenceError` inside the page, where no stack reaches the file that wrote it.
  }, { seconds: figure.seconds ?? MINUTE, note: figure.note,
    lit: figure.lit === true ? { at: LIT_AT, cell: LIT_CELL } : null,
    chalk: { row: CHALK_ROW, cells: CHALK_CELLS }, mark: figure.mark ?? null,
    zoom: figure.zoom ?? null, season: figure.season ?? null });
  const readout = await page.evaluate(() => {
    const text = (id) => document.getElementById(id).textContent.trim();
    // A control that is `hidden` still carries its label, so quoting `text` for it would print
    // "The mornings" beside every mid-day figure -- a caption line that reads as though the
    // close's control were on screen when it is not.
    const textIfShown = (id) => {
      const node = document.getElementById(id);
      return node.hidden ? '' : node.textContent.trim();
    };
    const plate = window.breakline.painter.siteRect;
    const bar = window.breakline.scaleBar;
    const ask = [...document.querySelectorAll('#houses .house')]
      .map((r) => r.innerText.replace(/\s+/g, ' ').trim()).join(' / ');
    const close = [
      ['season', document.getElementById('season-plate').textContent.trim()],
      ['control', textIfShown('mornings')],
    ].filter(([, text]) => text !== '');
    return ['pill-clock', 'pill-wind', 'pill-labour', 'st-ros', 'st-flame', 'st-need', 'st-ha']
      .map((id) => text(id).replace(/\s+/g, ' ')).join(' | ')
      + ` | scale ${bar.metres} over ${bar.px}, ${bar.cellPx} device px to a cell`
      + (plate === null ? '' : ` | plate ${Math.round(plate.width)} px at `
        + `${Math.round(plate.x)},${Math.round(plate.y)} | rows ${ask}`)
      + (close.length === 0 ? '' : ` | ${close.map(([k, v]) => `${k} "${v}"`).join(' | ')}`);
  });
  const shot = path.resolve(root, figure.file);
  const encoding = figure.file.endsWith('.png') ? { type: 'png' } : { type: 'jpeg', quality: 80 };
  if (figure.element === undefined) {
    await page.screenshot({ path: shot, ...encoding });
  } else {
    await page.locator(figure.element).screenshot({ path: shot, ...encoding });
  }
  console.log(`  wrote ${figure.file} at ${figure.width}x${figure.height} dpr ${figure.dpr}`);
  console.log(`         ${readout}`);
  await context.close();
}
await browser.close();
