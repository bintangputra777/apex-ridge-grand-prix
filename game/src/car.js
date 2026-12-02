// Car state, grip-limited arcade physics and top-down car painting.
// Velocity is split into forward and sideways parts each step; the
// sideways part decays at the grip rate, which is what makes braking
// early matter and lets the handbrake break the rear loose into a drift.

import { PHYSICS } from './config.js';

export function createCar(livery, isPlayer) {
  return {
    livery,
    isPlayer: !!isPlayer,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    speed: 0, forwardSpeed: 0, lateralSpeed: 0,
    steerVisual: 0, wheelSpin: 0,
    throttle: 0, braking: false, handbrake: false,
    surface: 'asphalt', lateral: 0, sPos: 0, sampleIndex: 0,
    lap: 1, nextSector: 0, sectorsDone: 0,
    totalProgress: 0, position: 6,
    lapStartTime: 0, lastLap: null, bestLap: null,
    finished: false, finishTime: null,
    drifting: false, wrongWay: false, offTrack: false,
    reactionDelay: 0, paceJitter: 1,
    exhaustFlicker: 0,
  };
}

export function placeCarOnGrid(car, point) {
  car.x = point.x;
  car.y = point.y;
  car.angle = Math.atan2(point.ty, point.tx);
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.forwardSpeed = 0;
  car.lateralSpeed = 0;
}

export function stepCar(car, input, surfaceInfo, dt, paceScale = 1) {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const sx = -fy;
  const sy = fx;
  let vf = car.vx * fx + car.vy * fy;
  let vn = car.vx * sx + car.vy * sy;

  car.throttle = input.throttle;
  car.braking = input.brake > 0.05;
  car.handbrake = !!input.handbrake;
  car.surface = surfaceInfo.surface;
  car.lateral = surfaceInfo.lateral;
  car.offTrack = surfaceInfo.surface === 'grass';

  // Steering: yaw grows with forward speed, then eases off at the top end
  // so fast corners stay stable while the hairpin still turns tightly.
  // The falloff is tuned so a flat-out car runs wide at the hairpin:
  // braking early is what gets the nose turned in.
  const steer = Math.max(-1, Math.min(1, input.steer));
  car.steerVisual += (steer - car.steerVisual) * Math.min(1, dt * 14);
  const yawBase = 3.05 * Math.tanh(vf / 85) / (1 + Math.abs(vf) * 0.0021);
  const handbrakeYaw = car.handbrake ? 1.35 : 1;
  car.angle += steer * yawBase * handbrakeYaw * dt;

  // Engine and brakes along the forward axis.
  const top = PHYSICS.topSpeed * paceScale;
  if (input.throttle > 0 && !car.handbrake) {
    const pull = PHYSICS.engineAccel * paceScale * (1 - Math.max(0, vf) / (top * 1.04));
    vf += input.throttle * Math.max(0, pull) * dt;
  }
  if (input.brake > 0) {
    if (vf > 6) {
      vf -= input.brake * PHYSICS.brakeDecel * dt;
    } else {
      vf -= input.brake * PHYSICS.engineAccel * 0.55 * dt;
      if (vf < -PHYSICS.reverseTop) vf = -PHYSICS.reverseTop;
    }
  }
  if (car.handbrake) vf -= vf * 0.9 * dt;

  // Drag: light on asphalt, heavy on grass, a rumble tax on kerbs.
  vf -= vf * Math.abs(vf) * 0.00032 * dt * 60 * 0.016;
  if (surfaceInfo.surface === 'grass') {
    const drag = Math.exp(-PHYSICS.grassDrag * dt);
    vf *= drag;
    vn *= drag;
  } else if (surfaceInfo.surface === 'kerb') {
    vf *= Math.exp(-PHYSICS.kerbDrag * dt);
  }

  // Grip: sideways velocity is scrubbed away. The handbrake cuts grip so
  // the car slides; grass grips less than asphalt.
  let grip = PHYSICS.gripAsphalt;
  if (surfaceInfo.surface === 'grass') grip = PHYSICS.gripGrass;
  if (car.handbrake) grip = PHYSICS.gripHandbrake;
  vn *= Math.exp(-grip * dt);

  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  const nsx = -nfy;
  const nsy = nfx;
  car.vx = nfx * vf + nsx * vn;
  car.vy = nfy * vf + nsy * vn;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.forwardSpeed = vf;
  car.lateralSpeed = vn;
  car.speed = Math.hypot(car.vx, car.vy);
  car.wheelSpin += (vf * dt) / 9;
  car.exhaustFlicker = (car.exhaustFlicker + dt * 31) % (Math.PI * 2);

  const slip = Math.abs(vn) > 52 && car.speed > 110;
  car.drifting = slip || (car.handbrake && car.speed > 130 && Math.abs(steer) > 0.3);

  // Wrong way: nose pointing against the circuit direction while moving.
  const dot = nfx * surfaceInfo.sample.tx + nfy * surfaceInfo.sample.ty;
  car.wrongWay = dot < -0.35 && car.speed > 40;
}

