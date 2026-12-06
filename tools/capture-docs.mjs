/*
 * The figures the README publishes, painted from the page's own state seam.
 *
 *   node tools/capture-docs.mjs        # docs/page.jpg, shot-phone.jpg, shot-landscape.jpg,
                                      # docs/answer.jpg, thumb.png
 *
 * The fourth figure is the map alone -- `docs/thumb.png`, the picture this repository
 * nominates for the organisation's front page. It is captured by asking for the canvas
 * element rather than the page, so the card is the map and nothing else, at two device
 * pixels apiece because the card is cut to 1162 px wide and a thumbnail that had to be
 * upscaled is the blur a visitor notices first.
 *
 * Three framings of one minute: a desktop, a phone held up, and a phone held on its side,
 * because the sideways one is where a layout like this one fails quietly.
 *
 * Both are the same minute -- 13:30, the head fire in the crowns -- because the README's
 * claim about them is that the desktop and the phone are showing one day, not two
 * convenient ones. The minute comes from `breakline.step`, the same door the golden frames
 * use, so a figure is a fact about the code rather than about when somebody pressed a
 * button, and re-running this after a change is what keeps the README from describing a
 * page that no longer exists.
 *
 * JPEG at quality 80 because these are photographs of a map, not diagrams: the same frame
 * as a PNG is four times the bytes for nothing a reader would notice, and a README figure
 * is fetched by everyone who opens the repository.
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

// `note` is what each figure does with the answer line over the map.
//
// The documentary three and the thumbnail are `quiet`: that line is a five-second answer to a
// gesture nobody made in a figure, so leaving it up would make the picture a fact about how
// long the run had taken since the day last spoke. The fourth figure is the opposite -- the
// answer is the subject -- and it is the one gesture the page refuses in front of you, because
// the refusal is the sentence a newcomer most needs to see.
const FIGURES = [
  { file: 'docs/page.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'quiet' },
  { file: 'docs/shot-phone.jpg', width: 390, height: 844, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/shot-landscape.jpg', width: 844, height: 390, dpr: 2.75, touch: true, note: 'quiet' },
  { file: 'docs/thumb.png', width: 1520, height: 900, dpr: 2, touch: false, element: '#map', note: 'quiet' },
  { file: 'docs/answer.jpg', width: 1600, height: 800, dpr: 1, touch: false, note: 'refusal' },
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
  await page.evaluate(({ seconds, note }) => {
    const b = window.breakline;
    b.reset();
    b.step(seconds);
    if (note === 'refusal') {
      // The middle of the front, one cell of saw: the rule in the act of refusing.
      const lit = b.fire.burningCells;
      const i = lit[Math.floor(lit.length / 2)];
      b.cut(i % b.world.cols, Math.floor(i / b.world.cols));
    }
    if (note === 'quiet') document.getElementById('note-card').hidden = true;
  }, { seconds: MINUTE, note: figure.note });
  const shot = path.resolve(root, figure.file);
  if (figure.element === undefined) {
    await page.screenshot({ path: shot, type: 'jpeg', quality: 80 });
  } else {
    await page.locator(figure.element).screenshot({ path: shot, type: 'png' });
  }
  console.log(`  wrote ${figure.file} at ${figure.width}x${figure.height} dpr ${figure.dpr}`);
  await context.close();
}
await browser.close();
