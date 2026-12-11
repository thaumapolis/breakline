# Breakline

<!-- Front page image: docs/thumb.png -->

[![check](https://github.com/thaumapolis/breakline/actions/workflows/ci.yml/badge.svg)](https://github.com/thaumapolis/breakline/actions/workflows/ci.yml)

A valley, a hot afternoon forecast, and the firebreaks you cut before the wind turns. The fire is computed rather than painted: its rate of spread is measured out of the model against the published Australian band, and the width of line that stops it comes out of flame length rather than out of a designer's constant.

**▶ [Play it now](https://thaumapolis.github.io/breakline/)** — no install, no network, nothing to build. That link and [`index.html`](index.html) are the same committed file; opening it from disk behaves identically and asks for nothing at all.

![12:30 on the shipped day. The bright ring is a fire lit by the torch ninety minutes earlier -- 26 ha gone, a 10.3 m flame that wants 15 m of line, a head at 23.5 m/min, wind 25 km/h with the grass at 8% -- and the mill stands at its inner edge with its amber ring on. None of the crew's 520 m has been spent, and the other two places price what they still owe in the crew's own units: `2 to clear · 57 m` at the lower farm, `8 to clear · 341 m` at the ridge hut. The map is 3.3 km across](docs/thumb.png)

![The same fire half an hour later, 63 ha in: the column lies the way the air is moving, its dense end stands over the head, and the contours still read through it. The mill is inside it, because nothing was ever cut there, while the lower farm across the grass belt still has 2 cells to clear and its ring on -- head fire 33.3 m/min, flame 12.0 m, 18 m of line wanted, and still no crew spent](docs/plume.jpg)

![13:30 in the browser -- the same minute in all three of the figures that follow: the map on the left, and on the right the tools, the forecast strip the fire is actually given, and its measured rate of spread, flame length and the width of line that follows](docs/page.jpg)

![13:30 on a phone in portrait: held upright, the frame carries its own readout -- the hour, the wind, the crew, the pace of the afternoon, **Look ahead** and the three verbs -- because the right-hand column begins below the bottom of the screen there, and the hour's verdict is already starting at the foot of the frame. Turn the phone and the readout and the day button go back into the rail](docs/shot-phone.jpg)

![13:30 on a phone on its side, where the map is sized from the height the screen has and the tools take the rest. The red-ruled line is the hour's verdict in the model's own words: this glass holds the 278 px of frame and one of the two readings, so the sentence leads the tool column and the card with its arithmetic waits one flick below](docs/shot-landscape.jpg)

**The one claim worth checking:** at 13:30 the board says a line has to be **24 m** wide. Cut one cell (15 m) across a forest front and the fire walks through it -- 12,635 cells alight on the far side of a gap the same model says needs 27.6 m. Cut the same line three cells (45 m) wide and nothing crosses: 0 cells beyond, 327.2 ha burnt up to it. Those two numbers are printed by the browser layer on every commit at all three viewports, with the day's own lightning switched off, because `pickStrike` puts the strike cell past the line and a fixture that counts cells alight past the line was measuring the weather (8,752 of them) instead of the rule.

## What the model is

Rate of spread comes from a Rothermel-shaped wind and slope factor applied to per-fuel base rates, and flame length from Byram: `I = 18.6 MJ/kg × fuel consumed × rate of spread`, `L = 0.0775 I^0.46`. The numbers below are measured out of `src/fire.js` by `tests/fire.test.mjs` on every commit, not quoted from the formulas.

| Measured | Result | Against |
| --- | --- | --- |
| Head fire, dry grass | 1.5 / 3.5 / 14.5 / 24.0 m/min at 0 / 10 / 25 / 40 km/h | Vesta Mk 2 gives about 2–25 m/min for a free-burning Australian fire |
| Backing fire | 0.21 of the head | "a fraction of the head" |
| 20 per cent slope | ×2.00 | `exp(3.7 tan θ)` claims ×2.10 |
| The same wind asked of the ground | 32 per cent of carrying ground is driven uphill at 12:30, 37 per cent downhill at 14:30, and **91 per cent of it trades sides** between those hours | the layer paints the front's own `exp(3.7 tan θ)` (clamped at ×10 and ×0.30), sampled along the wind's bearing; the field says ×2.10 where the measured front says ×2.00 |
| Dead fuel at 30 per cent moisture | does not spread at all | the standard cut-off |
| A break in grass | holds at one 15 m cell — a 4.5 m flame needs 6.7 m | 1.5 flame lengths |
| A break in crowning forest | crossed at 15 m, holds at 30 m — an 18.4 m flame needs 27.6 m | 1.5 flame lengths |
| Ground a crew can work with hand tools | 1.22 m flame, and flat 15 m of crew per cell of edge | the US wildland service's four-foot suppression limit ([NPS tactics guide](https://npshistory.com/publications/fire/wildland-fire-suppression-tactics-ref-guide-1996.pdf), [NIFC Red Book](https://www.nifc.gov/sites/default/files/redbook/archive/2000redbook.pdf)); FIRESC splits the same range at 0.5 m and 1.5 m |
| One step, 1500 cells alight | 0.81 ms | enough for 60 fps with room |

## The three kinds of air

Every figure below is read out of the day rather than written in: peaks are the fastest **felt** minute of the day (gusts included, which is what the front is multiplied by, and always a little above the smooth curve the strip draws), the dry hour is walked off the damp curve at five-minute steps, and head-to-back is the spread law's own directional ratio at 14:30.

| The air | Peak wind | Damp stops mattering | Head at 14:30 | What it asks for |
| --- | --- | --- | --- | --- |
| **blue day** (day 1, always) | 35.7 km/h | 14:00 | ×7.2 | the ordinary lesson -- an hour of cheap cutting at the start, and a face that turns behind the change |
| **norsequaller** | 39.1 km/h | **12:00** | ×7.4 | no quiet morning: the first three hours average **27 km/h against 11** on a blue day, and the wind collapses after four, so the ground you abandoned at noon is downwind of the fire by six |
| **inversion** | 6.4 km/h | **never** | ×1.6 | the day you work instead of defending: the damp bottoms out at 14 per cent and never stops slowing the law, so the mop's 1.2 m window stays open for hours and the lightning takes **0.0 ha** |

The last row is the season's quiet trick, and it belongs to the model rather than to the page. `dryAt` is the hour the damp gets low enough for moisture to stop slowing spread, and an afternoon that never reaches it cannot carry a fire: doing nothing, that afternoon takes **0.0 ha**, peaks at one cell alight and is down at **10:58**, which is eight hours of clock over a map with nothing on it. That is why `tests/season.test.mjs` exists, and why the card on such a morning no longer warns you about lightning -- it says what the hours are for instead, because a day of torching measurably works. Measured through the page's own doors (516 ignitions on a 6-cell grid, swept once per simulated hour): the still day takes 155.2 ha itself and leaves 38 per cent of the burnable country standing where doing nothing leaves 60, and the norsequaller that follows comes **267.3 ha with a building standing** against **423.9 ha with none**. Nothing is scripted there -- the same spread law, the same ember draw, one afternoon of the player's time spent while the air could not run away from them.

## Controls

| | |
| --- | --- |
| **Drag on the map** | Cut the line with the crew, at the width today's air asks for. |
| **Two fingers**, `Shift`-drag, `Ctrl` + wheel | Move the valley and close in on it. Zoom stops at six times the fit, where a 15 m cell is 20 CSS px -- past that the picture is one flat colour per measurement. |
| **Try a line** (`T`) | Chalk the line before the crew pays for it. The hatch is a drawing: the crew is untouched and the three verbs switch off, so a drag cannot mean two things. **`Cut it`** sends every chalked cell through the same door a drag goes through and charges the same price list -- asserted at 510 m offered, 510 m spent, 34 cells opened. Turning the pencil off wipes the chalk, and so does the day moving on. |
| **The number under each place** | How many cells still have to be cleared around that place, at the width today's air asks for. **`mark it`** chalks exactly those cells. |
| **Light a backburn** | The torch: tap or drag to set fuel alight where you want it. |
| **Cool the edge** | The mop: tap or drag where the front is leaning on ground with nothing left on it. |
| **`‖`, `1×` `4×` `12×`** (`Space`) | How fast the afternoon runs -- a ten-hour day is 6.7 minutes of wall clock at 1× and 33 s at 12×. |
| **Look ahead** (`L`) | A copy of the valley -- same ground, same fuel, the same forecast hour by hour -- runs thirty minutes forward while the afternoon waits: 600 ms on desktop, 577 ms on a phone upright, 590 ms on its side. Exact about the model, silent about you -- nobody cuts, cools or gets lucky inside those thirty minutes. |
| **The wind on the ground** (`W`) | The forecast read off the terrain instead of the sky. |
| **Read the afternoon back** | Once the day stops, a slider under the map walks the hours it has already run. |
| **Tomorrow's air** | Which kind of afternoon comes next; the three kinds are in the table above. |
| **Next day** | 09:00 tomorrow, on the country today left behind -- including any fire. |
| **The mornings** | Only on the morning the season ends, beside **New season**. Burnt ground is one grey and a ledger line saying `day 1: 283 ha` does not say *where* each afternoon went, so this picks one afternoon out in the fire's own colour; tap it again and it walks the season in order. An afternoon under half a hectare gets no step, and with one afternoon left to show the button does not appear at all. |
| **New season** | Day 1, and the valley as it was made. The button takes this name on the seventh day, on the first morning after the last building goes up, and on the afternoon the country is spent -- which is what happens on the shipped valley, where the season closes on the third morning. The day count stopped saying "of 7" for that reason: the cap is still seven, and a player who never reaches it should not be counting down to it. |

**The day, and what a cut costs.** The day runs 09:00 to 19:00 and ends the moment its last flame is down, wherever that falls: doing nothing on the shipped valley leaves the fire spent at **15:19** with 283 ha gone and an hour and a half of daylight left, and the hours after it are worth nothing measured (282.9 ha at the settle, 282.9 ha walked to dusk). Lightning finds the ridge around 10:18, and the page says where in units you can act on -- `10:18 lightning on the forest at 439 m, 890 m west of the ridge hut -- the day starts` -- where the same line used to read `1545 m east and 2175 m south of the corner of the map`; `tests/day.test.mjs` recomputes that distance and the eight-point bearing from the cell geometry for all three kinds of air. You have **520 m of crew for the shift** and it is not topped up: a cell of line costs 15 m in grass, 28.5 m in heath, 51 m in forest, which is what the key under the map says because it is printed from the same price list `cutAt` charges. Cutting is therefore a question of where, not whether -- and in forest the torch is usually cheaper than the saw.

**Where the page speaks.** A line sits over the map for as long as its sentence takes to read -- 5 s for a refusal, up to 14 s for the longest thing the page says, and the long ones are always said while the afternoon is stopped -- bottom-left as a rule, and top-left whenever the bottom would cover more of what is worth looking at. What counts is measured: the chalk you are aiming at counts double, any word the map painted once, and the whole of the burning front three, because the card once spent fourteen seconds over the lower farm and the ridge hut on a phone held upright, hiding the two places the sentence was about. The words the map paints count as one family, and what the line dodges are the boxes the label pass writes for itself -- measured from the drawn text, and now divided by the device pixel ratio, which before the fix put every name box 28.3 px under the name it claimed to describe on a phone at 2.75, against 3.3 px on a laptop. At 844x390 the card takes the edge with the fewest names under it, 1 against 2, and whatever it lands on stops being painted, because a place's words under an opaque panel were unreadable anyway and what they did instead was half-read. The fire's own label keeps the same account: it tries thirty-five spots around its ring and takes the one covering fewest of the other names, 1 021 px squared of shared box down to 88 on a phone on its side and 0 on the other two shapes, and says nothing at all when every spot is under glass. `tools/browser-check.mjs` asserts all of it at every shipped shape -- nothing painted stands under a panel, nothing is hidden that no panel covers, and no two names print over each other.

![One cell of saw dragged through the front at 13:30, and the answer over the map: cutting — 1 cell was alight, and a crew does not fell into a fire](docs/answer.jpg)
![The same minute with the pencil instead of the saw: 34 cells chalked across the grass belt, priced by the page at `34 cells · 510 m` of the crew's 520 m, and **Look ahead** run over the chalk. The answer over the map is the model's own — the front crosses none of it, and the next half hour comes out 73 ha either way. Nothing has been spent: the hatch is a drawing, and **Cut it** is what would spend it](docs/try.jpg)
![The other end of the pencil: **`mark it`** on the mill's row chalks exactly the 7 cells its `7 to clear · 200 m` is counting, and opens a **plate** over them — the same ground the map is painted from, drawn again at 210 device pixels for a 9-cell window, with the ring today's air asks for, the roof at the centre and `135 m across` written on it. 09:00 on a blue day: wind 6 km/h, grass at 21%, none of the crew's 520 m spent, and the three rows reading `2 to clear · 57 m`, `7 to clear · 200 m`, `8 to clear · 341 m`. The plate is not decoration: those 7 cells are 3.4 CSS pixels each on this framing and 1.6 on a 390 px phone, with the place's own name printed over the top, so the ground you are being asked to pay for is otherwise invisible](docs/plate.jpg)
![The valley at three and a half times the fit, where a 15 m cell is 22.6 device pixels instead of the 3.32 CSS ones it is fitted, a contour is a hairline rather than a band of ink, and the bar in the corner has changed what it measures: `100 m` over 75 px, against `200 m` fitted. It is framed on the creek and the lower farm on purpose -- at this scale the staircase along a watercourse is the grid making a claim about a feature, while open grass is only colour. 09:00 on a blue day: wind 6 km/h, grass at 21%, none of the crew's 520 m spent, nothing alight, so nothing in the frame is a mark anybody made](docs/zoom.jpg)
![The morning the season ends, with its third afternoon picked out. Burnt ground is one grey and the ledger's `day 1: 283 ha`, `day 3: 424 ha` says nothing about where either went, so **The mornings** -- beside **New season**, and only once the season is over -- puts one afternoon's ground in the fire's own colour and holds the rest back. The amber country is what the norsequaller morning took, the grey below it is what the first afternoon took, and tapping the button walks the week in order. The sentence over the map is the model's own arithmetic, not a caption written for the picture: `Nothing left standing, and nothing left to burn.` At 12:59 the air is a NE at 31 km/h with the dead grass at 6 per cent, none of the crew's 520 m was ever spent, and the scale bar still reads `200 m` over 44 px](docs/season.jpg)

## What to look for

1. **The strip under "The day" is the forecast the fire is actually given**, not decoration: wind speed, wind direction and dead-fuel moisture, with a line at the hour you are in and a dashed one at the hour the grass gets dry enough that damp stops slowing the fire. The line you could get away with at 09:30 is not the line that holds at 14:00.
2. **The same forecast, read off the ground.** Press **The wind on the ground** and the country answers with the multiplier the front will actually pay -- quiet at nine o'clock (the head is 1.8 times the back) and decisive by the afternoon (5.7 at half past twelve, 7.2 at half past two). **91 per cent of the carrying country trades sides between 12:30 and 14:30**: the face you could stand on at eleven is the face the fire runs up at two.
3. **The strip changes shape when the air does, so read it before you cut anything.** On a **norsequaller** the amber curve is already high at nine, the dry-hour line has moved two hours earlier to **12:00**, and the wind collapses after four -- the ground the fire has been running away from all day is downwind of it by evening. On an **inversion** the amber line barely leaves the floor and the dashed line is gone, because the fuel never gets dry enough for damp to stop mattering.
4. **The smoke is the forecast, already happened.** Every parcel sits where the air has carried it since the hour it left the ground, integrated from the wind the fire was feeling at the time. The column leans the way the air is moving, its densest end stands over the head, and a bend in it is the day turning. Light a backburn at eleven and watch which way it lies down.
5. **One cell, then two.** Set 15 m, drag a line right across the valley north of the creek, press `12×`, and read the far side. Then do nothing but make the line 45 m wide. The flame length on board is the number you are about to need, because the rule that decides both is 1.5 flame lengths.

## Honest limits

- **Embers are in the model and rare on this day.** Brands lift above an 8 m flame in a real wind: 39 lifted and 533 ha beyond in an hour on a 2 km front at 40 km/h, against the **5 lifted and 2 catching** that the day this page plays counts. A cleared ring is not a promise; you would not spend the shift on it either.
- **15 m cells.** A line is one or two cells wide because the map is 220 × 150, so a 45 m break is exactly three cells. Steps are chopped against the fastest front in the grid, so no frame can push a fire through a break it should have been stopped by.
- **A cooled cell is an ended burn, not a wet one.** The mop brings forward the transition a cell would reach on its own: the stock is spent and the ground is black to a front and to tomorrow's lightning. That is why a cooled edge holds on day 2 rather than needing doing again.
- **The plume is the near field, and it leaves the map.** A parcel lives 95 to 175 seconds -- up to 1.7 km of ground -- so a good third of any column is drawn past the edge, and over burnt forest the pale ash is nearly the tone of the column. It is drawn from the wind and adds no physics: no buoyancy, no column height, no rain-out, about ten degrees of cross-wind spread.
- **A flame length is a mean.** Byram's `L` is a mean over the flame's life and depth, drawn here as a height. The raggedness on the front is decoration; the number behind it is not.
- **The firelight is one tap and two numbers, not radiation.** A cell's flame spread over an inverse-square neighbourhood of two cells, with the gain chosen so the sun-lit belt does not clip where the front runs. Measured at 1280x800: 14.0 ms a frame without the pass, 15.6 ms with. No atmosphere, no view factor, no shadow.
- **Three figures stay with the present while the map is in the past.** Head fire, flame length and the line width that would hold it are the live model's, because a cell's flame is measured while it burns and dropped when it cools. The hour, the wind, the damp, the crew and the hectares do read back.
- **The read-back claims a position and nothing else.** It lays a flat amber wash where the front was and switches flame, light and smoke off rather than inventing their values. `tests/readback.test.mjs` finds **0 of 33,000 cells** disagreeing between two identical afternoons.
- **The valley is the same for everyone.** One anchored integrator advances the afternoon -- 10 s ticks from 09:00, whatever the frame rate -- so the same seeds give the same 283 ha on day one and the same 707 ha by the end of day two whether the day is stepped by the hour or a tick at a time. Nothing is written to storage. Doing nothing still costs two of the three places.
- **The look ahead is the model, run early, and it is priced.** One press runs thirty minutes of a copied valley. It stops when the afternoon it copied stops -- at dusk because the forecast does, or at the last flame on an afternoon you have already held, which is a different answer and is worded as one.
- **The view has two doors, and a keyboard has neither.** Moving inside the window takes two fingers or `Shift`-drag: the arrow keys belong to the page, and taking them for the map would trap a reader who came down to read the explainer. The `+`, `-` and `Fit` chips are the same door on every device.
- **A 640 px-tall phone does not show everything at once.** Measured at 390x844 against a fold of 844: the valley ends at 423, the tool card runs 587-821, and the hour's verdict starts at 830 -- two lines on the first screen, the rest a flick away. At 360x640 the verdict does not begin until 809.
- **The wind layer paints a bearing the front cannot travel in.** The field samples the climb along the wind's own bearing, with elevation read bilinearly, while the front may only travel in eight directions. On a face between two of them the layer states a number the front will round -- the same `exp(3.7 tan theta)` either way, and the pair is asserted against each other (field x2.10, front x2.00 on a 20 per cent face).
- **The wind layer's numbers are clamped where the front's are.** `exp(3.7 tan theta)` saturates at x10 and x0.30 because that is what the model pays, so the map understates the steepest ground on purpose: this valley's steepest carrying face is `tan 0.85`, where the unclamped law would say x23.5. The picture is wrong about the number and right about the fire.
- **Blank on the wind layer means nothing to carry, never slow.** Bare rock, a cut line, and any cell alight or burnt *at the hour being drawn* are absent from the field: 1,732 cells are nil in a read-back of half past twelve and 12,482 by the time the afternoon is spent, on the same ground.
- **The wind layer is as strong as the wind, not as you are.** Its opacity runs with `tanh(speed/5)`, so at 09:00 (6 km/h) the largest change anywhere is 11 units of luma and by 14:30 (35 km/h) it is 46. At nine the head is 1.8 times the back, so the quiet picture is the true one.
- **The three kinds of air are authored, not forecast.** A blue day, a norsequaller and an inversion are three shapes a hot afternoon can take, written down as curves. None is initialised from your weather, and **let the season deal** is a fixed alternation from the day's number, not a draw.
- **Day 1 is always the blue day**, under every season kind: it is the day every figure here was measured on and every golden frame baselined against. `tests/weather.test.mjs` pins the whole blue curve -- 49 hours and 49 forecast samples against a fixture captured before regimes existed, 392 figures, worst difference 0.0.
- **A norsequaller is capped by the published table, not by the weather.** Its windiest felt minute is **39.1 km/h**, against the **40 km/h** the head-fire table ends at, and the assertion binds the *felt* wind because the gusts are what the front is multiplied by. A real one at 50 or 60 km/h would print a rate of spread outside the band this page claims to sit inside, and this model does not say it.
- **An inversion has no dry hour, and the page says so without inventing one.** Its strip has no dashed marker and the sentence under it is a different sentence. One of the three afternoons therefore has no "cut before this hour" advice to give.
- **The season has no summit, and the close says so rather than promising one.** The verdict states places standing and the share of the country still carrying stock, with no best word: a probe over eighteen played seasons found no policy ending better than **1 of 3 places and 9% of the country**, and felling all three places bare costs **405 m of a 520 m shift**. Somebody is given up before the first lightning strike lands.
- **Not a forecasting tool.** Nothing is initialised from your weather or your country; the fuel loads, the crown threshold and the ember rule are set to the ranges the published accounts give rather than to a site.

## Running it

`index.html` is the file to open — one file, no network, nothing to install. It opens from disk, from a static server, or from a sandboxed preview pane with no origin.

```sh
python3 -m http.server -d . 8000   # then open http://localhost:8000/
```

## Building and testing

Everything comes from one pinned nixpkgs revision: node, esbuild, Playwright and Chromium. There is no `npm install` step and no browser download.

```sh
nix develop                              # node, esbuild, Playwright, Chromium, git
node tools/build.mjs                     # src/ -> index.html (one file, ~150 KB)
nix flake check --print-build-logs        # parsing, the spread law, is index.html current?
bash tools/check.sh --browser             # ...and the built page in headless Chromium
```

`tools/check.sh` is the whole acceptance checklist, and CI runs exactly those two commands. Nothing in it skips: a layer whose runtime is missing fails rather than reporting green, and the browser layer refuses to run against a stale `index.html` so that nobody can record a baseline from a page that is not the one being shipped.

The browser layer asserts what a visitor would notice, through the bundle rather than the module — including that a real pointer drag cuts ground and spends crew, that the four numbers on the board are the model's own, and that a day you do nothing about costs two of three buildings. Nine frames are baselined against `tests/golden/`: 09:00, 13:30, and the same morning with chalk on the mill's ring, each at desktop (device pixel ratio 1) and at an Android phone in portrait and in landscape (2.75).

```sh
UPDATE_GOLDEN=1 bash tools/check.sh --browser   # record new baselines -- then look at every one
BROWSER=firefox bash tools/check.sh --browser   # Firefox; frames are named by engine in failures
```

The figures above are painted by `node tools/capture-docs.mjs` through the same state seam the goldens use: the desktop and the two phone framings at 13:30 on the day the sky lit, and the three map-only figures -- `docs/thumb.png`, the card this repository nominates for the organisation's front page, `docs/plume.jpg`, on a fire the torch lit, and `docs/zoom.jpg`, the same valley at five times the fit -- are the ones a reader is most likely to open first, along with `docs/season.jpg`, the morning the season ends with one afternoon picked out. Each one prints the readout it was painted at, so the captions are quoted from the run rather than remembered by whoever wrote them. The card is 12:30 and not later because the front page embeds its cards and caps one at 56,000 bytes; this one prices at 52,684 B with the wall's own cutter, which prints the figure on every build, so the budget is a number the wall checks rather than one this README has to keep. The minute was picked on 2026-12-06, when the whole day priced within about 1.7 KB of the shipped frame and the encoder turned out to charge for the ground rather than for the fire; 12:30 stays for what it shows, not what it costs. Run the tool after anything a reader would see changes, or the README ends up describing a page that no longer exists.

## Source

| File | What lives there |
| --- | --- |
| `src/world.js` | the valley: elevation, fuel, sites, the creek, the three homesteads. Deterministic from a seed. |
| `src/weather.js` | the day's wind and moisture, the forecast strip's samples, and the air's cumulative path -- the integral the plume is drawn from. |
| `src/fire.js` | the front. One heat integrator per cell, radiant throw across gaps, crowning, brands. |
| `src/day.js` | the crew, the tools, the buildings, the sentences the page says. |
| `src/paint.js` | relief, contours, ash, flame, firelight, smoke, labels. Reads the model; adds no physics. |
| `src/foresight.js` | the look ahead: a copy of the valley, the same `advance`, the front it arrives at. |
| `src/readback.js` | an hour of the afternoon, stood back up out of the fire's two stamps per cell. |
| `src/app.js` | the loop that keeps the timestep honest, one gesture vocabulary, the readout. |
| `tools/build.mjs` | esbuild into one file with the CSS and the page in it. |
| `tests/fire.test.mjs` | 35 assertions that the front obeys the numbers the page prints, and that the wind the map paints is the wind the front takes. |
| `tests/foresight.test.mjs` | that the look is the afternoon: the same 30 min on a copy reaches the same cells, and cannot burn anything. |
| `tests/readback.test.mjs` | that the replay is the afternoon: cell for cell, at every sampled minute of it. |
| `tools/browser-check.mjs` | the built page, three viewports, six golden frames. |

Sources of the published figures: the [Vesta Mk 2 user guide](https://research.csiro.au/vestamk2/wp-content/uploads/sites/443/2021/12/Vesta-Mk-2-users-guide-2021_a.pdf) for the rate-of-spread band, and the [Rural Fire Fire Danger Class criteria page](https://www.ruralfireresearch.co.nz/__data/assets/pdf_file/0010/63964/43200-FireDangerClassCriteria.pdf) for Byram's intensity and flame length.
