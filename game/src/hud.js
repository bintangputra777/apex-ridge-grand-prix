// Heads-up display and menu screens, all drawn on the game canvas:
// lap counter, race clock, standings, speed gauge with digital km/h,
// live minimap, start lights, banners, the title screen with its
// circuit map and buttons, pause and the results classification.

import { VIEW_W, VIEW_H, TOTAL_LAPS, KMH_PER_PX, COLORS } from './config.js';
import { formatTime, resultsRows, RaceState } from './race.js';

const FONT = 'Arial, Helvetica, sans-serif';

function panel(ctx, x, y, w, h, radius = 10) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fillStyle = COLORS.panel;
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function text(ctx, value, x, y, size, color = COLORS.text, align = 'left', weight = 'bold') {
  ctx.fillStyle = color;
  ctx.font = weight + ' ' + size + 'px ' + FONT;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

export function minimapTransform(track, box) {
  const b = track.bounds;
  const scale = Math.min(box.w / b.w, box.h / b.h);
  const ox = box.x + (box.w - b.w * scale) / 2;
  const oy = box.y + (box.h - b.h * scale) / 2;
  return {
    toMap(x, y) {
      return [ox + (x - b.x) * scale, oy + (y - b.y) * scale];
    },
  };
}

export function drawMinimap(ctx, race, box, detailed = false) {
  panel(ctx, box.x - 6, box.y - 6, box.w + 12, box.h + 12, 10);
  const map = minimapTransform(race.track, box);
  ctx.beginPath();
  const samples = race.track.samples;
  for (let i = 0; i <= samples.length; i += 2) {
    const sm = samples[i % samples.length];
    const [mx, my] = map.toMap(sm.x, sm.y);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.closePath();
  ctx.strokeStyle = '#39424f';
  ctx.lineWidth = detailed ? 9 : 7;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#e8edf4';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Start line tick.
  const start = samples[0];
  const [sx, sy] = map.toMap(start.x, start.y);
  ctx.fillStyle = '#ffb02e';
  ctx.fillRect(sx - 4, sy - 4, 8, 8);
  for (const car of race.cars) {
    const [cx, cy] = map.toMap(car.x, car.y);
    ctx.fillStyle = car.livery.body;
    ctx.beginPath();
    ctx.arc(cx, cy, car.isPlayer ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  if (detailed) {
    text(ctx, 'TURN 1', ...labelAt(map, race.track, 0.19, 30, 18), 11, COLORS.muted, 'center');
    text(ctx, 'S-CURVES', ...labelAt(map, race.track, 0.47, 0, -20), 11, COLORS.muted, 'center');
    text(ctx, 'HAIRPIN', ...labelAt(map, race.track, 0.79, 34, 4), 11, COLORS.muted, 'center');
    text(ctx, 'START', sx + 30, sy - 10, 11, COLORS.accent, 'left');
  }
}

function labelAt(map, track, frac, dx, dy) {
  const sm = track.samples[Math.floor(track.count * frac) % track.count];
  const [x, y] = map.toMap(sm.x, sm.y);
  return [x + dx, y + dy];
}

function drawSpeedGauge(ctx, car, x, y) {
  const w = 238;
  const h = 148;
  panel(ctx, x, y, w, h, 12);
  const kmh = Math.round(Math.abs(car.forwardSpeed) * KMH_PER_PX);
  const cx = x + 66;
  const cy = y + 88;
  const r = 48;
  const startA = Math.PI * 0.85;
  const endA = Math.PI * 2.15;
  const frac = Math.min(1, kmh / 285);
  ctx.beginPath();
  ctx.arc(cx, cy, r, startA, endA);
  ctx.strokeStyle = '#39424f';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r, startA, startA + (endA - startA) * frac);
  ctx.strokeStyle = frac > 0.82 ? COLORS.bad : COLORS.accent;
  ctx.lineWidth = 10;
  ctx.stroke();
  const needleA = startA + (endA - startA) * frac;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleA) * (r - 8), cy + Math.sin(needleA) * (r - 8));
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, String(kmh), x + 196, y + 62, 44, COLORS.text, 'right');
  text(ctx, 'km/h', x + 196, y + 92, 15, COLORS.muted, 'right');
  const revBar = Math.min(1, Math.abs(car.forwardSpeed) / 448);
  ctx.fillStyle = '#39424f';
  ctx.fillRect(x + 128, y + 112, 92, 8);
  ctx.fillStyle = revBar > 0.85 ? COLORS.bad : COLORS.good;
  ctx.fillRect(x + 128, y + 112, 92 * revBar, 8);
  text(ctx, car.handbrake ? 'HANDBRAKE' : (car.drifting ? 'DRIFT!' : (car.offTrack ? 'OFF TRACK' : '')), x + 196, y + 24, 14, car.drifting ? COLORS.accent : COLORS.bad, 'right');
}

