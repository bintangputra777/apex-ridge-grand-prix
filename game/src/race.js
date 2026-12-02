// Race control: grid, start-light countdown, sector-checked lap
// counting, live standings with gaps, car contact and the results
// classification. The fixed-step simulation lives here; rendering and
// input only read or feed it.

import { TOTAL_LAPS, PLAYER_INDEX, LIVERIES, PHYSICS } from './config.js';
import { pointAtS, querySurface } from './track.js';
import { createCar, placeCarOnGrid, stepCar } from './car.js';
import { computeAiInput } from './ai.js';
import { createEffects, emitCarEffects, emitSparks, stepEffects, resetEffects } from './effects.js';
import { rngRange } from './random.js';

export const RaceState = {
  TITLE: 'title',
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  RESULTS: 'results',
};

const GRID_ORDER = [0, 1, 2, 3, 4, 5]; // livery index per grid slot

export function createRace(track, rng) {
  const cars = GRID_ORDER.map((liveryIndex, slot) => {
    const car = createCar(LIVERIES[liveryIndex], liveryIndex === PLAYER_INDEX);
    const row = Math.floor(slot / 2);
    const side = slot % 2 === 0 ? -34 : 34;
    const s = -46 - row * 58 - (slot % 2) * 14;
    placeCarOnGrid(car, pointAtS(track, s, side));
    car.sPos = ((s % track.lapLength) + track.lapLength) % track.lapLength;
    car.totalProgress = s;
    car.reactionDelay = car.isPlayer ? 0 : rngRange(rng, 0.08, 0.34);
    car.paceJitter = rngRange(rng, 0.992, 1.006);
    return car;
  });
  const race = {
    track,
    rng,
    cars,
    playerIndex: GRID_ORDER.indexOf(PLAYER_INDEX),
    state: RaceState.TITLE,
    clock: 0,
    countdownTime: 0,
    lightsLit: 0,
    greenAt: 3.4,
    goFlash: 0,
    effects: createEffects(),
    standings: cars.slice(),
    playerFinishAt: null,
    finalLapFlash: 0,
    shake: 0,
    contactCooldown: new Map(),
  };
  updateStandings(race);
  return race;
}

export function resetRace(race) {
  const fresh = createRace(race.track, race.rng);
  race.cars = fresh.cars;
  race.standings = fresh.standings;
  race.clock = 0;
  race.countdownTime = 0;
  race.lightsLit = 0;
  race.greenAt = 3.1 + race.rng() * 0.7;
  race.goFlash = 0;
  race.playerFinishAt = null;
  race.finalLapFlash = 0;
  race.shake = 0;
  race.contactCooldown.clear();
  resetEffects(race.effects);
  race.state = RaceState.COUNTDOWN;
  updateStandings(race);
}

export function startCountdown(race) {
  resetRace(race);
}

function wrapDelta(delta, lapLength) {
  let d = delta;
  while (d > lapLength / 2) d -= lapLength;
  while (d < -lapLength / 2) d += lapLength;
  return d;
}

function updateLapCounting(race, car, prevS) {
  const lapLength = race.track.lapLength;
  const s = car.sPos;
  const frac = s / lapLength;
  const prevFrac = prevS / lapLength;
  const sectors = race.track.sectorFractions;
  // Sector checkpoints must be visited in order before a lap counts.
  if (car.nextSector < sectors.length) {
    const target = sectors[car.nextSector];
    if (prevFrac < target && frac >= target && !car.wrongWay) {
      car.nextSector++;
      car.sectorsDone++;
    }
  }
  const crossedLine = prevS > lapLength * 0.9 && s < lapLength * 0.1;
  if (crossedLine && car.nextSector >= sectors.length && race.clock > 2) {
    const lapTime = race.clock - car.lapStartTime;
    if (car.lap >= 1 && lapTime > 5) {
      car.lastLap = lapTime;
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
    }
    car.lapStartTime = race.clock;
    car.nextSector = 0;
    if (car.lap >= TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = race.clock;
      if (car.isPlayer) {
        race.playerFinishAt = race.clock;
        race.finalLapFlash = 0;
      }
    } else {
      car.lap++;
      car.paceJitter = rngRange(race.rng, 0.99, 1.008);
      if (car.isPlayer && car.lap === TOTAL_LAPS) race.finalLapFlash = 3.2;
    }
  }
}

