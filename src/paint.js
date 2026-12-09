/*
 * The valley, drawn.
 *
 * Two layers, because they answer different questions and change at different rates.
 *
 * The ground is a 220 x 150 field of elevation and fuel, which is far coarser than any
 * screen. It is painted into an image at its own resolution and scaled up with the
 * browser's bilinear filter, so the relief reads as a continuous slope rather than as a
 * grid of tiles -- which is the difference between a map and a mosaic, and the whole
 * reason the ground is not drawn as rectangles at device resolution. Fuel colour is
 * interpolated the same way, so a boundary between heath and forest is a soft transition,
 * as it is on the ground.
 *
 * Everything that moves is drawn crisp on top of it at full device resolution: the fire,
 * the smoke, the houses, the brush cursor. A visitor cutting a line has to see the edge
 * of the line they cut, not a blur where a cell used to be.
 */

import { CELL, CONSUMABLE_LOAD, FUEL, SUN, normalOf } from './world.js';
import { BURNING, BURNT, buildTable, windAssist } from './fire.js';
import { stateAt } from './readback.js';
import { HAND_FLAME_MAX } from './day.js';
import { airTravel } from './weather.js';

/** How black the ash left behind is, per fuel: the load, times the fraction a front
 *  actually burns off. Grass gives up 95 per cent of a light load and leaves a pale ash;
 *  forest burns down 3.9 kg/m2 and leaves the ground blackened with the charcoal that
 *  survived. Both tables belong to the spread law, so the scar is drawn from what the fire
 *  ate rather than from a paint choice. */
const ASH_TONE = (() => {
  const max = Math.max(...CONSUMABLE_LOAD);
  return CONSUMABLE_LOAD.map((kg) => 1 - kg / max);
})();

/** Per-fuel colour, and the tints that make the same fuel read differently on a cold
 *  south face and a hot north one. These are the colours of the country in February, not
 *  of a palette: cured grass gold, heath grey-green, dry forest dark, rock pale, and burnt
 *  ground the grey of ash. */
const FUEL_COLOUR = [
  [162, 152, 134], // barren: rock and scree, the palest thing in the valley
  [212, 190, 100], // grass: cured gold
  [126, 140, 120], // heath: grey-green, and deliberately cool rather than a dimmer gold
  [58, 82, 64], // forest: dark, and dense enough to look it
];

/** Why these four and not the set they replace: the key says "colour is fuel", and a reader
 *  holding that key could not find the fuel. Sampling every cell centre out of the painted
 *  canvas at 1280 and assigning it to the nearest of the four drawn class means -- a machine
 *  version of the one thing the key asks of a reader, and the same test for every candidate --
 *  the old set got **57 per cent** of the 33,000 cells right (heath 15, barren 22, grass 56,
 *  forest 78). These four get **78** (heath 49, grass 73, barren 34, forest 96), and most of
 *  that is the shallower hillshade below.
 *
 *  The heath was the failure, and a mid-tone between a brighter grass and a darker forest
 *  cannot be fixed by being a mid-tone: what moved it (15 -> 49) was a second channel, cool
 *  where the grass is gold, which is also what heath looks like from the air once the grass
 *  around it has cured.
 *
 *  Held against the other thing this palette was picked for (see the note below): the same
 *  frame measures mean 116, median 102, p25 79, against 112, 99, 76 for the set it replaces.
 *  Separability was not bought with a darker map, and a candidate at 80 per cent and mean 105
 *  was refused for exactly that reason.
 *
 *  `barren` is the one place a number was overruled by the frame. A cold pale grey,
 *  [168, 174, 174], scored 79.0 overall and kept rock and heath 25 apart where these sit 10
 *  apart -- and at 1280 it put blue-white blobs all over the valley floor that read as cloud
 *  or standing water, neither of which is on the key. Warm grey scores a point lower and reads
 *  as ground. Rock is 5 per cent of the valley and the pair it trades with is heath, which is
 *  28.5 m of crew rather than nothing; a picture nobody believes scores nothing. */

// The three vegetated tints were lifted together on 2026-12-06. Forest is 47 per cent of
// the valley by cell count -- measured out of `makeWorld`, not guessed -- and at the old
// [42 68 47] a 12:30 frame of the whole map measured mean luminance 71.0 with its darkest
// quarter below 45: half the country was near-black whatever the sun was doing, and at the
// front page's card size the map read as a dark field with a small bright mark in it. The
// same frame with these four measures mean 80.8, median 72 where it was 58 and p25 at 55,
// with the bright end untouched (p95 145 to 159). The fire is now bright because it is a
// fire, not because everything around it is night.

// Water reads as a dark ribbon at this scale, not as a blue line: a bright blue one over
// gold grass is the loudest thing on the map and it is one cell wide.
const WATER = [30, 50, 62];
const CUT_COLOUR = [154, 126, 92];
// The look-ahead's two cold tones. Everything the fire has actually done on this map is warm,
// so a forecast has to be visibly the wrong temperature before it can be trusted as one. The
// wash is the duller of the two because it lies over ground that is still standing; the front
// band is the bright one because those cells are the set the run actually reached.
const FORECAST = [214, 251, 255];
const FORECAST_WASH = [96, 190, 220];
// Chalk, not line. A proposed line is the saw's geometry with none of the crew behind it yet,
// so it borrows neither the line's tan (that means *cut*) nor the forecast's cyan (that means
// *burnt*): it takes the colour of a mark somebody made on the map, dithered one cell in two so
// that a pencil line and a cut line cannot be confused at a glance -- which is the one mistake
// this layer could get away with making, and must not.
const TRY_COLOUR = [240, 238, 226];
// The other half of the hatch. Chalk alone is a pale mark, and the two fuels a line gets
// planned across are pale grass and dark forest: drawn in one tone, the mark disappears into
// whichever of them it is standing on. So a chalked cell alternates bright and dark, and the
// boundary of the whole proposal is stroked at screen resolution on top.
const TRY_SHADE = [22, 20, 17];
// How far the plate may move when it goes looking for a clean patch of picture, in CSS pixels.
// One twelfth of the smallest plate: fine enough to slip a label, coarse enough that the whole
// search is a few thousand rectangle overlaps once a frame, only while the plate is up.
const PLATE_SLIDE = 12;
/** The two answers the ground gives the wind, and the two reasons the picture has both.
 *
 *  A face the wind is driving a fire up runs up to ten times the flat rate and gets lit; a face
 *  it is driving a fire down runs at a third and gets shaded. Drawn that way -- light and dark,
 *  composited with `overlay` -- rather than as two coloured tints, because the layer has to sit
 *  on gold grass and near-black forest in the same view and a *tint* only shows on one of them:
 *  an amber wash at the strength that reads on grass was measured to leave the forest untouched,
 *  and a pale one that reads on both lay over the valley like weather, which is the failure mode
 *  the key under the map exists to prevent. Light and dark keep the ground's own hue, so the
 *  key's claim that colour is fuel survives the layer, and the eye gets the one thing it can
 *  actually read off a shaded relief map: which way the light -- here, the wind -- is coming from.
 */
const ASSIST_FAST = [244, 228, 200];
const ASSIST_SLOW = [36, 46, 58];
// Ash, not charcoal. Ground that has burnt is a pale grey-brown, and painting it near-black
// turned the aftermath into a silhouette: at the old [52 45 40] the whole burnt bank sat
// within 20 of 255 of the page's own background, so the country the fire had spared -- the
// thing a player is looking at when they read what the day cost -- was the least legible
// part of the map.
//
// The key was re-picked once the ash started being lit like the ground it covers. Measured
// on the 16:30 desktop frame over the [88 80 72] key: the shaded ash came out at mean
// (100 101 98) against (59 81 62) for the fuel underneath, which is the same luminance --
// 72 against 72 -- so a burnt forest was no brighter than the forest it replaced and the
// aftermath stopped reading as aftermath. This key puts it about 40 per cent above.
//
// It was lifted again the same day the fuel tints were lifted, which is the same failure
// arriving from the other end: the browser layer holds ash to at least 1.25x the mean luma
// of the very cells it burnt, and with the standing country at 83 the ash measured 97 -- a
// ratio of 1.17, which is the aftermath quietly stopping read as aftermath again. Here it
// measures 108 against the same 83, or 1.30. Ash follows the ground up or the cost of a
// lighter map is paid in legibility.
//
// And then the guard was split by fuel class, which found the other half of the same bug:
// one ash colour is one tone, and the fuel it has to separate from runs from cured gold
// (luma about 171 lit) to dark forest (about 74). Measured on the 424 ha frame this tone
// separates from the forest it ate by 1.48x and from the grass flat it ate by 1.01x -- a
// burnt paddock was simply not on the map. `MAP_STYLE.ashGain` scales it per class, so the
// uplands keep this pale ash and the flats and heath go to char instead.
//
// Cool and a little darker than the [140, 130, 116] this replaces, on the day-4 frame where
// three days of burning have taken the left half of the valley. There the old tone read as
// weather -- a warm, speckled fog lying over the country, with the map's colour going out of
// it -- and this reads as a surface with an edge. The warmth came out of the same [1, 0.98,
// 0.94] per-channel multiplier as this line, now [0.94, 0.97, 1.05].
const BURNT_COLOUR = [124, 122, 118];
/** How much of the consumed fuel stays visible in the ash. See `buildBase`.
 *
 *  Raised from 0.2 with the tone above, on the same day-4 frame: at a fifth the burnt half of
 *  the country is one tone, and at two fifths the bands and paddocks that burnt are still
 *  legible inside it, which is the structure the reader has just learned to see on the living
 *  map. Measured on the 424 ha afternoon frame the scar now separates from every fuel it
 *  crossed -- forest 1.46x, heath 1.35x, grass 1.34x against the 1.25x the check holds -- and
 *  keeps 0.58 of the same ground's luma range across the slope, against that check's floor of
 *  half. The relief term in `buildBase` is what pays for the second number. */
const ASH_FUEL_MEMORY = 0.4;

// A green flush where the creek keeps the grass alive into February.
const GREEN_FLUSH = [146, 168, 98];

/**
 * Ground that is alight with the flame down, in the colour it glows.
 *
 * The model has always had this state and the picture has always hidden it: a cell keeps
 * `BURNING` for the whole of its burn time while its flame column dies in the first tenth of
 * it, so nine tenths of a grass cell's life was drawn as standing, unburnt gold, with smoke
 * coming out of it. It is also the exact state the mop works on, so a player could not see
 * what the tool was for. Exported because the key under the map swatches the same claim.
 */
export const EMBER_COLOUR = [236, 92, 26];

/** The ground colours as CSS strings, for the key under the map.
 *
 * The key shows the colour a fuel is actually painted in and the price `cutCostMetres`
 * charges for it, so a visitor who cannot remember which green is which has one place to
 * look -- and neither number is typed out a second time. A key written from memory drifts
 * from the map the first time a colour is nudged, and then it is worse than no key.
 */
export const MAP_COLOURS = {
  grass: `rgb(${FUEL_COLOUR[FUEL.GRASS].join(' ')})`,
  heath: `rgb(${FUEL_COLOUR[FUEL.HEATH].join(' ')})`,
  forest: `rgb(${FUEL_COLOUR[FUEL.FOREST].join(' ')})`,
  barren: `rgb(${FUEL_COLOUR[FUEL.BARREN].join(' ')})`,
  cut: `rgb(${CUT_COLOUR.join(' ')})`,
  creek: `rgb(${WATER.join(' ')})`,
  ember: `rgb(${EMBER_COLOUR.join(' ')})`,
  // In this table rather than inline in the key so the swatch is the colour the map draws.
  forecast: `rgb(${FORECAST.join(' ')})`,
  tried: `rgb(${TRY_COLOUR.join(' ')})`,
  assist: `rgb(${ASSIST_FAST.join(' ')})`,
  assistSlow: `rgb(${ASSIST_SLOW.join(' ')})`,
};

/** Where a read-back puts the front: the page's own amber, `--ember`, laid on as a wash.
 *
 *  It used to be cream, and it was chosen so as not to look like fire. Both halves of that were
 *  wrong in the same way. Measured on the settled day it is the only marker on the map, cream at
 *  0.92 over standing grass comes out at about [240 230 210] against ash at about [235 232 222]
 *  -- the marker for the front and the mark for the ground it had already eaten were the same
 *  colour to within a couple of levels, so the picture the whole feature exists to show was
 *  invisible. A flat amber at a third is unmistakably a tint rather than a flame, and it keeps
 *  the one claim the replay is actually entitled to make: which cells stood alight at that hour,
 *  and nothing whatever about how tall their flames were. The flame sprites, the ground they
 *  light and the smoke they loft stay switched off, because those three are drawn from a figure
 *  the history does not hold.
 */
export const REVIEW_COLOUR = [232, 161, 60];

/** The ember: one low glow per cell of burnt-out-but-still-hot ground, with no hot core --
 *  a flame sprite dimmed is still a flame, and the whole point is that this one is not. */
