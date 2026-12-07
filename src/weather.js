/*
 * The air a day can be given, and the forecast that makes it a game.
 *
 * Three regimes, one curve set each: the blue day the page opens on, a norsequaller, and a
 * morning that never mixes out. They are authored, not swept -- see each one's comment for the
 * weather it is and the problem it hands the player. `REGIMES.BLUE` is the day every published
 * figure in the README was measured on, and `tests/weather.test.mjs` pins all forty-nine hours
 * of it against a fixture captured before regimes existed, so a new shape can be added and the
 * old one cannot move.
 *
 * The weather is not a slider. A visitor who can set the wind at will has a physics
 * toy; a visitor who is told what the wind is going to do, and has an hour of calm to
 * act on it, has a decision. So the day is authored, and the same numbers are drawn
 * twice: once as the forecast strip at the top of the screen, and once as the wind the
 * fire actually feels, out of `weatherAt`. There is no second weather.
 *
 * The shape is the ordinary one for a hot dry day in southern Australia: dew on the
 * fuel at dawn, the moisture of the dead fine stuff falling through the morning to a
 * low around two in the afternoon, a breeze rising with it and veering from a hot
 * northerly to a south-westerly behind the change. Every one of those three is a lever
 * on rate of spread, and they all move the wrong way at the same time of day, which is
 * why the afternoon is the emergency.
 */

/** The hours of the day the player is given. */
export const DAWN = 7;
export const DUSK = 19;

const smoothstep = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The three kinds of air a day is made of.
 *
 * A finite choice, so an enum: the page, the day and the strip all have to agree on which one
 * they are drawing, and `tests/weather.test.mjs` fails if a string reaches `weatherAt` that is
 * not one of these. Every weather function in this file takes the regime as a required
 * argument rather than defaulting it -- one call site that quietly forgot would put the
 * forecast strip and the fire in two different weathers, and the page would report both with
 * equal confidence.
 */
export const REGIMES = { BLUE: 'blue', NORSEQUALLER: 'norsequaller', INVERSION: 'inversion' };

/**
 * The authored shape of each regime, with no gust in it: `base` functions of the hour, plus the
 * gust amplitudes that day's air carries.
 *
 * Bearings are the direction the wind blows FROM, in degrees, and speeds are metres per second.
 */
const CURVES = {
  /**
   * The ordinary hot dry day, and the one every figure in the README was measured against:
   * dew on the fuel at dawn, a breeze rising with the damp falling, and a veer from a hot
   * northerly to a south-westerly behind a change that arrives by degrees. All three levers
   * move the wrong way at the same hour, which is why the afternoon is the emergency.
   */
  [REGIMES.BLUE]: {
    name: 'a blue day',
    card: 'the ordinary hot day: a breeze rising as the damp falls, veering behind the change',
    moisture: (hour) => 0.22 - 0.16 * smoothstep((hour - 8) / 6) + smoothstep((hour - 16) / 5) * 0.05,
    speed: (hour) => 1.5 + 8 * smoothstep((hour - 9) / 6) - 2.5 * smoothstep((hour - 17) / 3),
    degrees: (hour) => 35 + 190 * smoothstep((hour - 12) / 3.5),
    gustSpeed: 1.6,
    gustDegrees: 14,
  },
  /**
   * A norsequaller: a hot northerly that is already blowing when the crew arrives, reaches the
   * top of the published rate-of-spread band by early afternoon, and then collapses and backs
   * to a westerly inside ninety minutes.
   *
   * The blue day's shape is a slow build with an hour of cheap cutting at the start; this one
   * takes that hour away. Peak speed is deliberately held at the 40 km/h the README already
   * quotes as the top of the Vesta band rather than pushed further, because the spread law is
   * exponential in the wind and a 50 km/h day would print a head fire outside anything the page
   * claims to sit inside. The late collapse is the whole tactical point: the ground the fire
   * has been running away from all day is downwind of it by evening.
   */
  [REGIMES.NORSEQUALLER]: {
    name: 'a norsequaller',
    card: 'a hot northerly already blowing when you arrive, dry by noon, and backing away at five',
    moisture: (hour) => 0.17 - 0.11 * smoothstep((hour - 8) / 4) + smoothstep((hour - 17) / 4) * 0.04,
    // Peak 9.3 m/s over a base that starts at 6.5. The ceiling is not taste: the fire feels the
    // gusts as well as the forecast curve, and 9.3 + 1.6 is the 40 km/h the README's head-fire
    // table ends at. A higher base would put the front, for a few minutes at a time, at a rate
    // the page has no published measurement for -- which is the one claim this project keeps.
    speed: (hour) => 6.5 + 2.8 * smoothstep((hour - 9.5) / 3) - 7 * smoothstep((hour - 16.5) / 1.5),
    degrees: (hour) => 20 + 30 * smoothstep((hour - 9) / 6) + 165 * smoothstep((hour - 16.5) / 1.5),
    gustSpeed: 1.6,
    gustDegrees: 14,
  },
  /**
   * An inversion that never mixes out: a couple of kilometres an hour turning slowly over fuel
   * that dries to fourteen per cent and no further.
   *
   * This is the day the tools work. The wind has almost no authority, so the head is barely
   * the back, the wind-on-the-ground layer goes faint on its own, spotting never starts, and
   * the mop's one-metre window stays open for hours instead of minutes. It is not an easy day
   * -- a fire you cannot see the shape of is still a fire -- but the honest answer to it is
   * backburning the valley while you have the time, which the other two regimes punish.
   */
  [REGIMES.INVERSION]: {
    name: 'an inversion',
    card: 'two kilometres an hour turning slowly, and fuel that never gets below fourteen per cent',
    moisture: (hour) => 0.26 - 0.12 * smoothstep((hour - 9) / 6),
    speed: (hour) => 0.6 + 1 * smoothstep((hour - 9) / 7) - 0.4 * smoothstep((hour - 17) / 3),
    degrees: (hour) => 20 + 70 * smoothstep((hour - 9) / 9),
    // Calm air is erratic rather than still: the gust is a larger share of the wind than the
    // wind is, which is what makes a plume on such a day wander instead of lean.
    gustSpeed: 0.4,
    gustDegrees: 22,
  },
};