function resolveContacts(race, dt) {
  const cars = race.cars;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = PHYSICS.collideRadius * 2;
      if (dist === 0 || dist >= minDist) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const push = (minDist - dist) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      const relVx = b.vx - a.vx;
      const relVy = b.vy - a.vy;
      const closing = relVx * nx + relVy * ny;
      if (closing < 0) {
        const impulse = -closing * 0.62;
        a.vx -= nx * impulse;
        a.vy -= ny * impulse;
        b.vx += nx * impulse;
        b.vy += ny * impulse;
        const key = i + ':' + j;
        const last = race.contactCooldown.get(key) || -9;
        if (race.clock - last > 0.25) {
          race.contactCooldown.set(key, race.clock);
          emitSparks(race.effects, (a.x + b.x) / 2, (a.y + b.y) / 2, race.rng, closing < -90 ? 16 : 8);
          if (a.isPlayer || b.isPlayer) race.shake = Math.min(9, race.shake + Math.abs(closing) * 0.05);
          if (race.onContact) race.onContact(Math.abs(closing));
        }
      }
      void dt;
    }
  }
}

export function updateStandings(race) {
  const sorted = race.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  sorted.forEach((car, i) => { car.position = i + 1; });
  race.standings = sorted;
  const leader = sorted[0];
  for (const car of sorted) {
    if (car === leader) {
      car.gapText = 'LEADER';
      car.gapSeconds = 0;
    } else if (car.finished && leader.finished) {
      car.gapSeconds = car.finishTime - leader.finishTime;
      car.gapText = '+' + car.gapSeconds.toFixed(1);
    } else {
      const distGap = leader.totalProgress - car.totalProgress;
      const lapsDown = Math.floor(distGap / race.track.lapLength);
      car.gapSeconds = distGap / Math.max(120, car.speed || 160);
      car.gapText = lapsDown >= 1 ? '+' + lapsDown + ' LAP' : '+' + car.gapSeconds.toFixed(1);
    }
  }
}

export function stepRace(race, playerInput, dt, demoPlayer = false) {
  if (race.state === RaceState.COUNTDOWN) {
    race.countdownTime += dt;
    const t = race.countdownTime;
    race.lightsLit = t < 0.7 ? 0 : Math.min(5, Math.floor((t - 0.7) / 0.45) + 1);
    if (t >= race.greenAt) {
      race.state = RaceState.RACING;
      race.clock = 0;
      race.goFlash = 1.1;
      for (const car of race.cars) car.lapStartTime = 0;
      if (race.onGreen) race.onGreen();
    } else {
      // Cars sit on the grid, engines revving, wheels locked.
      for (const car of race.cars) {
        car.throttle = car.isPlayer ? playerInput.throttle : 0.35;
      }
      stepEffects(race.effects, dt);
      return;
    }
  }
  if (race.state !== RaceState.RACING) return;

  race.clock += dt;
  if (race.goFlash > 0) race.goFlash -= dt;
  if (race.finalLapFlash > 0) race.finalLapFlash -= dt;
  race.shake *= Math.exp(-6 * dt);
  const player = race.cars[race.playerIndex];
  if (player.surface === 'kerb' && player.speed > 140) race.shake = Math.max(race.shake, 1.6);

  for (const car of race.cars) {
    const prevS = car.sPos;
    let input;
    if (car.isPlayer && !demoPlayer) {
      input = playerInput;
    } else {
      input = race.clock < car.reactionDelay
        ? { steer: 0, throttle: 0, brake: 0, handbrake: false }
        : computeAiInput(car, race);
      if (car.finished) input = { steer: input.steer, throttle: Math.min(input.throttle, 0.35), brake: 0, handbrake: false };
    }
    const info = querySurface(race.track, car.x, car.y, car.sampleIndex);
    car.sampleIndex = info.index;
    stepCar(car, input, info, dt, car.isPlayer ? 1 : car.livery.pace);
    const after = querySurface(race.track, car.x, car.y, car.sampleIndex);
    car.sampleIndex = after.index;
    car.sPos = ((after.s % race.track.lapLength) + race.track.lapLength) % race.track.lapLength;
    car.totalProgress += wrapDelta(car.sPos - prevS, race.track.lapLength);
    updateLapCounting(race, car, prevS);
    emitCarEffects(race.effects, car, dt, race.rng);
  }

  resolveContacts(race, dt);
  stepEffects(race.effects, dt);
  updateStandings(race);

  const allFinished = race.cars.every((c) => c.finished);
  const playerDoneLong = race.playerFinishAt !== null && race.clock - race.playerFinishAt > 7;
  if (allFinished || playerDoneLong) {
    race.state = RaceState.RESULTS;
    updateStandings(race);
    if (race.onResults) race.onResults();
  }
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

export function resultsRows(race) {
  return race.standings.map((car, i) => ({
    position: i + 1,
    name: car.livery.name,
    number: car.livery.number,
    color: car.livery.body,
    isPlayer: car.isPlayer,
    timeText: car.finished
      ? (i === 0 ? formatTime(car.finishTime) : '+' + (car.finishTime - race.standings[0].finishTime).toFixed(1))
      : car.gapText,
    bestLapText: formatTime(car.bestLap),
    finished: car.finished,
  }));
}
