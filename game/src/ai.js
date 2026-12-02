// AI driver: pure-pursuit steering toward a lookahead point on the
// racing line, throttle and brake from the track speed profile, simple
// avoidance of cars ahead, and a gentle rubber band toward the player
// so the field stays close for the whole race without feeling rigged.

import { racingPointAt, speedAtS } from './track.js';

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function computeAiInput(car, race) {
  const track = race.track;
  const speed = Math.max(0, car.forwardSpeed);
  const lookahead = 64 + speed * 0.52;
  let targetS = car.sPos + lookahead;
  let lateralShift = 0;
  let lift = 0;

  // Avoidance: a car just ahead on a similar line pushes the target
  // sideways and, when very close, lifts the throttle.
  for (const other of race.cars) {
    if (other === car) continue;
    const gap = other.totalProgress - car.totalProgress;
    if (gap <= 0 || gap > 150) continue;
    const latGap = other.lateral - car.lateral;
    if (Math.abs(latGap) > 46) continue;
    lateralShift = latGap > 0 ? -52 : 52;
    if (gap < 62) lift = Math.max(lift, 0.55);
    else if (gap < 100) lift = Math.max(lift, 0.22);
  }

  const target = racingPointAt(track, targetS);
  const tx = target.x + target.tx * 0 + (lateralShift !== 0 ? (-target.ty) * lateralShift : 0);
  const ty = target.y + (lateralShift !== 0 ? (target.tx) * lateralShift : 0);
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const err = angleDiff(desired, car.angle);
  let steer = Math.max(-1, Math.min(1, err * 2.35));
  // Blend in the car's current sideways slide so drifts are caught.
  steer = Math.max(-1, Math.min(1, steer - car.lateralSpeed * 0.0016));

  // Speed target: the profile a little ahead, scaled by pace, a small
  // per-lap jitter, and the rubber band against the player.
  const player = race.cars[race.playerIndex];
  let band = 1;
  if (car !== player) {
    const gapToPlayer = car.totalProgress - player.totalProgress;
    band = 1 - Math.max(-0.035, Math.min(0.04, gapToPlayer * 0.000012));
  }
  const profileSpeed = Math.min(
    speedAtS(track, car.sPos + lookahead * 0.7),
    speedAtS(track, car.sPos + lookahead * 1.25),
  );
  const targetSpeed = profileSpeed * car.livery.pace * car.paceJitter * band;

  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed - 6) {
    throttle = 1;
  } else if (speed > targetSpeed + 14) {
    brake = Math.min(1, (speed - targetSpeed) / 90);
  } else {
    throttle = 0.45;
  }
  throttle *= (1 - lift);

  // Off line on grass: aim back at the circuit and slow down.
  if (car.offTrack) {
    throttle = Math.min(throttle, 0.5);
    if (speed > 170) brake = Math.max(brake, 0.4);
  }

  // Handbrake only for the hairpin when arriving too hot, so drifts read.
  const handbrake = Math.abs(err) > 0.85 && speed > 210 && car.surface === 'asphalt';

  return { steer, throttle, brake, handbrake };
}

export function demoInputForPlayer(car, race) {
  // Screenshot staging drives the player car with the same AI, at a
  // touch under full pace so rivals stay in frame for the action shots.
  const input = computeAiInput(car, race);
  input.throttle *= 0.995;
  return input;
}
