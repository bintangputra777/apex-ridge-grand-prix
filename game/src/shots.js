// Screenshot staging. A shot query fast-forwards the real simulation
// with the AI driving every car, including the player's, then freezes
// on a frame that shows the game at that moment. The same seeded race
// backs every shot, so the four screenshots tell one story: title,
// grid, mid-race action, results.

import { RaceState, stepRace, startCountdown } from './race.js';
import { frameStartArea, frameOverview } from './render.js';

const STEP = 1 / 60;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false };

export function parseShotQuery(search) {
  const params = new URLSearchParams(search || '');
  const shot = params.get('shot');
  if (!shot) return null;
  const seed = Number(params.get('seed') || '7');
  return { shot, seed: Number.isFinite(seed) ? seed : 7 };
}

function runSteps(game, count, demoPlayer = true) {
  for (let i = 0; i < count; i++) stepRace(game.race, IDLE, STEP, demoPlayer);
}

function runUntil(game, predicate, maxSteps) {
  let steps = 0;
  while (!predicate() && steps < maxSteps) {
    stepRace(game.race, IDLE, STEP, true);
    steps++;
  }
  return steps;
}

function rivalsNearPlayer(game, radius) {
  const player = game.race.cars[game.race.playerIndex];
  return game.race.cars.filter((car) => car !== player && Math.hypot(car.x - player.x, car.y - player.y) < radius).length;
}

export function stageShot(game, shotName) {
  const race = game.race;
  if (shotName === 'title') {
    race.state = RaceState.TITLE;
    frameStartArea(game.camera, race.track);
    game.camera.zoom = 0.52;
    game.camera.x += 180;
    return;
  }
  if (shotName === 'grid') {
    startCountdown(race);
    race.greenAt = 99; // hold the lights for the frame
    runSteps(game, 132); // settle into four lit reds, one to go
    frameStartArea(game.camera, race.track);
    game.camera.zoom = 0.72;
    game.camera.x -= 40;
    game.camera.y += 30;
    return;
  }
  if (shotName === 'race') {
    startCountdown(race);
    // Race until lap 2 in the S-curves with rivals in frame; fall back
    // to the closest battle found if the field strings out.
    let bestScore = -1;
    let bestSnapshot = null;
    const maxSteps = 60 * 95;
    for (let i = 0; i < maxSteps; i++) {
      stepRace(race, IDLE, STEP, true);
      if (race.state !== RaceState.RACING || race.clock < 24) continue;
      const player = race.cars[race.playerIndex];
      const frac = player.sPos / race.track.lapLength;
      // Just past the banner bridge, where the S-curves bunch the field.
      const inSCurves = frac > 0.48 && frac < 0.65;
      const near = rivalsNearPlayer(game, 330);
      const score = near * 10 + (inSCurves ? 6 : 0) + (player.lap >= 2 ? 4 : 0) + Math.min(3, player.speed / 160);
      if (score > bestScore) {
        bestScore = score;
        bestSnapshot = snapshotRace(race);
      }
      if (player.lap >= 2 && inSCurves && near >= 2 && player.speed > 170) break;
    }
    if (bestSnapshot && rivalsNearPlayer(game, 330) < 1) restoreRace(race, bestSnapshot);
    game.camera.mode = 'follow';
    const player = race.cars[race.playerIndex];
    game.camera.x = player.x + player.vx * 0.3;
    game.camera.y = player.y + player.vy * 0.3;
    game.camera.zoom = 1.02;
    return;
  }
  if (shotName === 'finish') {
    startCountdown(race);
    runUntil(game, () => race.state === RaceState.RESULTS, 60 * 300);
    frameOverview(game.camera, race.track);
    return;
  }
  race.state = RaceState.TITLE;
  frameStartArea(game.camera, race.track);
}

function snapshotRace(race) {
  return {
    clock: race.clock,
    cars: race.cars.map((car) => ({ ...car })),
    skids: race.effects.skids.slice(),
  };
}

function restoreRace(race, snap) {
  race.clock = snap.clock;
  race.cars.forEach((car, i) => Object.assign(car, snap.cars[i]));
  race.effects.skids = snap.skids.slice();
  race.effects.particles.length = 0;
  race.state = RaceState.RACING;
}
