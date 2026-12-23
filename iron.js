// AirTouch · Iron Suit — Body-Controlled Flight, Snap Armor & Repulsor Blasts
// Zero-build vanilla ES module using MediaPipe Tasks Vision (PoseLandmarker + HandLandmarker)

const MEDIAPIPE_VERSION = '0.10.18';
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const WASM_ROOT_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const POSE_CONNECTIONS = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [0, 11], [0, 12]
];

const COLORS = {
  crimson: '#d41f31',
  crimsonDark: '#7f111d',
  crimsonLight: '#f03e4d',
  gold: '#f2bf48',
  goldDark: '#b6831c',
  goldLight: '#ffe08a',
  gunmetal: '#1c232e',
  cyan: '#38e8ff',
  cyanBright: '#c9fbff',
  cyanDeep: '#0ea5c6'
};

// DOM References
const video = document.getElementById('webcam');
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const cameraBtn = document.getElementById('cameraBtn');
const guideToggleBtn = document.getElementById('guideToggleBtn');
const controlsDrawer = document.getElementById('controlsDrawer');
const welcomeOverlay = document.getElementById('welcomeOverlay');
const welcomeStartBtn = document.getElementById('welcomeStartBtn');
const welcomeTryBtn = document.getElementById('welcomeTryBtn');
const errorNote = document.getElementById('errorNote');

const telemetryHud = document.getElementById('telemetryHud');
const altValue = document.getElementById('altValue');
const spdValue = document.getElementById('spdValue');
const zoneValue = document.getElementById('zoneValue');
const hitsValue = document.getElementById('hitsValue');
const targetsScoreItem = document.getElementById('targetsScoreItem');

const cueSuit = document.getElementById('cueSuit');
const cueFlight = document.getElementById('cueFlight');
const cueLeftRep = document.getElementById('cueLeftRep');
const cueRightRep = document.getElementById('cueRightRep');
const snapToast = document.getElementById('snapToast');
const snapToastText = document.getElementById('snapToastText');
const trackChip = document.getElementById('trackChip');
const fpsChip = document.getElementById('fpsChip');

const snapBtn = document.getElementById('snapBtn');
const fireBtn = document.getElementById('fireBtn');
const flightBtn = document.getElementById('flightBtn');
const targetsBtn = document.getElementById('targetsBtn');
const micSnapBtn = document.getElementById('micSnapBtn');
const rigBtn = document.getElementById('rigBtn');
const mirrorBtn = document.getElementById('mirrorBtn');
const dimSlider = document.getElementById('dimSlider');
const audioBtn = document.getElementById('audioBtn');

// ---------------------------------------------------------
// Math Helpers
// ---------------------------------------------------------
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function easeOutCubic(t) {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t) {
  const c = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function segmentProgress(p, start, end) {
  return clamp((p - start) / (end - start), 0, 1);
}

// ---------------------------------------------------------
// Synthesized Web Audio Engine (Zero External Files)
// ---------------------------------------------------------
const audio = {
  ctx: null,
  enabled: true,
  thrusterGain: null,
  thrusterFilter: null,
  chargeOsc: null,
  chargeGain: null,
  noiseBuffer: null,

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
      this.initContinuousNodes(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  },

  createNoiseBuffer(ac, seconds) {
    const length = Math.floor(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, length, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  },

  initContinuousNodes(ac) {
    // Thruster bed
    const noise = ac.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.85;

    const gain = ac.createGain();
    gain.gain.value = 0;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    noise.start();

    this.thrusterFilter = filter;
    this.thrusterGain = gain;

    // Repulsor charge turbine whine
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 340;

    const cGain = ac.createGain();
    cGain.gain.value = 0;

    osc.connect(cGain);
    cGain.connect(ac.destination);
    osc.start();

    this.chargeOsc = osc;
    this.chargeGain = cGain;
  },

  updateContinuous(thrustLevel, speedRatio, maxCharge, suitOnline) {
    if (!this.ctx || !this.thrusterGain || !this.chargeGain) return;
    const now = this.ctx.currentTime;
    const targetThrust = this.enabled && suitOnline ? clamp(thrustLevel * 0.08 + speedRatio * 0.06, 0, 0.14) : 0;
    const targetFreq = 130 + thrustLevel * 220 + speedRatio * 420;
    this.thrusterGain.gain.setTargetAtTime(targetThrust, now, 0.08);
    this.thrusterFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);

    const targetChargeVol = this.enabled && suitOnline && maxCharge > 0.06 ? maxCharge * 0.065 : 0;
    const targetChargeFreq = 320 + Math.pow(maxCharge, 1.3) * 1450;
    this.chargeGain.gain.setTargetAtTime(targetChargeVol, now, 0.04);
    this.chargeOsc.frequency.setTargetAtTime(targetChargeFreq, now, 0.04);
  },

  playSnap() {
    const ac = this.ensure();
    if (!ac) return;
    const now = ac.currentTime;

    // Crisp transient pop
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1950, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.042);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.06);

    // Filtered crack burst
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, now);
    bp.Q.value = 1.9;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(ac.destination);
    src.start(now);
    src.stop(now + 0.055);
  },

  playSuitOn() {
    const ac = this.ensure();
    if (!ac) return;
    const now = ac.currentTime;

    // Staggered metallic servo locks
    const lockTimes = [0.06, 0.16, 0.27, 0.39, 0.52];
    lockTimes.forEach((dt, i) => {
      const t = now + dt;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(210 + i * 75, t);
      o.frequency.exponentialRampToValueAtTime(120 + i * 40, t + 0.05);
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.connect(lp);
      lp.connect(g);
      g.connect(ac.destination);
      o.start(t);
      o.stop(t + 0.08);
    });

    // Arc reactor ascending power-up chime
    const sweep = ac.createOscillator();
    const sGain = ac.createGain();
    sweep.type = 'sine';
    sweep.frequency.setValueAtTime(160, now + 0.05);
    sweep.frequency.exponentialRampToValueAtTime(640, now + 0.62);
    sweep.frequency.exponentialRampToValueAtTime(520, now + 0.9);
    sGain.gain.setValueAtTime(0.001, now + 0.04);
    sGain.gain.linearRampToValueAtTime(0.14, now + 0.28);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    sweep.connect(sGain);
    sGain.connect(ac.destination);
    sweep.start(now + 0.04);
    sweep.stop(now + 1.0);

    // Visor lock shimmer
    const chime = ac.createOscillator();
    const cGain = ac.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(1046, now + 0.62);
    chime.frequency.exponentialRampToValueAtTime(1318, now + 0.78);
    cGain.gain.setValueAtTime(0.09, now + 0.62);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.98);
    chime.connect(cGain);
    cGain.connect(ac.destination);
    chime.start(now + 0.62);
    chime.stop(now + 1.0);
  },

  playSuitOff() {
    const ac = this.ensure();
    if (!ac) return;
    const now = ac.currentTime;

    // Power-down drop
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(540, now + 0.02);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.56);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now + 0.02);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.56);
    g.gain.setValueAtTime(0.11, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    o.connect(lp);
    lp.connect(g);
    g.connect(ac.destination);
    o.start(now + 0.02);
    o.stop(now + 0.65);

    // Pneumatic release hiss
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1600;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.08, now + 0.08);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(ac.destination);
    src.start(now + 0.08);
    src.stop(now + 0.58);
  },

  playRepulsorBlast(power = 1) {
    const ac = this.ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const vol = clamp(0.16 * power + 0.08, 0.14, 0.28);

    // Sub punch
    const punch = ac.createOscillator();
    const pg = ac.createGain();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(220, now);
    punch.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    pg.gain.setValueAtTime(vol * 1.15, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    punch.connect(pg);
    pg.connect(ac.destination);
    punch.start(now);
    punch.stop(now + 0.28);

    // Laser-plasma crack
    const crack = ac.createOscillator();
    const cg = ac.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(1650, now);
    crack.frequency.exponentialRampToValueAtTime(210, now + 0.24);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900, now);
    bp.Q.value = 1.4;
    cg.gain.setValueAtTime(vol * 0.72, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    crack.connect(bp);
    bp.connect(cg);
    cg.connect(ac.destination);
    crack.start(now);
    crack.stop(now + 0.3);

    // Air blast tail
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ac.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(480, now + 0.28);
    const ng = ac.createGain();
    ng.gain.setValueAtTime(vol * 0.65, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(ac.destination);
    src.start(now);
    src.stop(now + 0.34);
  },

  playTargetHit() {
    const ac = this.ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const freqs = [660, 990, 1320];
    freqs.forEach((f, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.03);
      o.frequency.exponentialRampToValueAtTime(f * 1.18, now + 0.14 + i * 0.03);
      g.gain.setValueAtTime(0.09, now + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26 + i * 0.03);
      o.connect(g);
      g.connect(ac.destination);
      o.start(now + i * 0.03);
      o.stop(now + 0.3 + i * 0.03);
    });
  }
};

// ---------------------------------------------------------
// Core State
// ---------------------------------------------------------
const state = {
  width: window.innerWidth,
  height: window.innerHeight,
  dpr: Math.min(window.devicePixelRatio || 1, 2),
  mirror: true,
  showRig: false,
  showTargets: true,
  autoFlight: false,
  videoOpacity: 0.62,
  camRunning: false,
  stream: null,
  handLandmarker: null,
  poseLandmarker: null,
  lastVideoTime: -1,
  fps: 60,
  frames: 0,
  fpsTimer: performance.now(),
  shake: 0,
  flash: 0,
  flashColor: COLORS.cyan,
  toastTimer: 0,
  time: 0,
  hits: 0
};

// Suit state (animated 0 = off/retracted, 1 = fully armored)
const suit = {
  targetOn: true,
  progress: 1,
  transitionDir: 0, // +1 deploying, -1 retracting
  lastSnapAt: 0,
  snapWave: { active: false, x: 0, y: 0, r: 0, maxR: 600, alpha: 0, color: COLORS.cyan },
  catchingFall: false
};

// Flight simulation state
const flight = {
  altitude: 145,       // meters
  verticalVel: 0,      // m/s
  speed: 62,           // km/h
  bank: 0,             // -1..1 horizontal roll/steer
  bankAngle: 0,        // radians for horizon roll
  thrust: 0.45,        // 0..1 active thruster flare
  boosting: false,
  worldX: 0,           // horizontal drift parallax
  worldY: 0,           // vertical scroll parallax
  pitch: 0,            // slight tilt
  machCooldown: 0
};

// Keys & Pointer
const keys = new Set();
const pointer = {
  active: false,
  down: false,
  x: window.innerWidth * 0.62,
  y: window.innerHeight * 0.42
};

