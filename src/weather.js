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
