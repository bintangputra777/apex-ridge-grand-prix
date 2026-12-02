// Apex Ridge Grand Prix: bootstrap and game loop.
// Builds the circuit, wires input, audio and screens together, and
// runs the simulation on a fixed 60 Hz step so handling feels the
// same on every display. Screenshot queries stage a frozen frame of
// the real simulation and raise a ready flag for the capture tool.

import { VIEW_W, VIEW_H } from './config.js';
import { makeRng } from './random.js';
import { buildTrack, renderTrackCanvas } from './track.js';
import { createRace, stepRace, startCountdown, RaceState } from './race.js';
import { createCamera, updateCamera, renderWorld, frameStartArea } from './render.js';
import { drawHud, drawTitle, drawPause, drawResults, titleButtons, pauseButtons, resultsButtons, hitButton } from './hud.js';
import { createInput } from './input.js';
import { RaceAudio } from './audio.js';
import { parseShotQuery, stageShot } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');

// Surface runtime errors into the DOM so headless checks can read them.
window.__gameErrors = [];
window.addEventListener('error', (event) => {
  window.__gameErrors.push(String(event.message || event.error || 'unknown error'));
  const box = document.getElementById('errors');
  if (box) box.textContent = window.__gameErrors.join(' | ');
});

const shotRequest = parseShotQuery(window.location.search);
const seed = shotRequest ? shotRequest.seed : (Date.now() % 100000);
const rng = makeRng(seed);

const track = buildTrack();
const trackCanvas = renderTrackCanvas(track);
const race = createRace(track, rng);
const camera = createCamera();
frameStartArea(camera, track);
camera.mode = 'follow';
camera.x = race.cars[race.playerIndex].x;
camera.y = race.cars[race.playerIndex].y;

const audio = new RaceAudio();
const input = createInput(canvas);
const ui = { mouse: input.mouse, mouseSteer: false, muted: false };

const game = {
  race,
  trackCanvas,
  camera,
  time: 0,
  paused: false,
  shotMode: !!shotRequest,
};

race.onGreen = () => audio.greenBeep();
race.onResults = () => audio.fanfare();
race.onContact = (closing) => audio.thud(Math.min(1, closing / 220));

input.onFirstGesture = () => audio.ensure();

function goTitle() {
  game.paused = false;
  race.state = RaceState.TITLE;
  frameStartArea(camera, track);
  camera.mode = 'fixed';
}

function beginRace() {
  audio.ensure();
  game.paused = false;
  startCountdown(race);
  camera.mode = 'follow';
  const player = race.cars[race.playerIndex];
  camera.x = player.x;
  camera.y = player.y;
  camera.zoom = 1.1;
}

input.onKeyDown = (code) => {
  if (code === 'KeyM') {
    ui.muted = !ui.muted;
    audio.setMuted(ui.muted);
    return;
  }
  if (race.state === RaceState.TITLE) {
    if (code === 'Enter' || code === 'Space') beginRace();
    return;
  }
  if (code === 'KeyP' || code === 'Escape') {
    if (race.state === RaceState.RACING || race.state === RaceState.COUNTDOWN) game.paused = !game.paused;
    return;
  }
  if (code === 'KeyR') {
    beginRace();
    return;
  }
  if (race.state === RaceState.RESULTS && code === 'Enter') beginRace();
};

input.onClick = (x, y) => {
  audio.ensure();
  if (race.state === RaceState.TITLE) {
    const id = hitButton(titleButtons(ui), x, y);
    if (id === 'start') beginRace();
    if (id === 'mouse') {
      ui.mouseSteer = !ui.mouseSteer;
      input.mouseSteer = ui.mouseSteer;
    }
    if (id === 'sound') {
      ui.muted = !ui.muted;
      audio.setMuted(ui.muted);
    }
    return;
  }
  if (game.paused) {
    const id = hitButton(pauseButtons(), x, y);
    if (id === 'resume') game.paused = false;
    if (id === 'restart') beginRace();
    if (id === 'title') goTitle();
    return;
  }
  if (race.state === RaceState.RESULTS) {
    const id = hitButton(resultsButtons(), x, y);
    if (id === 'again') beginRace();
    if (id === 'title') goTitle();
  }
};

function updateAudio() {
  const player = race.cars[race.playerIndex];
  const racing = race.state === RaceState.RACING && !game.paused;
  const rev = Math.min(1, Math.abs(player.forwardSpeed) / 448 + player.throttle * 0.12);
  audio.engine(rev, player.throttle, racing || race.state === RaceState.COUNTDOWN);
  audio.skid(racing && player.drifting);
  if (race.state === RaceState.COUNTDOWN) audio.countdownBeep(race.lightsLit);
}

function draw() {
  renderWorld(ctx, game);
  if (race.state === RaceState.TITLE) {
    drawTitle(ctx, race, ui);
  } else if (race.state === RaceState.RESULTS) {
    // Results stand alone over the circuit overview: no live HUD, so
    // the classification is the only thing competing for attention.
    drawResults(ctx, race, ui);
  } else {
    drawHud(ctx, race, game.time);
  }
  if (game.paused) drawPause(ctx, ui);
}

if (shotRequest) {
  // Full-bleed layout for captures: the canvas fills the viewport so a
  // 1280x720 screenshot is exactly the game frame, nothing else.
  document.body.classList.add('shot');
  stageShot(game, shotRequest.shot);
  draw();
  window.__shotReady = true;
  // Keep repainting the frozen frame so a capture always lands on it.
  const repaint = () => {
    draw();
    requestAnimationFrame(repaint);
  };
  requestAnimationFrame(repaint);
} else {
  const STEP = 1 / 60;
  let last = performance.now();
  let accumulator = 0;
  const frame = (now) => {
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (!game.paused) {
      accumulator += elapsed;
      game.time += elapsed;
      while (accumulator >= STEP) {
        stepRace(race, input.playerInput(), STEP, false);
        accumulator -= STEP;
      }
      updateCamera(camera, race, elapsed);
      updateAudio();
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