// Per-hand tracking memory (with snap & repulsor state)
const handMemory = [createHandState(0), createHandState(1)];

function createHandState(id) {
  return {
    id,
    active: false,
    side: id === 0 ? 'left' : 'right',
    landmarks: null,
    palmX: 0,
    palmY: 0,
    prevPalmX: 0,
    prevPalmY: 0,
    palmVx: 0,
    palmVy: 0,
    palmSize: 0.1,
    prevPalmSize: 0.1,
    openPalm: false,
    // Snap detection
    snapArmed: false,
    snapArmedAt: 0,
    snapMinRatio: 1,
    snapArmFinger: 'middle',
    prevSnapDist: 1,
    // Repulsor emitter state
    charge: 0,
    aimingRepulsor: false,
    cooldown: 0,
    recoil: 0
  };
}

// Body pose tracking memory
const bodyPose = {
  active: false,
  landmarks: null,
  smoothed: {},
  shoulderLean: 0,
  torsoOffsetX: 0,
  thrustGesture: false,
  boostGesture: false,
  leftWristUp: false,
  rightWristUp: false
};

// Repulsor beams, bolts, particles, rings, clouds, stars, targets
const beams = [];
const bolts = [];
const shockwaves = [];
const particles = [];
const clouds = [];
const stars = [];
const speedLines = [];
const targets = [];
let targetSpawnTimer = 0;

function seedEnvironment() {
  clouds.length = 0;
  for (let i = 0; i < 18; i++) {
    clouds.push({
      x: Math.random() * 1.4 - 0.2,
      y: Math.random(),
      w: 110 + Math.random() * 210,
      h: 36 + Math.random() * 54,
      depth: 0.25 + Math.random() * 0.75,
      alpha: 0.16 + Math.random() * 0.24
    });
  }

  stars.length = 0;
  for (let i = 0; i < 95; i++) {
    stars.push({
      x: Math.random(),
      y: Math.random(),
      size: 0.8 + Math.random() * 1.9,
      twinkle: Math.random() * Math.PI * 2
    });
  }

  speedLines.length = 0;
  for (let i = 0; i < 36; i++) {
    speedLines.push({
      x: Math.random(),
      y: Math.random(),
      len: 28 + Math.random() * 80,
      speed: 0.5 + Math.random() * 1.4,
      alpha: 0.12 + Math.random() * 0.26
    });
  }

  targets.length = 0;
  for (let i = 0; i < 4; i++) spawnTarget(true);
}

function spawnTarget(spread = false) {
  const w = state.width;
  const h = state.height;
  const side = Math.random() < 0.5 ? 0.14 + Math.random() * 0.24 : 0.62 + Math.random() * 0.24;
  targets.push({
    id: Math.random(),
    x: spread ? side * w : (Math.random() < 0.5 ? -40 : w + 40),
    y: h * (0.18 + Math.random() * 0.44),
    targetX: side * w,
    targetY: h * (0.18 + Math.random() * 0.44),
    r: 22 + Math.random() * 12,
    phase: Math.random() * Math.PI * 2,
    hp: 1,
    pulse: 0
  });
}

// ---------------------------------------------------------
// Snap Toggle (Suit On / Off)
// ---------------------------------------------------------
function triggerSnap(originX, originY, source = 'snap') {
  const now = performance.now();
  if (now - suit.lastSnapAt < 750) return false;
  suit.lastSnapAt = now;

  const ox = originX ?? state.width * 0.5;
  const oy = originY ?? state.height * 0.46;

  suit.targetOn = !suit.targetOn;
  suit.transitionDir = suit.targetOn ? 1 : -1;

  // Catching a mid-air fall when snapping the suit back ON!
  if (suit.targetOn && flight.altitude > 20 && flight.verticalVel < -18) {
    suit.catchingFall = true;
    flight.verticalVel = Math.max(18, -flight.verticalVel * 0.45);
    flight.thrust = 1;
    state.shake = Math.max(state.shake, 14);
    spawnShockwave(state.width * 0.5, state.height * 0.72, 220, COLORS.cyan);
  }

  suit.snapWave = {
    active: true,
    x: ox,
    y: oy,
    r: 12,
    maxR: Math.hypot(state.width, state.height) * 0.78,
    alpha: 1,
    color: suit.targetOn ? COLORS.cyan : COLORS.gold
  };

  state.flash = 0.28;
  state.flashColor = suit.targetOn ? COLORS.cyan : COLORS.gold;
  state.shake = Math.max(state.shake, suit.targetOn ? 9 : 5);

  spawnParticles(ox, oy, 26, suit.targetOn ? COLORS.cyan : COLORS.gold, 340);
  spawnShockwave(ox, oy, 110, COLORS.goldLight);

  if (suit.targetOn) {
    showToast('ARMOR DEPLOYED', false);
    audio.playSnap();
    audio.playSuitOn();
  } else {
    showToast('ARMOR RETRACTED', true);
    audio.playSnap();
    audio.playSuitOff();
    // Emit armor shed embers around torso
    const cx = getTorsoCenter().x;
    const cy = getTorsoCenter().y;
    spawnParticles(cx, cy, 34, COLORS.crimsonLight, 260);
    spawnParticles(cx, cy, 24, COLORS.gold, 300);
    handMemory.forEach((h) => { h.charge = 0; h.aimingRepulsor = false; });
  }

  if (source !== 'demo') {
    trackChip.textContent = state.camRunning ? `Snap (${source})` : 'Demo Pilot';
  }
  return true;
}

function showToast(text, isOff) {
  snapToastText.textContent = text;
  snapToast.classList.toggle('is-off', isOff);
  snapToast.hidden = false;
  state.toastTimer = 1.65;
}

// ---------------------------------------------------------
// Repulsor Blasts
// ---------------------------------------------------------
function fireRepulsor(fromX, fromY, targetX, targetY, handObj = null, power = 1) {
  if (suit.progress < 0.35) {
    // Give subtle feedback if suit is retracted
    showToast('SNAP [E] TO DEPLOY SUIT', true);
    return;
  }

  let tx = targetX;
  let ty = targetY;

  // Gentle auto-aim assist onto nearby practice target in cone
  if (state.showTargets && targets.length > 0) {
    const aimAngle = Math.atan2(ty - fromY, tx - fromX);
    let best = null;
    let bestScore = Infinity;
    for (const t of targets) {
      const ang = Math.atan2(t.y - fromY, t.x - fromX);
      let diff = Math.abs(ang - aimAngle);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      const dist = Math.hypot(t.x - fromX, t.y - fromY);
      if (diff < 0.36 && dist < 760) {
        const score = diff * 500 + dist * 0.35;
        if (score < bestScore) {
          bestScore = score;
          best = t;
        }
      }
    }
    if (best) {
      tx = best.x;
      ty = best.y;
    }
  }

  const dx = tx - fromX;
  const dy = ty - fromY;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const beamLen = Math.min(Math.max(len, 220), 960);

  // Instant blazing energy beam flash
  beams.push({
    x1: fromX,
    y1: fromY,
    x2: fromX + nx * beamLen,
    y2: fromY + ny * beamLen,
    life: 0.24,
    maxLife: 0.24,
    width: 11 * power + 4
  });

  // High-speed plasma bolt that collides with targets
  bolts.push({
    x: fromX,
    y: fromY,
    vx: nx * 1380,
    vy: ny * 1380,
    r: 14 * power + 6,
    life: 0.9,
    color: COLORS.cyan
  });

  // Muzzle shockwave + sparks
  spawnShockwave(fromX, fromY, 72 + power * 28, COLORS.cyan);
  spawnParticles(fromX, fromY, 16, COLORS.cyanBright, 240, nx, ny, 0.85);
  spawnParticles(fromX, fromY, 8, COLORS.goldLight, 180, nx, ny, 1.1);

  state.shake = Math.max(state.shake, 7.5 * power);
  state.flash = Math.max(state.flash, 0.14);
  state.flashColor = COLORS.cyan;

  if (handObj) {
    handObj.charge = 0;
    handObj.cooldown = 0.48;
    handObj.recoil = 1;
  }

  audio.playRepulsorBlast(power);

  // Check instant hit along beam ray for snappy feel!
  if (state.showTargets) {
    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      const hitDist = pointToSegmentDist(t.x, t.y, fromX, fromY, fromX + nx * beamLen, fromY + ny * beamLen);
      if (hitDist <= t.r + 16) {
        destroyTarget(i);
      }
    }
  }
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function destroyTarget(index) {
  const t = targets[index];
  if (!t) return;
  spawnShockwave(t.x, t.y, 118, COLORS.gold);
  spawnShockwave(t.x, t.y, 82, COLORS.cyan);
  spawnParticles(t.x, t.y, 26, COLORS.goldLight, 320);
  spawnParticles(t.x, t.y, 16, COLORS.crimsonLight, 260);
  targets.splice(index, 1);
  state.hits += 1;
  hitsValue.textContent = String(state.hits);
  audio.playTargetHit();
  state.shake = Math.max(state.shake, 8);
}

// ---------------------------------------------------------
// Particles & Shockwaves
// ---------------------------------------------------------
function spawnParticles(x, y, count, color, speed = 220, dirX = 0, dirY = 0, spread = Math.PI * 2) {
  const baseAngle = (dirX !== 0 || dirY !== 0) ? Math.atan2(dirY, dirX) : 0;
  for (let i = 0; i < count; i++) {
    const a = spread >= Math.PI * 2
      ? Math.random() * Math.PI * 2
      : baseAngle + (Math.random() - 0.5) * spread;
    const spd = (0.35 + Math.random() * 0.9) * speed;
    const life = 0.28 + Math.random() * 0.44;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r: 1.8 + Math.random() * 3.2,
      life,
      maxLife: life,
      color
    });
  }
}

function spawnShockwave(x, y, maxR, color) {
  shockwaves.push({ x, y, r: 8, maxR, life: 0.38, maxLife: 0.38, color });
}

// ---------------------------------------------------------
// Optional Microphone Acoustic Snap Detector
// ---------------------------------------------------------
const micSnap = {
  active: false,
  stream: null,
  ctx: null,
  analyser: null,
  data: null,
  prevEnergy: 0,
  rafId: null
};

async function toggleMicSnap() {
  if (micSnap.active) {
    stopMicSnap();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      video: false
    });
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const src = ac.createMediaStreamSource(stream);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400;
    bp.Q.value = 1.1;

    const analyser = ac.createAnalyser();
    analyser.fftSize = 256;

    src.connect(bp);
    bp.connect(analyser);

    micSnap.active = true;
    micSnap.stream = stream;
    micSnap.ctx = ac;
    micSnap.analyser = analyser;
    micSnap.data = new Uint8Array(analyser.frequencyBinCount);
    micSnap.prevEnergy = 0;

    micSnapBtn.classList.add('is-active');
    micSnapBtn.setAttribute('aria-pressed', 'true');
    showToast('MIC SNAP ARMED', false);
  } catch {
    showToast('MIC ACCESS DENIED', true);
    stopMicSnap();
  }
}

