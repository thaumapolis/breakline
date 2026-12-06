/*
 * The figures the README publishes, painted from the page's own state seam.
 *
 *   node tools/capture-docs.mjs        # docs/page.jpg, shot-phone.jpg, shot-landscape.jpg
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

const FIGURES = [
  { file: 'docs/page.jpg', width: 1600, height: 800, dpr: 1, touch: false },
  { file: 'docs/shot-phone.jpg', width: 390, height: 844, dpr: 2.75, touch: true },
  { file: 'docs/shot-landscape.jpg', width: 844, height: 390, dpr: 2.75, touch: true },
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
  await page.evaluate((seconds) => {
    window.breakline.reset();
    window.breakline.step(seconds);
  }, MINUTE);
  const shot = path.resolve(root, figure.file);
  await page.screenshot({ path: shot, type: 'jpeg', quality: 80 });
  console.log(`  wrote ${figure.file} at ${figure.width}x${figure.height} dpr ${figure.dpr}`);
  await context.close();
}
await browser.close();
