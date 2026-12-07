# Breakline

<!-- Front page image: docs/thumb.png -->

[![check](https://github.com/thaumapolis/breakline/actions/workflows/ci.yml/badge.svg)](https://github.com/thaumapolis/breakline/actions/workflows/ci.yml)

A valley, a hot afternoon forecast, and the firebreaks you cut before the wind turns. The fire is computed rather than painted: its rate of spread is measured out of the model against the published Australian band, and the width of line that stops it comes out of flame length rather than out of a designer's constant.

**▶ [Play it now](https://thaumapolis.github.io/breakline/)** — no install, no network, nothing to build. That link and [`index.html`](index.html) are the same committed file; opening it from disk behaves identically and asks for nothing at all.

![12:30 on the shipped day. The bright ring is a fire lit by the torch ninety minutes earlier -- 26 ha gone, a 10.3 m flame that wants 15 m of line, a head at 23.5 m/min, wind 25 km/h with the grass at 8% -- and the mill stands at its inner edge with its amber ring on. None of the crew's 520 m has been spent, and the other two places price what they still owe in the crew's own units: `2 to clear · 57 m` at the lower farm, `8 to clear · 341 m` at the ridge hut. The map is 3.3 km across](docs/thumb.png)

![The same fire half an hour later, 63 ha in: the column lies the way the air is moving, its dense end stands over the head, and the contours still read through it. The mill is inside it, because nothing was ever cut there, while the lower farm across the grass belt still has 2 cells to clear and its ring on -- head fire 33.3 m/min, flame 12.0 m, 18 m of line wanted, and still no crew spent](docs/plume.jpg)

![13:30 in the browser -- the same minute in all three of the figures that follow: the map on the left, and on the right the tools, the forecast strip the fire is actually given, and its measured rate of spread, flame length and the width of line that follows](docs/page.jpg)

![13:30 on a phone in portrait: held upright, the frame carries its own readout -- the hour, the wind, the crew, the pace of the afternoon, **Look ahead** and the three verbs -- because the right-hand column begins below the bottom of the screen there, and the hour's verdict is already starting at the foot of the frame. Turn the phone and the readout and the day button go back into the rail](docs/shot-phone.jpg)

![13:30 on a phone on its side, where the map is sized from the height the screen has and the tools take the rest](docs/shot-landscape.jpg)

**The one claim worth checking:** at 13:30 the board says a line has to be **24 m** wide. Cut one cell (15 m) across a forest front and the fire walks through it -- 12,635 cells alight on the far side of a gap the same model says needs 27.6 m. Cut the same line three cells (45 m) wide and nothing crosses: 0 cells beyond, 327.2 ha burnt up to it. Those two numbers are printed by the browser layer on every commit at all three viewports, with the day's own lightning switched off, because `pickStrike` puts the strike cell past the line and a fixture that counts cells alight past the line was measuring the weather (8,752 of them) instead of the rule.

## What the model is

Rate of spread comes from a Rothermel-shaped wind and slope factor applied to per-fuel base rates, and flame length from Byram: `I = 18.6 MJ/kg × fuel consumed × rate of spread`, `L = 0.0775 I^0.46`. The numbers below are measured out of `src/fire.js` by `tests/fire.test.mjs` on every commit, not quoted from the formulas.

| Measured | Result | Against |
| --- | --- | --- |
| Head fire, dry grass | 1.5 / 3.5 / 14.5 / 24.0 m/min at 0 / 10 / 25 / 40 km/h | Vesta Mk 2 gives about 2–25 m/min for a free-burning Australian fire |
| Backing fire | 0.21 of the head | "a fraction of the head" |
| 20 per cent slope | ×2.00 | `exp(3.7 tan θ)` claims ×2.10 |
| Dead fuel at 30 per cent moisture | does not spread at all | the standard cut-off |
| A break in grass | holds at one 15 m cell — a 4.5 m flame needs 6.7 m | 1.5 flame lengths |
| A break in crowning forest | crossed at 15 m, holds at 30 m — an 18.4 m flame needs 27.6 m | 1.5 flame lengths |
| Ground a crew can work with hand tools | 1.22 m flame, and flat 15 m of crew per cell of edge | the US wildland service's four-foot suppression limit ([NPS tactics guide](https://npshistory.com/publications/fire/wildland-fire-suppression-tactics-ref-guide-1996.pdf), [NIFC Red Book](https://www.nifc.gov/sites/default/files/redbook/archive/2000redbook.pdf)); FIRESC splits the same range at 0.5 m and 1.5 m |
| One step, 1500 cells alight | 0.81 ms | enough for 60 fps with room |

## Controls

| Control | What it does |
| --- | --- |
| **Drag on the map** | Cut line with the crew. 15 m or 45 m wide, chosen under **Line width**, which also prints what the flame in front of you asks for and dims a width short of it. Ground that is alight is refused — a crew does not fell into a fire. |
| **Try a line**, `T` | Mark the line in chalk before the crew pays for it. The three verbs go quiet while the pencil is up, the chip beside it counts the cells and prices them (`34 cells · 510 m`, with `of 520 m` added when the shift cannot pay), and **Look ahead** then runs its copy of the afternoon *with that line already in it*. **Cut it** spends exactly what the chip quoted; **Erase** wipes it. Alight ground is refused here too — the pencil will not mark a line no crew would fell into. |
| **The number under each name** | How many cells still have to be cleared around that place, at the width today's air asks for -- the same `1.5 x flame` rule the tool panel quotes, read off the fuel at that door and recomputed as the afternoon dries. It falls as you cut, and when it reaches nothing the place reads **bare**. Ground, not guarantee: a brand can still come over the top. |
| **Light a backburn** | Switch the gesture to the torch: tap or drag to set fuel alight where you want it. |
| **Cool the edge** | Switch the gesture to the mop: tap or drag where the front is leaning on ground with nothing left on it — your line, yesterday's scar, bare rock. One cell of edge for 15 m of crew, and only while the flame stands under **1.2 m**. |
| **`‖` 1× 4× 12×**, `Space` | How fast the afternoon runs -- the day is 6.7 minutes of wall clock at 1× and 33 s at 12×. `Space` pauses and resumes. On a phone held upright the strip sits under the clock, inside the frame: it is the control you reach for while watching, and the rail is a screen away there. |
| **Look ahead**, `L` | The day waits while a copy of the valley -- same ground, same fuel, the same forecast hour by hour, the same ember draw -- runs the next half hour without you in it. The cold wash is ground that goes in that time, the bright line is where the front will be standing when it stops, and the sentence says what it cost: at 13:30 on the shipped day, `looked ahead 30 min with nothing changed: 73 ha more goes, and the lower farm and the ridge hut come down`. That is the same integrator run on a copy, not a rule of thumb painted on the map -- `tests/foresight.test.mjs` proves the copy's front is the afternoon's own front, cell for cell (4,027 cells projected, 4,027 alight after the same half hour, 0 disagreeing). Cut anything and the look ends by itself, because the cut is the reason it was wrong; `Space` takes the picture off before it starts the clock again. |
| **Next day** | 09:00 tomorrow, on the country today left behind — including any fire. Press it mid-day if the forecast is bad; the front comes with you, it does not go out. |
| **New season** | Day 1, and the valley as it was made. The button takes this name on day seven, and on the first morning after the last building goes up. |

The day is 09:00 to 19:00. Lightning finds the ridge around 10:18 and where it lands is the hand you are dealt. You have **520 m of crew for the shift** and it is not topped up: a cell of grass line costs 15 m, heath 28.5 m, forest 51 m — which is also what the key under the map says, because it is printed from the same price list `cutAt` charges. Cutting is therefore a question of where, not whether — and in forest the torch is usually cheaper than the saw.

Whatever you do with a tool, the valley answers where you did it: a line sits over the map for as long as that sentence takes to read -- 5 s for a refusal, up to 14 s for the longest thing the page says, and the long ones are always said while the afternoon is stopped -- bottom-left as a rule, and top-left when your own chalk is lying along the bottom of it, because the longest answer is the one about your line and it spent fourteen seconds hiding its own subject on a phone held upright -- at every screen size, pinned to the picture rather than to the page so it cannot shove the buttons out from under a thumb that is already moving to the next one — `mopping up: 3 cells of edge cooled`, `cutting: 1 cell was alight, and a crew does not fell into a fire` — because a tool that spends a third of the shift and changes thirty-odd cells out of thirty-three thousand is otherwise indistinguishable from a broken one. The same sentence goes into the log under the map with the hour it was said, newest first, and the helper under the buttons is the one for the tool you are holding (on a phone held upright that helper is one of the things that gives way to keep the controls above the fold; the words are in the explainer at the bottom of the page).

![One cell of saw dragged through the front at 13:30, and the answer over the map: cutting — 1 cell was alight, and a crew does not fell into a fire](docs/answer.jpg)

![The same minute with the pencil instead of the saw: 34 cells chalked across the grass belt, priced by the page at `34 cells · 510 m` of the crew's 520 m, and **Look ahead** run over the chalk. The answer over the map is the model's own — the front crosses none of it, and the next half hour comes out 73 ha either way. Nothing has been spent: the hatch is a drawing, and **Cut it** is what would spend it](docs/try.jpg)

## What to look for

1. **The strip under "The day" is the forecast the fire is actually given**, not decoration: wind speed, wind direction and dead-fuel moisture, with a vertical line at the hour you are in and a dashed one at the hour the grass gets dry enough that damp stops slowing the fire. Watch the amber line climb after noon and the blue line fall, then watch the head fire's number on the board climb with it. The line you could get away with at 09:30 is not the line that holds at 14:00.
2. **The smoke is the forecast, already happened.** Every parcel of it sits where the air has carried it since the hour it left the ground, integrated from the wind the fire was feeling at the time rather than the one blowing now. So the column leans the way the air is moving, its densest end stands over the head of the fire, and a bend in it is the day turning. It is the one part of the map that answers a question without being asked: light a backburn at eleven o'clock and watch which way it lies down. The strip in the rail says what the wind will do; the column says what it has done, and they are the same numbers.
3. **One cell, then two.** Set 15 m, drag a line right across the valley north of the creek, press `12×`, and read the far side. Then do nothing but make the line 45 m wide. The flame length on the board tells you which one you are about to need — that number is `1.5 × flame`, and it is the same number the spread code uses to decide whether heat crosses the gap.
4. **Look ahead before you commit.** Everything else on this map is the afternoon that has already happened; this is the one button the page is allowed to answer the future with, because it runs the future rather than guessing at it. It prices waiting: at 13:30 on the shipped day the answer is **73 ha more** and **two of the three places down**, leaving the mill with the head 535 m away at 14:00 -- which is the same fire the board is describing at 13:30 (14 ha gone, 24 m of line wanted), thirty minutes further along. The look has no crew in it, so the moment you cut it is withdrawn: the ground it promised has just become a different question.
5. **Chalk a line before the crew pays for one.** **Try a line** marks the cells the saw would open and quotes the metres — the whole grass belt in one drag is `34 cells · 510 m`, nearly the shift — and spends nothing. Press **Look ahead** with the chalk up and the copy of the afternoon runs *with that line already in it*: on the shipped day the front crosses none of those 34 cells and the half hour comes out **73 ha either way**. That is not a flattering answer and it is the one worth having, because the alternative was to spend 510 m finding out. Chalk the model *does* reach gets the other half of the sentence: how many of the cells it walks over, and what it does instead.
6. **The mop is for the fire that is still small.** Cool the edge of any cell whose flame is under **1.2 m**, the limit a person with hand tools can stand beside. On the shipped day it is not a way to fight the afternoon: a crew that cools every cell it can reach from nine o'clock spends 510 m of its 520 m on 34 cells and ends at the same **283 ha** as a crew that never touches it. It is for the backburn you lit ten minutes ago and the inside edge of a line you have already held. `tests/day.test.mjs` measures the window both ways: grass lit at nine stands 0.8 m of flame and you can work it, the same fuel lit at fourteen hundred stands 4.5 m and you cannot.
7. **The two scores do not agree, and the valley is the one you cannot save.** Doing nothing ends day one with **283 ha** gone and **one** of three places standing -- the lower farm and the ridge hut taken by flame that crossed 15 m and 21 m of ground. Ringing all three to **bare** before the fire is lit costs **405 m of your 520 m** and holds **two**: the three asks are 57 m, 200 m and 341 m -- **598 m of work in a 520 m shift** -- so somebody is given up before the lightning comes down, and it is the hut. Left alone the country is spent by the end of day two -- 707 ha of the valley's 742 -- and the season ends there, on the close card, instead of running five more mornings over ground with nothing on it. This map is one run of the head at the top of the wind band: what you defend is the three doors.
8. **The season, if you keep the buildings.** Seven days, and the country keeps what it loses between them: the scar you leave today is where tomorrow's lightning cannot land, and a building that came down on day two is still down on day five. The morning card says how much has gone and what is still standing. Defend the valley and the days get quieter behind you; lose it and the season ends when there is nothing left to defend. When the season ends the readout closes with a ledger -- one line per day, what it burnt, how much line went into it, and what came down, and under them the season's total: how much line was opened, and how much of it the fire actually came up to.

## Honest limits

- **Embers are in the model and rare on this day.** Brands lift above an 8 m flame in a real wind, are counted per metre of front, and hold better than an even chance when they land in fuel — `tests/fire.test.mjs` measures them crossing a line that stops the front (39 brands lifted in an hour, 533 ha beyond, on a 2 km front in a 40 km/h storm). On the day this page plays, over this valley's mix of grass, heath and forest, `tests/day.test.mjs` counts **5 brands lifted and 2 of them catching** — enough that a cleared ring around a place is not a promise, not enough that you would spend the shift on it. The front and its width are what you will fight.
- **15 m cells.** A line is one or two cells wide because the map is 220 × 150 cells; the front's position is quantised to that, and a 45 m break is exactly three cells. Steps are chopped against the fastest front in the grid so a frame can never push a fire through a break it should have been stopped by.
- **A cooled cell is an ended burn, not a wet one.** The mop does not add water to the model: it brings forward the transition a cell would reach on its own, so the cell stops giving flame, its stock is spent, and the ground left behind is the ground a burn leaves — black to a front and to tomorrow's lightning. That is a deliberate simplification of beating a smouldering edge with a swatter, and it is why the cooled edge holds on day 2 rather than needing doing again.
- **The plume is the near field, and it leaves the map.** A parcel of smoke lives 95 to 175 seconds, which at the afternoon wind is up to 1.7 km of ground, so a good third of any column is drawn beyond the edge; and over a burnt forest it has very little contrast to work with, because the pale ash there is nearly the tone of the column. It reads best over country that is still standing, and over burnt grass and heath, which go to dark char rather than pale ash. It is drawn from the wind the model is given and adds nothing to the physics: no buoyancy, no column height, no rain-out, and a cross-wind spread of about ten degrees because that is what a plume looks like from above.
- **A flame length is a mean.** Byram's `L` is a mean over the flame's life and depth, drawn here as a height. The raggedness on the front is decoration; the number behind it is not.
- **The valley is the same for everyone.** The afternoon is advanced by one anchored integrator -- 10 s ticks from 09:00, whatever the frame rate -- so the same seeds give the same 283 ha on day one and the same 707 ha by the end of day two whether the day is stepped by the hour, by the minute or a tick at a time, and both the model suite and the browser layer assert the equality through every door. That is a claim about the caller, not about the fire being gentle: the day sits near a divide, and doing nothing still costs two of the three places. The season carries a country from one day to the next, but it lives in the page and nowhere else — nothing is written to storage, nothing is read from it, and a reload is day 1 of a season nobody has started.
- **The look ahead is the model, run early, and it is priced.** One press copies the valley and runs thirty minutes of it: measured 600 ms on desktop, 577 ms on a phone upright and 590 ms on its side, with the afternoon paused while it happens. It is exact about the model and silent about you -- nobody cuts, cools or gets lucky inside those thirty minutes -- it stops at dusk because the forecast does, and it is one press per decision rather than a timeline you can scrub. With chalk on the map it runs the copy twice -- once as the afternoon would go, once with your line already in it -- which measured 1.22 s on a desktop and 1.18 s on a phone held upright.
- **Chalk is a plan, not a hold.** Nothing changes about the valley while the pencil is up: the hatch is a drawing, the crew is untouched, and the three verbs are switched off rather than paused so that a drag cannot mean two things at once. `Cut it` sends every chalked cell through the same door a drag goes through and charges the same price list, which the browser layer asserts on every commit -- 510 m offered, 510 m spent, 34 cells opened for real. Turning the pencil off wipes the chalk, and so does the day moving on: a plan that survived into tomorrow would be a promise about ground the afternoon has since changed.
- **A 640 px-tall phone does not show everything at once.** Measured at 390x844, against a fold of 844: the valley ends at 423, the pace row runs 486-587, the tool card 587-768 (the three verbs are 608-654 and the pencil's row 714-760), and the hour's verdict starts at 777 and runs to 952 -- two of its lines are on the first screen and the rest is a flick away. At 360x640 the verbs are 587-633, the pencil's row takes 693-739, or 724-770 once the width row has pushed it onto a second line, and the verdict does not begin until 756. The pencil cost that: the card grew a row, and the verdict paid 53 px. On a phone on its side the pace row begins at 391 against a fold of 390, so reaching **4x** there needs a flick; upright it lives inside the map's frame for exactly that reason. The browser layer asserts that the valley, every verb, **Look ahead** and **Next day** are above the fold upright, at 360x640 as well as 390x844, and the legend, the forecast and the explainer are below it at every size, which is the ranking this layout chose.
- **Not a forecasting tool.** Nothing here is initialised from your weather or your country; the fuel loads, the crown threshold and the ember rule are set to the ranges the published accounts give rather than to a site.

## Running it

`index.html` is the file to open — one file, no network, nothing to install. It opens from disk, from a static server, or from a sandboxed preview pane with no origin.

```sh
python3 -m http.server -d . 8000   # then open http://localhost:8000/
```

## Building and testing

Everything comes from one pinned nixpkgs revision: node, esbuild, Playwright and Chromium. There is no `npm install` step and no browser download.

```sh
nix develop                              # node, esbuild, Playwright, Chromium, git
node tools/build.mjs                     # src/ -> index.html (one file, ~45 KB)
nix flake check --print-build-logs        # parsing, the spread law, is index.html current?
bash tools/check.sh --browser             # ...and the built page in headless Chromium
```

`tools/check.sh` is the whole acceptance checklist, and CI runs exactly those two commands. Nothing in it skips: a layer whose runtime is missing fails rather than reporting green, and the browser layer refuses to run against a stale `index.html` so that nobody can record a baseline from a page that is not the one being shipped.

The browser layer asserts what a visitor would notice, through the bundle rather than the module — including that a real pointer drag cuts ground and spends crew, that the four numbers on the board are the model's own, and that a day you do nothing about costs two of three buildings. Six frames are baselined against `tests/golden/`: 09:00 and 13:30 at desktop, at an Android phone in portrait, and in landscape, at device pixel ratio 2.75.

```sh
UPDATE_GOLDEN=1 bash tools/check.sh --browser   # record new baselines -- then look at every one
BROWSER=firefox bash tools/check.sh --browser   # Firefox; frames are named by engine in failures
```

The figures above are painted by `node tools/capture-docs.mjs` through the same state seam the goldens use: the desktop and the two phone framings at 13:30 on the day the sky lit, and the two map-only figures -- `docs/thumb.png`, the card this repository nominates for the organisation's front page, and `docs/plume.jpg` -- on a fire the torch lit. Each one prints the readout it was painted at, so the captions are quoted from the run rather than remembered by whoever wrote them. The card is 12:30 and not later because the front page embeds its cards and caps one at 56,000 bytes; this one prices at 52,684 B with the wall's own cutter, which prints the figure on every build, so the budget is a number the wall checks rather than one this README has to keep. The minute was picked on 2026-12-06, when the whole day priced within about 1.7 KB of the shipped frame and the encoder turned out to charge for the ground rather than for the fire; 12:30 stays for what it shows, not what it costs. Run the tool after anything a reader would see changes, or the README ends up describing a page that no longer exists.

## Source

| File | What lives there |
| --- | --- |
| `src/world.js` | the valley: elevation, fuel, sites, the creek, the three homesteads. Deterministic from a seed. |
| `src/weather.js` | the day's wind and moisture, the forecast strip's samples, and the air's cumulative path -- the integral the plume is drawn from. |
| `src/fire.js` | the front. One heat integrator per cell, radiant throw across gaps, crowning, brands. |
| `src/day.js` | the crew, the tools, the buildings, the sentences the page says. |
| `src/paint.js` | relief, contours, ash, flame, smoke, labels. Reads the model; adds no physics. |
| `src/foresight.js` | the look ahead: a copy of the valley, the same `advance`, the front it arrives at. |
| `src/app.js` | the loop that keeps the timestep honest, one gesture vocabulary, the readout. |
| `tools/build.mjs` | esbuild into one file with the CSS and the page in it. |
| `tests/fire.test.mjs` | 21 assertions that the front obeys the numbers the page prints. |
| `tests/foresight.test.mjs` | that the look is the afternoon: the same 30 min on a copy reaches the same cells, and cannot burn anything. |
| `tools/browser-check.mjs` | the built page, three viewports, six golden frames. |

Sources of the published figures: the [Vesta Mk 2 user guide](https://research.csiro.au/vestamk2/wp-content/uploads/sites/443/2021/12/Vesta-Mk-2-users-guide-2021_a.pdf) for the rate-of-spread band, and the [Rural Fire Fire Danger Class criteria page](https://www.ruralfireresearch.co.nz/__data/assets/pdf_file/0010/63964/43200-FireDangerClassCriteria.pdf) for Byram's intensity and flame length.