function stopMicSnap() {
  if (micSnap.stream) micSnap.stream.getTracks().forEach((t) => t.stop());
  if (micSnap.ctx) micSnap.ctx.close().catch(() => {});
  micSnap.active = false;
  micSnap.stream = null;
  micSnap.ctx = null;
  micSnap.analyser = null;
  micSnapBtn.classList.remove('is-active');
  micSnapBtn.setAttribute('aria-pressed', 'false');
}

function pollMicSnap() {
  if (!micSnap.active || !micSnap.analyser) return;
  micSnap.analyser.getByteTimeDomainData(micSnap.data);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < micSnap.data.length; i++) {
    const v = Math.abs(micSnap.data[i] - 128) / 128;
    sum += v * v;
    if (v > peak) peak = v;
  }
  const rms = Math.sqrt(sum / micSnap.data.length);
  const jump = rms - micSnap.prevEnergy;
  if (peak > 0.34 && jump > 0.14 && rms > 0.18) {
    const torso = getTorsoCenter();
    triggerSnap(torso.x, torso.y - 30, 'mic');
  }
  micSnap.prevEnergy = rms * 0.72 + micSnap.prevEnergy * 0.28;
}

// ---------------------------------------------------------
// MediaPipe Initialization & Camera
// ---------------------------------------------------------
async function initModels() {
  const vision = await import(VISION_BUNDLE_URL);
  const { FilesetResolver, HandLandmarker, PoseLandmarker } = vision;
  const fileset = await FilesetResolver.forVisionTasks(WASM_ROOT_URL);

  const createWithFallback = async (Factory, options) => {
    try {
      return await Factory.createFromOptions(fileset, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'GPU' }
      });
    } catch {
      return await Factory.createFromOptions(fileset, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' }
      });
    }
  };

  const tasks = [];
  if (!state.handLandmarker) {
    tasks.push(
      createWithFallback(HandLandmarker, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45
      }).then((m) => { state.handLandmarker = m; })
    );
  }
  if (!state.poseLandmarker) {
    tasks.push(
      createWithFallback(PoseLandmarker, {
        baseOptions: { modelAssetPath: POSE_MODEL_URL },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45
      }).then((m) => { state.poseLandmarker = m; }).catch(() => {
        // Pose model is nice-to-have; hand tracking still runs cleanly if unavailable
        state.poseLandmarker = null;
      })
    );
  }
  await Promise.all(tasks);
}

function setStatus(text, color) {
  statusText.textContent = text;
  statusDot.style.background = color;
}

async function startCamera() {
  audio.ensure();
  if (state.camRunning) {
    stopCamera();
    return;
  }

  errorNote.hidden = true;
  cameraBtn.disabled = true;
  welcomeStartBtn.disabled = true;
  cameraBtn.textContent = 'Starting…';
  setStatus('Requesting webcam…', '#f59e0b');

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Webcam API unavailable in this browser.');
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }

    state.stream = stream;
    video.srcObject = stream;
    await video.play();

    setStatus('Loading Body + Hand AI…', '#f59e0b');
    await initModels();

    state.camRunning = true;
    state.lastVideoTime = -1;
    welcomeOverlay.hidden = true;
    cameraBtn.textContent = 'Stop Camera';
    setStatus('Body & hand tracking live', '#34d399');
    trackChip.textContent = state.poseLandmarker ? 'Body + Hands Live' : 'Hands Live';
  } catch (err) {
    stopCamera(false);
    const msg = err?.name === 'NotAllowedError'
      ? 'Camera permission was blocked. Allow camera access and retry.'
      : err?.name === 'NotFoundError'
        ? 'No camera detected on this device.'
        : (err?.message || 'Camera or AI models failed to start.');
    errorNote.textContent = `${msg} Demo Pilot remains playable with mouse & keys.`;
    errorNote.hidden = false;
    welcomeOverlay.hidden = false;
    cameraBtn.textContent = 'Retry Camera';
    setStatus('Demo pilot active', '#f59e0b');
  } finally {
    cameraBtn.disabled = false;
    welcomeStartBtn.disabled = false;
  }
}

function stopCamera(resetStatus = true) {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  video.srcObject = null;
  state.camRunning = false;
  bodyPose.active = false;
  bodyPose.landmarks = null;
  handMemory.forEach((h) => {
    h.active = false;
    h.landmarks = null;
    h.charge = 0;
    h.aimingRepulsor = false;
  });
  cameraBtn.textContent = 'Start Camera';
  trackChip.textContent = 'Demo Pilot';
  if (resetStatus) setStatus('Demo pilot ready · Click Start Camera', COLORS.cyan);
}

// ---------------------------------------------------------
// Landmark Coordinate Mapping
// ---------------------------------------------------------
function mapLandmark(lm) {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const cw = state.width;
  const ch = state.height;
  const videoAR = vw / vh;
  const canvasAR = cw / ch;

  let drawW = cw;
  let drawH = ch;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAR > canvasAR) {
    drawW = ch * videoAR;
    offsetX = (cw - drawW) * 0.5;
  } else {
    drawH = cw / videoAR;
    offsetY = (ch - drawH) * 0.5;
  }

  const lx = state.mirror ? (1 - lm.x) : lm.x;
  return {
    x: offsetX + lx * drawW,
    y: offsetY + lm.y * drawH,
    z: lm.z ?? 0,
    visibility: lm.visibility ?? 1
  };
}

function isFingerExtended(lms, tipIdx, pipIdx) {
  const wrist = lms[0];
  return dist2D(wrist, lms[tipIdx]) > dist2D(wrist, lms[pipIdx]) * 1.12;
}