/** The curve set for a regime, loudly. A name that is not one of `REGIMES` is a bug in a call
 *  site, not a request for the default. */
function curvesFor(regime) {
  const c = CURVES[regime];
  if (c === undefined) throw new Error(`no such weather regime: ${String(regime)}`);
  return c;
}

/** What the day is called, on the card that opens it. */
export function regimeName(regime) {
  return curvesFor(regime).name;
}

/** The sentence under the name. */
export function regimeCard(regime) {
  return curvesFor(regime).card;
}

/**
 * Fine dead fuel moisture, as a fraction.
 *
 * 22 per cent at dawn and 6 per cent by two in the afternoon. The dawn value is not the
 * no-spread line, and that is deliberate: a fire started in the morning has to creep
 * rather than die, because the whole shape of the day is that you get an hour of slow
 * fire in which to cut the lines that the afternoon will test. At 30 per cent it does not
 * start at all, which is true of some mornings and is not a game.
 */
export function dayMoisture(hour, regime) {
  return curvesFor(regime).moisture(hour);
}

/** Wind speed in m/s: whatever the regime's shape says, with that day's gusts on top. */
export function dayWindSpeed(hour, gust, regime) {
  const c = curvesFor(regime);
  return Math.max(0, c.speed(hour) + gust * c.gustSpeed);
}

/**
 * Wind direction, the bearing it blows FROM, in degrees.
 *
 * The blue day veers through the change from a northeasterly to a southwesterly, and that veer
 * is the thing a player has to plan around: a line cut to hold a fire running south-east is a
 * line standing on the wrong side of the valley at four o'clock. The other two regimes move
 * their bearing differently -- the norsequaller holds a northerly and then backs inside ninety
 * minutes, the inversion drifts -- so the plan each one asks for is different too.
 */
export function dayWindDegrees(hour, gust, regime) {
  const c = curvesFor(regime);
  return c.degrees(hour) + gust * c.gustDegrees;
}

/** A deterministic pseudo-gust in [-1, 1], smooth rather than white: real gusts arrive
 *  as waves of a few minutes, and white noise would make the front twitch. */
export function gustAt(hour, seed = 1) {
  const t = hour * 60;
  const a = Math.sin(t * 0.11 + seed * 2.7);
  const b = Math.sin(t * 0.043 + seed * 5.1);
  const c = Math.sin(t * 0.017 + seed);
  return (a * 0.45 + b * 0.4 + c * 0.35) / 1.2;
}

/** The state of the air at one hour, in the shape `fire.buildTable` wants. */
export function weatherAt(hour, regime, seed = 1) {
  const gust = gustAt(hour, seed);
  const speed = dayWindSpeed(hour, gust, regime);
  const degrees = dayWindDegrees(hour, gust, regime);
  const to = (((degrees + 180) % 360) * Math.PI) / 180;
  return {
    hour,
    speed,
    degrees,
    x: Math.sin(to),
    y: -Math.cos(to),
    fmc: dayMoisture(hour, regime),
  };
}

