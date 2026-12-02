// Keyboard and mouse input. Arrows or WASD drive, Space is the
// handbrake, P or Esc pauses, R restarts, M mutes. The mouse clicks
// menu buttons, and an optional mouse-steer mode reads pointer
// position for steering with the buttons for throttle and brake.

import { VIEW_W } from './config.js';

export function createInput(canvas) {
  const keys = new Set();
  const mouse = { x: VIEW_W / 2, y: 0, down: false, rightDown: false };
  const input = {
    keys,
    mouse,
    mouseSteer: false,
    onKeyDown: null,
    onClick: null,
    onFirstGesture: null,
  };

  function gesture() {
    if (input.onFirstGesture) input.onFirstGesture();
  }

  window.addEventListener('keydown', (event) => {
    const code = event.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) event.preventDefault();
    if (!keys.has(code)) {
      keys.add(code);
      gesture();
      if (input.onKeyDown) input.onKeyDown(code);
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  function toCanvas(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    mouse.x = (event.clientX - rect.left) * scaleX;
    mouse.y = (event.clientY - rect.top) * scaleY;
  }
  canvas.addEventListener('mousemove', toCanvas);
  canvas.addEventListener('mousedown', (event) => {
    toCanvas(event);
    gesture();
    if (event.button === 2) mouse.rightDown = true;
    else mouse.down = true;
    if (input.onClick) input.onClick(mouse.x, mouse.y, event.button);
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button === 2) mouse.rightDown = false;
    else mouse.down = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  input.playerInput = function playerInput() {
    let steer = 0;
    let throttle = 0;
    let brake = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) steer -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) steer += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) throttle = 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) brake = 1;
    if (input.mouseSteer) {
      const centre = VIEW_W / 2;
      steer = Math.max(-1, Math.min(1, (mouse.x - centre) / 260));
      if (Math.abs(steer) < 0.06) steer = 0;
      if (mouse.down) throttle = 1;
      if (mouse.rightDown) brake = 1;
    }
    const handbrake = keys.has('Space');
    return { steer, throttle, brake, handbrake };
  };

  return input;
}
