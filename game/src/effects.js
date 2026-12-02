// Race effects: skid marks left by drifting tyres, tyre smoke, grass
// dust and contact sparks. Kept in plain arrays with fixed caps so the
// simulation stays cheap and deterministic for screenshot staging.

import { rearWheelPositions } from './car.js';

const MAX_SKIDS = 1100;
const MAX_PARTICLES = 420;

export function createEffects() {
  return { skids: [], particles: [], lastWheel: new Map() };
}

export function resetEffects(fx) {
  fx.skids.length = 0;
  fx.particles.length = 0;
  fx.lastWheel.clear();
}

export function emitCarEffects(fx, car, dt, rng) {
  const wheels = rearWheelPositions(car);
  const prev = fx.lastWheel.get(car);
  const layingRubber = (car.drifting || (car.handbrake && car.speed > 90)) && car.surface === 'asphalt';
  if (layingRubber && prev) {
    for (let i = 0; i < 2; i++) {
      const dx = wheels[i].x - prev[i].x;
      const dy = wheels[i].y - prev[i].y;
      if (dx * dx + dy * dy > 9) {
        fx.skids.push({ x1: prev[i].x, y1: prev[i].y, x2: wheels[i].x, y2: wheels[i].y, alpha: 0.55 });
        if (fx.skids.length > MAX_SKIDS) fx.skids.shift();
      }
    }
  }
  fx.lastWheel.set(car, wheels);

  if (car.drifting && car.speed > 120 && fx.particles.length < MAX_PARTICLES) {
    for (const w of wheels) {
      fx.particles.push({
        kind: 'smoke', x: w.x, y: w.y,
        vx: -car.vx * 0.12 + (rng() - 0.5) * 26,
        vy: -car.vy * 0.12 + (rng() - 0.5) * 26,
        life: 0.55 + rng() * 0.3, age: 0, size: 5 + rng() * 5,
      });
    }
  }
  if (car.surface === 'grass' && car.speed > 90 && fx.particles.length < MAX_PARTICLES) {
    fx.particles.push({
      kind: 'dust', x: car.x, y: car.y,
      vx: -car.vx * 0.2 + (rng() - 0.5) * 40,
      vy: -car.vy * 0.2 + (rng() - 0.5) * 40,
      life: 0.5 + rng() * 0.3, age: 0, size: 6 + rng() * 6,
    });
  }
  void dt;
}

export function emitSparks(fx, x, y, rng, count = 10) {
  for (let i = 0; i < count && fx.particles.length < MAX_PARTICLES; i++) {
    const a = rng() * Math.PI * 2;
    const sp = 90 + rng() * 260;
    fx.particles.push({
      kind: 'spark', x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.22 + rng() * 0.22, age: 0, size: 1.6 + rng() * 1.6,
    });
  }
}

export function stepEffects(fx, dt) {
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.age += dt;
    if (p.age >= p.life) {
      fx.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-2.2 * dt);
    p.vy *= Math.exp(-2.2 * dt);
    if (p.kind !== 'spark') p.size += dt * 16;
  }
  for (let i = fx.skids.length - 1; i >= 0; i--) {
    fx.skids[i].alpha -= dt * 0.012;
    if (fx.skids[i].alpha <= 0.04) fx.skids.splice(i, 1);
  }
}

export function drawSkidMarks(ctx, fx) {
  ctx.lineCap = 'round';
  for (const s of fx.skids) {
    ctx.strokeStyle = 'rgba(12,13,16,' + s.alpha.toFixed(3) + ')';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
}

export function drawParticles(ctx, fx) {
  for (const p of fx.particles) {
    const t = 1 - p.age / p.life;
    if (p.kind === 'spark') {
      ctx.fillStyle = 'rgba(255,196,64,' + (0.95 * t).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'dust') {
      ctx.fillStyle = 'rgba(150,128,86,' + (0.34 * t).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(226,232,240,' + (0.4 * t).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