export function rearWheelPositions(car) {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const sx = -fy;
  const sy = fx;
  const back = -PHYSICS.carLength * 0.36;
  const half = PHYSICS.carWidth * 0.42;
  return [
    { x: car.x + fx * back + sx * half, y: car.y + fy * back + sy * half },
    { x: car.x + fx * back - sx * half, y: car.y + fy * back - sy * half },
  ];
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawCar(ctx, car, time) {
  const L = car.livery;
  const len = PHYSICS.carLength;
  const wid = PHYSICS.carWidth;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // Soft shadow first, so the car sits on the road.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(2, 4, len * 0.52, wid * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();

  // Exhaust flame under hard throttle.
  if (car.throttle > 0.55 && car.forwardSpeed > 40) {
    const flame = 7 + Math.sin(car.exhaustFlicker * 3.1) * 3;
    ctx.fillStyle = '#ffb02e';
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, -2.4);
    ctx.lineTo(-len * 0.5 - flame, 0);
    ctx.lineTo(-len * 0.5, 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff6b1a';
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, -1.2);
    ctx.lineTo(-len * 0.5 - flame * 0.55, 0);
    ctx.lineTo(-len * 0.5, 1.2);
    ctx.closePath();
    ctx.fill();
  }

  // Tyres.
  ctx.fillStyle = '#14181f';
  const tyreW = 9;
  const tyreH = 5.5;
  const frontX = len * 0.3;
  const rearX = -len * 0.34;
  const tyreY = wid * 0.5;
  for (const [tx, ty, steerTyre] of [[frontX, -tyreY, 1], [frontX, tyreY - tyreH, 1], [rearX, -tyreY, 0], [rearX, tyreY - tyreH, 0]]) {
    ctx.save();
    ctx.translate(tx + tyreW / 2, ty + tyreH / 2);
    if (steerTyre) ctx.rotate(car.steerVisual * 0.42);
    roundedRect(ctx, -tyreW / 2, -tyreH / 2, tyreW, tyreH, 2);
    ctx.fill();
    ctx.restore();
  }

  // Rear wing and front wing in the wing colour.
  ctx.fillStyle = L.wing;
  roundedRect(ctx, -len * 0.52, -wid * 0.62, 7, wid * 1.24, 2);
  ctx.fill();
  roundedRect(ctx, len * 0.4, -wid * 0.66, 6, wid * 1.32, 2);
  ctx.fill();

  // Body: nose, sidepods and engine cover as one tapered shape.
  ctx.fillStyle = L.body;
  ctx.beginPath();
  ctx.moveTo(len * 0.52, 0);
  ctx.lineTo(len * 0.3, -wid * 0.22);
  ctx.lineTo(len * 0.08, -wid * 0.3);
  ctx.lineTo(-len * 0.05, -wid * 0.5);
  ctx.lineTo(-len * 0.38, -wid * 0.46);
  ctx.lineTo(-len * 0.46, -wid * 0.3);
  ctx.lineTo(-len * 0.46, wid * 0.3);
  ctx.lineTo(-len * 0.38, wid * 0.46);
  ctx.lineTo(-len * 0.05, wid * 0.5);
  ctx.lineTo(len * 0.08, wid * 0.3);
  ctx.lineTo(len * 0.3, wid * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Accent stripe down the spine and across the sidepods.
  ctx.fillStyle = L.accent;
  ctx.fillRect(-len * 0.44, -2, len * 0.9, 4);
  ctx.fillRect(-len * 0.18, -wid * 0.5, 7, wid);

  // Cockpit, halo and helmet.
  ctx.fillStyle = '#10141c';
  ctx.beginPath();
  ctx.ellipse(-len * 0.02, 0, 8.5, 5.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = L.wing;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(-len * 0.02, 0, 9.5, 6.4, 0, Math.PI * 0.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.fillStyle = L.helmet;
  ctx.beginPath();
  ctx.arc(-len * 0.03, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Car number on the nose.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 8px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(L.number), len * 0.3, 2.8);

  // Brake glow at the rear when braking hard.
  if (car.braking && car.forwardSpeed > 30) {
    ctx.fillStyle = 'rgba(255,46,46,0.9)';
    ctx.fillRect(-len * 0.47, -3.4, 2.6, 6.8);
  }

  ctx.restore();
  void time;
}