function drawStandings(ctx, race, x, y) {
  panel(ctx, x, y, 232, 26 + race.standings.length * 23, 10);
  text(ctx, 'STANDINGS', x + 12, y + 15, 12, COLORS.muted, 'left');
  race.standings.forEach((car, i) => {
    const rowY = y + 34 + i * 23;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(255,176,46,0.16)';
      ctx.fillRect(x + 5, rowY - 10, 222, 20);
    }
    text(ctx, String(i + 1), x + 14, rowY, 14, car.isPlayer ? COLORS.accent : COLORS.text, 'left');
    ctx.fillStyle = car.livery.body;
    ctx.fillRect(x + 32, rowY - 6, 14, 12);
    text(ctx, car.livery.name, x + 54, rowY, 13, car.isPlayer ? COLORS.accent : COLORS.text, 'left');
    text(ctx, car.gapText, x + 220, rowY, 12, COLORS.muted, 'right');
  });
}

function drawStartLightsHud(ctx, race) {
  const cx = VIEW_W / 2;
  const y = 118;
  panel(ctx, cx - 128, y - 34, 256, 68, 12);
  for (let i = 0; i < 5; i++) {
    const lx = cx - 88 + i * 44;
    const green = race.state === RaceState.RACING;
    ctx.fillStyle = green ? COLORS.good : (i < race.lightsLit ? '#ff2e2e' : '#40242c');
    ctx.beginPath();
    ctx.arc(lx, y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();
  }
  if (race.state === RaceState.COUNTDOWN) {
    text(ctx, 'GET READY', cx, y + 54, 17, COLORS.text, 'center');
  }
}

export function drawHud(ctx, race, time) {
  const player = race.cars[race.playerIndex];

  // Lap and clock, top-left.
  panel(ctx, 16, 14, 252, 74, 10);
  text(ctx, 'LAP ' + Math.min(player.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, 30, 38, 27, COLORS.text, 'left');
  text(ctx, formatTime(race.clock), 30, 68, 17, COLORS.muted, 'left');
  text(ctx, 'LAST ' + formatTime(player.lastLap), 252, 38, 14, COLORS.muted, 'right');
  text(ctx, 'BEST ' + formatTime(player.bestLap), 252, 62, 14, COLORS.accent, 'right');

  drawStandings(ctx, race, 16, 98);

  // Position and gap, top-right.
  panel(ctx, VIEW_W - 268, 14, 252, 74, 10);
  text(ctx, 'P' + player.position, VIEW_W - 252, 44, 34, COLORS.accent, 'left');
  text(ctx, 'OF ' + race.cars.length, VIEW_W - 252, 70, 12, COLORS.muted, 'left');
  const gapLabel = player.position === 1 ? 'LEADING' : player.gapText + ' TO LEADER';
  text(ctx, gapLabel, VIEW_W - 32, 44, 16, COLORS.text, 'right');
  text(ctx, player.finished ? 'FINISHED' : 'SECTOR ' + (player.nextSector + 1) + ' / 3', VIEW_W - 32, 68, 13, COLORS.muted, 'right');

  // Minimap bottom-left, speed gauge bottom-right.
  drawMinimap(ctx, race, { x: 22, y: VIEW_H - 168, w: 196, h: 146 });
  drawSpeedGauge(ctx, player, VIEW_W - 254, VIEW_H - 164);

  // Centre banners.
  if (race.state === RaceState.COUNTDOWN || race.goFlash > 0) drawStartLightsHud(ctx, race);
  if (race.goFlash > 0) {
    text(ctx, 'GO!', VIEW_W / 2, 210, 64, COLORS.good, 'center');
  }
  if (race.finalLapFlash > 0 && race.state === RaceState.RACING) {
    panel(ctx, VIEW_W / 2 - 190, 150, 380, 62, 12);
    text(ctx, 'FINAL LAP', VIEW_W / 2, 182, 36, COLORS.accent, 'center');
  }
  if (player.wrongWay && race.state === RaceState.RACING && Math.floor(time * 3) % 2 === 0) {
    panel(ctx, VIEW_W / 2 - 190, 150, 380, 62, 12);
    text(ctx, 'WRONG WAY', VIEW_W / 2, 182, 36, COLORS.bad, 'center');
  }
  if (player.finished && race.state === RaceState.RACING) {
    panel(ctx, VIEW_W / 2 - 230, 150, 460, 62, 12);
    text(ctx, 'YOU FINISH P' + player.position, VIEW_W / 2, 182, 32, COLORS.good, 'center');
  }
}

export function titleButtons(ui) {
  return [
    { id: 'start', x: 64, y: 452, w: 300, h: 54, label: 'START RACE', primary: true },
    { id: 'mouse', x: 64, y: 518, w: 300, h: 40, label: 'MOUSE STEER: ' + (ui.mouseSteer ? 'ON' : 'OFF') },
    { id: 'sound', x: 64, y: 566, w: 300, h: 40, label: 'SOUND: ' + (ui.muted ? 'OFF' : 'ON') },
  ];
}

export function pauseButtons() {
  return [
    { id: 'resume', x: VIEW_W / 2 - 150, y: 330, w: 300, h: 50, label: 'RESUME', primary: true },
    { id: 'restart', x: VIEW_W / 2 - 150, y: 392, w: 300, h: 44, label: 'RESTART RACE' },
    { id: 'title', x: VIEW_W / 2 - 150, y: 446, w: 300, h: 44, label: 'BACK TO TITLE' },
  ];
}

export function resultsButtons() {
  return [
    { id: 'again', x: VIEW_W / 2 - 310, y: 560, w: 300, h: 52, label: 'RACE AGAIN', primary: true },
    { id: 'title', x: VIEW_W / 2 + 10, y: 560, w: 300, h: 52, label: 'BACK TO TITLE' },
  ];
}

export function drawButtons(ctx, buttons, mouse) {
  for (const btn of buttons) {
    const hover = mouse.x >= btn.x && mouse.x <= btn.x + btn.w && mouse.y >= btn.y && mouse.y <= btn.y + btn.h;
    ctx.beginPath();
    const r = 10;
    ctx.moveTo(btn.x + r, btn.y);
    ctx.arcTo(btn.x + btn.w, btn.y, btn.x + btn.w, btn.y + btn.h, r);
    ctx.arcTo(btn.x + btn.w, btn.y + btn.h, btn.x, btn.y + btn.h, r);
    ctx.arcTo(btn.x, btn.y + btn.h, btn.x, btn.y, r);
    ctx.arcTo(btn.x, btn.y, btn.x + btn.w, btn.y, r);
    ctx.closePath();
    ctx.fillStyle = btn.primary ? (hover ? '#ffc14d' : COLORS.accent) : (hover ? 'rgba(40,50,66,0.95)' : 'rgba(18,24,34,0.9)');
    ctx.fill();
    ctx.strokeStyle = btn.primary ? '#ffe1a1' : COLORS.panelEdge;
    ctx.stroke();
    text(ctx, btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1, btn.primary ? 21 : 16, btn.primary ? '#14181f' : COLORS.text, 'center');
  }
}

export function hitButton(buttons, x, y) {
  for (const btn of buttons) {
    if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) return btn.id;
  }
  return null;
}

export function drawTitle(ctx, race, ui) {
  // Left information column over the live circuit view.
  const grad = ctx.createLinearGradient(0, 0, 560, 0);
  grad.addColorStop(0, 'rgba(8,11,17,0.92)');
  grad.addColorStop(1, 'rgba(8,11,17,0.25)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 560, VIEW_H);

  text(ctx, 'APEX RIDGE', 64, 86, 58, COLORS.text, 'left');
  text(ctx, 'GRAND PRIX', 64, 134, 42, COLORS.accent, 'left');
  text(ctx, 'Top-down grand prix racing. Four laps, six cars,', 64, 176, 16, COLORS.muted, 'left', 'normal');
  text(ctx, 'one ridge circuit with a hairpin that bites.', 64, 198, 16, COLORS.muted, 'left', 'normal');

  drawMinimap(ctx, race, { x: 70, y: 222, w: 288, h: 196 }, true);
  text(ctx, 'CIRCUIT MAP', 70, 436, 12, COLORS.muted, 'left');

  drawButtons(ctx, titleButtons(ui), ui.mouse);

  text(ctx, 'Drive: Arrow keys or WASD    Handbrake: Space', 64, 632, 14, COLORS.text, 'left', 'normal');
  text(ctx, 'Pause: P or Esc    Restart: R    Mute: M', 64, 656, 14, COLORS.text, 'left', 'normal');
  text(ctx, 'Brake early for the hairpin. Kerbs rumble, grass drags.', 64, 684, 13, COLORS.muted, 'left', 'normal');

  // Race format chips on the right, over the grid view.
  panel(ctx, VIEW_W - 330, 22, 308, 92, 10);
  text(ctx, TOTAL_LAPS + ' LAPS  •  ' + race.cars.length + ' CARS', VIEW_W - 176, 48, 19, COLORS.text, 'center');
  text(ctx, 'LAP 1 / ' + TOTAL_LAPS + '    0 km/h    P' + race.cars[race.playerIndex].position, VIEW_W - 176, 78, 15, COLORS.muted, 'center');
  text(ctx, 'Chequered line ahead of the grid', VIEW_W - 176, 100, 12, COLORS.muted, 'center', 'normal');
}

export function drawPause(ctx, ui) {
  ctx.fillStyle = 'rgba(6,8,12,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, VIEW_W / 2 - 220, 220, 440, 300, 14);
  text(ctx, 'PAUSED', VIEW_W / 2, 272, 38, COLORS.text, 'center');
  drawButtons(ctx, pauseButtons(), ui.mouse);
}

export function drawResults(ctx, race, ui) {
  ctx.fillStyle = 'rgba(6,8,12,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const rows = resultsRows(race);
  const winner = rows[0];
  panel(ctx, VIEW_W / 2 - 390, 92, 780, 440, 14);
  text(ctx, 'RACE RESULT', VIEW_W / 2, 130, 34, COLORS.text, 'center');
  text(ctx, winner.isPlayer ? 'VICTORY — YOU WIN THE APEX RIDGE GRAND PRIX' : winner.name + ' WINS THE APEX RIDGE GRAND PRIX', VIEW_W / 2, 166, 17, COLORS.accent, 'center');

  const colX = { pos: VIEW_W / 2 - 350, name: VIEW_W / 2 - 290, time: VIEW_W / 2 + 60, best: VIEW_W / 2 + 210 };
  text(ctx, 'POS', colX.pos, 204, 13, COLORS.muted, 'left');
  text(ctx, 'DRIVER', colX.name, 204, 13, COLORS.muted, 'left');
  text(ctx, 'TIME / GAP', colX.time, 204, 13, COLORS.muted, 'left');
  text(ctx, 'BEST LAP', colX.best, 204, 13, COLORS.muted, 'left');
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2 - 356, 218);
  ctx.lineTo(VIEW_W / 2 + 356, 218);
  ctx.stroke();

  rows.forEach((row, i) => {
    const y = 246 + i * 44;
    if (row.isPlayer) {
      ctx.fillStyle = 'rgba(255,176,46,0.16)';
      ctx.fillRect(VIEW_W / 2 - 364, y - 18, 728, 36);
    }
    if (i === 0) {
      ctx.fillStyle = 'rgba(255,210,63,0.14)';
      ctx.fillRect(VIEW_W / 2 - 364, y - 18, 728, 36);
    }
    text(ctx, String(row.position), colX.pos, y, 20, i === 0 ? COLORS.accent : COLORS.text, 'left');
    ctx.fillStyle = row.color;
    ctx.fillRect(colX.name - 26, y - 8, 16, 16);
    text(ctx, row.name + '  #' + row.number, colX.name, y, 18, row.isPlayer ? COLORS.accent : COLORS.text, 'left');
    text(ctx, row.timeText, colX.time, y, 17, COLORS.text, 'left');
    text(ctx, row.bestLapText, colX.best, y, 17, COLORS.muted, 'left');
    if (i === 0) text(ctx, 'WINNER', VIEW_W / 2 + 350, y, 13, COLORS.accent, 'right');
  });

  drawButtons(ctx, resultsButtons(), ui.mouse);
}