/**
 * Where the air has been, which is how the plume knows where it is.
 *
 * The forecast strip is the day's wind read before it happens. The smoke on the map is the
 * same wind read after it happened, and the two are only one story if a parcel released at
 * 14:00 sits where the afternoon carried it -- which is not where the 16:00 breeze would
 * have put it, because the day's air turns. Integrating from release to now is what lets a
 * column remember the turn it travelled through.
 *
 * The path is integrated once per seed, trapezoid on the wind *vector*: averaging the two
 * speeds and then resolving them would straighten a bend the air actually took. Two minutes
 * per sample, because `gustAt` is built from waves of nine and twenty-two minutes and a
 * coarser rule cuts the corners off those. Cumulative, so a parcel's displacement is a
 * subtraction rather than an integration: two lookups per puff per frame.
 */
const AIR_STEP_HOURS = 1 / 30;
const AIR_HOURS = 24;

/** One cumulative path per seed. The seeds are one per day of the season, so the table is
 *  bounded by the calendar rather than by anything a player can do to it. */
const airPaths = new Map();

function atHour(path, hour) {
  const s = Math.min(Math.max(hour, 0), AIR_HOURS) / AIR_STEP_HOURS;
  const i = Math.floor(s);
  const f = s - i;
  const j = Math.min(i + 1, path.x.length - 1);
  return {
    x: path.x[i] + (path.x[j] - path.x[i]) * f,
    y: path.y[i] + (path.y[j] - path.y[i]) * f,
  };
}

/**
 * How far the air has travelled between two hours of the day, in metres: `x` east, `y`
 * south, the frame `weatherAt` writes its unit vector in. Reversed arguments give the
 * journey back, and equal arguments give nothing, which is what a parcel born this instant
 * needs.
 */
export function airTravel(fromHour, toHour, regime, seed = 1) {
  // The key is the pair. A cache keyed on the seed alone -- which is what this was -- happily
  // serves a blue day's air to a norsequaller, because the seed matches and nothing downstream
  // can tell: the plume simply leans the way yesterday's wind blew.
  const key = `${regime}:${seed}`;
  let path = airPaths.get(key);
  if (path === undefined) {
    const steps = Math.round(AIR_HOURS / AIR_STEP_HOURS);
    const seconds = AIR_STEP_HOURS * 3600;
    const x = new Float64Array(steps + 1);
    const y = new Float64Array(steps + 1);
    for (let s = 1; s <= steps; s += 1) {
      const a = weatherAt((s - 1) * AIR_STEP_HOURS, regime, seed);
      const b = weatherAt(s * AIR_STEP_HOURS, regime, seed);
      x[s] = x[s - 1] + ((a.x * a.speed + b.x * b.speed) / 2) * seconds;
      y[s] = y[s - 1] + ((a.y * a.speed + b.y * b.speed) / 2) * seconds;
    }
    path = { x, y };
    airPaths.set(key, path);
  }
  const a = atHour(path, fromHour);
  const b = atHour(path, toHour);
  return { x: b.x - a.x, y: b.y - a.y };
}

/** Samples for the forecast strip: the whole day, read before it happens. */
export function forecast(regime, seed = 1, stepMinutes = 15) {
  const out = [];
  for (let m = DAWN * 60; m <= DUSK * 60; m += stepMinutes) {
    const hour = m / 60;
    // The strip is the forecast, so it is written without the minute-to-minute gust:
    // nobody can predict a gust an hour ahead, and a strip that pretends to would be
    // the one place in this page that lies.
    out.push({
      hour,
      speed: dayWindSpeed(hour, 0, regime),
      degrees: dayWindDegrees(hour, 0, regime),
      fmc: dayMoisture(hour, regime),
    });
  }
  return out;
}

/** 14:35 as the clock the page shows. */
export function clock(hour) {
  // Round to whole minutes before splitting the hour out. Splitting first and rounding the
  // remainder shows any hour ending in half a minute or more as "09:60", which is thirty
  // seconds of every hour on the pill in the corner of the map.
  const whole = Math.round(hour * 60);
  const h = Math.floor(whole / 60);
  const m = whole - h * 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** A wind name a person would use, from the bearing it comes from. */
export function windName(degrees) {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return points[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16];
}
