// Circuit geometry and painting for Apex Ridge.
// Builds a closed Catmull-Rom loop through hand-placed control points,
// resamples it into evenly spaced samples with tangents, curvature, a
// racing line and a braking-aware speed profile, then pre-renders the
// whole circuit (grass, asphalt, kerbs, buildings, trees) to one canvas.

import { TRACK_WIDTH, KERB_WIDTH, SAMPLE_STEP } from './config.js';
import { makeRng, rngRange } from './random.js';

// Control points, clockwise from the start line on the main straight:
// long straight, fast right-hander, S-curves, back straight, then a
// tight hairpin whose apex pinches in so braking early pays off.
const CONTROL = [
  [900, 1900], [1500, 1960], [2150, 1920], [2650, 1700],
  [2900, 1250], [2700, 800], [2250, 620], [1750, 860],
  [1250, 640], [800, 520], [470, 720], [325, 1080],
  [355, 1430], [560, 1720],
];

const LAT_ACCEL = 358; // cornering budget used by the speed profile
const PROFILE_MIN = 96;
const PROFILE_MAX = 446;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSplinePoints() {
  const pts = [];
  const n = CONTROL.length;
  const subdiv = 48;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < subdiv; j++) pts.push(catmullRom(p0, p1, p2, p3, j / subdiv));
  }
  return pts;
}

function resampleEven(pts, step) {
  const out = [pts[0]];
  let acc = 0;
  let prev = pts[0];
  for (let i = 1; i <= pts.length; i++) {
    const cur = pts[i % pts.length];
    let seg = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    while (acc + seg >= step) {
      const need = step - acc;
      const f = seg === 0 ? 0 : need / seg;
      const nx = prev[0] + (cur[0] - prev[0]) * f;
      const ny = prev[1] + (cur[1] - prev[1]) * f;
      out.push([nx, ny]);
      prev = [nx, ny];
      seg = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      acc = 0;
    }
    acc += seg;
    prev = cur;
  }
  return out;
}

function smoothCircular(values, window, passes) {
  const n = values.length;
  let cur = values.slice();
  for (let p = 0; p < passes; p++) {
    const next = new Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let k = -window; k <= window; k++) {
        sum += cur[(i + k + n) % n];
        count++;
      }
      next[i] = sum / count;
    }
    cur = next;
  }
  return cur;
}

export function buildTrack() {
  const raw = resampleEven(buildSplinePoints(), SAMPLE_STEP);
  const n = raw.length;
  const samples = [];
  for (let i = 0; i < n; i++) {
    const prev = raw[(i - 1 + n) % n];
    const next = raw[(i + 1) % n];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    samples.push({ x: raw[i][0], y: raw[i][1], tx, ty, nx: -ty, ny: tx, s: i * SAMPLE_STEP, curv: 0, line: 0, speed: PROFILE_MAX });
  }
  // Signed curvature from the turn between neighbouring tangents.
  const rawCurv = samples.map((sm, i) => {
    const a = samples[(i - 2 + n) % n];
    const b = samples[(i + 2) % n];
    const cross = a.tx * b.ty - a.ty * b.tx;
    const dot = a.tx * b.tx + a.ty * b.ty;
    return Math.atan2(cross, dot) / (4 * SAMPLE_STEP);
  });
  const curv = smoothCircular(rawCurv, 3, 2);
  samples.forEach((sm, i) => { sm.curv = curv[i]; });
  // Racing line: lean toward the inside of each corner, heavily smoothed.
  const rawLine = samples.map((sm) => Math.max(-58, Math.min(58, sm.curv * 15000)));
  const line = smoothCircular(rawLine, 14, 3);
  samples.forEach((sm, i) => { sm.line = line[i]; });
  // Speed profile: corner speed from curvature, then braking and accel passes.
  let speeds = samples.map((sm) => {
    const k = Math.abs(sm.curv);
    if (k < 0.00012) return PROFILE_MAX;
    return Math.max(PROFILE_MIN, Math.min(PROFILE_MAX, Math.sqrt(LAT_ACCEL / k)));
  });
  speeds = smoothCircular(speeds, 2, 1);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const nxt = speeds[(i + 1) % n];
      const allowed = Math.sqrt(nxt * nxt + 2 * 318 * SAMPLE_STEP);
      if (speeds[i] > allowed) speeds[i] = allowed;
    }
  }
  for (let i = 0; i < n; i++) {
    const prv = speeds[(i - 1 + n) % n];
    const allowed = Math.sqrt(prv * prv + 2 * 196 * SAMPLE_STEP);
    if (speeds[i] > allowed) speeds[i] = allowed;
  }
  samples.forEach((sm, i) => { sm.speed = speeds[i]; });

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const sm of samples) {
    minX = Math.min(minX, sm.x); maxX = Math.max(maxX, sm.x);
    minY = Math.min(minY, sm.y); maxY = Math.max(maxY, sm.y);
  }
  const margin = 330;
  return {
    samples,
    count: n,
    lapLength: n * SAMPLE_STEP,
    halfWidth: TRACK_WIDTH / 2,
    bounds: { x: minX - margin, y: minY - margin, w: (maxX - minX) + margin * 2, h: (maxY - minY) + margin * 2 },
    startIndex: 0,
    bridgeIndex: Math.floor(n * 0.46),
    sectorFractions: [0.34, 0.67],
  };
}