function emberSprite(radius) {
  const c = document.createElement('canvas');
  c.width = radius * 2;
  c.height = radius * 2;
  const g = c.getContext('2d');
  const rgb = EMBER_COLOUR.join(',');
  const grad = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
  grad.addColorStop(0, `rgba(${rgb},0.62)`);
  grad.addColorStop(0.55, `rgba(${rgb},0.26)`);
  grad.addColorStop(1, 'rgba(74,16,2,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, radius * 2, radius * 2);
  return c;
}

/** Below this many alight cells, the map says where the fire is.
 *
 *  The morning is the hour a hand crew can still put a fire out, and at eleven o'clock that fire
 *  is eleven cells -- a forty-pixel glow in a valley eight hundred across, which is not a thing
 *  anybody can be asked to hunt for. The ring goes away by itself once the front is too big to
 *  miss, which is the same fact seen from the other side. Sixty cells is about a third of a
 *  hectare and about nine cells across: still small enough that finding it is the whole game. */
const FINDABLE_CELLS = 60;

const SMOKE_LIMIT = 340;
/** Burning cells per puff of smoke.
 *
 *  A puff every ten cells of front, born two cells wide, put a separate dot on the map every
 *  fifteen metres and read as grain on the lens; more of the same small sprites did not fix
 *  it, it only made more dots. This is fewer puffs, born wide enough that their neighbours
 *  overlap, which is what a fire front actually presents at this scale: a wall with a ragged
 *  top, not a row of chimneys. */
const PUFF_PER_CELLS = 4;
/** A parcel's width across the wind, in cells, at the moment it leaves the flame. */
const PUFF_BIRTH = 3;
/** How much wider (across the wind) and longer (along it) a parcel is at the end of its
 *  life than at the start, in cells.
 *
 *  Two different numbers on purpose, because they are two different things: turbulent
 *  diffusion puffs a parcel out equally in every direction, and the shear between the ground
 *  it is riding and the air above it drags it into a lens with its long axis downwind. Drawn
 *  as one number -- which is what the first version did, a single diameter -- parcels grew
 *  into their neighbours and the column had neither a leading edge nor a lean, and the whole
 *  plume moved a third of one per cent of the map. Stretched along the road it has come, the
 *  same count reads as a column streaming off the head. Nine cells of
 *  cross-wind spread over a parcel's life is the near field of a real column opening out: a
 *  plume is roughly a ten-degree cone, so two kilometres down it is a third of a kilometre
 *  wide, and a column that never widened was a pipe, not a plume. */
const PUFF_CROSS = 9;
const PUFF_STRETCH = 15;
/** A parcel's life in simulated seconds.
 *
 *  Two to three minutes, which at the afternoon wind streams the column one-and-a-half to
 *  two kilometres downwind -- about a third of the map. Real smoke crosses the whole
 *  valley in minutes and leaves nothing to look at; this is the near field of the plume,
 *  the part that tells you where the fire is and which way it is going, and it is the part
 *  a map at this scale can actually show. */
const PUFF_LIFE = [95, 175];
/** Its own opacity, and the two shapes around it.
 *
 *  Measured against the same frame with the puff list emptied: at the shipped values the
 *  plume moved 0.35 per cent of the map by more than eight units of luma, and a column that
 *  changes a third of one per cent of the picture is not a tell, it is a rumour. A crown
 *  fire four hundred hectares across puts up a column you cannot see the ground through, so
 *  the near end is drawn opaque and the decay -- a power a little over one -- is what hands
 *  the valley back as the run stretches out.
 *
 *  The ramp in over the first sixth of a parcel's life is not decoration. Smoke at the cell
 *  it left is still below the anvil and belongs to the fire's own picture; by the time a
 *  parcel has been carried a hundred metres it has cleared the flames and can be as dense as
 *  it likes. Without the ramp the densest paint in the frame sat on the head and dulled it. */
const PUFF_PEAK = 0.55;
const PUFF_RISE = 0.18;
/** How many parcels of real smoke one drawn parcel is allowed to stand for.
 *
 *  The population is capped, so as a front grows past the cap the drawn plume thins -- which
 *  is the opposite of what a fire does, and made the biggest front of the day the one with
 *  the least smoke over it. A drawn parcel therefore carries the load of the parcels it
 *  replaced, and opacity is added the way light is actually stopped: a parcel that stands for
 *  three lets through the cube of what one would, not a third more of itself. The load is
 *  capped at three because past that the column stops being a picture of smoke and becomes a
 *  lid over the valley, and the valley is what the player is playing with. */
const PUFF_BUNDLE = 3;

/** How much steeper the light falls across the ground than the ground really is.
 *  A map of a valley with 30 m of relief across 2 km is a map of a flat plain unless the
 *  shading is exaggerated, and every one of them is: this multiplies the gradient used to
 *  draw, and nothing else. `fire.js` reads the true slope out of `world.elev` and never
 *  sees this number. */
const RELIEF_EXAGGERATION = 2.6;

/** Contour interval, metres. Every 20 m over the 340 m of relief this valley has, with a
 *  heavier line every fifth, which is what a topographic map does and why one reads at a
 *  glance: the shading says which way the ground falls and the lines say how steeply, and
 *  the eye gets the ridge without having to be told. These are drawn from the same
 *  `world.elev` the slope term of the spread law integrates, so the ground you can read is
 *  literally the ground the fire is running over. */
const CONTOUR_METRES = 20;
const CONTOUR_EVERY = 5;
const CONTOUR_INK = 0.22;
const INDEX_INK = 0.4;

/** Per-pixel brightness variation, as a fraction. Dry grass is not one colour at 5 m, and
 *  an interpolated field without any grain looks like a photograph out of focus rather
 *  than a map of a hillside. */
const GRAIN = 0.095;
// Ash is a surface with something standing in it, not a colour laid over the ground: the
// speckle is the charred litter and the black stems left after a crown fire, and it is the
// reason the burnt country reads as ground at all. Measured on the 19:00 desktop frame -- at
// the fuel layer's own grain the burnt half of the valley has the statistics of weather
// (smooth, desaturated, low contrast, bright) and looks like cloud lying on the hills.
const ASH_GRAIN = 0.15;

/**
 * The look of the ground, gathered into one object.
 *
 * Every field here was a literal buried in the code below, which meant that choosing a
 * look meant editing the source once per candidate and rebuilding between each. They are
 * fields now so that a sweep can paint several valleys in one browser session and the
 * judgement can be made on the pictures side by side -- the method `knowledge/method.md`
 * asks for when a quantity has area. The shipped page never writes to this; it is the
 * painter's defaults and the seam the sweep uses.
 */
const MAP_STYLE = {
  /** Cells across which *standing fuel* is averaged at a class boundary. Zero.
   *
   *  The argument for blending was made at length here, and it was a good one: a class
   *  changes at a cell edge because the grid is 15 m and the spread law needs one load per
   *  cell, vegetation does not change on a 15 m line, and painting the model's boundary
   *  exactly where the model puts it claims a precision the model does not have. What the
   *  argument missed is what a box blur of radius one cell actually does. It does not soften
   *  the boundary; it repaints the inside of every bordered cell with its neighbour's
   *  colour, up to a third of the map's area, and it does so symmetrically -- so a dark
   *  forest cell touching pale heath is painted paler than forest. On the screen that is not
   *  an edge, it is a glow, and every patch on the map wears one: the reason the valley read
   *  as an airbrushed photograph rather than a map was never the step, it was the bleed.
   *
   *  A one-cell blend also claims more indecision than the model has. The model says this
   *  cell is heath and the next is forest; a blend painted across three cells (45 m) says the
   *  boundary is somewhere in a 45 m band, which is a vaguer map than the one the fire is
   *  actually running on -- and the front crosses that edge cell for cell, minute for minute.
   *
   *  So the fuel is painted as what it is, cell for cell, and the ambiguity the blend was
   *  trying to express is handed to the boundary hairline below, which says *here*, in one
   *  device pixel, the same way a cadastral map says it. Measured with the key-only reader in
   *  `tools/browser-check.mjs` on the arrival frame: 85 per cent of cells land on their own
   *  class mean on a desktop and 84 on a phone, against 80 and 79 with the blend on, and one
   *  of the four classes moves 16 points. A box blur was costing the map the very legibility
   *  it was painted for. */
  fuelBlend: 0,
  /** Cells across which *ash* is averaged at the edge of what has burnt. One.
   *
   *  The blend stays where it was right. A fuel boundary is a fact the model holds cell for
   *  cell; the edge of a fire is a curve the model reached by walking a front through the
   *  grid, and the cells along it burnt minutes apart. Averaging the ash across one cell is
   *  what makes that edge read as a scorched boundary rather than a staircase of tiles, and
   *  there is no hairline to take over the job: what burnt is already legible in the classes
   *  above it, and a burnt valley outlined in polygons is a map of last week. */
  ashBlend: 1,
  /** Fuel-class boundaries, struck as a hairline at device resolution.
   *
   *  This was a band painted into the ground bitmap, `fuelEdge` field pixels either side of the
   *  cell line, dark on bright ground and pale on dark. The pale half is what it bought: at
   *  `fieldScale` 3 and a device pixel ratio of 2 a ±0.6 band is 3.6 device pixels wide, so
   *  every polygon -- the four fuels, and every one- and two-cell band among them -- wore a fat
   *  light rim. At 1280 that is not an edge, it is a halo, and it is most of why the valley read
   *  as a mosaic of tiles rather than as country.
   *
   *  So the boundary goes where the contours already live: one device pixel, stroked above the
   *  ground and below the ash, which is the division this file already draws -- a soft surface
   *  under crisp ink. The lattice stops being painted twice over, and the line that survives is
   *  thinner than the blend it replaces, so the four colours keep their interiors to themselves.
   *
   *  What the rim bought, measured: nothing. The key-only reader scored 80 per cent on a desktop
   *  and 79 on a phone with it, and 85 and 84 without it. The old note here claimed the rim
   *  raised that reader's score, and the number it quoted was paid for by the mechanism -- a rim
   *  of +140 red laid on pale rock sits *inside* the band that test samples for a pale class, so
   *  it brightened the measurement rather than the patch.
   *
   *  `fuelEdgeMinCell` is the other half of the fix, and it is earned at the narrow end: at
   *  320 px of glass a 15 m cell is 2.71 device pixels, and the hairlines on every boundary make
   *  a net that buries the four colours -- that picture, not a guess, sets the floor. A 360 px
   *  phone is 4.22 device pixels per cell and reads as a boundary line, and the 390 px one is
   *  4.6. Below the floor the colour step is the boundary and no line is drawn: a line nobody can
   *  resolve is noise laid over the country it describes.
   *
   *  Read that as a density, not as a device, because it costs the plain laptop its line too. At
   *  a ratio of 1 the valley is 3.32 device pixels per cell and no hairline is drawn there, and
   *  that is the judgement off the two pictures rather than an oversight: at 3.32 the lines make
   *  the country busier without making one patch easier to place, and the one- and two-cell pale
   *  specks -- bare rock, the narrow heath bands -- go from colour to dark grit. A ratio of 2 on
   *  the same window is 6.65 and takes the line gladly. */
  fuelEdgePx: 1,
  fuelEdgeInk: [14, 12, 10, 0.42],
  fuelEdgeMinCell: 4,
  /** The two terms of the hillshade: `floor + gain * (normal . sun)`.
   *
   *  Shallower than the 0.58/0.95 this shipped with, which cost 0.41x to 1.53x of the fuel's
   *  own colour -- a wider band than the gap between any two fuels, so the slope was painting
   *  over the fuel: the within-class spread was 39/57/45/26 luma against a between-class
   *  distance of 26 to 137, and the nearest-mean test above measured 57 with this shading and
   *  74 with this shading alone. Relief is not lost, it is handed to the contour lines, which
   *  are drawn at device resolution and stay crisp; what is lost is a sunlit heath cell being
   *  as bright as a shaded grass cell. */
  shadeFloor: 0.8,
  shadeGain: 0.45,
  /** Scales the height and dryness tint, which is the map's large-scale warm-to-cool ramp. */
  altTint: 1,
  /** Ash lightness per fuel class, multiplied against the tone the load already gives it.
   *
   *  A burn has to read as aftermath on every fuel it crossed, and one ash colour cannot do
   *  that against a fuel range from cured gold to near-black forest: measured on the 424 ha
   *  frame, pale ash separates from the forest it ate by 1.48x and from the grass flat it ate
   *  by 1.01x -- a burnt paddock was invisible. Swept class by class rather than globally,
   *  because a global gain trades one class's legibility for the other's. */
  ashGain: [1, 0.78, 0.62, 1],
  /** Standing-fuel grain, as a fraction. A blend takes the crispness out of the surface
   *  along with the hard class edge, and this is what puts the surface back. */
  grain: GRAIN,
  contourInk: CONTOUR_INK,
  indexInk: INDEX_INK,
  fuelColour: FUEL_COLOUR,
};

/**
 * The light a front puts on the ground around it.
 *
 * A 16 m crown run is a bright object and a 4 m grass fire is not, and until now the map said
 * that only inside the flame sprites: the grass one cell from a crown fire was exactly as dark
 * as the grass on the far side of the valley, which is the one thing a fire does that the
 * picture left out. This is one additive pass at cell resolution -- every burning cell
 * contributes the flame length the model computed, spread over its neighbourhood with an
 * inverse-square falloff, blitted up with the filter on so what arrives is a field rather than
 * a grid of tiles.
 *
 * One quantity goes in, and it is not the painter's: `fire.flame`, in metres, the same number
 * the readout quotes and the flame sprite is sized by. The two knobs below are how far that
 * light is drawn and how bright it lands, and the browser layer asserts both halves of the
 * claim -- that a front lifts the ground beside it at all, and that a crown run lifts it more
 * than a grass fire does.
 */
const FIRELIGHT = {
  /** Cells: the neighbourhood one flame is drawn across. Two cells is 30 m of ground, which is
   *  roughly how far the light of a crown run reaches a person standing next to it. */
  reach: 2,
  /** 8-bit per metre of flame, before the falloff and before neighbouring flames add up.
   *
   *  Measured on the 14:00 head, on unburnt ground one cell (15 m) from a flame: a crown run
   *  lifts it by a median of 12 luma and a grass fire by nothing worth naming, the lift is 5 by
   *  30 m and gone by 45 m. Two considerations set the number. Low enough that the cured-gold
   *  belt -- already near 180 luma in the sun -- does not clip into a pale blob where the front
   *  runs through it, which is what a first try at 3.2 did; high enough that the effect is
   *  several times the ~5 luma the eye notices, so the front is the warm thing on the map. */
  gain: 2.0,
  /** Warm, and deliberately not the flame's own white: light spilled on grass is amber. */
  warm: [255, 150, 62],
};

/** `FIRELIGHT.reach` cells of inverse-square taps, built once: light is a sum over sources, so
 *  a flame near two others is brighter than a flame on its own and the buffer adds. */
const FIRELIGHT_TAPS = (() => {
  const r = FIRELIGHT.reach;
  const taps = [];
  for (let dy = -r; dy <= r; dy += 1) {
    for (let dx = -r; dx <= r; dx += 1) taps.push([dx, dy, 1 / (1 + dx * dx + dy * dy)]);
  }
  return taps;
})();

/** One radial flame sprite per decade of size, so a frame of 400 flames is 400
 *  `drawImage` calls of three cached bitmaps rather than 400 gradients. */
function flameSprite(radius) {
  const c = document.createElement('canvas');
  c.width = radius * 2;
  c.height = radius * 2;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
  grad.addColorStop(0, 'rgba(255,242,206,0.95)');
  grad.addColorStop(0.35, 'rgba(255,168,58,0.72)');
  grad.addColorStop(0.7, 'rgba(214,74,20,0.30)');
  grad.addColorStop(1, 'rgba(120,26,4,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, radius * 2, radius * 2);
  return c;
}

function smokeSprite(radius) {
  const c = document.createElement('canvas');
  c.width = radius * 2;
  c.height = radius * 2;
  const g = c.getContext('2d');
  // Pale and dense. Measured against the shipped map, a grey matched to the grass (118,
  // 108, 100) composited at a quarter alpha leaves the ground within four units of where
  // it started: the plume was being drawn and was simply the same brightness as the
  // country behind it. Light ash grey reads against cured gold and against dark forest,
  // which are the two ends the map actually has to work over.
  const grad = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
  grad.addColorStop(0, 'rgba(226,218,206,0.9)');
  grad.addColorStop(0.5, 'rgba(200,192,182,0.5)');
  grad.addColorStop(1, 'rgba(184,178,170,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, radius * 2, radius * 2);
  return c;
}

/**
 * Blend a per-cell colour field with its own neighbourhood, over `radius` cells.
 *
 * Two passes of a box kernel, edges clamped rather than wrapped so nothing from the far
 * side of the valley arrives at the near one. Deterministic, and it runs when the ground
 * is built -- once per cut, not once per frame.
 */
function blendCells(colour, cols, rows, radius) {
  const r = Math.round(radius);
  if (r < 1) return colour;
  const n = cols * rows;
  const across = new Float32Array(n * 3);
  const out = new Float32Array(n * 3);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      let sum = [0, 0, 0];
      for (let dx = -r; dx <= r; dx += 1) {
        const i = (y * cols + Math.min(cols - 1, Math.max(0, x + dx))) * 3;
        sum[0] += colour[i]; sum[1] += colour[i + 1]; sum[2] += colour[i + 2];
      }
      const o = (y * cols + x) * 3;
      across[o] = sum[0] / (2 * r + 1);
      across[o + 1] = sum[1] / (2 * r + 1);
      across[o + 2] = sum[2] / (2 * r + 1);
    }
  }
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      let sum = [0, 0, 0];
      for (let dy = -r; dy <= r; dy += 1) {
        const i = ((Math.min(rows - 1, Math.max(0, y + dy)) * cols + x)) * 3;
        sum[0] += across[i]; sum[1] += across[i + 1]; sum[2] += across[i + 2];
      }
      const o = (y * cols + x) * 3;
      out[o] = sum[0] / (2 * r + 1);
      out[o + 1] = sum[1] / (2 * r + 1);
      out[o + 2] = sum[2] / (2 * r + 1);
    }
  }
  return out;
}

const ZOOM_MAX = 6;

/** How far beyond the glass the ground raster reaches, as a fraction of the glass. A pan
 *  inside it moves painted paper; beyond it the frame paints a fresh window, which is the size
 *  of the screen whatever the zoom. A fifth was chosen against the cost of a rebuild: at a
 *  phone's 1073 x 731 device pixels it is about a third again as much ground as the glass is
 *  showing, which is one pass of the ground's law measured at 38 ns a pixel here: the window
 *  repaints in about 30 ms fitted and 55 ms at six times, and a pan inside the margin repaints
 *  nothing. The alternative -- no margin -- pays that for every pixel of a two-finger drag. */
const MAP_MARGIN = 0.2;

