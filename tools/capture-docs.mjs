/*
 * The figures the README publishes, painted from the page's own state seam.
 *
 *   node tools/capture-docs.mjs        # docs/page.jpg, shot-phone.jpg, shot-landscape.jpg,
                                      # docs/answer.jpg, thumb.png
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

/** 13:30 on the shipped seeds: 23 ha burnt, a 12 m flame, and the lower farm ringed. */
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
 *  `CARD_MINUTE` -- 12:30, 23 ha -- is the card, and it is not the most dramatic minute
 *  available. The front page embeds its cards and caps one at 52,000 B, and the cap is what
 *  picks the minute. Priced with the wall's own cutter (1162x581 WebP, q80, method 6) on the
 *  fuel-map key this page now ships, the whole day is within about 1.7 KB of the shipped frame:
 *  10:30 with nothing alight 49,262 B, 11:30 49,282, 12:00 50,130, 12:30 50,930. So the minute
 *  is not a budget lever any more -- the cap moved on 2026-12-06 rather than the map getting
 *  worse, for the reasons recorded in the wall's `tools/make_thumbs.py` -- and 12:30 stays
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
 *  `PLUME_MINUTE` -- 13:00, 57 ha -- is an hour later, because that is when the fire has a
 *  column worth a figure: it lies along the north flank of the burn, still inside the map, and
 *  it is over ground that has already burnt. Painted at the card's two device pixels because
 *  the README shows it close to that width, where 1.6 was a slight upscale. */
const CARD_MINUTE = 3.5 * 3600;
const PLUME_MINUTE = 4.0 * 3600;

// `note` is what each figure does with the answer line over the map.
//
// The documentary three and the thumbnail are `quiet`: that line is a five-second answer to a
// gesture nobody made in a figure, so leaving it up would make the picture a fact about how
// long the run had taken since the day last spoke. `refusal` is the opposite -- the answer is
// the subject -- and it is the one gesture the page refuses in front of you, because the
// refusal is the sentence a newcomer most needs to see.
const FIGURES = [
  { file: 'docs/page.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'quiet' },
  { file: 'docs/shot-phone.jpg', width: 390, height: 844, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/shot-landscape.jpg', width: 844, height: 390, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/thumb.png', width: 1520, height: 900, dpr: 2, touch: false, element: '#map',
    note: 'quiet', seconds: CARD_MINUTE, lit: true },
  { file: 'docs/answer.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'refusal' },
  // The map alone, because what it shows is a column of smoke and the page around it would
  // only say "a browser window". Same fire as the card, an hour later, for the reason on
  // `PLUME_MINUTE`; the two of them are the only figures that are not 13:30.
  { file: 'docs/plume.jpg', width: 1280, height: 800, dpr: 2, touch: false, note: 'quiet',
    element: '#map', seconds: PLUME_MINUTE, lit: true },
];

const browser = await engine.launch({
  args: engineName === 'chromium' ? ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] : [],
});
for (const figure of FIGURES) {
  const context = await browser.newContext({
    viewport: { width: figure.width, height: figure.height },
    deviceScaleFactor: figure.dpr,
    hasTouch: figure.touch,
    isMobile: figure.touch,
  });
  const page = await context.newPage();
  await page.goto(pageUrl);
  await page.waitForFunction(() => window.breakline !== undefined, { timeout: 20000 });
  await page.evaluate(({ seconds, note, lit }) => {
    const b = window.breakline;
    b.reset();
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
    if (note === 'quiet') document.getElementById('note-card').hidden = true;
  // `LIT_AT` and `LIT_CELL` are this file's constants; the page has never heard of them, so
  // the whole instruction travels in the argument rather than being read off the scope.
  }, { seconds: figure.seconds ?? MINUTE, note: figure.note,
    lit: figure.lit === true ? { at: LIT_AT, cell: LIT_CELL } : null });
  const readout = await page.evaluate(() => {
    const text = (id) => document.getElementById(id).textContent.trim();
    return ['pill-clock', 'pill-wind', 'pill-labour', 'st-ros', 'st-flame', 'st-need', 'st-ha']
      .map((id) => text(id).replace(/\s+/g, ' ')).join(' | ');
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