export function sampleAt(track, index) {
  const n = track.count;
  return track.samples[((index % n) + n) % n];
}

export function pointAtS(track, s, lateral = 0) {
  const lap = track.lapLength;
  const wrapped = ((s % lap) + lap) % lap;
  const pos = wrapped / SAMPLE_STEP;
  const i0 = Math.floor(pos) % track.count;
  const i1 = (i0 + 1) % track.count;
  const f = pos - Math.floor(pos);
  const a = track.samples[i0];
  const b = track.samples[i1];
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  const nx = a.nx + (b.nx - a.nx) * f;
  const ny = a.ny + (b.ny - a.ny) * f;
  const tx = a.tx + (b.tx - a.tx) * f;
  const ty = a.ty + (b.ty - a.ty) * f;
  return { x: x + nx * lateral, y: y + ny * lateral, tx, ty, nx, ny, index: i0 };
}

export function racingPointAt(track, s) {
  const p = pointAtS(track, s, 0);
  const sm = sampleAt(track, p.index);
  return { x: p.x + p.nx * sm.line, y: p.y + p.ny * sm.line, tx: p.tx, ty: p.ty, speed: sm.speed, index: p.index };
}

export function speedAtS(track, s) {
  return racingPointAt(track, s).speed;
}

// Nearest centerline sample near a hint index; returns signed lateral offset
// (positive toward the sample normal), arc position and surface class.
export function querySurface(track, x, y, hintIndex) {
  const n = track.count;
  let best = hintIndex || 0;
  let bestD = Infinity;
  const window = 46;
  for (let k = -window; k <= window; k++) {
    const i = ((best + k) % n + n) % n;
    const sm = track.samples[i];
    const d = (sm.x - x) * (sm.x - x) + (sm.y - y) * (sm.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (bestD > 320 * 320) {
    for (let i = 0; i < n; i += 4) {
      const sm = track.samples[i];
      const d = (sm.x - x) * (sm.x - x) + (sm.y - y) * (sm.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    for (let k = -4; k <= 4; k++) {
      const i = ((best + k) % n + n) % n;
      const sm = track.samples[i];
      const d = (sm.x - x) * (sm.x - x) + (sm.y - y) * (sm.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  const sm = track.samples[best];
  const dx = x - sm.x;
  const dy = y - sm.y;
  const lateral = dx * sm.nx + dy * sm.ny;
  const along = dx * sm.tx + dy * sm.ty;
  const absLat = Math.abs(lateral);
  let surface = 'grass';
  if (absLat <= track.halfWidth) surface = 'asphalt';
  else if (absLat <= track.halfWidth + KERB_WIDTH) surface = 'kerb';
  return { index: best, lateral, s: sm.s + along, surface, tangentAngle: Math.atan2(sm.ty, sm.tx), sample: sm };
}

function strokeCenterline(ctx, track, width, style, offset = 0) {
  ctx.beginPath();
  const n = track.count;
  for (let i = 0; i <= n; i++) {
    const sm = track.samples[i % n];
    const x = sm.x + sm.nx * offset;
    const y = sm.y + sm.ny * offset;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function strokeRacingLine(ctx, track, width, style) {
  ctx.beginPath();
  const n = track.count;
  for (let i = 0; i <= n; i++) {
    const sm = track.samples[i % n];
    const x = sm.x + sm.nx * sm.line;
    const y = sm.y + sm.ny * sm.line;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawKerbs(ctx, track) {
  const n = track.count;
  const half = track.halfWidth;
  for (let i = 0; i < n; i += 3) {
    const sm = track.samples[i];
    if (Math.abs(sm.curv) < 0.0011 && i > 30) continue;
    const nxt = track.samples[(i + 3) % n];
    const band = Math.floor(i / 6) % 2 === 0;
    ctx.fillStyle = band ? '#d92632' : '#f4f4f4';
    for (const side of [1, -1]) {
      const inner = half - 2;
      const outer = half + KERB_WIDTH;
      ctx.beginPath();
      ctx.moveTo(sm.x + sm.nx * inner * side, sm.y + sm.ny * inner * side);
      ctx.lineTo(nxt.x + nxt.nx * inner * side, nxt.y + nxt.ny * inner * side);
      ctx.lineTo(nxt.x + nxt.nx * outer * side, nxt.y + nxt.ny * outer * side);
      ctx.lineTo(sm.x + sm.nx * outer * side, sm.y + sm.ny * outer * side);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawStartLine(ctx, track) {
  const sm = track.samples[0];
  const half = track.halfWidth;
  const cols = 10;
  const rows = 2;
  const cellW = (half * 2) / cols;
  const cellH = 11;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#14181f' : '#f7f9fc';
      const lat0 = -half + c * cellW;
      const along0 = -cellH + r * cellH;
      ctx.beginPath();
      const corners = [[along0, lat0], [along0, lat0 + cellW], [along0 + cellH, lat0 + cellW], [along0 + cellH, lat0]];
      corners.forEach(([al, la], k) => {
        const x = sm.x + sm.tx * al + sm.nx * la;
        const y = sm.y + sm.ty * al + sm.ny * la;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawGridSlots(ctx, track) {
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  for (let slot = 0; slot < 6; slot++) {
    const row = Math.floor(slot / 2);
    const side = slot % 2 === 0 ? -34 : 34;
    const s = -46 - row * 58 - (slot % 2) * 14;
    const p = pointAtS(track, s, side);
    const angle = Math.atan2(p.ty, p.tx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.strokeRect(-26, -15, 52, 30);
    ctx.restore();
  }
}

function drawPitAndGrandstand(ctx, track) {
  const sm = track.samples[0];
  // Pit boxes along the inside of the main straight (south side, +normal).
  ctx.save();
  ctx.translate(sm.x, sm.y);
  ctx.rotate(Math.atan2(sm.ty, sm.tx));
  for (let i = 0; i < 6; i++) {
    const x = -260 + i * 74;
    ctx.fillStyle = '#2b313c';
    ctx.fillRect(x, track.halfWidth + 26, 64, 34);
    ctx.fillStyle = '#ffb02e';
    ctx.fillRect(x, track.halfWidth + 26, 64, 5);
    ctx.fillStyle = '#f4f7fb';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x + 32, track.halfWidth + 50);
  }
  // Grandstand opposite the pits, with a roof and dotted crowd.
  ctx.fillStyle = '#39424f';
  ctx.fillRect(-300, -track.halfWidth - 128, 560, 86);
  ctx.fillStyle = '#ffb02e';
  ctx.fillRect(-312, -track.halfWidth - 140, 584, 14);
  const rng = makeRng(41);
  const crowd = ['#f4f7fb', '#ff5252', '#ffd23f', '#4fc3f7', '#a5d6a7'];
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
    ctx.fillRect(-292 + rng() * 544, -track.halfWidth - 118 + rng() * 64, 4, 4);
  }
  ctx.fillStyle = '#10141c';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText('APEX RIDGE', -20, -track.halfWidth - 146);
  ctx.restore();
}

function drawGantryFrame(ctx, track) {
  const sm = track.samples[0];
  ctx.save();
  ctx.translate(sm.x, sm.y);
  ctx.rotate(Math.atan2(sm.ty, sm.tx));
  const half = track.halfWidth + 16;
  ctx.fillStyle = '#20262f';
  ctx.fillRect(-8, -half - 8, 16, 16);
  ctx.fillRect(-8, half - 8, 16, 16);
  ctx.fillRect(-9, -half, 18, half * 2);
  ctx.fillStyle = '#ffb02e';
  ctx.fillRect(-9, -half, 18, 8);
  ctx.fillRect(-9, half - 8, 18, 8);
  ctx.restore();
}

function drawTreesAndTyres(ctx, track) {
  const rng = makeRng(97);
  const b = track.bounds;
  let placed = 0;
  let guard = 0;
  while (placed < 130 && guard < 2400) {
    guard++;
    const x = b.x + rng() * b.w;
    const y = b.y + rng() * b.h;
    const q = querySurface(track, x, y, Math.floor(rng() * track.count));
    if (Math.abs(q.lateral) < track.halfWidth + 74) continue;
    const r = rngRange(rng, 13, 30);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.arc(x + 5, y + 7, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2e6b34';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f8a46';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#57a75e';
    ctx.beginPath(); ctx.arc(x - r * 0.42, y - r * 0.44, r * 0.3, 0, Math.PI * 2); ctx.fill();
    placed++;
  }
  // Tyre stacks on corner exits: three-ring stacks in black, white, red.
  const stackColors = ['#1c2027', '#f4f4f4', '#d92632'];
  for (let i = 0; i < track.count; i += 7) {
    const sm = track.samples[i];
    if (Math.abs(sm.curv) < 0.0022) continue;
    const side = sm.curv > 0 ? -1 : 1;
    const off = (track.halfWidth + 42) * side;
    const x = sm.x + sm.nx * off;
    const y = sm.y + sm.ny * off;
    for (let ring = 0; ring < 3; ring++) {
      ctx.fillStyle = stackColors[ring % 3];
      ctx.beginPath();
      ctx.arc(x, y, 11 - ring * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBrakingBoards(ctx, track) {
  // Distance boards before the two big stops: Turn 1 and the hairpin.
  const spots = [
    { frac: 0.155, label: '100' }, { frac: 0.175, label: '50' },
    { frac: 0.755, label: '100' }, { frac: 0.775, label: '50' },
  ];
  for (const spot of spots) {
    const p = pointAtS(track, track.lapLength * spot.frac, -(track.halfWidth + 30));
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.fillStyle = '#f4f7fb';
    ctx.fillRect(-14, -10, 28, 20);
    ctx.fillStyle = '#14181f';
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(spot.label, 0, 4);
    ctx.restore();
  }
}

export function renderTrackCanvas(track) {
  const b = track.bounds;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w);
  canvas.height = Math.ceil(b.h);
  const ctx = canvas.getContext('2d');
  ctx.translate(-b.x, -b.y);

  // Grass with mowing stripes and seeded speckle.
  ctx.fillStyle = '#3d7a38';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let x = b.x; x < b.x + b.w; x += 160) ctx.fillRect(x, b.y, 80, b.h);
  const rng = makeRng(1234);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(b.x + rng() * b.w, b.y + rng() * b.h, 3, 3);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.font = 'bold 120px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX RIDGE', 1620, 1330);

  // Gravel runoff, asphalt, wear along the racing line, edge paint.
  strokeCenterline(ctx, track, TRACK_WIDTH + 84, '#a89a7c');
  strokeCenterline(ctx, track, TRACK_WIDTH + 40, '#8f8672');
  strokeCenterline(ctx, track, TRACK_WIDTH, '#33383f');
  strokeCenterline(ctx, track, TRACK_WIDTH - 22, '#3b4048');
  strokeRacingLine(ctx, track, 54, 'rgba(16,18,22,0.20)');
  strokeRacingLine(ctx, track, 26, 'rgba(16,18,22,0.16)');
  drawKerbs(ctx, track);
  strokeCenterline(ctx, track, 4, 'rgba(255,255,255,0.88)', track.halfWidth - 3);
  strokeCenterline(ctx, track, 4, 'rgba(255,255,255,0.88)', -(track.halfWidth - 3));

  // Gantry frame first, then the chequered line painted over it so the
  // finish line reads clearly from the grid and the title screen.
  drawGantryFrame(ctx, track);
  drawStartLine(ctx, track);
  drawGridSlots(ctx, track);
  drawPitAndGrandstand(ctx, track);
  drawBrakingBoards(ctx, track);
  drawTreesAndTyres(ctx, track);

  // Banner bridge pillars (the banner itself is drawn over the cars).
  const bp = track.samples[track.bridgeIndex];
  ctx.save();
  ctx.translate(bp.x, bp.y);
  ctx.rotate(Math.atan2(bp.ty, bp.tx));
  ctx.fillStyle = '#20262f';
  ctx.fillRect(-10, -track.halfWidth - 26, 20, 20);
  ctx.fillRect(-10, track.halfWidth + 6, 20, 20);
  ctx.restore();

  return canvas;
}

export function drawBridgeBanner(ctx, track) {
  const bp = track.samples[track.bridgeIndex];
  ctx.save();
  ctx.translate(bp.x, bp.y);
  ctx.rotate(Math.atan2(bp.ty, bp.tx));
  ctx.fillStyle = '#ffb02e';
  ctx.fillRect(-16, -track.halfWidth - 18, 32, track.halfWidth * 2 + 36);
  ctx.fillStyle = '#14181f';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillText('APEX RIDGE', 0, 6);
  ctx.restore();
  ctx.restore();
}

export function drawStartLights(ctx, track, litCount, green) {
  const sm = track.samples[0];
  ctx.save();
  ctx.translate(sm.x, sm.y);
  ctx.rotate(Math.atan2(sm.ty, sm.tx));
  // Slim housing so the chequered line stays visible either side of it.
  ctx.fillStyle = '#14181f';
  ctx.fillRect(-22, -52, 44, 104);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-22, -52, 44, 104);
  for (let i = 0; i < 5; i++) {
    const y = -36 + i * 18;
    ctx.fillStyle = green ? '#3ddc84' : (i < litCount ? '#ff2e2e' : '#3a2027');
    ctx.beginPath();
    ctx.arc(0, y, 7.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
