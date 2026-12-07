/*
 * Reading an afternoon back off the map.
 *
 * A settled day has hours left in it and nothing left to do with them: the last flame is down,
 * the clock has stopped, and the map is showing the shape of a cost the player has only been told
 * the size of. The shape is already in the model -- every cell knows when it caught and when its
 * flame came down -- so the afternoon can be stood back up at any hour it passed through, out of
 * the fire's own history rather than out of a recording of frames.
 *
 * What that answers exactly is position: which ground had gone by then, and which was alight at
 * that hour. It does not answer how tall the flame stood at that minute, which the model measured
 * and threw away, so the picture this feeds draws a front as a line and not as a height, and says
 * so.
 */
import { CELL } from './world.js';
import { BURNING, BURNT, UNBURNT } from './fire.js';

/**
 * Fill `out` with the state of every cell `at` seconds into the day, and list the ones alight.
 *
 * The history is two stamps and a comparison, so the review is the same arithmetic wherever it is
 * asked: a cell is ash once its flame has come down, alight between the two stamps, and untouched
 * before the first. Ground burnt on an earlier day arrives stamped cooled at zero and stays ash
 * for the whole of this one; a front carried over the night arrives stamped lit at zero and burns
 * until its own stamp says otherwise.
 */
export function stateAt(fire, at, out) {
  const lit = fire.litAt;
  const cool = fire.coolAt;
  const burning = [];
  for (let i = 0; i < out.length; i += 1) {
    const l = lit[i];
    if (!Number.isFinite(l)) {
      out[i] = Number.isFinite(cool[i]) ? BURNT : UNBURNT;
      continue;
    }
    if (l > at) {
      out[i] = UNBURNT;
      continue;
    }
    const c = cool[i];
    if (Number.isFinite(c) && c <= at) {
      out[i] = BURNT;
      continue;
    }
    out[i] = BURNING;
    burning.push(i);
  }
  return burning;
}

/**
 * What the day had cost by `at` seconds in, and where its front stood.
 *
 * `hectares` counts ground that came down between this morning and `at` -- the same population
 * the day's own tally counts at dusk, and not the ground burnt before this morning, which this
 * day did not spend. `places` is the question a player asks afterwards: how close did it get to
 * that door, and was the line I cut ahead of the fire? It is answered against the front at that
 * hour, or against the edge of the burn on an hour when nothing was alight.
 */
export function readBack(world, fire, at, scratch) {
  const burning = stateAt(fire, at, scratch);
  const lit = fire.litAt;
  const cool = fire.coolAt;
  let gone = 0;
  for (let i = 0; i < lit.length; i += 1) {
    const c = cool[i];
    if (Number.isFinite(lit[i]) && Number.isFinite(c) && c <= at) gone += 1;
  }
  const places = world.homesteads.map((house) => {
    const hy = (i) => ((i / fire.cols) | 0);
    let best = null;
    let bestFront = false;
    const scan = (i, isFront) => {
      const metres = Math.hypot((i % fire.cols) - house.x, hy(i) - house.y) * CELL;
      if (best === null || metres < best) {
        best = metres;
        bestFront = isFront;
      }
    };
    for (const i of burning) scan(i, true);
    if (burning.length === 0) {
      for (let i = 0; i < cool.length; i += 1) {
        if (Number.isFinite(cool[i]) && cool[i] <= at) scan(i, false);
      }
    }
    return { name: house.name, metres: best, front: bestFront, lost: house.lost };
  });
  return {
    at,
    cells: gone,
    hectares: (gone * CELL * CELL) / 10000,
    alight: burning.length,
    places,
  };
}
