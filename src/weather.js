/*
 * One hot day, and the forecast that makes it a game.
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
 * Fine dead fuel moisture, as a fraction.
 *
 * 22 per cent at dawn and 6 per cent by two in the afternoon. The dawn value is not the
 * no-spread line, and that is deliberate: a fire started in the morning has to creep
 * rather than die, because the whole shape of the day is that you get an hour of slow
 * fire in which to cut the lines that the afternoon will test. At 30 per cent it does not
 * start at all, which is true of some mornings and is not a game.
 */
export function dayMoisture(hour) {
  const drying = smoothstep((hour - 8) / 6);
  const recovery = smoothstep((hour - 16) / 5) * 0.05;
  return 0.22 - 0.16 * drying + recovery;
}

/** Wind speed in m/s: a calm morning, a strong afternoon, and gusts on top. */
export function dayWindSpeed(hour, gust) {
  const base = 1.5 + 8 * smoothstep((hour - 9) / 6) - 2.5 * smoothstep((hour - 17) / 3);
  return Math.max(0, base + gust * 1.6);
}

/**
 * Wind direction, the bearing it blows FROM, in degrees.
 *
 * A northeasterly in the morning, veering through the change to a southwesterly. The
 * veer is the thing a player has to plan around: a line cut to hold a fire running
 * south-east is a line standing on the wrong side of the valley at four o'clock.
 */
export function dayWindDegrees(hour, gust) {
  const from = 35 + 190 * smoothstep((hour - 12) / 3.5);
  return from + gust * 14;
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
export function weatherAt(hour, seed = 1) {
  const gust = gustAt(hour, seed);
  const speed = dayWindSpeed(hour, gust);
  const degrees = dayWindDegrees(hour, gust);
  const to = (((degrees + 180) % 360) * Math.PI) / 180;
  return {
    hour,
    speed,
    degrees,
    x: Math.sin(to),
    y: -Math.cos(to),
    fmc: dayMoisture(hour),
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
export function airTravel(fromHour, toHour, seed = 1) {
  let path = airPaths.get(seed);
  if (path === undefined) {
    const steps = Math.round(AIR_HOURS / AIR_STEP_HOURS);
    const seconds = AIR_STEP_HOURS * 3600;
    const x = new Float64Array(steps + 1);
    const y = new Float64Array(steps + 1);
    for (let s = 1; s <= steps; s += 1) {
      const a = weatherAt((s - 1) * AIR_STEP_HOURS, seed);
      const b = weatherAt(s * AIR_STEP_HOURS, seed);
      x[s] = x[s - 1] + ((a.x * a.speed + b.x * b.speed) / 2) * seconds;
      y[s] = y[s - 1] + ((a.y * a.speed + b.y * b.speed) / 2) * seconds;
    }
    path = { x, y };
    airPaths.set(seed, path);
  }
  const a = atHour(path, fromHour);
  const b = atHour(path, toHour);
  return { x: b.x - a.x, y: b.y - a.y };
}

/** Samples for the forecast strip: the whole day, read before it happens. */
export function forecast(seed = 1, stepMinutes = 15) {
  const out = [];
  for (let m = DAWN * 60; m <= DUSK * 60; m += stepMinutes) {
    const hour = m / 60;
    // The strip is the forecast, so it is written without the minute-to-minute gust:
    // nobody can predict a gust an hour ahead, and a strip that pretends to would be
    // the one place in this page that lies.
    out.push({
      hour,
      speed: dayWindSpeed(hour, 0),
      degrees: dayWindDegrees(hour, 0),
      fmc: dayMoisture(hour),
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