export class Painter {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    // The ash a burnt cell is drawn in takes its tone from the ground (see `buildBase`),
    // which needs the valley's own height range. One pass here rather than a min and a max
    // in a loop that runs every time the ground changes.
    let low = Infinity;
    let high = -Infinity;
    for (const h of world.elev) {
      if (h < low) low = h;
      if (h > high) high = h;
    }
    this.elevLow = low;
    this.elevSpan = Math.max(1, high - low);
    // The grain lattice: one hash across every third of a cell. This is a *physical* scale --
    // 5 m of ground to a speckle -- and not the raster's, so the same speckle lies under the
    // valley whether the glass is fitted to the whole of it or to eight cells of it. Zooming
    // stops short of inventing fuel texture the model never had.
    this.fieldScale = 3;
    // The ground and the ash are painted for the glass rather than for the valley. Fitted, the
    // two are the same rectangle; at six times the fit a world-sized raster at device
    // resolution is 5.6 M pixels twice over, and the player is looking at two per cent of it.
    // `mapWindow` is the patch of cells the raster holds and `mapScale` the samples taken
    // across a cell, which is what lets a blit put every painted pixel on one device pixel.
    this.mapWindow = null;
    this.mapScale = 0;
    /** Cells whose colour has changed since the ground was painted, or null for all of it. */
    this.groundRect = null;
    /** Held for the length of a pinch or a wheel burst: keep the painted window, at whatever
     *  resolution it has, as long as it still covers the glass. The pixels in it belong to the
     *  country, so the gesture stays glued to the ground; the crisp window is painted when the
     *  gesture settles rather than sixty times through it. */
    this.viewHold = false;
    this.field = document.createElement('canvas');
    this.fieldCtx = this.field.getContext('2d');
    this.fieldPixels = null;
    // What has changed on the ground, in two layers because the two halves of the answer
    // are different kinds of thing.
    //
    // Ground that has burnt is continuous: it comes up with the bilinear filter, so the edge
    // of the fire is a scorched boundary rather than a staircase of tiles. What is kept at
    // cell resolution is only the *mask*.
    this.scar = document.createElement('canvas');
    this.scar.width = world.cols;
    this.scar.height = world.rows;
    this.scarCtx = this.scar.getContext('2d');
    this.scarPixels = this.scarCtx.createImageData(world.cols, world.rows);
    // The mask as the last cut of the ash saw it, so a frame in which the front took no new
    // ground does not composite the ash again. This is the common frame: at 1x the edge crosses
    // a cell every few seconds and the map paints sixty times a second.
    this.scarSeen = new Uint8Array(world.count);
    /** The composited ash is stale, either because the mask moved or because the window of
     *  ground under it was repainted or replaced. See `cutAsh`. */
    this.ashDirty = true;
    /** What the mask said last time it was cut: how much ground has no stock left, and the box
     *  it is in. The ash layer is asked for by cell rectangle -- see `askAsh`. */
    this.burnt = 0;
    this.scarBox = null;
    this.ashRect = null;
    // Ash at the ground's own resolution, so the country under the fire keeps its shading, its
    // contours and its grain. Drawing it at cell resolution is what turned a burnt hillside
    // into a flat brown sheet with the valley's shape missing from it. It shares `mapWindow`
    // and `mapScale` with the field, because one is the other with the fuel taken off.
    this.ashField = document.createElement('canvas');
    this.ashCtx = this.ashField.getContext('2d');
    this.ashPixels = null;
    // The ash field cut out by the burnt mask, ready to blit: two `drawImage` calls on a
    // frame where the fire moved, rather than a second pass through the field loop.
    this.ash = document.createElement('canvas');
    this.ashCutCtx = this.ash.getContext('2d');
    // The close's "which afternoon" mask, at one pixel a cell -- see `buildMorning`.
    this.morningMask = document.createElement('canvas');
    this.morningCtx = this.morningMask.getContext('2d');
    this.morningPixels = null;
    // A line you cut is a decision with an edge, made at cell resolution: the filter stays
    // off, because smoothing it would lie about where the line ends and how wide it is --
    // and width is the whole question about a firebreak.
    this.line = document.createElement('canvas');
    this.line.width = world.cols;
    this.line.height = world.rows;
    this.lineCtx = this.line.getContext('2d');
    this.linePixels = this.lineCtx.createImageData(world.cols, world.rows);
    // Firelight: a cell-sized buffer refilled from `fire.flame` every frame it has a fire in,
    // and blitted with `lighter`. The knobs are copied onto the instance so a page -- or a
    // check measuring how much ground a front lights -- can put the light out and take the same
    // frame again. See `FIRELIGHT`.
    this.firelight = { ...FIRELIGHT };
    this.light = new Float32Array(world.count);
    this.glow = document.createElement('canvas');
    this.glow.width = world.cols;
    this.glow.height = world.rows;
    this.glowCtx = this.glow.getContext('2d');
    this.glowPixels = this.glowCtx.createImageData(world.cols, world.rows);
    // The look-ahead: where a copy of the afternoon gets to if nothing changes. Cell
    // resolution like the line, because the cells are what the model reached, but blitted
    // with the filter on (see `render`) so a forecast reads as a forecast and not as a fact
    // the crew could have cut.
    this.fore = document.createElement('canvas');
    this.fore.width = world.cols;
    this.fore.height = world.rows;
    this.foreCtx = this.fore.getContext('2d');
    this.forePixels = this.foreCtx.createImageData(world.cols, world.rows);
    this.projection = null;
    // The wind read off the ground: `windAssist` per cell, painted into its own canvas the way
    // the forecast has one. Null is the question not being asked; the array is scratch either
    // way, so the first press costs no allocation.
    this.assist = null;
    // The place whose ground is being shown magnified, or null. Set by `showSite` when a row's
    // `mark it` is pressed, and taken away by `hideSite` when the chalk is wiped or the day
    // changes: it is an answer to a question somebody asked, not a permanent window.
    this.site = null;
    this.siteRect = null;
    // The same window in the model's units -- which cells the plate is holding -- so a check can
    // ask where the ground went instead of reverse-engineering a rectangle of pixels.
    this.siteWindow = null;
    // Filled in by the page: boxes in map CSS pixels that the plate must not cover. The painter
    // is not allowed to know what a `#note-card` is, so it is given a question to ask.
    this.siteAvoid = null;
    // The plate's ground, at the plate's own resolution: canvases plus the key of the window and
    // the ground they were painted from. Null until somebody opens a plate; thrown away whenever
    // the ground or the state changes. See `#plateGround`.
    this.plateCanvases = null;
    this.plateKey = null;
    this.assistField = new Float32Array(world.count);
    this.assistCanvas = document.createElement('canvas');
    this.assistCanvas.width = world.cols;
    this.assistCanvas.height = world.rows;
    this.assistCtx = this.assistCanvas.getContext('2d');
    this.assistPixels = this.assistCtx.createImageData(world.cols, world.rows);
    // Public like `firelight`, so a check can put the layer up, take it away, and compare the
    // two frames pixel for pixel instead of trusting the button.
    this.assistStyle = { fast: ASSIST_FAST, slow: ASSIST_SLOW, fastAlpha: 0.5, slowAlpha: 0.45,
      /** How the layer is laid on the ground. `soft-light` and `overlay` shade it; see render. */
      blend: 'overlay',
      /** The assist at which a face is fully toned. The scale is symmetric in the log, so this
       *  is also the assist at which a face is fully in shadow: its reciprocal. */
      full: 3 };
    // The pencil layer: ground a crew has not touched, marked because somebody is thinking
    // about it. Its own canvas for the same reason the forecast has one -- it is not part of
    // the state the terrain or the state layers are painted from, and it has to survive a
    // dozen repaints of both without being re-derived.
    this.tried = null;
    this.proposal = document.createElement('canvas');
    this.proposal.width = world.cols;
    this.proposal.height = world.rows;
    this.proposalCtx = this.proposal.getContext('2d');
    this.proposalPixels = this.proposalCtx.createImageData(world.cols, world.rows);
    this.base = null;
    this.gradient = null;
    this.style = MAP_STYLE;
    // The page's own face, read once from CSS rather than restated here, so map labels
    // and panel text cannot drift onto different fonts.
    this.uiFont = getComputedStyle(document.body).fontFamily;
    this.flames = [flameSprite(24), flameSprite(56), flameSprite(120)];
    this.ember = emberSprite(28);
    // Reading an afternoon back. `null` is the present; a number is seconds into the day, and
    // while it is set the map is painted from the fire's arrival history instead of from its
    // live arrays -- see `src/readback.js`. `shown` is the scratch the history is written into,
    // and `stateDirty` is forced on every change so leaving the review hands the live grid back.
    this.reviewAt = null;
    this.shown = new Uint8Array(world.count);
    this.smoke = smokeSprite(64);
    this.puffs = [];
    this.spawned = 0;
    /** The glass: `zoom` is a multiple of the fit and `centre` is the cell the middle of the
     *  element is looking at. Derived into `cellPx`, `ox` and `oy` by `applyView`. */
    this.zoom = 1;
    this.centre = { x: world.cols / 2, y: world.rows / 2 };
    this.fit = 1;
    this.viewW = 0;
    this.viewH = 0;
    this.cellPx = 1;
    this.ox = 0;
    this.oy = 0;
    this.dpr = 1;
    // Two invalidation levels, not three. The shaded base layer only changes when the fuel
    // itself changes (a cut), so it is never rebuilt on a frame that merely advances the
    // fire; the burnt/cut overlay changes on every step.
    this.terrainDirty = true;
    this.stateDirty = true;
    /** Which morning of a finished season the page is asking to see, or 0 for none. The close's
     *  "which afternoon took this" view: that morning's ground is picked out in the fire's own
     *  colour and the other mornings' is held back. `0` is the ordinary map. */
    this.morning = 0;
    this.morningBuilt = -1;
    /** Fuel-class boundaries as one stroked path, rebuilt with the terrain. See
     *  `buildFuelEdges`; `null` means the cells are too small for a line to say anything. */
    this.fuelEdges = null;
  }

  /** Show where a copy of this afternoon gets to. `wash` and `front` are the model's own
   *  cell arrays from `Foresight`; the painter adds nothing to them. */
  showProjection({ wash, front }) {
    this.projection = { wash, front };
    this.paintProjection();
    this.stateDirty = true;
  }

  /** Show which ground this wind is pushing a fire over, and which ground it is holding back.
   *  Nothing is computed here: the frame that follows asks the model for the field, because a
   *  field cached against a press is a field that outlives the hour it was measured at. */
  showAssist() {
    this.assist = this.assistField;
  }

  hideAssist() {
    this.assist = null;
  }

  hideProjection() {
    if (this.projection === null) return;
    this.projection = null;
    this.stateDirty = true;
  }

  /** Show the chalk: `mask` is the page's own cell array, and the painter adds no judgement
   *  to it -- a cell is either marked or it is not, exactly as the stroke left it. */
  showProposal(mask) {
    this.tried = mask;
    this.paintProposal();
    this.stateDirty = true;
  }

  hideProposal() {
    if (this.tried === null) return;
    this.tried = null;
    this.stateDirty = true;
  }

  /**
   * Ask for one place's ground to be shown magnified.
   *
   * `reachCells` is the width today's air asks for, which is the only number a plate like this
   * has a right to draw: it comes from `Day.exposure`, the same rule that decides whether the
   * place burns, so the circle cannot promise a safety the rules take away.
   */
  showSite(house, reachCells) {
    this.site = { x: house.x, y: house.y, i: house.i, name: house.name, reachCells,
      cells: 2 * (reachCells + 2) + 1 };
    this.stateDirty = true;
  }

  hideSite() {
    if (this.site === null) return;
    this.site = null;
    this.siteRect = null;
    this.siteWindow = null;
    this.stateDirty = true;
  }

  /**
   * Whether a point on the map has landed on the plate rather than on the ground below it.
   *
   * The plate is blitted over live country, so without this a finger aimed at the plate chalks
   * -- or fells -- cells that are hidden underneath it, which is the map doing something the
   * player cannot see. The plate gets first refusal on its own rectangle.
   */
  hidesPoint(clientX, clientY) {
    const rect = this.siteRect;
    if (rect === null) return false;
    const box = this.canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
  }

  /** The pencil's fill, in one pass over the cell grid. See `TRY_COLOUR` for why it hatches. */
  paintProposal() {
    const { cols, rows } = this.world;
    const mask = this.tried;
    const data = this.proposalPixels.data;
    let o = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const marked = mask[y * cols + x] === 1;
        const bright = (x + y) % 2 === 0;
        const tone = marked && bright ? TRY_COLOUR : TRY_SHADE;
        data[o] = tone[0];
        data[o + 1] = tone[1];
        data[o + 2] = tone[2];
        data[o + 3] = marked ? (bright ? 235 : 165) : 0;
        o += 4;
      }
    }
    this.proposalCtx.putImageData(this.proposalPixels, 0, 0);
  }

  /**
   * The chalk's boundary, stroked at screen resolution.
   *
   * A 15 m cell is about four CSS pixels on a laptop, so a mark made one cell at a time has no
   * edge worth looking at: the fill says *somewhere around here*, and what the player is asking
   * is *where exactly, and how wide*. Two strokes of the same path because a pale line over dry
   * grass is the same mistake as a dark one over forest, and the pencil gets planned across
   * both. The dark pass goes underneath at nearly the full width, the chalk over it at one
   * device pixel less.
   */
  strokeProposal(ctx) {
    const { cols, rows } = this.world;
    const mask = this.tried;
    const cell = this.cellPx * this.dpr;
    const x0 = this.ox * this.dpr;
    const y0 = this.oy * this.dpr;
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (mask[y * cols + x] !== 1) continue;
        const left = x0 + x * cell;
        const top = y0 + y * cell;
        if (x === 0 || mask[y * cols + x - 1] !== 1) {
          ctx.moveTo(left, top);
          ctx.lineTo(left, top + cell);
        }
        if (x === cols - 1 || mask[y * cols + x + 1] !== 1) {
          ctx.moveTo(left + cell, top);
          ctx.lineTo(left + cell, top + cell);
        }
        if (y === 0 || mask[(y - 1) * cols + x] !== 1) {
          ctx.moveTo(left, top);
          ctx.lineTo(left + cell, top);
        }
        if (y === rows - 1 || mask[(y + 1) * cols + x] !== 1) {
          ctx.moveTo(left, top + cell);
          ctx.lineTo(left + cell, top + cell);
        }
      }
    }
    ctx.strokeStyle = 'rgba(16, 14, 12, 0.8)';
    ctx.lineWidth = Math.max(2, 2.4 * this.dpr);
    ctx.stroke();
    ctx.strokeStyle = `rgb(${TRY_COLOUR.join(' ')})`;
    ctx.lineWidth = Math.max(1, 1.1 * this.dpr);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Every place two neighbouring cells hold a different fuel, as one path in device pixels.
   *
   * The line goes on the cell edge, which is where the model says the change happens. Snapping
   * each segment to a pixel centre is what a map renderer does with a hairline -- at 1 device
   * pixel a coordinate landing between two rows paints both of them at half strength, which is
   * a grey smear wearing the shape of a line -- and the snap moves a boundary by at most half a
   * pixel, a twentieth of the cell it is inside of. Segment ends are floored and ceiled rather
   * than rounded so that two segments meeting at a corner overlap by a hair instead of leaving
   * a gap the ground shows through.
   */
  buildFuelEdges() {
    const { cols, rows, fuel } = this.world;
    const cell = this.cellPx * this.dpr;
    if (cell < this.style.fuelEdgeMinCell) return null;
    const path = new Path2D();
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const i = y * cols + x;
        const east = Math.round(this.ox * this.dpr + x * cell);
        const north = Math.floor(this.oy * this.dpr + y * cell);
        const south = Math.ceil(this.oy * this.dpr + (y + 1) * cell);
        if (x > 0 && fuel[i] !== fuel[i - 1]) {
          path.moveTo(east + 0.5, north);
          path.lineTo(east + 0.5, south);
        }
        if (y > 0 && fuel[i] !== fuel[i - cols]) {
          const west = Math.floor(this.ox * this.dpr + x * cell);
          const eastEdge = Math.ceil(this.ox * this.dpr + (x + 1) * cell);
          path.moveTo(west, north + 0.5);
          path.lineTo(eastEdge, north + 0.5);
        }
      }
    }
    return path;
  }

  /** Fit the whole valley into the element at zoom 1, and keep the backing store honest about
   *  the device pixel ratio. A canvas sized in CSS pixels and stretched by the browser is the
   *  usual source of blur, and blur is the complaint this project has been given twice.
   *
   *  A resize keeps the zoom and the centre it was asked for, because turning a phone sideways
   *  in the middle of an afternoon should show more country, not lose the part of it you were
   *  reading.
   */
  resize(width, height, dpr) {
    this.terrainDirty = true; // the contours are drawn at device resolution
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.viewW = width;
    this.viewH = height;
    this.fit = Math.min(width / this.world.cols, height / this.world.rows);
    this.applyView();
  }

  /**
   * Turn `zoom` and `centre` into the numbers everything else reads.
   *
   * The centre is clamped against the country rather than the screen, so a pan that runs off
   * the edge stops at the edge instead of showing the page behind the valley. At zoom 1 the
   * clamp puts the centre back at the middle of the map, which is where the fit wants it, and
   * `ox` and `oy` become the letterboxing this painter has always had.
   */
  applyView() {
    const { cols, rows } = this.world;
    this.cellPx = this.fit * this.zoom;
    const halfX = this.viewW / 2 / this.cellPx;
    const halfY = this.viewH / 2 / this.cellPx;
    this.centre.x = cols <= 2 * halfX ? cols / 2 : Math.min(cols - halfX, Math.max(halfX, this.centre.x));
    this.centre.y = rows <= 2 * halfY ? rows / 2 : Math.min(rows - halfY, Math.max(halfY, this.centre.y));
    this.ox = this.viewW / 2 - this.centre.x * this.cellPx;
    this.oy = this.viewH / 2 - this.centre.y * this.cellPx;
  }

  /**
   * Look at the valley at `zoom`, keeping the ground under a finger or a cursor where it is.
   *
   * Zooming about the middle of the glass moves the thing you were looking at off the screen,
   * which is why a map you have to re-find after every notch feels wrong in the hand; the
   * anchor is the point the gesture came from, in client coordinates, or null for the middle.
   * The clamp in `applyView` runs after the anchor is solved, so at the edge the map stops
   * rather than the anchor being honoured off the country.
   */
  setZoom(zoom, clientX, clientY) {
    const z = Math.min(ZOOM_MAX, Math.max(1, zoom));
    if (z === this.zoom) return false;
    const r = this.canvas.getBoundingClientRect();
    const px = clientX === null || clientY === null ? this.viewW / 2 : clientX - r.left;
    const py = clientX === null || clientY === null ? this.viewH / 2 : clientY - r.top;
    const anchorX = (px - this.ox) / this.cellPx;
    const anchorY = (py - this.oy) / this.cellPx;
    this.zoom = z;
    this.cellPx = this.fit * z;
    this.centre.x = anchorX + (this.viewW / 2 - px) / this.cellPx;
    this.centre.y = anchorY + (this.viewH / 2 - py) / this.cellPx;
    this.applyView();
    return true;
  }

  /** Move the glass by a gesture measured in CSS pixels -- a two-finger drag, which is the one
   *  gesture the valley is not already spent on. */
  panByPx(dx, dy) {
    this.centre.x -= dx / this.cellPx;
    this.centre.y -= dy / this.cellPx;
    this.applyView();
  }

  /** Back to the whole valley, which is where a baseline and a first look both belong. */
  resetView() {
    this.zoom = 1;
    this.centre = { x: this.world.cols / 2, y: this.world.rows / 2 };
    this.applyView();
  }

  /** Whether the glass is showing less than the whole valley. */
  get zoomed() { return this.zoom > 1 + 1e-3; }

  /** The patch of cells the glass is showing, in cell coordinates, cut off at the country. */
  visibleWindow() {
    const { cols, rows } = this.world;
    const x = (v) => Math.min(cols, Math.max(0, v));
    const y = (v) => Math.min(rows, Math.max(0, v));
    return { x0: x(-this.ox / this.cellPx), y0: y(-this.oy / this.cellPx),
      x1: x((this.viewW - this.ox) / this.cellPx), y1: y((this.viewH - this.oy) / this.cellPx) };
  }

  /** The patch of cells the ground raster should hold: what the glass shows, plus a margin so
   *  that a pan inside it moves the painted paper instead of repainting it. */
  paintedWindow() {
    const { cols, rows } = this.world;
    const vis = this.visibleWindow();
    const padX = Math.ceil((vis.x1 - vis.x0) * MAP_MARGIN);
    const padY = Math.ceil((vis.y1 - vis.y0) * MAP_MARGIN);
    const x = Math.max(0, Math.floor(vis.x0) - padX);
    const y = Math.max(0, Math.floor(vis.y0) - padY);
    return { x, y, cols: Math.min(cols, Math.ceil(vis.x1) + padX) - x,
      rows: Math.min(rows, Math.ceil(vis.y1) + padY) - y };
  }

  /**
   * Make sure there is painted ground under the glass, at the resolution the glass asks for.
   *
   * Returns true when the raster was replaced, which is the only thing a view change costs.
   * A pan the painted margin already covers costs nothing at all -- `blitWindow` puts the old
   * pixels where the new view says they belong -- and everything else pays for one repaint of
   * a window the size of the screen, whatever the zoom. Coverage is tested before resolution so
   * that `viewHold` can keep a window that is merely the wrong size: growing the ground under a
   * pinch is the one change a held frame can draw by filtering, and uncovering glass cannot.
   */
  syncRaster() {
    const scale = Math.max(this.fieldScale, this.cellPx * this.dpr);
    const vis = this.visibleWindow();
    const have = this.mapWindow;
    if (have !== null && have.x <= vis.x0 && have.y <= vis.y0
      && have.x + have.cols >= vis.x1 && have.y + have.rows >= vis.y1
      && (this.mapScale === scale || this.viewHold)) return false;
    this.mapWindow = this.paintedWindow();
    this.mapScale = scale;
    const wpx = Math.round(this.mapWindow.cols * scale);
    const hpx = Math.round(this.mapWindow.rows * scale);
    // Assigning the size is also what clears it, which is the point: a raster the wrong size is
    // a raster with somebody else's valley in the corner of it.
    for (const canvas of [this.field, this.ashField, this.ash]) {
      canvas.width = wpx;
      canvas.height = hpx;
    }
    this.fieldPixels = this.fieldCtx.createImageData(wpx, hpx);
    this.ashPixels = this.ashCtx.createImageData(wpx, hpx);
    this.groundRect = null;   // nothing short of all of it is painted now
    this.ashRect = null;      // ... and the same for the ash, once the window is known
    this.terrainDirty = true;
    this.stateDirty = true;
    this.ashDirty = true;
    this.plateKey = null;
    this.askAsh(this.mapWindow.x, this.mapWindow.y,
      this.mapWindow.x + this.mapWindow.cols, this.mapWindow.y + this.mapWindow.rows);
    return true;
  }

  /** Lay a painted window on the glass where the view says its cells belong.
   *
   * When the raster is at the resolution the screen is asking for, every painted pixel is one
   * device pixel and the blit is the unscaled form: rounding the destination and still passing
   * a size would ask the browser to filter a 1:1 copy, which is the blur this whole change is
   * about. Only a raster left over from a gesture mid-zoom takes the scaled path. */
  blitWindow(ctx, canvas) {
    const win = this.mapWindow;
    if (win === null) return;
    const w = win.cols * this.cellPx * this.dpr;
    const x = (this.ox + win.x * this.cellPx) * this.dpr;
    const y = (this.oy + win.y * this.cellPx) * this.dpr;
    if (Math.abs(w - Math.round(win.cols * this.mapScale)) < 0.5) {
      ctx.drawImage(canvas, Math.round(x), Math.round(y));
    } else {
      ctx.drawImage(canvas, x, y, w, win.rows * this.cellPx * this.dpr);
    }
  }

  /** Ground changed inside this rectangle of cells, unioned so a stroke that walks across the
   *  valley repaints one band rather than a rectangle per pointer sample. */
  dirtyGround(x0, y0, x1, y1) {
    const d = this.groundRect;
    this.groundRect = d === null ? { x0, y0, x1, y1 }
      : { x0: Math.min(d.x0, x0), y0: Math.min(d.y0, y0), x1: Math.max(d.x1, x1), y1: Math.max(d.y1, y1) };
    this.terrainDirty = true;
  }

  cellAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor((clientX - r.left - this.ox) / this.cellPx);
    const y = Math.floor((clientY - r.top - this.oy) / this.cellPx);
    if (x < 0 || y < 0 || x >= this.world.cols || y >= this.world.rows) return null;
    return { x, y, i: y * this.world.cols + x };
  }

  /** Per-cell colour with no light in it, and the slope, both of which only the ground
   *  itself can change. */
  buildBase() {
    const { cols, rows, elev, fuel, wet } = this.world;
    const n = cols * rows;
    const colour = new Float32Array(n * 3);
    const gradient = new Float32Array(n * 2);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const i = y * cols + x;
        // Half a cell either side: a creek in a 15 m lattice is one cell of water, and a
        // wider band turned the valley floor into a canal.
        const near = Math.abs(y - this.world.creek[x]) < 0.5;
        let base = near ? WATER : this.style.fuelColour[fuel[i]];
        if (!near && wet[i] > 0.25 && fuel[i] !== FUEL.BARREN) {
          const t = Math.min(1, (wet[i] - 0.25) / 0.6);
          base = [
            base[0] + (GREEN_FLUSH[0] - base[0]) * t,
            base[1] + (GREEN_FLUSH[1] - base[1]) * t,
            base[2] + (GREEN_FLUSH[2] - base[2]) * t,
          ];
        }
        colour[i * 3] = base[0];
        colour[i * 3 + 1] = base[1];
        colour[i * 3 + 2] = base[2];
        const l = elev[x > 0 ? i - 1 : i];
        const r = elev[x < cols - 1 ? i + 1 : i];
        const u = elev[y > 0 ? i - cols : i];
        const d = elev[y < rows - 1 ? i + cols : i];
        gradient[i * 2] = (l - r) / (2 * CELL) * RELIEF_EXAGGERATION;
        gradient[i * 2 + 1] = (u - d) / (2 * CELL) * RELIEF_EXAGGERATION;
      }
    }
    // A fuel blend, if one is asked for, goes across the colours before the height tint is
    // applied, so a blended cell keeps its own light: the valley floor stays gold into the
    // heath rather than taking the heath's shading with it. Shipped at radius zero -- see
    // `MAP_STYLE.fuelBlend` -- and zero is the identity, so the pass is skipped rather than
    // paid for and thrown away on every terrain rebuild.
    const tinted = this.style.fuelBlend > 0
      ? blendCells(colour, cols, rows, this.style.fuelBlend) : colour;
    for (let i = 0; i < n; i += 1) {
      // Height cools the valley floor's gold and warms the ridges, which is what the
      // country does and what makes the ridge lines legible without contour lines.
      const alt = Math.max(-0.35, Math.min(0.35, (elev[i] - 260) / 700)) * this.style.altTint;
      const dry = ((this.world.site[i] - 16) / 26) * this.style.altTint;
      tinted[i * 3] *= 1 + alt * 0.24 + dry * 0.12;
      tinted[i * 3 + 1] *= 1 + alt * 0.07;
      tinted[i * 3 + 2] *= 1 - alt * 0.18;
    }
    this.base = tinted;
    this.gradient = gradient;
    // What each cell becomes when its fuel is gone. The tone is the ash the cell's fuel
    // leaves (see ASH_TONE) plus the small elevation term that keeps a burnt bank from
    // flattening into a haze on a desktop. Both terms are deterministic, so a cell is the
    // same ash in every baseline -- and neither depends on the fire, which is why this is
    // built with the ground rather than on the frame the cell burns. `hash2` returns
    // [-0.5, 0.5), so the mottle is centred as written.
    //
    // The mottle is a tenth either way and the rest of the variation has moved to the
    // speckle (see ASH_GRAIN), because cell-sized blobs of a desaturated tone are exactly
    // the statistics of cloud: at a fifth either way the burnt uplands read as weather on
    // the ground. A tenth keeps the burn uneven without drawing that weather in.
    //
    // Two fifths of the fuel's own colour survives. A real burn leaves the pattern of what
    // it ate -- a blacked heath is not the pale ash of a grass flat -- and this is the only
    // term that gives the burnt country structure at the scale of the features the reader has
    // just learned to see. Rock is excluded because it charred nothing, and the dilution it
    // would suffer is why the relief term above is divided by what survives of the ash.
    const ash = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) {
      const e = (elev[i] - this.elevLow) / this.elevSpan;
      const charred = fuel[i] === FUEL.BARREN ? 0 : ASH_FUEL_MEMORY;
      // What the ground brings to its own ash -- the tone its fuel leaves and the lightness
      // that slope gives it -- is diluted by the remnant below, so the relief term is scaled
      // back up by 1 / (1 - memory). Left unscaled at memory 0.4, the burnt country's luma
      // span fell to exactly half the same ground's with its fuel on it, which is the floor
      // the browser check holds for aftermath that is still ground rather than a sheet laid
      // over the valley.
      const v = (0.62 + ASH_TONE[fuel[i]] * 0.75 + e * (0.35 / (1 - charred)))
        * (1 + hash2(i + 1)[0] * 0.2);
      const remnant = FUEL_COLOUR[fuel[i]];
      // Ground no front took keeps gain 1, so a season's ash and a line's bare ground stay two
      // different things even at the close, where everything unpainted is grey.
      for (let c = 0; c < 3; c += 1) {
        ash[i * 3 + c] = ((BURNT_COLOUR[c] * [0.94, 0.97, 1.05][c]) * v * (1 - charred)
          + remnant[c] * charred) * this.style.ashGain[fuel[i]];
      }
    }
    // Ash keeps its blend: the edge of a burn is a curve the front walked through the grid,
    // and it should not be a harder line than the vegetation the fire came through.
    this.ashBase = blendCells(ash, cols, rows, this.style.ashBlend);
  }

  /**
   * The contour interval for the current zoom.
   *
   * Twenty metres if the screen can put three samples between two lines, and double until
   * it can. Drawing a line closer together than the pixels does not produce a more detailed
   * map: at a phone's 1.9 samples per cell, a 20 m interval comes out as moire over the
   * valley floor, which is the opposite of what a contour line is for.
   */
  contourInterval() {
    const metresPerPixel = CELL / (this.cellPx * this.dpr);
    let interval = CONTOUR_METRES;
    while (interval / metresPerPixel < 3) interval *= 2;
    return interval;
  }

  /**
   * Paint ground into the raster: the whole window, or only the band the ground changed in.
   *
   * The window is the size of the glass rather than the size of the valley -- see `mapWindow`
   * -- so a rebuild costs the same at every zoom, and a saw opening forty cells repaints forty
   * cells rather than the whole of the country. The two are one arithmetic, not two: a partial
   * window starts on an exact raster pixel, which is what makes its samples the samples the
   * whole window would have taken at that offset. See `paintLayer`.
   */
  paintGround() {
    const contour = this.contourInterval();
    // The boundary belongs to the fuel, and the fuel only moves when a line is cut, so the
    // path is built here -- on the same invalidation as the bitmap -- rather than walked over
    // 33,000 cells on every frame that draws the day.
    this.fuelEdges = this.buildFuelEdges();
    const win = this.mapWindow;
    const scale = this.mapScale;
    const wide = Math.round(win.cols * scale);
    const high = Math.round(win.rows * scale);
    let px0 = 0;
    let py0 = 0;
    let px1 = wide;
    let py1 = high;
    const dirty = this.groundRect;
    this.groundRect = null;
    if (dirty !== null) {
      px0 = Math.max(0, Math.floor((dirty.x0 - win.x) * scale));
      py0 = Math.max(0, Math.floor((dirty.y0 - win.y) * scale));
      px1 = Math.min(wide, Math.ceil((dirty.x1 - win.x) * scale));
      py1 = Math.min(high, Math.ceil((dirty.y1 - win.y) * scale));
      if (px1 <= px0 || py1 <= py0) {
        this.terrainDirty = false;
        return;
      }
    }
    const view = { x: win.x + px0 / scale, y: win.y + py0 / scale,
      cols: (px1 - px0) / scale, rows: (py1 - py0) / scale, scale, put: [px0, py0] };
    const whole = px0 === 0 && py0 === 0 && px1 === wide && py1 === high;
    this.paintLayer(this.base, contour, this.style.grain,
      whole ? this.fieldPixels : this.fieldCtx.createImageData(px1 - px0, py1 - py0),
      this.fieldCtx, view);
    // Ground changed underneath burnt country has to be painted in ash too, because the ash
    // layer is the ground's law with the fuel taken off and it is a separate bitmap. Asked for
    // only where the fire has actually been: the second pass costs as much as the first, and
    // at nine o'clock it would buy an empty picture.
    const s = this.scarBox;
    if (s !== null) {
      const changed = dirty === null
        ? { x0: win.x, y0: win.y, x1: win.x + win.cols, y1: win.y + win.rows }
        : dirty;
      if (changed.x1 > s.x0 && changed.x0 < s.x1 && changed.y1 > s.y0 && changed.y0 < s.y1) {
        this.askAsh(Math.max(s.x0, changed.x0), Math.max(s.y0, changed.y0),
          Math.min(s.x1, changed.x1), Math.min(s.y1, changed.y1));
      }
    }
    // The ground under any plate that is open has just been repainted from these arrays, so the
    // plate's cached copy of it is a picture of the valley before this cut.
    this.plateKey = null;
    this.terrainDirty = false;
  }

  /** What the ash layer should be painted over, in cells, or null for nothing. Unioned by
   *  whoever asks and consumed by `paintAsh` on the same frame. */
  askAsh(x0, y0, x1, y1) {
    const r = this.ashRect;
    this.ashRect = r === null ? { x0, y0, x1, y1 }
      : { x0: Math.min(r.x0, x0), y0: Math.min(r.y0, y0), x1: Math.max(r.x1, x1), y1: Math.max(r.y1, y1) };
  }

  /**
   * The scar keeps the sun, the contours and its own speckle, and deliberately not the fuel
   * boundaries: what burnt is already legible in the classes above it, and a burnt valley
   * outlined in polygons is a map of last week.
   *
   * Painted over what was asked for -- the ground the front has newly taken, and any ground
   * that changed underneath country that burnt earlier -- because this pass is the same law as
   * `paintGround` and costs the same per pixel, and burnt country is a patch of the window.
   */
  paintAsh() {
    const contour = this.contourInterval();
    const win = this.mapWindow;
    const scale = this.mapScale;
    const wide = Math.round(win.cols * scale);
    const high = Math.round(win.rows * scale);
    const r = this.ashRect;
    this.ashRect = null;
    const px0 = Math.max(0, Math.floor((Math.max(r.x0, win.x) - win.x) * scale));
    const py0 = Math.max(0, Math.floor((Math.max(r.y0, win.y) - win.y) * scale));
    const px1 = Math.min(wide, Math.ceil((Math.min(r.x1, win.x + win.cols) - win.x) * scale));
    const py1 = Math.min(high, Math.ceil((Math.min(r.y1, win.y + win.rows) - win.y) * scale));
    if (px1 <= px0 || py1 <= py0) return;
    this.paintLayer(this.ashBase, contour, ASH_GRAIN,
      px0 === 0 && py0 === 0 && px1 === wide && py1 === high
        ? this.ashPixels : this.ashCtx.createImageData(px1 - px0, py1 - py0), this.ashCtx,
      { x: win.x + px0 / scale, y: win.y + py0 / scale, cols: (px1 - px0) / scale,
        rows: (py1 - py0) / scale, scale, put: [px0, py0] });
    // The composited ash is cut from what has just been painted, so it has to be cut again.
    this.ashDirty = true;
  }

  /**
   * The look-ahead layer in one pass: a wash over ground the copy of the afternoon takes that
   * is standing now, and a brighter band where its front ends up standing.
   *
   * Cold cyan, deliberately: everything the fire has actually done on this map is warm, and
   * the one thing a player must not confuse with the front is a prediction of it.
   *
   * The wash is stippled -- every second cell, at a heavier hand than the flat sheet it
   * replaced -- because a translucent sheet over the valley turned the fuel colours into a
   * fog the player still had to read through, and it looked like weather rather than like an
   * argument. A screen of dots carries the same area at a lower cost to the ground underneath
   * and says "this is drawn, not there" in the language of an old map. The front band stays
   * solid: those cells are the set the run reached, and softening them would claim less
   * precision than the model has.
   */
  paintProjection() {
    const { cols, rows } = this.world;
    const wash = this.projection.wash;
    const front = this.projection.front;
    const data = this.forePixels.data;
    let o = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const i = y * cols + x;
        const standing = front[i] === 1;
        const dotted = wash[i] === 1 && (x + y) % 2 === 0;
        const tone = standing ? 0.88 : dotted ? 0.34 : 0;
        const toneRgb = standing ? FORECAST : FORECAST_WASH;
        data[o] = toneRgb[0];
        data[o + 1] = toneRgb[1];
        data[o + 2] = toneRgb[2];
        data[o + 3] = Math.round(255 * tone);
        o += 4;
      }
    }
    this.foreCtx.putImageData(this.forePixels, 0, 0);
  }

  /** Paint the assist field into its own layer: warm where the ground cooperates with the
   *  wind, cold where it resists, nothing at all where there is nothing to carry.
   *
   *  The scale is symmetric in the log of the ratio because the ratio is a multiplier: three
   *  times and a third are the same distance from level ground, and drawing them at the same
   *  strength is what lets the picture be read as "this face helps, that one hinders" instead
   *  of as a heat map whose pale half means nothing.
   *
   *  `authority` is the wind's own, and it is measured rather than assumed: at 09:00 the day
   *  blows at 1.8 m/s, where the front's head is 1.8 times its back, and by 14:30 it is 9.6 m/s
   *  with the head 7.2 times the back. A bearing with that little authority in the morning gets
   *  a faint picture and strengthens as the afternoon gives it one, which is the day's story
   *  rather than a fade in. */
  paintAssist(authority) {
    const { count } = this.world;
    const assist = this.assist;
    const style = this.assistStyle;
    const data = this.assistPixels.data;
    const limit = Math.log2(style.full);
    let o = 0;
    for (let i = 0; i < count; i += 1, o += 4) {
      const ratio = assist[i];
      if (ratio === 0) {
        data[o + 3] = 0;
        continue;
      }
      const t = Math.min(1, Math.abs(Math.log2(ratio)) / limit);
      const fast = ratio > 1;
      const rgb = fast ? style.fast : style.slow;
      data[o] = rgb[0];
      data[o + 1] = rgb[1];
      data[o + 2] = rgb[2];
      // Squared, so a face has to be genuinely cooperating or genuinely in the way before it is
      // worth a colour: at the linear strength the whole valley is faintly tinted by 14:30 and
      // the layer reads as weather lying over the map rather than as the map's own relief.
      data[o + 3] = Math.round(255 * t * t * (fast ? style.fastAlpha : style.slowAlpha) * authority);
    }
    this.assistCtx.putImageData(this.assistPixels, 0, 0);
  }

  /**
   * One shaded map layer: interpolate a per-cell colour up to the field, light it from the
   * sun, strike the contours, add the grain.
   *
   * Fuel and ash are the two callers, and that is the whole point. A fire consumes the
   * surface, not the valley: the slope, the contours and the grain belong to the ground and
   * survive the burn, so both layers are drawn by this law and differ only in which colour
   * array is interpolated and which ink the contours are struck in.
   *
   * `view` says which patch of cells to draw, how many samples to take across a cell, and where
   * in the caller's bitmap the result lands: the map asks for one window at the screen's own
   * resolution, a sub-window of that map asks for the same samples at an offset, and a plate
   * asks for about fifty over the nine cells it is showing. One law with a window in it, rather
   * than a second renderer for the magnifier -- a plate painted by different arithmetic would be
   * a second opinion about what the ground looks like, and the plate is only worth having if it
   * is recognisably the same.
   */
  paintLayer(source, contour, grainAmplitude, pixels, ctx, view) {
    const { cols, rows } = this.world;
    const f = view.scale;
    const field = this.fieldScale;
    const data = pixels.data;
    // Rounded because `view.scale` is a quotient: 420 px over 9 cells is 46.6 recurring, and a
    // bound of 9 × (420/9) is sometimes 420.00000000000006, which would run one pixel past the
    // buffer and misalign every row after it.
    const wpx = Math.round(view.cols * f);
    // One multiply per pixel where the sample grid is walked, and one where the contours are
    // priced: at a phone's 1.4 M pixel window this pass is the most expensive thing the map does,
    // and a divide is the difference between 58 ms and 43 ms of it.
    const invF = 1 / f;
    const invContour = 1 / contour;
    const elev = this.world.elev;
    const slope = this.gradient;
    const floor = this.style.shadeFloor;
    const gain = this.style.shadeGain;
    let o = 0;
    for (let fy = 0; fy < Math.round(view.rows * f); fy += 1) {
      const gy = view.y + fy * invF - 0.5;
      const y0 = Math.max(0, Math.min(rows - 1, Math.floor(gy)));
      const y1 = Math.max(0, Math.min(rows - 1, y0 + 1));
      const ty = Math.max(0, Math.min(1, gy - y0));
      // Stride of the grain lattice, which is the world's -- `fieldScale` hashes across every
      // cell -- and not the caller's buffer, so a window of any size or origin sees the speckle
      // the whole valley sees.
      const grainRow = Math.floor((view.y + fy * invF) * field) * (cols * field);
      for (let fx = 0; fx < wpx; fx += 1) {
        const cx = view.x + fx * invF;
        const gx = cx - 0.5;
        const x0 = Math.max(0, Math.min(cols - 1, Math.floor(gx)));
        const x1 = Math.max(0, Math.min(cols - 1, x0 + 1));
        const tx = Math.max(0, Math.min(1, gx - x0));
        const a = y0 * cols + x0;
        const b = y0 * cols + x1;
        const c = y1 * cols + x0;
        const d = y1 * cols + x1;
        const wa = (1 - tx) * (1 - ty);
        const wb = tx * (1 - ty);
        const wc = (1 - tx) * ty;
        const wd = tx * ty;
        const nx0 = slope[a * 2] * wa + slope[b * 2] * wb + slope[c * 2] * wc + slope[d * 2] * wd;
        const ny0 = slope[a * 2 + 1] * wa + slope[b * 2 + 1] * wb + slope[c * 2 + 1] * wc + slope[d * 2 + 1] * wd;
        // `sqrt` of the same three squares rather than `hypot`, which is a call that has to
        // survive denormals and infinities the slope field cannot produce. The horizontal part is
        // kept because the contours are priced from it.
        const horiz = Math.sqrt(nx0 * nx0 + ny0 * ny0);
        const len = Math.sqrt(horiz * horiz + 1);
        const nx = nx0 / len;
        const ny = ny0 / len;
        const nz = 1 / len;
        const lightness = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z);
        // The floor is high enough that a south face is still a hillside rather than a hole:
        // the valley's own relief is only 340 m, and a shade range tuned for mountains turns
        // it into silhouette.
        const shade = floor + gain * lightness;
        const cool = (1 - lightness) * 16;
        let cr = source[a * 3] * wa + source[b * 3] * wb + source[c * 3] * wc + source[d * 3] * wd;
        let cg = source[a * 3 + 1] * wa + source[b * 3 + 1] * wb + source[c * 3 + 1] * wc + source[d * 3 + 1] * wd;
        let cb = source[a * 3 + 2] * wa + source[b * 3 + 2] * wb + source[c * 3 + 2] * wc + source[d * 3 + 2] * wd;

        // Contours, drawn where the interpolated height crosses a multiple of the interval
        // and given a width in the same units: how fast the level changes across one field
        // pixel is the slope over CELL / view.scale metres, so the line stays one pixel wide
        // on a scarp and stays one pixel wide on a gentle rise instead of smearing into a
        // band. Antialiasing falls out of the same comparison.
        const h = elev[a] * wa + elev[b] * wb + elev[c] * wc + elev[d] * wd;
        const level = h * invContour;
        const floorLevel = Math.floor(level);
        const frac = level - floorLevel;
        const trueSlope = (horiz / len) / RELIEF_EXAGGERATION;
        const rate = trueSlope * CELL * invF * invContour;
        const distance = Math.min(frac, 1 - frac);
        const index = floorLevel % CONTOUR_EVERY === 0 || floorLevel % CONTOUR_EVERY === CONTOUR_EVERY - 1;
        const width = rate * (index ? 1.9 : 1);
        if (distance < width) {
          const ink = (1 - distance / width)
            * (index ? this.style.indexInk : this.style.contourInk);
          cr *= 1 - ink;
          cg *= 1 - ink * 0.97;
          cb *= 1 - ink * 0.9;
        }

        // Grain, hashed from the pixel offset so it is the same grain every rebuild. The
        // amplitude belongs to the caller: standing fuel and ash are lit by the same sun and
        // speckled by different surfaces.
        // The offset is the *field* pixel the sample sits on, not the place in the caller's
        // buffer: ground magnified into a plate carries the speckle it has on the map, rather
        // than a fresh roll of dice at a size the map never showed. Over the whole valley at
        // window this is the byte offset it was before.
        const grain = 1 + hash2(4 * (grainRow + Math.floor(cx * field)))[1] * grainAmplitude;
        data[o] = clamp255(cr * grain * shade - cool);
        data[o + 1] = clamp255(cg * grain * shade);
        data[o + 2] = clamp255(cb * grain * shade + cool);
        data[o + 3] = 255;
        o += 4;
      }
    }
    ctx.putImageData(pixels, view.put[0], view.put[1]);
  }

  paintMask(fire, shown) {
    const { cols, rows, cut, fuel, load } = this.world;
    const scar = this.scarPixels.data;
    const line = this.linePixels.data;
    const seen = this.scarSeen;
    let o = 0;
    let burnt = 0;
    let box = null;
    for (let i = 0; i < cols * rows; i += 1, o += 4) {
      // Ash is ground with no stock left, which is a fact about the valley rather than about
      // the front that took it. `fire.state` says what burnt *today*, and a new day gets a new
      // Fire, so a mask built from it repaints yesterday's scar as standing fuel: the model
      // still refuses to burn that cell again, and the picture promises the opposite. `cut` is
      // excluded because a line belongs to the line layer, and rock because it never had a
      // stock to lose. Only *where*, not what colour: the shade of ash is a property of the
      // ground and is built with it (see `buildBase`), and it is shaded at the field's own
      // resolution (see `paintLayer`).
      // 0 and 1 rather than true and false, because `seen` is a byte array and `true !== 1` is
      // true: with booleans every cell in the valley looks as if it changed on every frame.
      const gone = shown === null
        ? load[i] <= 0 && fuel[i] !== FUEL.BARREN && cut[i] !== 1 ? 1 : 0
        : shown[i] === BURNT && fuel[i] !== FUEL.BARREN && cut[i] !== 1 ? 1 : 0;
      if (gone !== seen[i]) {
        seen[i] = gone;
        this.ashDirty = true;
        // Ground the front has taken since the last frame is ash that has never been painted,
        // and the box the ash is asked for is this delta rather than the whole burn: an edge
        // crossing a valley takes a band of cells, not the map.
        if (gone === 1) {
          const nx = i % cols;
          const ny = (i / cols) | 0;
          this.askAsh(nx, ny, nx + 1, ny + 1);
        }
      }
      if (gone === 1) {
        burnt += 1;
        // The bounding box of the burnt country, which is what the ash layer is asked for: the
        // second pass over the ground's law costs as much as the first, and burnt ground is a
        // patch rather than a map. A box, not a list -- the front is one blob and a run of
        // cells late in the season is most of the window either way.
        const x = i % cols;
        const y = (i / cols) | 0;
        if (box === null) box = { x0: x, y0: y, x1: x + 1, y1: y + 1 };
        else {
          box.x0 = Math.min(box.x0, x);
          box.y0 = Math.min(box.y0, y);
          box.x1 = Math.max(box.x1, x + 1);
          box.y1 = Math.max(box.y1, y + 1);
        }
        scar[o] = 255;
        scar[o + 1] = 255;
        scar[o + 2] = 255;
        scar[o + 3] = 255;
      } else {
        scar[o + 3] = 0;
      }
      if (cut[i] === 1) {
        line[o] = CUT_COLOUR[0];
        line[o + 1] = CUT_COLOUR[1];
        line[o + 2] = CUT_COLOUR[2];
        line[o + 3] = 255;
      } else {
        line[o + 3] = 0;
      }
    }
    this.scarCtx.putImageData(this.scarPixels, 0, 0);
    this.lineCtx.putImageData(this.linePixels, 0, 0);
    this.burnt = burnt;
    this.scarBox = box;
    // Painting the ash under a mask that has just moved is `render`'s job, after the ground it
    // is cut from has been painted -- see `cutAsh`.
    this.stateDirty = false;
  }

  /** The close's "which afternoon" mask: one pixel a cell, the picked morning's ground in the
   *  fire's colour and the other mornings' held back under a scrim. Living country is left
   *  untouched at alpha zero, so the layer answers a question about the burn and says nothing
   *  about the paddocks that were never alight.
   *
   *  Rebuilt when the morning changes and not on the frame: the map keeps animating the plume
   *  while the season is closed, and this layer has no business costing 33,000 pixel writes sixty
   *  times a second to say something that changes once a tap. */
  buildMorning() {
    const { cols, rows, taken } = this.world;
    const cv = this.morningMask;
    if (cv.width !== cols || cv.height !== rows) {
      cv.width = cols;
      cv.height = rows;
      this.morningPixels = this.morningCtx.createImageData(cols, rows);
    }
    const data = this.morningPixels.data;
    const picked = this.morning;
    for (let i = 0, p = 0; i < taken.length; i += 1, p += 4) {
      const d = taken[i];
      if (d === 0) {
        data[p + 3] = 0;
      } else if (d === picked) {
        data[p] = 255; data[p + 1] = 150; data[p + 2] = 44; data[p + 3] = 150;
      } else {
        data[p] = 10; data[p + 1] = 9; data[p + 2] = 8; data[p + 3] = 96;
      }
    }
    this.morningCtx.putImageData(this.morningPixels, 0, 0);
    this.morningBuilt = picked;
  }

  /** The ash field, cut out by the burnt ground.
   *
   *  The mask comes up with the filter on, which is what makes the edge of the fire a
   *  scorched boundary rather than a staircase, and the ash under it is at the field's own
   *  resolution, so the relief reads inside the burnt ground exactly as it reads outside.
   *  Two `drawImage` calls on a frame where the fire moved, and neither of them runs before
   *  there is any burnt ground at all.
   */
  cutAsh(burnt) {
    const g = this.ashCutCtx;
    const { width, height } = this.ash;
    const win = this.mapWindow;
    const s = this.mapScale;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, width, height);
    if (burnt > 0) {
      g.drawImage(this.ashField, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      // The mask is the whole valley at one pixel a cell and the window is a patch of it, so
      // the mask lands offset by the window's own origin. A cell's centre has to land on the
      // same device pixel in both pictures, which it does: source pixel i maps to
      // -win.x * s + (i + 0.5) * s.
      g.drawImage(this.scar, -win.x * s, -win.y * s, this.world.cols * s, this.world.rows * s);
      g.globalCompositeOperation = 'source-over';
    }
    this.ashDirty = false;
  }

  /** Everything the day knows about the fire, composited onto the ground. The frame carries
   *  no elapsed time: what the plume looks like follows from the day's hour, so so does
   *  every pixel baseline, and a paused day draws a still one because the hour is not
   *  moving. */
  render(fire, game) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // A view the painted ground no longer under is the one thing a frame has to settle before
    // it can composite anything, and it is also what decides whether this frame pays for a
    // rebuild at all: a pan inside the painted margin is a blit.
    this.syncRaster();
    // The arrival history *is* the state while the map is being read back, and rebuilding it is
    // one pass over the grid, so it happens on every frame the slider is moving rather than being
    // cached against an hour the slider may never come back to.
    const review = this.reviewAt === null ? null : stateAt(fire, this.reviewAt, this.shown);
    // Mask first, ground second: the mask is what says which part of the ground has to be
    // painted twice. The order was the other way when the ash layer covered the whole field.
    if (this.stateDirty || review !== null) this.paintMask(fire, review === null ? null : this.shown);
    if (this.terrainDirty) {
      this.buildBase();
      this.paintGround();
    }
    if (this.ashRect !== null) this.paintAsh();
    // The composite is the part that costs, so it happens when the mask moved or the ground
    // under it did -- and not on the other fifty-nine frames a second in which a slowly
    // advancing edge has taken no new ground.
    if (this.ashDirty) this.cutAsh(this.burnt);

    const w = this.world.cols * this.cellPx * this.dpr;
    const h = this.world.rows * this.cellPx * this.dpr;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    this.blitWindow(ctx, this.field);
    // Above the ground and below the ash: what has burnt keeps its own speckle and deliberately
    // takes no fuel boundaries back, because a burnt valley outlined in polygons is a map of
    // last week. The path is only as fresh as the terrain layer it was built with, and the two
    // are invalidated by the same cut.
    if (this.fuelEdges !== null) {
      const ink = this.style.fuelEdgeInk;
      ctx.strokeStyle = `rgba(${ink[0]}, ${ink[1]}, ${ink[2]}, ${ink[3]})`;
      ctx.lineWidth = this.style.fuelEdgePx;
      ctx.stroke(this.fuelEdges);
    }
    this.blitWindow(ctx, this.ash);
    // Which afternoon took this ground, on the one screen where the question is worth asking.
    // The picked morning wears the fire's own colour and every other morning's burnt ground
    // steps back, so the answer is a shape on the map rather than a colour to look up: at a
    // phone's two and a half pixels a cell, a three-tone key asked the reader to compare swatches
    // they could not resolve, and the key itself ate half the picture it was explaining.
    // Built at one pixel a cell and blitted with the filter on, which is how the scar's edge is
    // drawn soft, and only ever on the morning the season ends -- `0` takes the layer off.
    if (this.morning > 0) {
      if (this.morning !== this.morningBuilt) this.buildMorning();
      ctx.drawImage(this.morningMask, this.ox * this.dpr, this.oy * this.dpr, w, h);
    }
    // The wind, read off the ground: under the lines somebody cut and under the fire, because
    // it is a property of the country and the hour rather than of where the front has got to.
    // It is measured at whatever hour the picture is showing, including a reviewed one, which
    // is what lets a player scrub back to the morning and see why the line cut at ten was
    // standing on the wrong face by two.
    //
    // Re-measured every frame it is on. That costs well under a millisecond and retires a class
    // of bug: the field is nil wherever ground cannot carry, so a cut, a backburn and a scar all
    // change it, and a layer with an invalidation rule for three events is a layer that goes
    // stale on the fourth. The grid it is nil about is the one this frame is drawn from -- live
    // `fire.state`, or `shown`, which is where `stateAt` leaves the reviewed hour's own state.
    // (`review` itself is the list of cells alight then, which the firelight pass wants and this
    // does not; the first draft of this line passed it and blanked the whole layer, which is what
    // the browser layer's read-back hash is there to catch.)
    if (this.assist !== null && game !== undefined && game !== null) {
      const table = this.reviewAt === null ? game.table : tableAt(game, this.reviewAt);
      windAssist(this.world, table, review === null ? fire.state : this.shown, this.assist);
      this.paintAssist(table.authority);
      // The layer's own blend: `source-over` lays a tint over the country, while `soft-light`
      // and `overlay` push the ground's own shading the same way and keep its hue. Which one
      // this is is a picture decision, so it is a knob rather than a constant.
      ctx.globalCompositeOperation = this.assistStyle.blend;
      ctx.drawImage(this.assistCanvas, this.ox * this.dpr, this.oy * this.dpr, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.line, this.ox * this.dpr, this.oy * this.dpr, w, h);
    ctx.imageSmoothingEnabled = true;
    // The light first, and under every mark: it falls on the ground, and the forecast and the
    // chalk are marks somebody drew on top of that ground.
    if (review === null) this.#firelight(ctx, fire, w, h);
    // The forecast under the fire and over the ground: the front's own glow has to stay the
    // brightest thing on the map, and the wash belongs under it.
    if (this.projection !== null) {
      ctx.drawImage(this.fore, this.ox * this.dpr, this.oy * this.dpr, w, h);
    }
    // The chalk goes over the forecast: what the player is thinking about has to stay legible
    // on top of the future it is being thought about.
    if (this.tried !== null) {
      ctx.drawImage(this.proposal, this.ox * this.dpr, this.oy * this.dpr, w, h);
      this.strokeProposal(ctx);
    }

    const cell = this.cellPx * this.dpr;
    const px = (x) => (this.ox + x * this.cellPx + this.cellPx / 2) * this.dpr;
    const py = (y) => (this.oy + y * this.cellPx + this.cellPx / 2) * this.dpr;

    // Reading the afternoon back replaces the front with a marker. The replay is exact about
    // which cells were alight at the hour it stopped on and silent about how tall their flames
    // were, and a flame sprite's size *is* a flame length -- so the sprites, the ground they
    // light and the smoke they loft all stay off, rather than being drawn from a number the
    // history does not hold.
    if (review === null) {
      this.#frontSprites(fire, px, py, cell);
      this.#smoke(fire, game, px, py, cell);
    } else {
      this.#reviewFront(review, px, py, cell);
    }
    // Both boxes the card and the plate have to dodge are written by the pass that draws the
    // thing inside them, so both start empty every frame: a box left over from the frame before
    // is a fact about a map that has since moved.
    this.fireBox = null;
    // What is standing on the picture this frame -- the card the page speaks through, the chips,
    // the loupe's panel -- read once, because three passes ask and a hidden overlay is in nobody's
    // way. The boxes are the map's own CSS pixels, the same space the label boxes are written in.
    this.overlay = typeof this.siteAvoid === 'function' ? this.siteAvoid() : [];
    if (game) this.#houses(game, px, py, cell);
    if (review === null) this.#findable(fire, px, py, cell);
    this.#sitePlate();
  }

  /** What the ground inside the window is made of, as one number: fuel, whether it has been cut,
   *  and whether it is burnt -- on the hour the picture is showing, which is the hour the plate is
   *  a magnifier over. Reading-back an afternoon replaces the front with `shown`, so the burnt term
   *  has to come from the same array `paintMask` cut the ash mask out of, or scrubbing the clock
   *  would leave the plate holding yesterday's scar. The plate is repainted when this moves, which is why a
   *  front working across the far side of the valley costs it nothing. Measured on 2026-12-07,
   *  rebuilding on every frame that the state moved anywhere cost 11 ms at the phone's 304 px plate
   *  and 17.7 ms at 410 px, against 0.26 ms cached -- and the plate is up while somebody is reading
   *  a place, which is exactly when the afternoon should still be running. A hundred cells hashed
   *  once a frame is the whole price.
   */
  #plateSignature(x0, y0, n) {
    const { cols, fuel, cut, load } = this.world;
    const review = this.reviewAt !== null;
    const shown = this.shown;
    let h = 0;
    for (let y = Math.floor(y0); y < y0 + n; y += 1) {
      for (let x = Math.floor(x0); x < x0 + n; x += 1) {
        const i = y * cols + x;
        const gone = review ? shown[i] === BURNT : load[i] <= 0;
        h = (31 * h + 3 * fuel[i] + (cut[i] === 1 ? 5 : 0) + (gone ? 7 : 0)) | 0;
      }
    }
    return h;
  }

  /**
   * The patch of ground a plate is about, painted at the plate's own resolution.
   *
   * The map blits the field -- three samples across a cell, then the browser's filter -- because
   * it has to fit 220 × 150 cells into a few hundred pixels. A plate shows nine cells in four
   * hundred, and the same three samples stretched that far is a blur with the contours missing
   * from it. So the plate calls `paintLayer` with a window: the same law, sampled finer, not a
   * second renderer with its own opinion about what the ground looks like.
   *
   * Cached against the window, the size, and what the ground inside it is made of -- see
   * `#plateSignature` -- and dropped when `paintGround` repaints the ground under it.
   */
  #plateGround(x0, y0, n, P) {
    const key = `${x0}|${y0}|${n}|${P}|${this.#plateSignature(x0, y0, n)}`;
    if (this.plateKey !== null && this.plateKey === key) return this.plateCanvases.ground;
    let box = this.plateCanvases;
    if (box === null || box.size !== P) {
      const ground = document.createElement('canvas');
      ground.width = P;
      ground.height = P;
      const ash = document.createElement('canvas');
      ash.width = P;
      ash.height = P;
      const groundCtx = ground.getContext('2d');
      const ashCtx = ash.getContext('2d');
      box = { size: P, ground, groundCtx, ash, ashCtx,
        groundPixels: groundCtx.createImageData(P, P), ashPixels: ashCtx.createImageData(P, P) };
      this.plateCanvases = box;
    }
    const view = { x: x0, y: y0, cols: n, rows: n, scale: P / n, put: [0, 0] };
    const contour = this.contourInterval();
    this.paintLayer(this.base, contour, this.style.grain, box.groundPixels, box.groundCtx, view);
    this.paintLayer(this.ashBase, contour, ASH_GRAIN, box.ashPixels, box.ashCtx, view);
    // The ash is cut out of the burnt mask the way the map cuts it -- see `cutAsh` -- so the
    // plate's scar has the same soft edge as the scar it is a magnifier over.
    const a = box.ashCtx;
    a.globalCompositeOperation = 'destination-in';
    a.imageSmoothingEnabled = true;
    a.imageSmoothingQuality = 'high';
    a.drawImage(this.scar, x0, y0, n, n, 0, 0, P, P);
    a.globalCompositeOperation = 'source-over';
    box.groundCtx.drawImage(box.ash, 0, 0);
    this.plateKey = key;
    return box.ground;
  }

  /**
   * The ground about one place, magnified, somewhere clean on the map it came from.
   *
   * A 15 m cell is 3.4 CSS px on a laptop and about 1.6 on the phone this is played on, so the
   * clearance a place asks for -- two cells, in the day's own arithmetic -- is a smudge under
   * the place's own name. The row can say `7 to clear · 200 m` and the pencil can mark those
   * seven cells, and neither of them can be *seen*. This is the one part of the game whose
   * decisions are smaller than a finger, so the page draws that window again at the size the
   * decision needs.
   *
   * The marks -- the lines that were cut, the chalk, the fire's own light -- are blitted out of
   * the cell-resolution layers with the filter off, because a cell is what the model has and a
   * smoothed firebreak would lie about where it ends. The ground under them is *repainted* at the
   * plate's own resolution, by the same `paintLayer` that paints the valley: scaling three samples
   * per cell up to forty is a blur with the contours missing from it, and the plate is the one
   * place the page is asked to show ground bigger than the finger.
   */
  #sitePlate() {
    const site = this.site;
    if (site === null) return;
    const ctx = this.ctx;
    const { cols, rows } = this.world;
    const n = Math.max(3, Math.min(site.cells, cols, rows));
    const half = (n - 1) / 2;
    const x0 = Math.max(0, Math.min(cols - n, site.x - half));
    const y0 = Math.max(0, Math.min(rows - n, site.y - half));
    const viewW = this.canvas.width / this.dpr;
    const viewH = this.canvas.height / this.dpr;
    const size = Math.max(96, Math.min(Math.min(viewW, viewH) * 0.44, 210));
    if (size >= Math.min(viewW, viewH) * 0.62) return;
    const inset = 9;
    const hx = this.ox + (site.x + 0.5) * this.cellPx;
    const hy = this.oy + (site.y + 0.5) * this.cellPx;
    // Every position it could occupy, scored: nothing live on the picture may be covered, and of
    // the positions that are free the one furthest from the place wins, so the plate never sits on
    // the ground it came to show. The boxes come from the page -- `siteAvoid` -- because the note
    // card over the map moves, and the clock chips are on the picture on a laptop and under it on
    // a phone.
    // Three classes of thing may be in the way, in the order it is worth stepping back for: the
    // card the page is speaking through, then the chips, then a place's own name. When every
    // position is free -- which is what a laptop's map looks like with its chips on the picture
    // and a name in two of the corners -- the plate still draws, where it costs the least. Pinning
    // this to the four corners was measured on 2026-12-07 and every corner was taken: two by a
    // chip, two by a name, and the cheapest of the four ate 55 px off the end of the ridge hut's
    // price. A loupe is allowed to slide.
    const blocks = [];
    for (const r of this.overlay) blocks.push({ ...r, cost: 3 });
    for (const box of this.placeBoxes ?? []) {
      // The plate's own place is not in the way of the plate about it.
      if (box.i !== site.i) blocks.push({ ...box, cost: 1 });
    }
    const xs = [inset, viewW - size - inset];
    const ys = [inset, viewH - size - inset];
    for (let x = inset; x <= viewW - size - inset; x += PLATE_SLIDE) xs.push(x);
    for (let y = inset; y <= viewH - size - inset; y += PLATE_SLIDE) ys.push(y);
    let best = null;
    for (const px0 of xs) {
      for (const py0 of ys) {
        let covered = 0;
        let cost = 0;
        for (const r of blocks) {
          const area = Math.max(0, Math.min(px0 + size, r.x + r.width) - Math.max(px0, r.x))
            * Math.max(0, Math.min(py0 + size, r.y + r.height) - Math.max(py0, r.y));
          if (area === 0) continue;
          covered += area;
          cost = Math.max(cost, r.cost);
        }
        const d = Math.hypot(px0 + size / 2 - hx, py0 + size / 2 - hy);
        const score = (covered > 0 ? cost * 1e9 : 0) + covered - d;
        if (best === null || score < best.score) best = { score, x: px0, y: py0 };
      }
    }
    const dx = best.x * this.dpr;
    const dy = best.y * this.dpr;
    // Where the plate ended up, in CSS pixels, so a check can ask the page where the picture
    // put a thing rather than measuring the pixels for a box it has to guess at.
    this.siteRect = { x: best.x, y: best.y, width: size, height: size };
    // And which cells it is holding, in the model's own units, for the same reason: the two
    // rectangles are the same fact at two resolutions and a check needs both to line one up
    // with the other.
    this.siteWindow = { x: x0, y: y0, cells: n };
    const P = Math.round(size * this.dpr);
    const strip = Math.round(19 * this.dpr);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 12 * this.dpr;
    ctx.fillStyle = '#0c0a09';
    ctx.fillRect(dx, dy, P, P);
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.rect(dx, dy, P, P);
    ctx.clip();
    // The ground first, painted at the plate's own resolution rather than magnified out of the
    // field -- see `#plateGround`. It is a 1:1 blit of a raster built for exactly this size, so
    // the filter has nothing to do with it either way.
    ctx.drawImage(this.#plateGround(x0, y0, n, P), dx, dy);
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.line, x0, y0, n, n, dx, dy, P, P);
    if (this.tried !== null) ctx.drawImage(this.proposal, x0, y0, n, n, dx, dy, P, P);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.glow, x0, y0, n, n, dx, dy, P, P);
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = smooth;

    // The width the day asks for, in the ring the map already uses for a threatened place.
    const cx = dx + ((site.x - x0) + 0.5) / n * P;
    const cy = dy + ((site.y - y0) + 0.5) / n * P;
    const r = (site.reachCells + 0.5) / n * P;
    ctx.lineWidth = 3 * this.dpr;
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.4 * this.dpr;
    ctx.strokeStyle = 'rgba(255, 176, 64, 0.92)';
    ctx.stroke();

    // The place itself. The map draws it in the label pass, which is not one of the layers, and
    // a plate about a farmhouse that does not show the farmhouse asks the player to do the
    // arithmetic about which end of the ring is the front door.
    {
      const yard = P / n * 1.5;
      ctx.fillStyle = 'rgba(198, 180, 146, 0.5)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, yard * 0.68, yard * 0.53, 0, 0, Math.PI * 2);
      ctx.fill();
      const w = yard * 0.62;
      const h = yard * 0.44;
      ctx.fillStyle = '#cbbfa8';
      ctx.fillRect(cx - w / 2, cy - h / 2, w, h / 2);
      ctx.fillStyle = '#8b8070';
      ctx.fillRect(cx - w / 2, cy, w, h / 2);
      ctx.strokeStyle = 'rgba(28,24,20,0.8)';
      ctx.lineWidth = Math.max(1, this.dpr);
      ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    }

    // The scale, written on the plate rather than under it: a magnifier that does not say how
    // much it magnifies is a picture, not a measurement. Fitted to the plate, because the plate
    // is 96 px on a small phone and `the lower farm · 135 m across` is not 96 px of words; when
    // the name will not fit, the number is the part that has to be there.
    ctx.fillStyle = 'rgba(12, 10, 9, 0.82)';
    ctx.fillRect(dx, dy + P - strip, P, strip);
    const scale = `${n * CELL} m across`;
    const caption = `${site.name} · ${scale}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(241, 231, 214, 0.94)';
    let px = 10.5;
    for (; px >= 8; px -= 0.5) {
      ctx.font = `600 ${Math.round(px * this.dpr)}px ${this.uiFont}`;
      if (ctx.measureText(caption).width <= P - 14 * this.dpr) break;
    }
    if (ctx.measureText(caption).width > P - 14 * this.dpr) {
      ctx.font = `600 ${Math.round(10.5 * this.dpr)}px ${this.uiFont}`;
      ctx.fillText(scale, dx + 7 * this.dpr, dy + P - strip / 2);
    } else {
      ctx.fillText(caption, dx + 7 * this.dpr, dy + P - strip / 2);
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(241, 231, 214, 0.4)';
    ctx.lineWidth = Math.max(1, this.dpr);
    ctx.strokeRect(dx + 0.5, dy + 0.5, P - 1, P - 1);
  }

  /** The live front: flame sized by the model's own flame length, embers behind it. */
  #frontSprites(fire, px, py, cell) {
    const ctx = this.ctx;
    // A front has to read as one line of flame, not a row of lights. Cell centres are
    // five samples apart on a laptop, so a flame drawn at the size of its cell leaves dark
    // gaps the eye reads as separate fires: a head flame is drawn two and a half cells
    // across, which overlaps its neighbours into a band, and grows from there with the
    // flame length the model computed rather than with anything the painter invents.
    // Behind the head the ground is still alight and gets a dim ember -- a third of the
    // cells, one and a half times a cell, because that is what a fire looks like from the
    // air and a few thousand bright sprites is a frame budget.
    ctx.globalCompositeOperation = 'lighter';
    const { cols, rows } = this.world;
    let drawn = 0;
    for (let i = 0; i < fire.state.length; i += 1) {
      if (fire.state[i] !== BURNING) continue;
      const flame = fire.flame[i];
      const x = i % cols;
      const y = (i / cols) | 0;
      // The state the crew can work, drawn as what it is: no flame standing, and a ground
      // that still glows. The threshold is the day's, not the painter's -- `Day.mopAt` refuses
      // everything above it and takes everything below, so these are precisely the cells the
      // mop will accept, and a tool whose ground is not drawn is a tool that is not there.
      if (flame <= HAND_FLAME_MAX) {
        const n = hash2(i + 5);
        const size = cell * (1.1 + n[1] * 0.3);
        ctx.globalAlpha = 0.36 + n[2] * 0.24;
        ctx.drawImage(this.ember,
          px(x) + n[0] * cell * 0.6 - size / 2,
          py(y) + n[2] * cell * 0.6 - size / 2, size, size);
        continue;
      }
      const head = touchesFuel(fire, cols, rows, x, y);
      if (!head) {
        drawn += 1;
        if (drawn % 3 !== 0) continue;
      }
      const n = hash2(i + 1);
      // Ragged, on purpose. Cell centres sit on a lattice, and a flame drawn at each one
      // exactly draws the front as a stroked path with 45 degree corners, which is the
      // single most convincing tell that a picture is a diagram. Half a cell of offset and
      // a third of a size of variation, hashed from the cell so the same fire shuffles the
      // same way every frame and every baseline.
      const size = (head ? cell * (2.5 + Math.min(4.5, flame / 3)) : cell * 1.5) * (0.78 + n[1] * 0.44);
      const sprite = size < cell * 2.5 ? this.flames[0] : size < cell * 4 ? this.flames[1] : this.flames[2];
      ctx.globalAlpha = head ? Math.min(0.95, 0.5 + flame / 14) : 0.2;
      ctx.drawImage(sprite,
        px(x) + n[0] * cell - size / 2,
        py(y) + n[2] * cell - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** The front at an hour that has already gone by: the alight cells painted flat, with a dark
   *  casing on every edge the band exposes.
   *
   *  This used to be soft radial sprites, additively stacked, on the theory that a marker should
   *  not look like a fire. What it actually looked like was weather: at three device pixels per
   *  cell the blobs overlapped into a mottle with no edge, and over pale grass or old ash the
   *  whole thing vanished. A flat tint is unmistakably a tint rather than a flame -- nothing about
   *  it claims a height -- and the hairline is what carries the marker over ground the tint cannot
   *  separate itself from, which on this map is standing grass.
   *
   *  The hairline goes on every exposed edge, not just the leading one: an hour whose band touches
   *  yesterday's scar or a cut line has to be separable from that ground, and picking which edges
   *  "count" would be the painter deciding what the player may tell apart. */
  #reviewFront(burning, px, py, cell) {
    const ctx = this.ctx;
    const { cols } = this.world;
    const shown = this.shown;
    const rgb = REVIEW_COLOUR.join(',');
    ctx.fillStyle = `rgba(${rgb},0.34)`;
    for (const i of burning) {
      const x = i % cols;
      const y = (i / cols) | 0;
      ctx.fillRect(px(x) - cell / 2, py(y) - cell / 2, cell + 0.5, cell + 0.5);
    }
    // Half a cell of casing on a three-pixel cell would be the whole band; one device pixel is
    // the least the raster can do and is enough once the ribbon beside it is uniform.
    const w = Math.max(1, Math.round(cell * 0.3));
    const half = w / 2;
    ctx.fillStyle = 'rgba(26,19,13,0.8)';
    for (const i of burning) {
      const x = i % cols;
      const y = (i / cols) | 0;
      const x0 = px(x) - cell / 2;
      const y0 = py(y) - cell / 2;
      if (x === 0 || shown[i - 1] !== BURNING) ctx.fillRect(x0 - half, y0 - half, w, cell + w);
      if (x === cols - 1 || shown[i + 1] !== BURNING) ctx.fillRect(x0 + cell - half, y0 - half, w, cell + w);
      if (y === 0 || shown[i - cols] !== BURNING) ctx.fillRect(x0 - half, y0 - half, cell + w, w);
      if (shown[i + cols] !== BURNING) ctx.fillRect(x0 - half, y0 + cell - half, cell + w, w);
    }
  }

  /** Refill the cell-sized light buffer from the burning cells and blit it additively.
   *
   *  Cost is proportional to the fire, not to the map: with nothing alight the pass writes
   *  nothing and draws nothing, so a calm morning and a spent afternoon cost what they did
   *  before. A frame with the 14:00 head on it -- 4,027 cells alight -- sums 45 taps into a
   *  33k-cell buffer and does one scaled `drawImage`.
   */
  #firelight(ctx, fire, w, h) {
    const { cols, rows } = this.world;
    const buf = this.light;
    let lit = false;
    for (let i = 0; i < fire.state.length; i += 1) {
      if (fire.state[i] !== BURNING) continue;
      const metres = fire.flame[i];
      if (metres <= 0) continue;
      lit = true;
      const x0 = i % cols;
      const y0 = (i / cols) | 0;
      for (let k = 0; k < FIRELIGHT_TAPS.length; k += 1) {
        const tap = FIRELIGHT_TAPS[k];
        const x = x0 + tap[0];
        const y = y0 + tap[1];
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        buf[y * cols + x] += metres * tap[2];
      }
    }
    if (!lit) return;
    const data = this.glowPixels.data;
    const [wr, wg, wb] = this.firelight.warm;
    const gain = this.firelight.gain;
    for (let i = 0, p = 0; i < buf.length; i += 1, p += 4) {
      const v = buf[i] * gain;
      data[p] = wr;
      data[p + 1] = wg;
      data[p + 2] = wb;
      data[p + 3] = v >= 255 ? 255 : v;
    }
    this.glowCtx.putImageData(this.glowPixels, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
    // Bilinear, not the bicubic the ground layers ask for: this buffer is light, already a
    // smooth field at cell resolution, and the sharper filter costs 2.5 ms a frame on the
    // 14:00 head to take the same ramp from 220 cells to the screen.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.glow, this.ox * this.dpr, this.oy * this.dpr, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'source-over';
    buf.fill(0);
  }


  /**
   * The plume.
   *
   * Smoke is the cheapest honest tell on the map: it left the fire reading the same wind the
   * front is reading, so a column leaning south-west says where the day is going an hour
   * before the fire does.
   *
   * Where a parcel sits comes from the air it has actually travelled in -- `airTravel`
   * integrates the day's wind from the hour the parcel was released to this one -- rather
   * than from the breeze blowing now. Two things fall out of that. A jump across the morning
   * answers with a plume that has been through the morning's gusts rather than one blown
   * steady for four hours; and the picture is a function of the state and the hour instead
   * of how many frames it took to reach them, which is what lets a pixel baseline promise
   * the same valley twice. A paused day is still, because the hour is not moving.
   *
   * It holds a target population rather than a spawn rate, with each parcel born partway
   * through its own life and back along the road it would have taken: a rate would need
   * hundreds of steps to fill the plume after a jump, and a tell that only looks right after
   * five minutes of watching is not much of a tell.
   *
   * And it comes off the hottest ground in front of it. Emission *is* heat release, which is
   * the thing lifting the ash off the floor at all, so the thickest column on the map stands
   * over the head: the sky is a second way of finding the one thing a player is hunting for.
   *
   * There used to be a second sprite here, a warm glow over the young end of the column on
   * the argument that a plume's base is standing in a furnace. Painting the same frame with
   * and without that one layer moved 0.3 per cent of the picture and nothing a person could
   * point at, so the sprite, its two constants and the composite switches are gone and smoke
   * is one pale tone again.
   */

  #smoke(fire, game, px, py, cell) {
    const hour = game.hour;
    const puffs = this.puffs;
    for (let i = puffs.length - 1; i >= 0; i -= 1) {
      if (hour - puffs[i].birth >= puffs[i].life / 3600) puffs.splice(i, 1);
    }
    // What the front asks for, before the budget answers. The two numbers are kept apart
    // because the second one is also what a drawn parcel has to stand for.
    const demand = Math.floor(fire.burningCount / PUFF_PER_CELLS);
    const want = Math.min(SMOKE_LIMIT, demand);
    const { cols } = this.world;
    const lit = fire.burningCells;
    while (puffs.length < want && lit.length > 0) {
      // Counted up rather than drawn at random: the same fire has to throw the same plume in
      // the same places in every frame and every baseline. Two candidates are read and the
      // hotter kept, which is a weighted sample cheap enough to run per puff -- the honest
      // alternative is a prefix sum rebuilt every time the front moves, and by mid-afternoon
      // a third of the valley is alight.
      const a = lit[this.spawned % lit.length];
      const b = lit[(this.spawned + 61) % lit.length];
      const i = fire.flame[b] > fire.flame[a] ? b : a;
      const n = hash2(this.spawned += 1);
      // A second draw, salted off the birth cell rather than the spawn count: `hash2` hands
      // back three numbers and a fourth would have come out `undefined`, which turns a size
      // into NaN and a NaN size into a sprite that is not drawn at all -- a plume that
      // silently stops existing, with nothing in the console to say so.
      const j = hash2(i + 7717);
      const life = PUFF_LIFE[0] + (n[0] + 0.5) * (PUFF_LIFE[1] - PUFF_LIFE[0]);
      puffs.push({
        cx: (i % cols) + n[2] * 0.9,
        cy: Math.floor(i / cols) + n[0] * 0.9,
        birth: hour - ((n[1] + 0.5) * life) / 3600,
        life,
        // The column's silhouette is the sum of a hundred ellipses, and if they are all the
        // same size that sum has a smooth outline, which is the tell that a plume is a
        // drawing. Four fifths of a size of variation, hashed off the birth cell so the same
        // ground throws the same shape in every frame and every baseline.
        size: 0.72 + (j[0] + 0.5) * 0.56,
        steam: false,
      });
    }
    const ctx = this.ctx;
    const bundle = Math.min(PUFF_BUNDLE, Math.max(1, demand / Math.max(1, puffs.length)));
    for (const p of puffs) {
      const t = ((hour - p.birth) * 3600) / p.life;
      const left = Math.max(0, 1 - t);
      const rise = Math.min(1, t / PUFF_RISE);
      const one = PUFF_PEAK * rise * rise * (3 - 2 * rise) * left ** 1.3 * (p.steam ? 1.4 : 1);
      const alpha = Math.min(0.92, 1 - (1 - one) ** bundle);
      if (alpha < 0.012) continue;
      const run = airTravel(p.birth, hour, game.regime, game.seed);
      const east = run.x / CELL;
      const south = run.y / CELL;
      const across = cell * (PUFF_BIRTH + (p.steam ? 1.5 : PUFF_CROSS) * t) * p.size;
      const long = p.steam ? across : across + cell * PUFF_STRETCH * t * p.size;
      // The long axis is the road the parcel has come along, so the shear that stretches a
      // column also turns it: parcels released before the change still lie along the old
      // bearing and the ones dropped a minute ago along the new one.
      ctx.translate(px(p.cx + east), py(p.cy + south));
      ctx.rotate(Math.atan2(south, east));
      ctx.globalAlpha = alpha;
      ctx.drawImage(this.smoke, -long / 2, -across / 2, long, across);
      // Every layer after this one is composited in untransformed device pixels.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * One puff off ground a crew has just worked, at the cell the stroke cooled.
   *
   * Cooling a cell changes the picture by one cell of pale ash out of thirty-three thousand,
   * which nobody can see happen at five samples a cell -- so a tool that costs a fifth of the
   * crew's day and moves nothing on screen is a tool that reads as broken. The stroke answers
   * instead, with the plume's own sprite and the plume's own wind: what a swatted edge
   * actually does is lift ash and let off steam, and that is the whole of the effect. It is
   * not lofted, so it neither stretches nor glows, and it hangs where the wind is weakest.
   *
   * `hour` comes from the caller that has the day, because a parcel carries its release hour
   * like every other one: a paused day freezes it, and a pixel baseline of the moment after a
   * stroke still reproduces.
   */
  steam(cellX, cellY, hour) {
    if (this.puffs.length >= SMOKE_LIMIT) return;
    this.puffs.push({ cx: cellX, cy: cellY, birth: hour, life: PUFF_LIFE[1] * 0.55,
      size: 1, steam: true });
  }

  /**
   * The three places a person lives, which is what the day is actually about.
   *
   * On a laptop a cell is five samples wide, so a house drawn at the size of its cell is a
   *  smudge: the icon has a floor in device pixels instead, and stands in a clearing --
   * ground the farm has already cleared -- so it reads as a place rather than as a dot. A
   * lost house becomes a collapsed stub on pale ash, because 'the fire reached it' has to
   * be legible on the map and not only in the log.
   *
   * The amber ring is the one piece of advice the map gives. The day decides it, out of
   * the same radiant reach that decides whether a house is lost, so the ring cannot
   * promise a safety the rules then take away; the painter only draws what `day` settled.
   */
  #houses(game, px, py, cell) {
    const ctx = this.ctx;
    const size = Math.max(11 * this.dpr, cell * 2.1);
    // Where each place's name and roof sit, in CSS pixels, for the one thing on the map that
    // has to choose a corner: a plate that lands on a place has eaten a fact.
    this.placeBoxes = [];
    {
      ctx.font = `600 ${Math.round(11 * this.dpr)}px ${this.uiFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
    }
    // Where a read-back has stopped, a place is drawn as it stood then: `lostHour` null means it
    // was already down when the morning started, and a number is the hour today took it.
    const at = this.reviewAt === null
      ? Number.POSITIVE_INFINITY
      : game.startHour + this.reviewAt / 3600;
    for (const house of game.houses) {
      const lost = house.lost && (house.lostHour === null || house.lostHour <= at);
      const cx = px(house.x);
      const cy = py(house.y);

      // The clearing: opened, pale ground, and the widest thing about the place.
      ctx.fillStyle = lost ? 'rgba(138,130,122,0.50)' : 'rgba(198,180,146,0.46)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, size * 1.02, size * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();

      const w = size * 0.5;
      const h = size * 0.36;
      ctx.save();
      ctx.translate(cx, cy);
      // Each place sits at the angle its own ground allows, taken from its cell index so
      // the same map always draws the same three roofs.
      ctx.rotate((((house.i * 2654435761) >>> 20) / 1048576 - 0.5) * 0.8);
      if (lost) {
        ctx.fillStyle = 'rgba(228,222,214,0.6)';
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 0.5, size * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2b2622';
        ctx.fillRect(-w / 2, -h / 3, w, h * 0.66);
      } else {
        // A gabled roof from above, one fall lit and one in shade, so the icon has volume
        // at eleven pixels without needing an outline to be read as a building.
        ctx.fillStyle = '#cbbfa8';
        ctx.fillRect(-w / 2, -h / 2, w, h / 2);
        ctx.fillStyle = '#8b8070';
        ctx.fillRect(-w / 2, 0, w, h / 2);
        ctx.strokeStyle = 'rgba(28,24,20,0.8)';
        ctx.lineWidth = Math.max(1, this.dpr);
        ctx.strokeRect(-w / 2, -h / 2, w, h);
      }
      ctx.restore();

      const ty = cy + size * 1.05;
      // What this door still has to do, in cells and in the crew's own metres, under its own
      // name. The width a place needs is not something an eye can judge -- 15 m is one cell and
      // 30 m is two, and both are smaller than the roof -- so the map says the count instead,
      // where you are already looking at the place; and the price travels with it because eight
      // cells of grass and eight cells of forest are not the same job, and on a phone held
      // upright the list beside the map, which says both, is below the screen. It moves while
      // you cut: 24, then 12, then nothing, because a place whose ground is bare stops asking.
      // Worked out here, before the box below, because the box has to cover the words that get
      // drawn and drawing them is how you find out how wide they are.
      const need = house.lost ? null : game.exposure(house);
      const say = need === null || need.standing <= 0
        ? null : `${need.standing} to clear \u00b7 ${Math.round(need.cost)} m`;
      let subW = 0;
      if (say !== null) {
        ctx.font = `500 ${Math.round(9.5 * this.dpr)}px ${this.uiFont}`;
        subW = ctx.measureText(say).width;
        ctx.font = `600 ${Math.round(11 * this.dpr)}px ${this.uiFont}`;
      }
      // The roof and both lines under it are one thing on the map, so they get one box: a plate
      // that lands between a name and its price leaves the price stranded, reading as nobody's.
      // The box is measured from the words that get drawn rather than guessed from the cell,
      // which is what lets the card, the loupe and the fire's label dodge the whole of it.
      const boxW = Math.max(ctx.measureText(house.name).width, subW, size) + 6 * this.dpr;
      const boxTop = cy - size * 0.8;
      const boxBottom = ty + (say === null ? 11 * this.dpr : 21 * this.dpr);
      const box = { i: house.i, x: (cx - boxW / 2) / this.dpr, y: boxTop / this.dpr,
        width: boxW / this.dpr, height: (boxBottom - boxTop) / this.dpr };
      box.shown = !this.onGlass(box);
      this.placeBoxes.push(box);

      if (house.threat) {
        ctx.strokeStyle = 'rgba(255,176,64,0.95)';
        ctx.lineWidth = 2 * this.dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 1.22, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (box.shown) {
        ctx.lineWidth = 3.5 * this.dpr;
        ctx.strokeStyle = 'rgba(16,13,11,0.9)';
        // Round joins, or the halo gets points: a miter join on the outline of a letter --
        // the corner of an `r`, the vertex of a `w` -- throws a spike outwards three and a
        // half device pixels, which at this size reads as a black burr under the word
        // rather than as an outline. Seen on the lower farm's `w` in a desktop frame.
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeText(house.name, cx, ty);
        ctx.fillStyle = house.lost ? 'rgba(206,196,184,0.72)' : 'rgba(241,231,214,0.96)';
        ctx.fillText(house.name, cx, ty);

        if (say !== null) {
          ctx.font = `500 ${Math.round(9.5 * this.dpr)}px ${this.uiFont}`;
          ctx.lineWidth = 3 * this.dpr;
          ctx.strokeStyle = 'rgba(16,13,11,0.9)';
          ctx.strokeText(say, cx, ty + 11.5 * this.dpr);
          ctx.fillStyle = 'rgba(232,161,60,0.98)';
          ctx.fillText(say, cx, ty + 11.5 * this.dpr);
          ctx.font = `600 ${Math.round(11 * this.dpr)}px ${this.uiFont}`;
        }
      }
    }
  }

  /**
   * Where the fire is, while it is still small enough to miss.
   *
   * A ring around the front's extent and the two words that go with it, said plainly enough to
   * be worth reading at a glance: `the fire`, and when nothing in it stands higher than a crew
   * can work, `the fire -- small enough to put out`. Both are read off the model -- the extent is
   * the cells that are actually alight and the limit is `HAND_FLAME_MAX`, the same number
   * `Day.mopAt` refuses against -- so the ring cannot advertise a move the crew cannot make.
   *
   * Static on purpose. A pulse would be prettier and would make every pixel baseline of a
   * burning valley depend on when the frame was taken.
   */
  /**
   * Whether a box of the map's words is under something opaque right now.
   *
   * Words under a panel are not being read, and words with half of them under a panel read as a
   * page that drew the same name twice. Measured on a phone lying on its side at 10:20, where the
   * note card cut `the mill` away from `7 to clear -- 200 m` and left the price stranded with no
   * name over it, and on a phone held upright at 13:30, where the card took the name and left the
   * same price outside. So the panel wins the ground it covers and the words wait for it.
   */
  onGlass(box) {
    return this.overlay.some((r) => Math.min(box.x + box.width, r.x + r.width)
      > Math.max(box.x, r.x)
      && Math.min(box.y + box.height, r.y + r.height) > Math.max(box.y, r.y));
  }

  #findable(fire, px, py, cell) {
    const cells = fire.burningCells;
    if (cells.length === 0 || cells.length > FINDABLE_CELLS) return;
    const cols = this.world.cols;
    const ctx = this.ctx;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let highest = 0;
    for (const i of cells) {
      const x = i % cols;
      const y = (i / cols) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (fire.flame[i] > highest) highest = fire.flame[i];
    }
    const cool = highest <= HAND_FLAME_MAX;
    const pad = cell * 2.4;
    const cx = (px(minX) + px(maxX)) / 2;
    const cy = (py(minY) + py(maxY)) / 2;
    const rx = Math.max((px(maxX) - px(minX)) / 2 + pad, 11 * this.dpr);
    const ry = Math.max((py(maxY) - py(minY)) / 2 + pad, 11 * this.dpr);
    ctx.save();
    ctx.strokeStyle = cool ? 'rgba(255,196,92,0.95)' : 'rgba(255,176,64,0.5)';
    ctx.lineWidth = 1.5 * this.dpr;
    ctx.setLineDash([6 * this.dpr, 5 * this.dpr]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const label = cool ? 'the fire \u2014 small enough to put out' : 'the fire';
    ctx.font = `600 ${Math.round(11 * this.dpr)}px ${this.uiFont}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 3.5 * this.dpr;
    ctx.strokeStyle = 'rgba(16,13,11,0.9)';
    // Centred on the ring until the ring is near an edge, which is most of the time on a phone
    // in its pocket: the fire lands on the ridge at the top-left of the valley, and a centred
    // label there lost its first two words outside the frame. Measured rather than assumed --
    // this crop was reported as "fire -- small enough to put out" at 390 px wide.
    const halfWidth = ctx.measureText(label).width / 2 + 6 * this.dpr;
    const line = 11 * 1.2 * this.dpr;
    const inside = (x) => Math.min(Math.max(x, halfWidth), this.canvas.width - halfWidth);
    // Where to say it. Above the ring reads best and on a desktop it stays there; but the ring
    // lands on a place's words more often than not on a small map -- measured on both phone
    // shapes at 10:20, where this label was painted straight through `the ridge hut` and its own
    // price, and the one picture on the page that has to be legible was two sentences at once.
    // So the ring keeps its ground and the words move: every spot on the map that is clear of the
    // clock and the wind is scored by how much of the places' words it would sit on, and the
    // least crowded wins. A phone held sideways has the fire on the hut's doorstep and the frame
    // is 221 px tall, which is why sliding sideways is one of the choices and not only up or down,
    // and why one of the rows is the middle of the ring itself -- words inside a dashed ring are
    // unambiguous, and 35 spots cost a frame less than one illegible label costs the page.
    const above = cy - ry - 7 * this.dpr;
    const below = cy + ry + 17 * this.dpr;
    const spots = [];
    const rows = [above, below, above - line, below + line, cy - line / 2];
    const columns = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1];
    for (const t of rows) {
      if (t < 40 * this.dpr || t + line > this.canvas.height) continue;
      for (const k of columns) spots.push({ x: inside(cx + k * halfWidth), y: t });
    }
    const onWords = (s) => this.placeBoxes.reduce((sum, p) => p.shown === false ? sum : sum
      + Math.max(0, Math.min(s.x + halfWidth, (p.x + p.width) * this.dpr)
        - Math.max(s.x - halfWidth, p.x * this.dpr))
      * Math.max(0, Math.min(s.y + line, (p.y + p.height) * this.dpr) - Math.max(s.y, p.y * this.dpr)),
      0);
    const wordsAt = (s) => ({ x: (s.x - halfWidth) / this.dpr, y: s.y / this.dpr,
      width: (halfWidth * 2) / this.dpr, height: 11 * 1.2 });
    // A panel over the words costs more than a place's name under them: the ring still says
    // where the fire is, and the sentence goes into the log under the map either way.
    const free = spots.filter((s) => !this.onGlass(wordsAt(s)));
    const pool = free.length === 0 ? spots : free;
    const spot = pool.length === 0 ? { x: inside(cx), y: above < 40 * this.dpr ? below : above }
      : pool.reduce((best, s) => (onWords(s) < onWords(best) ? s : best), pool[0]);
    // Where those words sit, in CSS pixels, for the one thing on the map that chooses a corner:
    // a sentence about the fire must not stand on the only words saying where the fire is. The
    // line box is the font size the line was drawn at, and CSS pixels do not scale with density.
    const words = wordsAt(spot);
    words.shown = free.length > 0;
    if (words.shown) {
      ctx.strokeText(label, spot.x, spot.y);
      ctx.fillStyle = cool ? 'rgba(255,226,180,0.97)' : 'rgba(241,231,214,0.9)';
      ctx.fillText(label, spot.x, spot.y);
    }
    this.fireBox = words;
    ctx.restore();
  }

  /** The brush the player is holding, in cells, drawn where the finger is. */
  cursor(cellX, cellY, radius) {
    const ctx = this.ctx;
    const c = this.cellPx * this.dpr;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,236,196,0.9)';
    ctx.lineWidth = 2 * this.dpr;
    ctx.beginPath();
    ctx.arc((this.ox + (cellX + 0.5) * this.cellPx) * this.dpr,
      (this.oy + (cellY + 0.5) * this.cellPx) * this.dpr, radius * c, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/** Lambert against the world's one sun, in [0, 1]. */
function light(elev, cols, rows, i, out) {
  normalOf(elev, cols, rows, i, out);
  return Math.max(0, out[0] * SUN.x + out[1] * SUN.y + out[2] * SUN.z);
}

/** Three deterministic numbers in [-0.5, 0.5] from one counter. Not `Math.random`: a
 *  pixel baseline of a page with drifting smoke is only reproducible if the smoke is. */
/** The spread law as it stood at `seconds` into the afternoon, for a map that is showing an
 *  hour the day has already gone past. One table build per frame, which is what the front itself
 *  pays per step. */
function tableAt(day, seconds) {
  const read = day.reading(seconds);
  return buildTable(read.weather.fmc, read.weather);
}

function hash2(n) {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 16;
  return [((h & 1023) / 1024 - 0.5), (((h >>> 10) & 1023) / 1024 - 0.5), ((h >>> 20) & 1023) / 1024];
}

/** A burning cell with somewhere left to burn. */
function touchesFuel(fire, cols, rows, x, y) {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (fire.state[ny * cols + nx] === 0 && fire.world.fuel[ny * cols + nx] !== 0) return true;
    }
  }
  return false;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

