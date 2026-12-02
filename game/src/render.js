// World rendering and the race camera. The circuit itself is one
// pre-rendered canvas; each frame draws it under skid marks, cars and
// particles, with a speed-sensitive zoom, velocity lookahead, kerb and
// contact shake, and speed streaks at the frame edges when flat out.

import { VIEW_W, VIEW_H } from './config.js';
import { drawBridgeBanner, drawStartLights } from './track.js';
import { drawCar } from './car.js';
import { drawSkidMarks, drawParticles } from './effects.js';
import { RaceState } from './race.js';

export function createCamera() {
  return { x: 0, y: 0, zoom: 1, mode: 'follow' };
}

export function frameStartArea(camera, track) {
  const start = track.samples[0];
  camera.mode = 'fixed';
  camera.x = start.x + 60;
  camera.y = start.y - 120;
  camera.zoom = 0.58;
}

export function frameOverview(camera, track) {
  const b = track.bounds;
  camera.mode = 'fixed';
  camera.x = b.x + b.w / 2;
  camera.y = b.y + b.h / 2;
  camera.zoom = Math.min(VIEW_W / b.w, VIEW_H / b.h) * 0.98;
}

export function updateCamera(camera, race, dt) {
  if (camera.mode === 'fixed') return;
  const player = race.cars[race.playerIndex];
  const speedFrac = Math.min(1, Math.abs(player.forwardSpeed) / 448);
  const targetZoom = 1.16 - speedFrac * 0.36;
  camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 2.4);
  const lookX = player.x + player.vx * 0.34;
  const lookY = player.y + player.vy * 0.34;
  const blend = Math.min(1, dt * 5.2);
  camera.x += (lookX - camera.x) * blend;
  camera.y += (lookY - camera.y) * blend;
}

function drawSpeedStreaks(ctx, race, time) {
  const player = race.cars[race.playerIndex];
  const speedFrac = Math.min(1, Math.abs(player.forwardSpeed) / 448);
  if (speedFrac < 0.72 || race.state !== RaceState.RACING) return;
  const strength = (speedFrac - 0.72) / 0.28;
  ctx.strokeStyle = 'rgba(255,255,255,' + (0.16 * strength).toFixed(3) + ')';
  ctx.lineWidth = 2;
  const count = 14;
  for (let i = 0; i < count; i++) {
    const edge = i % 4;
    const phase = (time * 2.4 + i * 0.37) % 1;
    let x = 0;
    let y = 0;
    let dx = 0;
    let dy = 0;
    if (edge === 0) { x = phase * VIEW_W; y = 12 + (i * 53) % 60; dx = 46; }
    if (edge === 1) { x = phase * VIEW_W; y = VIEW_H - 14 - (i * 47) % 60; dx = 46; }
    if (edge === 2) { x = 12 + (i * 41) % 50; y = phase * VIEW_H; dy = 46; }
    if (edge === 3) { x = VIEW_W - 14 - (i * 43) % 50; y = phase * VIEW_H; dy = 46; }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
}

export function renderWorld(ctx, game) {
  const { race, trackCanvas, camera } = game;
  const track = race.track;
  ctx.fillStyle = '#2c5c2a';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const shake = race.shake || 0;
  const shakeX = shake > 0.05 ? (Math.sin(game.time * 71) * shake) : 0;
  const shakeY = shake > 0.05 ? (Math.cos(game.time * 83) * shake * 0.7) : 0;

  ctx.save();
  ctx.translate(VIEW_W / 2 + shakeX, VIEW_H / 2 + shakeY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  ctx.drawImage(trackCanvas, track.bounds.x, track.bounds.y);
  drawSkidMarks(ctx, race.effects);

  const ordered = race.cars.slice().sort((a, b) => a.y - b.y);
  for (const car of ordered) drawCar(ctx, car, game.time);
  drawParticles(ctx, race.effects);

  // Gantry lights and the banner bridge sit above the cars.
  const green = race.state === RaceState.RACING || race.state === RaceState.RESULTS;
  drawStartLights(ctx, track, race.lightsLit, green && race.goFlash > 0);
  drawBridgeBanner(ctx, track);

  ctx.restore();

  drawSpeedStreaks(ctx, race, game.time);

  // Gentle vignette keeps the eye on the road.
  const grad = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.86);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.20)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}
