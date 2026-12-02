// Apex Ridge Grand Prix: shared constants for the whole game.
// One place for canvas size, race format, physics tuning and liveries,
// so every other module reads the same numbers.

export const VIEW_W = 1280;
export const VIEW_H = 720;

export const TOTAL_LAPS = 4;
export const CAR_COUNT = 6;
export const PLAYER_INDEX = 3; // player starts 4th on the grid

export const TRACK_WIDTH = 190;
export const KERB_WIDTH = 15;
export const SAMPLE_STEP = 8; // px between centerline samples

export const PHYSICS = {
  topSpeed: 448, // px per second on asphalt
  engineAccel: 272,
  brakeDecel: 352,
  reverseTop: 92,
  gripAsphalt: 9.2,
  gripGrass: 4.4,
  gripHandbrake: 2.1,
  grassDrag: 1.25,
  kerbDrag: 0.35,
  wheelBase: 34,
  carLength: 46,
  carWidth: 22,
  collideRadius: 19,
};

export const KMH_PER_PX = 0.62; // display conversion for the speed readout

// Distinct liveries: body, accent stripe, wing colour, driver name, number.
export const LIVERIES = [
  { name: 'V. KOVAC', number: 11, body: '#d92632', accent: '#ffffff', wing: '#7d1220', helmet: '#f5f5f5', pace: 1.0 },
  { name: 'M. OKAFOR', number: 23, body: '#2456d6', accent: '#ffd23f', wing: '#122a66', helmet: '#ffd23f', pace: 0.992 },
  { name: 'S. LINDQVIST', number: 5, body: '#7ac74f', accent: '#123524', wing: '#2c5c1e', helmet: '#ffffff', pace: 0.984 },
  { name: 'YOU', number: 7, body: '#12b5a5', accent: '#ff8c1a', wing: '#0a5c54', helmet: '#ff8c1a', pace: 1.0 },
  { name: 'R. TANAKA', number: 42, body: '#8e44ec', accent: '#ffffff', wing: '#471a7d', helmet: '#ffe9ff', pace: 0.976 },
  { name: 'E. DUBOIS', number: 88, body: '#f2b705', accent: '#20242c', wing: '#8a6503', helmet: '#20242c', pace: 0.968 },
];

export const COLORS = {
  ink: '#10141c',
  panel: 'rgba(10, 14, 22, 0.78)',
  panelEdge: 'rgba(255, 255, 255, 0.16)',
  text: '#f4f7fb',
  muted: '#a9b6c6',
  accent: '#ffb02e',
  good: '#3ddc84',
  bad: '#ff5252',
};