// ---------------------------------------------------------
// Pose + Hand Detection & Gesture Logic
// ---------------------------------------------------------
function detectTracking(now, dt) {
  if (!state.camRunning || video.readyState < 2) return;
  if (video.currentTime === state.lastVideoTime) return;
  state.lastVideoTime = video.currentTime;

  // 1) Body Pose
  if (state.poseLandmarker) {
    const pRes = state.poseLandmarker.detectForVideo(video, now);
    const poseLms = pRes.landmarks?.[0];
    if (poseLms && poseLms.length >= 25) {
      bodyPose.active = true;
      bodyPose.landmarks = poseLms;

      // Smooth key joints in canvas space
      const indices = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
      for (const idx of indices) {
        const pt = mapLandmark(poseLms[idx]);
        if (!bodyPose.smoothed[idx]) {
          bodyPose.smoothed[idx] = { ...pt };
        } else {
          const s = bodyPose.smoothed[idx];
          s.x = lerp(s.x, pt.x, 0.42);
          s.y = lerp(s.y, pt.y, 0.42);
          s.z = lerp(s.z, pt.z, 0.35);
          s.visibility = pt.visibility;
        }
      }

      const lSh = bodyPose.smoothed[11];
      const rSh = bodyPose.smoothed[12];
      const lWr = bodyPose.smoothed[15];
      const rWr = bodyPose.smoothed[16];
      const shMidX = (lSh.x + rSh.x) * 0.5;
      const shMidY = (lSh.y + rSh.y) * 0.5;
      const shSpan = Math.max(40, Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y));

      // Torso lean for steering/banking
      const rawTilt = Math.atan2(rSh.y - lSh.y, rSh.x - lSh.x);
      const centeredOffset = clamp((shMidX - state.width * 0.5) / (state.width * 0.32), -1, 1);
      bodyPose.shoulderLean = clamp(rawTilt * 2.1 + centeredOffset * 0.65, -1, 1);
      if (Math.abs(bodyPose.shoulderLean) < 0.08) bodyPose.shoulderLean = 0;
      bodyPose.torsoOffsetX = centeredOffset;

      // Classic flight stance: both wrists below chest / pushed downward near hips
      const lDown = lWr.y > shMidY + shSpan * 0.48;
      const rDown = rWr.y > shMidY + shSpan * 0.48;
      const armsWide = Math.abs(lWr.x - rWr.x) > shSpan * 1.15;
      bodyPose.thrustGesture = lDown && rDown;
      bodyPose.boostGesture = lDown && rDown && armsWide && lWr.y > shMidY + shSpan * 0.78 && rWr.y > shMidY + shSpan * 0.78;

      bodyPose.leftWristUp = lWr.y < shMidY + shSpan * 0.45;
      bodyPose.rightWristUp = rWr.y < shMidY + shSpan * 0.45;
    } else {
      bodyPose.active = false;
      bodyPose.thrustGesture = false;
      bodyPose.boostGesture = false;
    }
  }

  // 2) Hands (High-Precision Snap + Repulsor Detection)
  let handCount = 0;
  let handThrustDetected = false;
  if (state.handLandmarker) {
    const hRes = state.handLandmarker.detectForVideo(video, now);
    const found = hRes.landmarks || [];
    const handedness = hRes.handednesses || [];
    handCount = found.length;

    handMemory.forEach((h) => { h.active = false; h.landmarks = null; h.aimingRepulsor = false; });

    found.slice(0, 2).forEach((lms, idx) => {
      const h = handMemory[idx];
      h.active = true;
      h.landmarks = lms;

      const label = handedness[idx]?.[0]?.categoryName?.toLowerCase();
      h.side = label === 'left' || label === 'right' ? label : (idx === 0 ? 'left' : 'right');

      const wrist = lms[0];
      const thumbTip = lms[4];
      const middleMcp = lms[9];
      const middleTip = lms[12];
      const ringTip = lms[16];

      const palmSize = Math.max(0.05, dist2D(wrist, middleMcp));
      const palmPt = mapLandmark(middleMcp);

      h.prevPalmX = h.palmX || palmPt.x;
      h.prevPalmY = h.palmY || palmPt.y;
      h.palmX = lerp(h.prevPalmX, palmPt.x, 0.55);
      h.palmY = lerp(h.prevPalmY, palmPt.y, 0.55);
      h.palmVx = (h.palmX - h.prevPalmX) / Math.max(dt, 0.012);
      h.palmVy = (h.palmY - h.prevPalmY) / Math.max(dt, 0.012);
      h.prevPalmSize = h.palmSize || palmSize;
      h.palmSize = lerp(h.prevPalmSize, palmSize, 0.45);

      // --- SNAP DETECTION ---
      // Arm when thumb touches middle (classic snap) or ring tip; fire on fast release flick!
      const midRatio = dist2D(thumbTip, middleTip) / palmSize;
      const ringRatio = dist2D(thumbTip, ringTip) / palmSize;
      const activeRatio = Math.min(midRatio, ringRatio);

      if (activeRatio < 0.43) {
        if (!h.snapArmed) {
          h.snapArmed = true;
          h.snapArmedAt = now;
          h.snapMinRatio = activeRatio;
          h.snapArmFinger = midRatio <= ringRatio ? 'middle' : 'ring';
        } else {
          h.snapMinRatio = Math.min(h.snapMinRatio, activeRatio);
        }
      } else if (h.snapArmed) {
        const elapsed = now - h.snapArmedAt;
        const currRatio = h.snapArmFinger === 'middle' ? midRatio : ringRatio;
        const delta = currRatio - h.snapMinRatio;
        const jumpSpeed = currRatio - h.prevSnapDist;

        if (elapsed > 35 && elapsed < 580 && delta > 0.22 && currRatio > 0.58 && jumpSpeed > 0.05) {
          triggerSnap(h.palmX, h.palmY, 'hand snap');
          h.snapArmed = false;
        } else if (elapsed >= 580) {
          h.snapArmed = false;
        }
      }
      h.prevSnapDist = h.snapArmFinger === 'middle' ? midRatio : ringRatio;

      // --- OPEN-PALM REPULSOR ---
      const extIndex = isFingerExtended(lms, 8, 6);
      const extMiddle = isFingerExtended(lms, 12, 10);
      const extRing = isFingerExtended(lms, 16, 14);
      const extPinky = isFingerExtended(lms, 20, 18);
      h.openPalm = extIndex && extMiddle && extRing && extPinky;

      // Repulsor zone: open palm held above lower 28% of frame (so lowering hands stays thrust!)
      const raisedForRepulsor = h.palmY < state.height * 0.72;
      const palmForwardThrust = (palmSize - h.prevPalmSize) > 0.018;

      if (suit.targetOn && suit.progress > 0.5 && h.openPalm && raisedForRepulsor && h.cooldown <= 0) {
        h.aimingRepulsor = true;
        h.charge = clamp(h.charge + dt * 2.2, 0, 1);

        // Quick palm push forward or full charge triggers blast!
        if (h.charge >= 1 || (h.charge > 0.45 && palmForwardThrust)) {
          const torso = getTorsoCenter();
          const dirX = h.palmX - torso.x;
          const dirY = (h.palmY - torso.y) * 0.8 - 25;
          const tx = pointer.active ? lerp(h.palmX + dirX * 2.2, pointer.x, 0.25) : h.palmX + dirX * 2.6;
          const ty = h.palmY + dirY * 2.1;
          fireRepulsor(h.palmX, h.palmY, tx, ty, h, 0.85 + h.charge * 0.4);
        }
      } else {
        h.charge = Math.max(0, h.charge - dt * 2.8);
      }

      if (!bodyPose.active && h.palmY > state.height * 0.72) {
        handThrustDetected = true;
      }
    });

    if (!bodyPose.active) {
      bodyPose.thrustGesture = handThrustDetected;
    }

    // Clear unused hand slots
    for (const h of handMemory) {
      if (!h.active) {
        h.charge = Math.max(0, h.charge - dt * 3);
        h.snapArmed = false;
      }
    }
  }

  trackChip.textContent = `${bodyPose.active ? 'Body' : 'No body'} · ${handCount} hand${handCount === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------
// Get Live or Demo Articulated Skeleton Geometry
// ---------------------------------------------------------
function getTorsoCenter() {
  if (bodyPose.active && bodyPose.smoothed[11] && bodyPose.smoothed[12]) {
    const lSh = bodyPose.smoothed[11];
    const rSh = bodyPose.smoothed[12];
    const lHp = bodyPose.smoothed[23];
    const rHp = bodyPose.smoothed[24];
    const sx = (lSh.x + rSh.x) * 0.5;
    const sy = (lSh.y + rSh.y) * 0.5;
    if (lHp && rHp) {
      return {
        x: (sx + (lHp.x + rHp.x) * 0.5) * 0.5,
        y: lerp(sy, (lHp.y + rHp.y) * 0.5, 0.38)
      };
    }
    return { x: sx, y: sy + 55 };
  }
  return {
    x: state.width * 0.5 + flight.bank * 92,
    y: state.height * 0.48 - clamp(flight.verticalVel * 0.38, -28, 34) + Math.sin(state.time * 2.4) * 6
  };
}

function getDemoRig() {
  const cx = state.width * 0.5 + flight.bank * 95;
  const cy = state.height * 0.49 - clamp(flight.verticalVel * 0.35, -30, 34) + Math.sin(state.time * 2.3) * 6;
  const scale = clamp(Math.min(state.width, state.height) / 680, 0.72, 1.18);
  const tilt = flight.bank * 0.28;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);

  const pt = (lx, ly) => ({
    x: cx + (lx * cos - ly * sin) * scale,
    y: cy + (lx * sin + ly * cos) * scale
  });

  const head = pt(0, -108);
  const neck = pt(0, -76);
  const chest = pt(0, -34);
  const lShoulder = pt(-52, -64);
  const rShoulder = pt(52, -64);
  const lHip = pt(-28, 34);
  const rHip = pt(28, 34);
  const pelvis = pt(0, 42);

  // Arms aim toward cursor subtly when pointer active, else heroic hover stance
  const aimWeight = pointer.active && suit.progress > 0.25 ? 0.8 : 0;
  const toCursorL = Math.atan2(pointer.y - lShoulder.y, pointer.x - lShoulder.x);
  const toCursorR = Math.atan2(pointer.y - rShoulder.y, pointer.x - rShoulder.x);

  const hoverLeftAngle = Math.PI * 0.65 - flight.thrust * 0.14;
  const hoverRightAngle = Math.PI * 0.35 + flight.thrust * 0.14;

  const lArmAngle = pointer.active && pointer.x < cx ? lerp(hoverLeftAngle, toCursorL, aimWeight) : hoverLeftAngle;
  const rArmAngle = pointer.active && pointer.x >= cx ? lerp(hoverRightAngle, toCursorR, aimWeight) : hoverRightAngle;

  const armLen1 = 56 * scale;
  const armLen2 = 54 * scale;

  const lElbow = {
    x: lShoulder.x + Math.cos(lArmAngle) * armLen1,
    y: lShoulder.y + Math.sin(lArmAngle) * armLen1
  };
  const lWrist = {
    x: lElbow.x + Math.cos(lArmAngle + (pointer.active && pointer.x < cx ? 0 : 0.08)) * armLen2,
    y: lElbow.y + Math.sin(lArmAngle + (pointer.active && pointer.x < cx ? 0 : 0.08)) * armLen2
  };

  const rElbow = {
    x: rShoulder.x + Math.cos(rArmAngle) * armLen1,
    y: rShoulder.y + Math.sin(rArmAngle) * armLen1
  };
  const rWrist = {
    x: rElbow.x + Math.cos(rArmAngle + (pointer.active && pointer.x >= cx ? 0 : -0.08)) * armLen2,
    y: rElbow.y + Math.sin(rArmAngle + (pointer.active && pointer.x >= cx ? 0 : -0.08)) * armLen2
  };

  const legSweep = flight.boosting ? 22 : flight.bank * -14;
  const lKnee = pt(-30 + legSweep * 0.35, 108);
  const rKnee = pt(30 + legSweep * 0.35, 104);
  const lAnkle = pt(-36 + legSweep * 0.7, 178);
  const rAnkle = pt(34 + legSweep * 0.7, 170);

  return {
    isDemo: true,
    scale,
    head,
    neck,
    chest,
    lShoulder,
    rShoulder,
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    lHip,
    rHip,
    pelvis,
    lKnee,
    rKnee,
    lAnkle,
    rAnkle,
    shoulderSpan: Math.hypot(rShoulder.x - lShoulder.x, rShoulder.y - lShoulder.y)
  };
}

function getLiveRig() {
  if (!bodyPose.active) return null;
  const s = bodyPose.smoothed;
  if (!s[11] || !s[12]) return null;
  const lSh = s[11];
  const rSh = s[12];
  const shSpan = Math.max(48, Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y));
  const scale = shSpan / 104;

  const neck = { x: (lSh.x + rSh.x) * 0.5, y: (lSh.y + rSh.y) * 0.5 };
  const head = s[0] ?? { x: neck.x, y: neck.y - shSpan * 0.48 };
  const lHip = s[23] ?? { x: lSh.x + shSpan * 0.14, y: lSh.y + shSpan * 1.12 };
  const rHip = s[24] ?? { x: rSh.x - shSpan * 0.14, y: rSh.y + shSpan * 1.12 };
  const chest = {
    x: lerp(neck.x, (lHip.x + rHip.x) * 0.5, 0.36),
    y: lerp(neck.y, (lHip.y + rHip.y) * 0.5, 0.36)
  };
  const pelvis = { x: (lHip.x + rHip.x) * 0.5, y: (lHip.y + rHip.y) * 0.5 };

  // Prefer high-res hand palm center if detected close to wrist!
  const matchHand = (wrist) => {
    if (!wrist) return null;
    for (const h of handMemory) {
      if (h.active && Math.hypot(h.palmX - wrist.x, h.palmY - wrist.y) < shSpan * 1.1) {
        return { x: h.palmX, y: h.palmY };
      }
    }
    return wrist;
  };

  return {
    isDemo: false,
    scale,
    head,
    neck,
    chest,
    lShoulder: lSh,
    rShoulder: rSh,
    lElbow: s[13] ?? { x: lSh.x - shSpan * 0.28, y: lSh.y + shSpan * 0.5 },
    rElbow: s[14] ?? { x: rSh.x + shSpan * 0.28, y: rSh.y + shSpan * 0.5 },
    lWrist: matchHand(s[15]) ?? { x: lSh.x - shSpan * 0.36, y: lSh.y + shSpan * 0.92 },
    rWrist: matchHand(s[16]) ?? { x: rSh.x + shSpan * 0.36, y: rSh.y + shSpan * 0.92 },
    lHip,
    rHip,
    pelvis,
    lKnee: s[25] ?? { x: lHip.x, y: lHip.y + shSpan * 0.72 },
    rKnee: s[26] ?? { x: rHip.x, y: rHip.y + shSpan * 0.72 },
    lAnkle: s[27] ?? { x: lHip.x, y: lHip.y + shSpan * 1.4 },
    rAnkle: s[28] ?? { x: rHip.x, y: rHip.y + shSpan * 1.4 },
    shoulderSpan: shSpan
  };
}

// ---------------------------------------------------------
// Simulation Update
// ---------------------------------------------------------
function update(dt) {
  state.time += dt;
  pollMicSnap();

  // Suit assembly / retraction interpolation (fast, crisp 0.72s snap feel)
  const targetP = suit.targetOn ? 1 : 0;
  const speed = suit.targetOn ? 1.55 : 1.85;
  if (Math.abs(suit.progress - targetP) > 0.002) {
    const dir = targetP > suit.progress ? 1 : -1;
    suit.progress = clamp(suit.progress + dir * speed * dt, 0, 1);
  } else {
    suit.progress = targetP;
    suit.transitionDir = 0;
  }

  // Cooldowns & recoil decay
  for (const h of handMemory) {
    h.cooldown = Math.max(0, h.cooldown - dt);
    h.recoil = Math.max(0, h.recoil - dt * 5.2);
  }

  // Flight input blending (Body Pose + Keyboard + Auto hover)
  const keyLeft = keys.has('ArrowLeft') || keys.has('KeyA');
  const keyRight = keys.has('ArrowRight') || keys.has('KeyD');
  const keyUp = keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space');
  const keyDown = keys.has('ArrowDown') || keys.has('KeyS');
  const keyBoost = keys.has('ShiftLeft') || keys.has('ShiftRight');

  const suitOnline = suit.progress > 0.35;

  let desiredBank = 0;
  if (bodyPose.active) desiredBank += bodyPose.shoulderLean;
  if (keyLeft) desiredBank -= 1;
  if (keyRight) desiredBank += 1;
  desiredBank = clamp(desiredBank, -1, 1);

  flight.bank = lerp(flight.bank, suitOnline ? desiredBank : desiredBank * 0.2, dt * 5.5);
  flight.bankAngle = lerp(flight.bankAngle, flight.bank * 0.14, dt * 4.5);

  const climbing = suitOnline && (keyUp || bodyPose.thrustGesture || state.autoFlight);
  const boosting = suitOnline && (keyBoost || bodyPose.boostGesture);
  const diving = keyDown && suitOnline;

  flight.boosting = boosting;

  let targetThrust = 0.24; // gentle hover stabilizers
  if (!suitOnline) {
    targetThrust = 0;
  } else if (boosting) {
    targetThrust = 1;
    flight.verticalVel = lerp(flight.verticalVel, 88, dt * 2.8);
  } else if (climbing) {
    targetThrust = 0.82;
    flight.verticalVel = lerp(flight.verticalVel, 46, dt * 2.6);
  } else if (diving) {
    targetThrust = 0.18;
    flight.verticalVel = lerp(flight.verticalVel, -42, dt * 3.0);
  } else {
    // Stable hover altitude maintenance
    targetThrust = 0.38;
    flight.verticalVel = lerp(flight.verticalVel, 0, dt * 2.4);
  }

  // Gravity when suit is taken off mid-air!
  if (!suitOnline) {
    if (flight.altitude > 0.5) {
      flight.verticalVel = Math.max(-96, flight.verticalVel - 42 * dt);
    } else {
      flight.altitude = 0;
      flight.verticalVel = 0;
    }
  }

  flight.thrust = lerp(flight.thrust, targetThrust, dt * 6);
  flight.altitude = clamp(flight.altitude + flight.verticalVel * dt, 0, 3200);
  if (flight.altitude <= 0 && flight.verticalVel < 0) flight.verticalVel = 0;

  // Airspeed derived from thrust, bank, and fall speed
  const desiredSpeed = suitOnline
    ? (boosting ? 940 : climbing ? 340 : diving ? 260 : 75) + Math.abs(flight.bank) * 165
    : Math.abs(flight.verticalVel) * 3.6;
  flight.speed = lerp(flight.speed, desiredSpeed, dt * 3.2);

  flight.worldX += flight.bank * (240 + flight.speed * 0.55) * dt;
  flight.worldY += flight.verticalVel * 4.2 * dt;

  // Periodic mach vapor ring when boosting fast!
  flight.machCooldown = Math.max(0, flight.machCooldown - dt);
  if (boosting && flight.speed > 550 && flight.machCooldown <= 0) {
    const t = getTorsoCenter();
    spawnShockwave(t.x, t.y, 145, 'rgba(220, 248, 255, 0.72)');
    flight.machCooldown = 0.42;
  }

  // Update snap wave
  if (suit.snapWave.active) {
    suit.snapWave.r += 1450 * dt;
    suit.snapWave.alpha = Math.max(0, 1 - suit.snapWave.r / suit.snapWave.maxR);
    if (suit.snapWave.alpha <= 0) suit.snapWave.active = false;
  }

  // Update sky clouds & speed lines
  const scrollY = clamp(flight.verticalVel * 2.2, -260, 260);
  for (const c of clouds) {
    c.x -= (flight.bank * 0.28 + 0.015) * c.depth * dt * (1 + flight.speed * 0.0014);
    c.y += (scrollY * c.depth * 0.0012 + (boosting ? 0.14 : 0.018) * c.depth) * dt;
    if (c.x < -0.3) c.x = 1.3;
    if (c.x > 1.3) c.x = -0.3;
    if (c.y > 1.25) { c.y = -0.2; c.x = Math.random(); }
    if (c.y < -0.25) { c.y = 1.2; c.x = Math.random(); }
  }

  for (const sl of speedLines) {
    const dir = flight.verticalVel < -10 ? -1 : 1;
    sl.y += dir * sl.speed * (0.28 + flight.speed * 0.0022) * dt;
    sl.x -= flight.bank * 0.45 * dt;
    if (sl.y > 1.15) { sl.y = -0.15; sl.x = Math.random(); }
    if (sl.y < -0.15) { sl.y = 1.15; sl.x = Math.random(); }
    if (sl.x < -0.1) sl.x = 1.1;
    if (sl.x > 1.1) sl.x = -0.1;
  }

  // Update practice holo-targets
  if (state.showTargets) {
    targetSpawnTimer -= dt;
    if (targets.length < 4 && targetSpawnTimer <= 0) {
      spawnTarget(false);
      targetSpawnTimer = 1.1;
    }
    for (const t of targets) {
      t.phase += dt * 1.9;
      t.x = lerp(t.x, t.targetX + Math.sin(t.phase * 0.7) * 28 - flight.bank * 40, dt * 1.4);
      t.y = lerp(t.y, t.targetY + Math.cos(t.phase) * 18, dt * 1.4);
      t.pulse = Math.sin(t.phase * 2) * 0.5 + 0.5;
    }
  }

  // Update repulsor beams
  for (let i = beams.length - 1; i >= 0; i--) {
    beams[i].life -= dt;
    if (beams[i].life <= 0) beams.splice(i, 1);
  }

  // Update bolts & check collisions
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    let hit = false;
    if (state.showTargets) {
      for (let j = targets.length - 1; j >= 0; j--) {
        const t = targets[j];
        if (Math.hypot(b.x - t.x, b.y - t.y) < t.r + b.r) {
          destroyTarget(j);
          hit = true;
          break;
        }
      }
    }
    if (hit || b.life <= 0 || b.x < -80 || b.x > state.width + 80 || b.y < -80 || b.y > state.height + 80) {
      bolts.splice(i, 1);
    }
  }

  // Update shockwaves & particles
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const s = shockwaves[i];
    s.life -= dt;
    const p = 1 - Math.max(0, s.life / s.maxLife);
    s.r = 10 + easeOutCubic(p) * s.maxR;
    if (s.life <= 0) shockwaves.splice(i, 1);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // Decay screen effects & toast
  state.shake = Math.max(0, state.shake - dt * 32);
  state.flash = Math.max(0, state.flash - dt * 1.4);
  if (state.toastTimer > 0) {
    state.toastTimer -= dt;
    if (state.toastTimer <= 0) snapToast.hidden = true;
  }

  // Audio continuous update
  const maxCharge = Math.max(handMemory[0].charge, handMemory[1].charge);
  audio.updateContinuous(flight.thrust, clamp(flight.speed / 900, 0, 1), maxCharge, suitOnline);

  // Sync HUD readouts
  altValue.innerHTML = `${Math.round(flight.altitude)}<small>m</small>`;
  spdValue.innerHTML = `${Math.round(flight.speed)}<small>km/h</small>`;
  zoneValue.textContent = getAltitudeZone(flight.altitude);
  telemetryHud.classList.toggle('is-standby', !suitOnline);

  cueSuit.textContent = suitOnline
    ? 'SUIT ONLINE'
    : (flight.altitude > 10 ? 'FREEFALL · SNAP!' : 'SUIT STANDBY');
  cueSuit.classList.toggle('is-standby', !suitOnline);

  cueFlight.hidden = !(suitOnline && (climbing || boosting));
  cueFlight.textContent = boosting ? 'AFTERBURNER' : 'THRUST';

  cueLeftRep.hidden = !handMemory.some((h) => h.active && h.side === 'left' && h.aimingRepulsor);
  cueRightRep.hidden = !handMemory.some((h) => h.active && h.side === 'right' && h.aimingRepulsor);
}

function getAltitudeZone(alt) {
  if (alt < 12) return 'LAUNCH PAD';
  if (alt < 180) return 'CITY SKYLINE';
  if (alt < 620) return 'CLOUD DECK';
  if (alt < 1400) return 'HIGH SKY';
  if (alt < 2200) return 'STRATOSPHERE';
  return 'ORBITAL RIM';
}

// ---------------------------------------------------------
// Rendering: Atmospheric Altitude Sky + City + Clouds
// ---------------------------------------------------------
function drawSkyWorld() {
  const w = state.width;
  const h = state.height;
  const altRatio = clamp(flight.altitude / 2200, 0, 1);

  // Smooth atmospheric gradient shifting from sunset-steel sky -> deep stratosphere -> orbit!
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  const topR = Math.round(lerp(18, 4, altRatio));
  const topG = Math.round(lerp(36, 7, altRatio));
  const topB = Math.round(lerp(66, 18, altRatio));

  const midR = Math.round(lerp(32, 10, altRatio));
  const midG = Math.round(lerp(64, 22, altRatio));
  const midB = Math.round(lerp(106, 48, altRatio));

  const botR = Math.round(lerp(82, 22, altRatio));
  const botG = Math.round(lerp(116, 46, altRatio));
  const botB = Math.round(lerp(148, 86, altRatio));

  sky.addColorStop(0, `rgb(${topR}, ${topG}, ${topB})`);
  sky.addColorStop(0.55, `rgb(${midR}, ${midG}, ${midB})`);
  sky.addColorStop(1, `rgb(${botR}, ${botG}, ${botB})`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Stars appear softly in high sky & orbit
  if (altRatio > 0.35) {
    const starAlpha = clamp((altRatio - 0.35) / 0.55, 0, 1);
    ctx.save();
    for (const s of stars) {
      const tw = 0.55 + Math.sin(state.time * 2.2 + s.twinkle) * 0.45;
      ctx.fillStyle = '#e8f5ff';
      ctx.globalAlpha = starAlpha * tw * 0.85;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h * 0.82, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Sun glow disk
  const sunX = w * 0.78 - flight.bank * 48;
  const sunY = h * (0.24 + altRatio * 0.28);
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 210);
  sunGrad.addColorStop(0, 'rgba(255, 240, 200, 0.55)');
  sunGrad.addColorStop(0.3, 'rgba(245, 196, 81, 0.16)');
  sunGrad.addColorStop(1, 'rgba(245, 196, 81, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(sunX - 220, sunY - 220, 440, 440);

  // Curved Earth horizon band at very high altitude
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-flight.bankAngle);
  ctx.translate(-w * 0.5, -h * 0.5);

  if (altRatio > 0.55) {
    const orbAlpha = clamp((altRatio - 0.55) / 0.4, 0, 1);
    ctx.globalAlpha = orbAlpha * 0.8;
    const rad = w * 1.65;
    const arcY = h * 0.96 + rad;
    const earthGrad = ctx.createRadialGradient(w * 0.5, arcY, rad - 26, w * 0.5, arcY, rad + 45);
    earthGrad.addColorStop(0, 'rgba(14, 165, 233, 0.35)');
    earthGrad.addColorStop(0.5, 'rgba(56, 232, 255, 0.65)');
    earthGrad.addColorStop(1, 'rgba(56, 232, 255, 0)');
    ctx.fillStyle = earthGrad;
    ctx.beginPath();
    ctx.arc(w * 0.5, arcY, rad + 45, Math.PI * 1.2, Math.PI * 1.8);
    ctx.fill();
  }

  // City skyline silhouettes near ground altitude
  if (flight.altitude < 420) {
    const cityAlpha = clamp(1 - flight.altitude / 420, 0, 1);
    const baseShift = flight.altitude * 0.95;
    const baseY = h + baseShift;
    ctx.globalAlpha = cityAlpha * 0.72;
    ctx.fillStyle = '#09111c';
    const bCount = 26;
    const bw = (w * 1.4) / bCount;
    const offset = ((-flight.worldX * 0.14) % bw + bw) % bw - w * 0.2;
    for (let i = 0; i < bCount + 2; i++) {
      const seed = Math.sin((i + Math.floor(flight.worldX * 0.14 / bw)) * 12.9898) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const bh = 55 + frac * 175;
      const bx = offset + i * bw;
      ctx.fillRect(bx, baseY - bh, bw - 3, bh + 120);
      // Warm window slits
      if (frac > 0.55) {
        ctx.fillStyle = 'rgba(245, 196, 81, 0.26)';
        ctx.fillRect(bx + 6, baseY - bh + 14, bw * 0.22, 4);
        ctx.fillRect(bx + bw * 0.48, baseY - bh + 32, bw * 0.2, 4);
        ctx.fillStyle = '#09111c';
      }
    }
  }

  // Soft layered clouds
  const cloudVisibility = clamp(1 - Math.abs(flight.altitude - 420) / 1450, 0.12, 1);
  for (const c of clouds) {
    const cx = c.x * w;
    const cy = c.y * h;
    ctx.globalAlpha = c.alpha * cloudVisibility;
    const g = ctx.createRadialGradient(cx, cy, c.h * 0.1, cx, cy, c.w * 0.58);
    g.addColorStop(0, 'rgba(225, 240, 255, 0.72)');
    g.addColorStop(1, 'rgba(180, 210, 240, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, c.w * 0.62, c.h * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawVideoBackground() {
  if (!state.camRunning || video.readyState < 2 || state.videoOpacity <= 0.01) return;
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const cw = state.width;
  const ch = state.height;
  const videoAR = vw / vh;
  const canvasAR = cw / ch;

  let sx = 0, sy = 0, sw = vw, sh = vh;
  if (videoAR > canvasAR) {
    sw = vh * canvasAR;
    sx = (vw - sw) * 0.5;
  } else {
    sh = vw / canvasAR;
    sy = (vh - sh) * 0.5;
  }

  ctx.save();
  ctx.globalAlpha = state.videoOpacity;
  if (state.mirror) {
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
  ctx.restore();
}

function drawSpeedLines() {
  const intensity = clamp((flight.speed - 90) / 720, 0, 1);
  if (intensity <= 0.04) return;
  const w = state.width;
  const h = state.height;
  ctx.save();
  ctx.strokeStyle = flight.boosting ? 'rgba(200, 250, 255, 0.65)' : 'rgba(220, 238, 255, 0.4)';
  ctx.lineCap = 'round';
  for (const sl of speedLines) {
    const x = sl.x * w;
    const y = sl.y * h;
    const len = sl.len * (0.4 + intensity * 1.4);
    ctx.globalAlpha = sl.alpha * intensity;
    ctx.lineWidth = 1.2 + intensity * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + flight.bank * len * 0.35, y - len);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------
// Rendering: Articulated Armor Plates + Snap Assembly!
// ---------------------------------------------------------
function drawLimbSegment(a, b, thickness, fill, stroke, progress, explodeDir = 1) {
  if (progress <= 0.02) return;
  const t = easeOutBack(progress);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ang = Math.atan2(dy, dx);
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;

  // Slide in along normal during snap deploy/retract
  const offset = (1 - easeOutCubic(progress)) * 46 * explodeDir;
  const nx = -Math.sin(ang);
  const ny = Math.cos(ang);

  ctx.save();
  ctx.translate(mx + nx * offset, my + ny * offset);
  ctx.rotate(ang);
  ctx.globalAlpha = clamp(progress * 1.25, 0, 1);
  ctx.scale(lerp(0.6, 1, t), lerp(0.55, 1, t));

  const w = len * 1.06;
  const h = thickness;
  ctx.beginPath();
  ctx.moveTo(-w * 0.48, -h * 0.44);
  ctx.lineTo(w * 0.48, -h * 0.34);
  ctx.lineTo(w * 0.52, 0);
  ctx.lineTo(w * 0.48, h * 0.34);
  ctx.lineTo(-w * 0.48, h * 0.44);
  ctx.lineTo(-w * 0.52, 0);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
  grad.addColorStop(0, fill);
  grad.addColorStop(0.45, COLORS.crimsonLight);
  grad.addColorStop(1, COLORS.crimsonDark);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.stroke();

  // Metallic center seam highlight
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.38)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-w * 0.32, -h * 0.08);
  ctx.lineTo(w * 0.34, -h * 0.08);
  ctx.stroke();

  ctx.restore();
}

function drawThrusterPlume(x, y, power, angle = Math.PI * 0.5, scale = 1) {
  if (power <= 0.05) return;
  const flicker = 0.85 + Math.sin(state.time * 48 + x) * 0.15;
  const len = (36 + power * 96) * flicker * scale;
  const width = (11 + power * 14) * scale;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle - Math.PI * 0.5);

  // Outer cyan plasma cone
  const g = ctx.createLinearGradient(0, 0, 0, len);
  g.addColorStop(0, 'rgba(235, 255, 255, 0.96)');
  g.addColorStop(0.28, 'rgba(56, 232, 255, 0.82)');
  g.addColorStop(0.7, 'rgba(14, 165, 233, 0.32)');
  g.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-width * 0.72, 0);
  ctx.quadraticCurveTo(0, len * 1.15, width * 0.72, 0);
  ctx.closePath();
  ctx.fill();

  // Hot white inner core
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.moveTo(-width * 0.28, 0);
  ctx.quadraticCurveTo(0, len * 0.55, width * 0.28, 0);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawArcReactor(x, y, r, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  // Ambient cyan chest glow
  const glow = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.8);
  glow.addColorStop(0, 'rgba(180, 250, 255, 0.9)');
  glow.addColorStop(0.35, 'rgba(56, 232, 255, 0.45)');
  glow.addColorStop(1, 'rgba(56, 232, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Outer gunmetal housing ring
  ctx.fillStyle = '#0e141e';
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing inverted triangle core
  ctx.fillStyle = COLORS.cyan;
  ctx.strokeStyle = COLORS.cyanBright;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.88);
  ctx.lineTo(-r * 0.86, -r * 0.58);
  ctx.lineTo(r * 0.86, -r * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, -r * 0.05, r * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSuitOnRig(rig) {
  const p = suit.progress;
  const s = rig.scale;

  // Minimalist pilot silhouette when suit is OFF in Demo mode (clean face/body in webcam!)
  if (rig.isDemo && p < 0.92) {
    const pilotAlpha = clamp(1 - p * 0.85, 0.25, 1);
    ctx.save();
    ctx.globalAlpha = pilotAlpha;
    ctx.strokeStyle = '#243247';
    ctx.lineCap = 'round';

    // Flight jacket torso
    ctx.fillStyle = '#151c27';
    ctx.beginPath();
    ctx.moveTo(rig.lShoulder.x, rig.lShoulder.y);
    ctx.lineTo(rig.rShoulder.x, rig.rShoulder.y);
    ctx.lineTo(rig.rHip.x, rig.rHip.y);
    ctx.lineTo(rig.lHip.x, rig.lHip.y);
    ctx.closePath();
    ctx.fill();

    // Limbs
    ctx.lineWidth = 22 * s;
    ctx.beginPath();
    ctx.moveTo(rig.lShoulder.x, rig.lShoulder.y);
    ctx.lineTo(rig.lElbow.x, rig.lElbow.y);
    ctx.lineTo(rig.lWrist.x, rig.lWrist.y);
    ctx.moveTo(rig.rShoulder.x, rig.rShoulder.y);
    ctx.lineTo(rig.rElbow.x, rig.rElbow.y);
    ctx.lineTo(rig.rWrist.x, rig.rWrist.y);
    ctx.moveTo(rig.lHip.x, rig.lHip.y);
    ctx.lineTo(rig.lKnee.x, rig.lKnee.y);
    ctx.lineTo(rig.lAnkle.x, rig.lAnkle.y);
    ctx.moveTo(rig.rHip.x, rig.rHip.y);
    ctx.lineTo(rig.rKnee.x, rig.rKnee.y);
    ctx.lineTo(rig.rAnkle.x, rig.rAnkle.y);
    ctx.stroke();

    // Head
    ctx.fillStyle = '#1e2736';
    ctx.beginPath();
    ctx.arc(rig.head.x, rig.head.y, 24 * s, 0, Math.PI * 2);
    ctx.fill();

    // Faint arc wristband reminder on right wrist when suit is off
    if (p < 0.2) {
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rig.rWrist.x, rig.rWrist.y, 8 * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Piece-by-piece staggered nanotech progress
  const pCore = segmentProgress(p, 0.0, 0.28);
  const pTorso = segmentProgress(p, 0.08, 0.44);
  const pShoulders = segmentProgress(p, 0.18, 0.54);
  const pArms = segmentProgress(p, 0.26, 0.64);
  const pHelmet = segmentProgress(p, 0.36, 0.72);
  const pFaceplate = segmentProgress(p, 0.54, 0.84);
  const pLegs = segmentProgress(p, 0.42, 0.86);

  // Boot & Hand Thrusters (behind armor)
  if (pLegs > 0.25 && flight.thrust > 0.08) {
    const bootAngle = Math.PI * 0.5 + flight.bank * 0.36;
    drawThrusterPlume(rig.lAnkle.x, rig.lAnkle.y + 8 * s, flight.thrust, bootAngle, s);
    drawThrusterPlume(rig.rAnkle.x, rig.rAnkle.y + 8 * s, flight.thrust, bootAngle, s);
  }
  if (pArms > 0.35 && flight.thrust > 0.32 && (bodyPose.thrustGesture || flight.boosting || state.autoFlight)) {
    const handAngle = Math.PI * 0.5 + flight.bank * 0.42;
    drawThrusterPlume(rig.lWrist.x, rig.lWrist.y + 4 * s, flight.thrust * 0.68, handAngle, s * 0.65);
    drawThrusterPlume(rig.rWrist.x, rig.rWrist.y + 4 * s, flight.thrust * 0.68, handAngle, s * 0.65);
  }

  if (p <= 0.01) return;

  // Nanotech energy wave spreading from chest during transition
  if (p > 0.02 && p < 0.98) {
    const waveR = p * rig.shoulderSpan * 2.1;
    ctx.save();
    ctx.strokeStyle = suit.targetOn ? COLORS.cyan : COLORS.gold;
    ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85;
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(rig.chest.x, rig.chest.y, waveR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Legs (thighs + shins + gold knee accents)
  if (pLegs > 0.02) {
    drawLimbSegment(rig.lHip, rig.lKnee, 29 * s, COLORS.crimson, COLORS.goldDark, pLegs, -1);
    drawLimbSegment(rig.rHip, rig.rKnee, 29 * s, COLORS.crimson, COLORS.goldDark, pLegs, 1);
    drawLimbSegment(rig.lKnee, rig.lAnkle, 24 * s, COLORS.crimson, COLORS.gold, pLegs, -1);
    drawLimbSegment(rig.rKnee, rig.rAnkle, 24 * s, COLORS.crimson, COLORS.gold, pLegs, 1);

    // Gold kneecaps
    ctx.save();
    ctx.globalAlpha = pLegs;
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.arc(rig.lKnee.x, rig.lKnee.y, 8 * s, 0, Math.PI * 2);
    ctx.arc(rig.rKnee.x, rig.rKnee.y, 8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Torso Chest Plate
  if (pTorso > 0.02) {
    const lift = (1 - easeOutCubic(pTorso)) * -52;
    ctx.save();
    ctx.globalAlpha = clamp(pTorso * 1.2, 0, 1);
    ctx.translate(0, lift);

    // Main crimson armored chest + abs silhouette
    const tx = (rig.lShoulder.x + rig.rShoulder.x) * 0.5;
    const ty = (rig.lShoulder.y + rig.rShoulder.y) * 0.5;
    const g = ctx.createLinearGradient(tx - 45 * s, ty, tx + 45 * s, rig.pelvis.y);
    g.addColorStop(0, COLORS.crimsonDark);
    g.addColorStop(0.5, COLORS.crimson);
    g.addColorStop(1, COLORS.crimsonDark);

    ctx.beginPath();
    ctx.moveTo(rig.lShoulder.x - 10 * s, rig.lShoulder.y + 4 * s);
    ctx.lineTo(rig.neck.x - 14 * s, rig.neck.y - 8 * s);
    ctx.lineTo(rig.neck.x + 14 * s, rig.neck.y - 8 * s);
    ctx.lineTo(rig.rShoulder.x + 10 * s, rig.rShoulder.y + 4 * s);
    ctx.lineTo(rig.rHip.x + 8 * s, rig.rHip.y + 2 * s);
    ctx.lineTo(rig.pelvis.x, rig.pelvis.y + 18 * s);
    ctx.lineTo(rig.lHip.x - 8 * s, rig.lHip.y + 2 * s);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = COLORS.gold;
    ctx.stroke();

    // Gold sternum & rib chevrons
    ctx.strokeStyle = COLORS.goldLight;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(rig.lShoulder.x + 8 * s, rig.lShoulder.y + 26 * s);
    ctx.lineTo(rig.chest.x, rig.chest.y + 22 * s);
    ctx.lineTo(rig.rShoulder.x - 8 * s, rig.rShoulder.y + 26 * s);
    ctx.moveTo(rig.lHip.x + 2 * s, rig.lHip.y - 24 * s);
    ctx.lineTo(rig.pelvis.x, rig.pelvis.y - 16 * s);
    ctx.lineTo(rig.rHip.x - 2 * s, rig.rHip.y - 24 * s);
    ctx.stroke();

    ctx.restore();
  }

  // Arc Reactor Core on Chest
  drawArcReactor(rig.chest.x, rig.chest.y, 16 * s, easeOutBack(pCore));

  // Shoulder Pauldrons
  if (pShoulders > 0.02) {
    const drawPauldron = (pt, side) => {
      const off = (1 - easeOutCubic(pShoulders)) * 55 * side;
      ctx.save();
      ctx.translate(pt.x + off, pt.y - (1 - pShoulders) * 18);
      ctx.globalAlpha = clamp(pShoulders * 1.25, 0, 1);
      ctx.fillStyle = COLORS.crimson;
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 22 * s, Math.PI * 0.9, Math.PI * 2.1);
      ctx.quadraticCurveTo(side * 10 * s, 14 * s, -side * 16 * s, 8 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawPauldron(rig.lShoulder, -1);
    drawPauldron(rig.rShoulder, 1);
  }

  // Arms & Repulsor Gauntlets
  if (pArms > 0.02) {
    drawLimbSegment(rig.lShoulder, rig.lElbow, 25 * s, COLORS.goldDark, COLORS.gold, pArms, -1);
    drawLimbSegment(rig.rShoulder, rig.rElbow, 25 * s, COLORS.goldDark, COLORS.gold, pArms, 1);
    drawLimbSegment(rig.lElbow, rig.lWrist, 22 * s, COLORS.crimson, COLORS.gold, pArms, -1);
    drawLimbSegment(rig.rElbow, rig.rWrist, 22 * s, COLORS.crimson, COLORS.gold, pArms, 1);

    // Glowing palm emitter discs
    const drawGauntletEmitter = (pt, charge) => {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.globalAlpha = pArms;
      const r = (7 + charge * 9) * s;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 2.2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, COLORS.cyan);
      g.addColorStop(1, 'rgba(56, 232, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0c131d';
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 9 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = COLORS.cyanBright;
      ctx.beginPath();
      ctx.arc(0, 0, (4 + charge * 3.5) * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const leftCharge = handMemory.find((h) => h.active && h.side === 'left')?.charge ?? 0;
    const rightCharge = handMemory.find((h) => h.active && h.side === 'right')?.charge ?? 0;
    drawGauntletEmitter(rig.lWrist, leftCharge);
    drawGauntletEmitter(rig.rWrist, rightCharge);
  }

  // Helmet & Snap-Shut Gold Faceplate
  if (pHelmet > 0.02) {
    const hAngle = Math.atan2(rig.rShoulder.y - rig.lShoulder.y, rig.rShoulder.x - rig.lShoulder.x);
    const hr = rig.isDemo ? 26 * s : clamp(rig.shoulderSpan * 0.24, 24, 64);

    ctx.save();
    ctx.translate(rig.head.x, rig.head.y - (1 - easeOutCubic(pHelmet)) * 58);
    ctx.rotate(hAngle);
    ctx.globalAlpha = clamp(pHelmet * 1.25, 0, 1);

    // Outer crimson helmet dome
    const hg = ctx.createLinearGradient(-hr, -hr, hr, hr);
    hg.addColorStop(0, COLORS.crimsonLight);
    hg.addColorStop(0.55, COLORS.crimson);
    hg.addColorStop(1, COLORS.crimsonDark);
    ctx.fillStyle = hg;
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -hr * 1.18);
    ctx.bezierCurveTo(hr * 1.05, -hr * 1.12, hr * 1.08, hr * 0.48, hr * 0.62, hr * 0.96);
    ctx.lineTo(0, hr * 1.16);
    ctx.lineTo(-hr * 0.62, hr * 0.96);
    ctx.bezierCurveTo(-hr * 1.08, hr * 0.48, -hr * 1.05, -hr * 1.12, 0, -hr * 1.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold faceplate slides down & clamps shut last!
    if (pFaceplate > 0.02) {
      const fpDrop = (1 - easeOutCubic(pFaceplate)) * -hr * 1.1;
      ctx.save();
      ctx.translate(0, fpDrop);
      ctx.globalAlpha = clamp(pFaceplate * 1.2, 0, 1);
      const fg = ctx.createLinearGradient(-hr * 0.7, -hr * 0.8, hr * 0.7, hr);
      fg.addColorStop(0, COLORS.goldLight);
      fg.addColorStop(0.5, COLORS.gold);
      fg.addColorStop(1, COLORS.goldDark);
      ctx.fillStyle = fg;
      ctx.strokeStyle = COLORS.crimsonDark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-hr * 0.42, -hr * 0.86);
      ctx.lineTo(hr * 0.42, -hr * 0.86);
      ctx.lineTo(hr * 0.68, -hr * 0.14);
      ctx.lineTo(hr * 0.52, hr * 0.76);
      ctx.lineTo(hr * 0.28, hr * 0.98);
      ctx.lineTo(-hr * 0.28, hr * 0.98);
      ctx.lineTo(-hr * 0.52, hr * 0.76);
      ctx.lineTo(-hr * 0.68, -hr * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Jaw line seam
      ctx.strokeStyle = 'rgba(20, 20, 26, 0.58)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-hr * 0.4, hr * 0.52);
      ctx.lineTo(hr * 0.4, hr * 0.52);
      ctx.stroke();

      // Glowing cyan eye slits
      if (pFaceplate > 0.35) {
        const eyeAlpha = clamp((pFaceplate - 0.35) / 0.45, 0, 1);
        ctx.save();
        ctx.globalAlpha = eyeAlpha;
        ctx.fillStyle = COLORS.cyanBright;
        ctx.shadowColor = COLORS.cyan;
        ctx.shadowBlur = 14;
        // Left eye slit
        ctx.beginPath();
        ctx.moveTo(-hr * 0.52, -hr * 0.14);
        ctx.lineTo(-hr * 0.14, -hr * 0.04);
        ctx.lineTo(-hr * 0.16, hr * 0.12);
        ctx.lineTo(-hr * 0.48, hr * 0.04);
        ctx.closePath();
        ctx.fill();
        // Right eye slit
        ctx.beginPath();
        ctx.moveTo(hr * 0.52, -hr * 0.14);
        ctx.lineTo(hr * 0.14, -hr * 0.04);
        ctx.lineTo(hr * 0.16, hr * 0.12);
        ctx.lineTo(hr * 0.48, hr * 0.04);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    ctx.restore();
  }
}

// ---------------------------------------------------------
// Rendering: Repulsor Charge Rings, Beams, Targets, Rig
// ---------------------------------------------------------
function drawRepulsorChargeOverlays() {
  for (const h of handMemory) {
    if (!h.active || h.charge <= 0.03) continue;
    const r = 24 + (1 - h.charge) * 28;
    ctx.save();
    ctx.translate(h.palmX, h.palmY);

    // Inner bright core
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 38 * h.charge + 12);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(56,232,255,0.75)');
    g.addColorStop(1, 'rgba(56,232,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 38 * h.charge + 12, 0, Math.PI * 2);
    ctx.fill();

    // Spinning turbine arc
    ctx.rotate(state.time * (5 + h.charge * 12));
    ctx.strokeStyle = COLORS.cyanBright;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2 * h.charge);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 196, 81, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }
}

function drawTargets() {
  if (!state.showTargets) return;
  for (const t of targets) {
    ctx.save();
    ctx.translate(t.x, t.y);

    // Outer dashed crimson-gold ring
    ctx.save();
    ctx.rotate(state.time * 0.9 + t.phase);
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 4 + t.pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Inner drone core
    ctx.fillStyle = 'rgba(18, 26, 38, 0.78)';
    ctx.strokeStyle = COLORS.crimsonLight;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, t.r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = COLORS.cyan;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5 + t.pulse * 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

function drawBeamsAndBolts() {
  for (const b of beams) {
    const a = Math.max(0, b.life / b.maxLife);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = a * 0.65;
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = b.width * 2.1 * a + 4;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();

    ctx.globalAlpha = a;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = b.width * 0.65 * a + 2;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.restore();
  }

  for (const b of bolts) {
    ctx.save();
    const g = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, b.r * 1.9);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, COLORS.cyan);
    g.addColorStop(1, 'rgba(56, 232, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawTrackingRig() {
  if (!state.showRig) return;

  if (bodyPose.active && bodyPose.landmarks) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of POSE_CONNECTIONS) {
      const pa = bodyPose.smoothed[a];
      const pb = bodyPose.smoothed[b];
      if (!pa || !pb) continue;
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  for (const h of handMemory) {
    if (!h.active || !h.landmarks) continue;
    const pts = h.landmarks.map(mapLandmark);
    ctx.save();
    ctx.strokeStyle = h.snapArmed ? COLORS.gold : (h.openPalm ? COLORS.cyan : 'rgba(243,247,251,0.45)');
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();
    for (let i = 0; i < pts.length; i++) {
      const isKey = i === 4 || i === 12;
      ctx.fillStyle = h.snapArmed && isKey ? COLORS.gold : COLORS.cyan;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, isKey ? 4.8 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawAimReticle() {
  if (!pointer.active || suit.progress < 0.45) return;
  ctx.save();
  ctx.translate(pointer.x, pointer.y);
  ctx.strokeStyle = 'rgba(56, 232, 255, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-22, 0); ctx.lineTo(-10, 0);
  ctx.moveTo(10, 0);  ctx.lineTo(22, 0);
  ctx.moveTo(0, -22); ctx.lineTo(0, -10);
  ctx.moveTo(0, 10);  ctx.lineTo(0, 22);
  ctx.stroke();
  ctx.restore();
}

function render() {
  const w = state.width;
  const h = state.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle camera shake
  ctx.save();
  if (state.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  }

  drawSkyWorld();
  drawVideoBackground();
  drawSpeedLines();
  drawTargets();

  const rig = getLiveRig() || getDemoRig();
  drawSuitOnRig(rig);

  drawRepulsorChargeOverlays();
  drawBeamsAndBolts();

  // Shockwaves
  for (const s of shockwaves) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 3 * (s.life / s.maxLife) + 1;
    ctx.globalAlpha = Math.max(0, (s.life / s.maxLife) * 0.85);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Snap wave
  if (suit.snapWave.active) {
    ctx.save();
    ctx.strokeStyle = suit.snapWave.color;
    ctx.lineWidth = 6 * suit.snapWave.alpha + 2;
    ctx.globalAlpha = suit.snapWave.alpha * 0.85;
    ctx.beginPath();
    ctx.arc(suit.snapWave.x, suit.snapWave.y, suit.snapWave.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Particles
  for (const p of particles) {
    ctx.save();
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawTrackingRig();
  drawAimReticle();
  ctx.restore();

  // Subtle screen flash on snap / repulsor blast
  if (state.flash > 0.01) {
    ctx.save();
    ctx.fillStyle = state.flashColor;
    ctx.globalAlpha = state.flash * 0.35;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

// ---------------------------------------------------------
// Events & Controls
// ---------------------------------------------------------
function resize() {
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
}
window.addEventListener('resize', resize);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);

  if (e.code === 'KeyE' && !e.repeat) {
    audio.ensure();
    const t = getTorsoCenter();
    triggerSnap(t.x, t.y - 20, 'key');
  } else if ((e.code === 'KeyQ' || e.code === 'KeyJ') && !e.repeat) {
    audio.ensure();
    const rig = getLiveRig() || getDemoRig();
    fireRepulsor(rig.lWrist.x, rig.lWrist.y, pointer.x, pointer.y, handMemory[0], 1);
  } else if ((e.code === 'KeyR' || e.code === 'KeyK') && !e.repeat) {
    audio.ensure();
    const rig = getLiveRig() || getDemoRig();
    fireRepulsor(rig.rWrist.x, rig.rWrist.y, pointer.x, pointer.y, handMemory[1], 1);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

canvas.addEventListener('pointermove', (e) => {
  pointer.active = true;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
});

canvas.addEventListener('pointerdown', (e) => {
  audio.ensure();
  pointer.active = true;
  pointer.down = true;
  pointer.x = e.clientX;
  pointer.y = e.clientY;

  const rig = getLiveRig() || getDemoRig();
  const torso = getTorsoCenter();
  const useLeft = e.clientX < torso.x;
  const origin = useLeft ? rig.lWrist : rig.rWrist;
  fireRepulsor(origin.x, origin.y, e.clientX, e.clientY, useLeft ? handMemory[0] : handMemory[1], 1);
});

canvas.addEventListener('pointerup', () => { pointer.down = false; });

cameraBtn.addEventListener('click', startCamera);
welcomeStartBtn.addEventListener('click', startCamera);
welcomeTryBtn.addEventListener('click', () => {
  audio.ensure();
  welcomeOverlay.hidden = true;
  showToast('DEMO PILOT ACTIVE · PRESS [E] TO SNAP', false);
});

guideToggleBtn.addEventListener('click', () => {
  const open = controlsDrawer.hidden;
  controlsDrawer.hidden = !open;
  guideToggleBtn.setAttribute('aria-expanded', String(open));
});

snapBtn.addEventListener('click', () => {
  audio.ensure();
  const t = getTorsoCenter();
  triggerSnap(t.x, t.y - 24, 'button');
});

fireBtn.addEventListener('click', () => {
  audio.ensure();
  const rig = getLiveRig() || getDemoRig();
  const tx = targets[0]?.x ?? (state.width * 0.78);
  const ty = targets[0]?.y ?? (state.height * 0.34);
  fireRepulsor(rig.lWrist.x, rig.lWrist.y, tx, ty, null, 1.05);
  fireRepulsor(rig.rWrist.x, rig.rWrist.y, targets[1]?.x ?? (state.width * 0.22), targets[1]?.y ?? (state.height * 0.32), null, 1.05);
});

flightBtn.addEventListener('click', () => {
  audio.ensure();
  state.autoFlight = !state.autoFlight;
  flightBtn.textContent = state.autoFlight ? 'Fly: Climbing' : 'Fly: Auto';
  flightBtn.classList.toggle('is-active', state.autoFlight);
  flightBtn.setAttribute('aria-pressed', String(state.autoFlight));
});

targetsBtn.addEventListener('click', () => {
  state.showTargets = !state.showTargets;
  targetsBtn.classList.toggle('is-active', state.showTargets);
  targetsBtn.setAttribute('aria-pressed', String(state.showTargets));
  targetsScoreItem.style.display = state.showTargets ? 'flex' : 'none';
});

micSnapBtn.addEventListener('click', toggleMicSnap);

rigBtn.addEventListener('click', () => {
  state.showRig = !state.showRig;
  rigBtn.classList.toggle('is-active', state.showRig);
  rigBtn.setAttribute('aria-pressed', String(state.showRig));
});

mirrorBtn.addEventListener('click', () => {
  state.mirror = !state.mirror;
  mirrorBtn.classList.toggle('is-active', state.mirror);
  mirrorBtn.setAttribute('aria-pressed', String(state.mirror));
});

dimSlider.addEventListener('input', () => {
  state.videoOpacity = parseInt(dimSlider.value, 10) / 100;
});

audioBtn.addEventListener('click', () => {
  audio.enabled = !audio.enabled;
  audioBtn.textContent = audio.enabled ? 'Sound' : 'Muted';
  audioBtn.classList.toggle('is-active', audio.enabled);
  audioBtn.setAttribute('aria-pressed', String(audio.enabled));
});

// ---------------------------------------------------------
// Main Loop
// ---------------------------------------------------------
let prevTime = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.004, (now - prevTime) / 1000));
  prevTime = now;

  state.frames++;
  if (now - state.fpsTimer > 450) {
    state.fps = Math.round((state.frames * 1000) / (now - state.fpsTimer));
    state.frames = 0;
    state.fpsTimer = now;
    fpsChip.textContent = `${state.fps} fps`;
  }

  detectTracking(now, dt);
  update(dt);
  render();
  requestAnimationFrame(frame);
}

resize();
seedEnvironment();
requestAnimationFrame(frame);
