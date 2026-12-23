// AirTouch — Real-time 21-point MediaPipe Hand Tracking + 2D Physics Playground

const MEDIAPIPE_VERSION = '0.10.18';
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const WASM_ROOT_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const PALETTE = ['#2dd4bf', '#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#60a5fa'];
const SHAPES = ['orb', 'cube', 'ring', 'diamond', 'hex'];

// DOM
const video = document.getElementById('webcam');
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const cameraBtn = document.getElementById('cameraBtn');
const guideToggleBtn = document.getElementById('guideToggleBtn');
const gestureDrawer = document.getElementById('gestureDrawer');
const welcomeOverlay = document.getElementById('welcomeOverlay');
const welcomeStartBtn = document.getElementById('welcomeStartBtn');
const welcomeTryBtn = document.getElementById('welcomeTryBtn');
const errorNote = document.getElementById('errorNote');
const handChip = document.getElementById('handChip');
const fpsChip = document.getElementById('fpsChip');
const spawnBtn = document.getElementById('spawnBtn');
const burstBtn = document.getElementById('burstBtn');
const gravityBtn = document.getElementById('gravityBtn');
const skeletonBtn = document.getElementById('skeletonBtn');
const mirrorBtn = document.getElementById('mirrorBtn');
const dimSlider = document.getElementById('dimSlider');
const resetBtn = document.getElementById('resetBtn');

// App State
const state = {
  width: window.innerWidth,
  height: window.innerHeight,
  dpr: Math.min(window.devicePixelRatio || 1, 2),
  gravity: false,
  mirror: true,
  showRig: true,
  videoOpacity: 0.58,
  camRunning: false,
  stream: null,
  landmarker: null,
  lastVideoTime: -1,
  handStates: [],
  fps: 60,
  frames: 0,
  fpsTimer: performance.now()
};

// Persistent per-hand tracking state (index 0 and 1)
const handMemory = [
  createHandMemory(0),
  createHandMemory(1)
];

function createHandMemory(id) {
  return {
    id,
    active: false,
    pinching: false,
    pinchRatio: 1,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    gesture: 'idle',
    grabbedObjId: null,
    grabOffsetX: 0,
    grabOffsetY: 0,
    lastSpawnAt: 0,
    landmarks: null
  };
}

// Two-hand pinch transform state
const twoHandTransform = {
  active: false,
  objId: null,
  baseDist: 100,
  baseAngle: 0,
  baseRadius: 30,
  baseObjAngle: 0
};

// Mouse / Touch fallback state
const pointer = {
  active: false,
  down: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  lastMove: 0,
  grabbedObjId: null,
  grabOffsetX: 0,
  grabOffsetY: 0
};

// Physics world
let nextId = 1;
let objects = [];
let particles = [];
let ripples = [];

function createObject(opts = {}) {
  const w = state.width;
  const h = state.height;
  const r = opts.r ?? (26 + Math.random() * 20);
  const shape = opts.shape ?? SHAPES[Math.floor(Math.random() * SHAPES.length)];
  const color = opts.color ?? PALETTE[(nextId - 1) % PALETTE.length];
  return {
    id: nextId++,
    shape,
    x: opts.x ?? (0.2 + Math.random() * 0.6) * w,
    y: opts.y ?? (0.22 + Math.random() * 0.56) * h,
    vx: opts.vx ?? (Math.random() - 0.5) * 140,
    vy: opts.vy ?? (Math.random() - 0.5) * 140,
    r,
    mass: (r * r) / 1000,
    angle: Math.random() * Math.PI * 2,
    angVel: (Math.random() - 0.5) * 1.4,
    color,
    glow: 0,
    trail: []
  };
}

function seedWorld() {
  objects = [];
  const w = state.width;
  const h = state.height;
  const layout = [
    { shape: 'orb',     x: w * 0.24, y: h * 0.36, r: 36 },
    { shape: 'cube',    x: w * 0.42, y: h * 0.48, r: 34 },
    { shape: 'ring',    x: w * 0.58, y: h * 0.34, r: 40 },
    { shape: 'diamond', x: w * 0.72, y: h * 0.54, r: 32 },
    { shape: 'hex',     x: w * 0.34, y: h * 0.66, r: 33 },
    { shape: 'orb',     x: w * 0.64, y: h * 0.26, r: 28 },
    { shape: 'cube',    x: w * 0.50, y: h * 0.68, r: 30 },
    { shape: 'orb',     x: w * 0.78, y: h * 0.36, r: 31 }
  ];
  for (const item of layout) objects.push(createObject(item));
  particles = [];
  ripples = [];
}

function spawnParticles(cx, cy, count, color) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const spd = 80 + Math.random() * 230;
    particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r: 2.2 + Math.random() * 3.8,
      life: 0.45 + Math.random() * 0.35,
      maxLife: 0.8,
      color: color ?? PALETTE[i % PALETTE.length]
    });
  }
}

function spawnRipple(x, y, color) {
  ripples.push({ x, y, r: 10, maxR: 68, life: 0.42, maxLife: 0.42, color });
}

function setStatus(text, dotColor) {
  statusText.textContent = text;
  statusDot.style.background = dotColor;
}

// ---------------------------------------------------------
// Camera & MediaPipe HandLandmarker initialization
// ---------------------------------------------------------
async function initLandmarker() {
  if (state.landmarker) return state.landmarker;
  const vision = await import(VISION_BUNDLE_URL);
  const { FilesetResolver, HandLandmarker } = vision;
  const fileset = await FilesetResolver.forVisionTasks(WASM_ROOT_URL);

  try {
    state.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  } catch {
    // Graceful CPU fallback when WebGL GPU delegate isn't available
    state.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  }
  return state.landmarker;
}

async function startCamera() {
  if (state.camRunning) {
    stopCamera();
    return;
  }

  errorNote.hidden = true;
  cameraBtn.disabled = true;
  welcomeStartBtn.disabled = true;
  setStatus('Loading camera & hand model…', '#f59e0b');
  cameraBtn.textContent = 'Starting…';

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Webcam API unavailable in this browser.');
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
    } catch (constraintErr) {
      if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'NotFoundError' || constraintErr?.name === 'TypeError') {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } else {
        throw constraintErr;
      }
    }

    state.stream = stream;
    video.srcObject = stream;
    await video.play();

    setStatus('Loading MediaPipe Hand AI…', '#f59e0b');
    await initLandmarker();

    state.camRunning = true;
    state.lastVideoTime = -1;
    welcomeOverlay.hidden = true;
    cameraBtn.textContent = 'Stop Camera';
    setStatus('Hand tracking live', '#34d399');
  } catch (err) {
    stopCamera(false);
    let msg;
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
      msg = 'Camera permission was blocked. Allow camera access in your browser address bar and try again.';
    } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
      msg = 'No camera was found on this device.';
    } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
      msg = 'Your camera is already in use by another app or tab. Close it and retry.';
    } else {
      msg = err?.message || 'Camera or MediaPipe failed to initialize.';
    }
    errorNote.textContent = `${msg} You can still play with mouse/touch.`;
    errorNote.hidden = false;
    welcomeOverlay.hidden = false;
    setStatus('Mouse fallback active', '#f59e0b');
    cameraBtn.textContent = 'Retry Camera';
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
  handMemory.forEach((m) => {
    m.active = false;
    m.landmarks = null;
    m.grabbedObjId = null;
    m.pinching = false;
    m.x = 0;
    m.y = 0;
    m.vx = 0;
    m.vy = 0;
  });
  handChip.textContent = '0 hands';
  twoHandTransform.active = false;
  twoHandTransform.objId = null;
  cameraBtn.textContent = 'Start Camera';
  if (resetStatus) setStatus('Mouse ready · Click Start Camera', '#98a6b8');
}

// ---------------------------------------------------------
// Hand Geometry & Gesture Recognition
// ---------------------------------------------------------
function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Map normalized video landmark coordinate to cover-cropped canvas coordinate
function mapLandmarkToCanvas(lm) {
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
    y: offsetY + lm.y * drawH
  };
}

function isFingerExtended(lms, tipIdx, pipIdx) {
  const wrist = lms[0];
  return dist2D(wrist, lms[tipIdx]) > dist2D(wrist, lms[pipIdx]) * 1.12;
}

function detectHands(now, dt) {
  if (!state.camRunning || !state.landmarker || video.readyState < 2) return;
  if (video.currentTime === state.lastVideoTime) return;
  state.lastVideoTime = video.currentTime;

  const result = state.landmarker.detectForVideo(video, now);
  const found = result.landmarks || [];

  handMemory.forEach((m) => { m.active = false; m.landmarks = null; });

  found.slice(0, 2).forEach((lms, idx) => {
    const m = handMemory[idx];
    m.active = true;
    m.landmarks = lms;

    const wrist = lms[0];
    const thumbTip = lms[4];
    const indexTip = lms[8];
    const middleMcp = lms[9];

    const palmSize = Math.max(0.06, dist2D(wrist, middleMcp));
    const pinchRatio = dist2D(thumbTip, indexTip) / palmSize;
    m.pinchRatio = pinchRatio;

    // Hysteresis prevents pinch flicker
    const wasPinching = m.pinching;
    m.pinching = wasPinching ? pinchRatio < 0.56 : pinchRatio < 0.42;

    const thumbPt = mapLandmarkToCanvas(thumbTip);
    const indexPt = mapLandmarkToCanvas(indexTip);
    const palmPt = mapLandmarkToCanvas(middleMcp);

    const extIndex = isFingerExtended(lms, 8, 6);
    const extMiddle = isFingerExtended(lms, 12, 10);
    const extRing = isFingerExtended(lms, 16, 14);
    const extPinky = isFingerExtended(lms, 20, 18);

    // Determine gesture + primary control anchor
    let targetX = palmPt.x;
    let targetY = palmPt.y;

    if (m.pinching) {
      m.gesture = 'pinch';
      targetX = (thumbPt.x + indexPt.x) * 0.5;
      targetY = (thumbPt.y + indexPt.y) * 0.5;
    } else if (extIndex && extMiddle && !extRing && !extPinky) {
      m.gesture = 'peace';
      const midPt = mapLandmarkToCanvas(lms[12]);
      targetX = (indexPt.x + midPt.x) * 0.5;
      targetY = (indexPt.y + midPt.y) * 0.5;
      if (now - m.lastSpawnAt > 1100) {
        m.lastSpawnAt = now;
        if (objects.length >= 26) objects.shift();
        const o = createObject({ x: targetX, y: targetY, vx: (Math.random() - 0.5) * 90, vy: -120 });
        objects.push(o);
        spawnParticles(targetX, targetY, 14, o.color);
        spawnRipple(targetX, targetY, o.color);
      }
    } else if (extIndex && !extMiddle && !extRing && !extPinky) {
      m.gesture = 'point';
      targetX = indexPt.x;
      targetY = indexPt.y;
    } else if (!extIndex && !extMiddle && !extRing && !extPinky) {
      m.gesture = 'fist';
      targetX = palmPt.x;
      targetY = palmPt.y;
    } else if (extIndex && extMiddle && extRing && extPinky) {
      m.gesture = 'palm';
      targetX = palmPt.x;
      targetY = palmPt.y;
    } else {
      m.gesture = 'hover';
      targetX = indexPt.x;
      targetY = indexPt.y;
    }

    // Exponentially smooth hand anchor & compute velocity for crisp throws
    const smooth = m.pinching ? 0.52 : 0.42;
    const prevX = m.x || targetX;
    const prevY = m.y || targetY;
    m.x = prevX + (targetX - prevX) * smooth;
    m.y = prevY + (targetY - prevY) * smooth;
    m.vx = ((m.x - prevX) / Math.max(dt, 0.012)) * 0.55 + m.vx * 0.45;
    m.vy = ((m.y - prevY) / Math.max(dt, 0.012)) * 0.55 + m.vy * 0.45;

    // Single-hand grab lifecycle
    if (m.pinching && !wasPinching) {
      const hit = findNearestObject(m.x, m.y, 48);
      if (hit) {
        m.grabbedObjId = hit.id;
        m.grabOffsetX = hit.x - m.x;
        m.grabOffsetY = hit.y - m.y;
        spawnRipple(hit.x, hit.y, hit.color);
      }
    } else if (!m.pinching && wasPinching) {
      if (m.grabbedObjId !== null) {
        const obj = objects.find((o) => o.id === m.grabbedObjId);
        if (obj) {
          obj.vx = clamp(m.vx * 0.92, -980, 980);
          obj.vy = clamp(m.vy * 0.92, -980, 980);
        }
        m.grabbedObjId = null;
      }
    }
  });

  // Release grabs for hands that left frame
  for (const m of handMemory) {
    if (!m.active) {
      m.pinching = false;
      m.grabbedObjId = null;
      m.x = 0;
      m.y = 0;
      m.vx = 0;
      m.vy = 0;
    }
  }

  // Two-hand pinch: scale & rotate object between both hands
  const h0 = handMemory[0];
  const h1 = handMemory[1];
  if (h0.active && h1.active && h0.pinching && h1.pinching) {
    const midX = (h0.x + h1.x) * 0.5;
    const midY = (h0.y + h1.y) * 0.5;
    const span = Math.max(24, Math.hypot(h1.x - h0.x, h1.y - h0.y));
    const ang = Math.atan2(h1.y - h0.y, h1.x - h0.x);

    if (!twoHandTransform.active) {
      const targetId = h0.grabbedObjId ?? h1.grabbedObjId ?? findNearestObject(midX, midY, 130)?.id ?? null;
      const obj = targetId !== null ? objects.find((o) => o.id === targetId) : null;
      if (obj) {
        twoHandTransform.active = true;
        twoHandTransform.objId = obj.id;
        twoHandTransform.baseDist = span;
        twoHandTransform.baseAngle = ang;
        twoHandTransform.baseRadius = obj.r;
        twoHandTransform.baseObjAngle = obj.angle;
      }
    }

    if (twoHandTransform.active) {
      const obj = objects.find((o) => o.id === twoHandTransform.objId);
      if (obj) {
        obj.r = clamp(twoHandTransform.baseRadius * (span / twoHandTransform.baseDist), 18, 92);
        obj.mass = (obj.r * obj.r) / 1000;
        obj.angle = twoHandTransform.baseObjAngle + (ang - twoHandTransform.baseAngle);
        obj.x += (midX - obj.x) * 0.45;
        obj.y += (midY - obj.y) * 0.45;
        obj.vx = (midX - obj.x) * 14;
        obj.vy = (midY - obj.y) * 14;
        obj.glow = 1;
      }
    }
  } else {
    twoHandTransform.active = false;
    twoHandTransform.objId = null;
  }

  handChip.textContent = `${found.length} hand${found.length === 1 ? '' : 's'}`;
}

function findNearestObject(x, y, pad = 36) {
  let best = null;
  let bestD = Infinity;
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    const d = Math.hypot(o.x - x, o.y - y);
    if (d <= o.r + pad && d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ---------------------------------------------------------
// Physics Step
// ---------------------------------------------------------
function stepPhysics(dt) {
  const w = state.width;
  const h = state.height;

  // Hand forces & single-hand spring grabs
  for (const m of handMemory) {
    if (!m.active) continue;

    if (twoHandTransform.active && twoHandTransform.objId !== null) {
      continue;
    }

    if (m.pinching && m.grabbedObjId !== null) {
      const obj = objects.find((o) => o.id === m.grabbedObjId);
      if (obj) {
        const tx = m.x + m.grabOffsetX;
        const ty = m.y + m.grabOffsetY;
        obj.vx = (tx - obj.x) * 20;
        obj.vy = (ty - obj.y) * 20;
        obj.x += (tx - obj.x) * 0.52;
        obj.y += (ty - obj.y) * 0.52;
        obj.angVel += clamp(m.vx, -600, 600) * 0.00045;
        obj.glow = 1;
      }
      continue;
    }

    for (const o of objects) {
      const dx = o.x - m.x;
      const dy = o.y - m.y;
      const dist = Math.hypot(dx, dy) || 0.0001;
      const reach = 190 + o.r;
      if (dist > reach) continue;
      const falloff = 1 - dist / reach;
      const nx = dx / dist;
      const ny = dy / dist;

      if (m.gesture === 'palm') {
        const push = (840 + Math.hypot(m.vx, m.vy) * 0.45) * falloff;
        o.vx += (nx * push + m.vx * 0.32 * falloff) * dt / o.mass;
        o.vy += (ny * push + m.vy * 0.32 * falloff) * dt / o.mass;
        o.glow = Math.max(o.glow, falloff * 0.85);
      } else if (m.gesture === 'point') {
        const pull = dist > o.r + 18 ? 720 : -180;
        o.vx += (-nx * pull * falloff) * dt / o.mass;
        o.vy += (-ny * pull * falloff) * dt / o.mass;
        o.glow = Math.max(o.glow, falloff * 0.75);
      } else if (m.gesture === 'fist') {
        const tx = -ny;
        const ty = nx;
        const swirl = 1150 * falloff;
        const radial = (dist - 88) * 6.4 * falloff;
        o.vx += (tx * swirl - nx * radial) * dt / o.mass;
        o.vy += (ty * swirl - ny * radial) * dt / o.mass;
        o.glow = Math.max(o.glow, falloff * 0.9);
      }
    }
  }

  // Pointer fallback grab & push
  if (pointer.down && pointer.grabbedObjId !== null) {
    const obj = objects.find((o) => o.id === pointer.grabbedObjId);
    if (obj) {
      const tx = pointer.x + pointer.grabOffsetX;
      const ty = pointer.y + pointer.grabOffsetY;
      obj.vx = (tx - obj.x) * 20;
      obj.vy = (ty - obj.y) * 20;
      obj.x = tx;
      obj.y = ty;
      obj.angVel += pointer.vx * 0.0004;
      obj.glow = 1;
    }
  } else if (pointer.active && performance.now() - pointer.lastMove < 120) {
    for (const o of objects) {
      const dx = o.x - pointer.x;
      const dy = o.y - pointer.y;
      const dist = Math.hypot(dx, dy) || 0.0001;
      const reach = 130 + o.r;
      if (dist < reach) {
        const f = 1 - dist / reach;
        const nx = dx / dist;
        const ny = dy / dist;
        const force = (pointer.down ? 620 : 280) * f;
        o.vx += (nx * force + pointer.vx * 0.25 * f) * dt / o.mass;
        o.vy += (ny * force + pointer.vy * 0.25 * f) * dt / o.mass;
        o.glow = Math.max(o.glow, f * 0.6);
      }
    }
  }

  // Integrate objects
  const gAcc = state.gravity ? 640 : 0;
  const damp = Math.pow(state.gravity ? 0.992 : 0.986, dt * 60);

  for (const o of objects) {
    o.vy += gAcc * dt;
    const spd = Math.hypot(o.vx, o.vy);
    if (spd > 1050) {
      o.vx = (o.vx / spd) * 1050;
      o.vy = (o.vy / spd) * 1050;
    }

    o.x += o.vx * dt;
    o.y += o.vy * dt;
    o.vx *= damp;
    o.vy *= damp;
    o.angle += o.angVel * dt;
    o.angVel *= Math.pow(0.986, dt * 60);
    o.glow = Math.max(0, o.glow - dt * 2.2);

    const bounce = 0.8;
    if (o.x - o.r < 0) { o.x = o.r; o.vx = Math.abs(o.vx) * bounce; }
    else if (o.x + o.r > w) { o.x = w - o.r; o.vx = -Math.abs(o.vx) * bounce; }
    if (o.y - o.r < 0) { o.y = o.r; o.vy = Math.abs(o.vy) * bounce; }
    else if (o.y + o.r > h) {
      o.y = h - o.r;
      o.vy = -Math.abs(o.vy) * bounce;
      if (state.gravity && Math.abs(o.vy) < 18) o.vy = 0;
    }

    if (spd > 140) {
      o.trail.push({ x: o.x, y: o.y });
      if (o.trail.length > 10) o.trail.shift();
    } else if (o.trail.length > 0) {
      o.trail.shift();
    }
  }

  // Pairwise elastic collisions
  for (let i = 0; i < objects.length; i++) {
    for (let j = i + 1; j < objects.length; j++) {
      const a = objects[i];
      const b = objects[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const minD = a.r + b.r;
      if (d >= minD) continue;
      const nx = dx / d;
      const ny = dy / d;
      const overlap = minD - d;
      const sumM = a.mass + b.mass;
      a.x -= nx * overlap * (b.mass / sumM);
      a.y -= ny * overlap * (b.mass / sumM);
      b.x += nx * overlap * (a.mass / sumM);
      b.y += ny * overlap * (a.mass / sumM);

      const relN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relN < 0) {
        const imp = -(1 + 0.85) * relN / (1 / a.mass + 1 / b.mass);
        a.vx -= (imp / a.mass) * nx;
        a.vy -= (imp / a.mass) * ny;
        b.vx += (imp / b.mass) * nx;
        b.vy += (imp / b.mass) * ny;
        if (Math.abs(relN) > 250) {
          spawnRipple((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, a.color);
        }
      }
    }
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

  for (let i = ripples.length - 1; i >= 0; i--) {
    const rp = ripples[i];
    rp.life -= dt;
    rp.r = 10 + (1 - Math.max(0, rp.life / rp.maxLife)) * rp.maxR;
    if (rp.life <= 0) ripples.splice(i, 1);
  }

  pointer.vx *= 0.72;
  pointer.vy *= 0.72;
}

// ---------------------------------------------------------
// Rendering
// ---------------------------------------------------------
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

function drawHandRig() {
  if (!state.showRig) return;
  for (const m of handMemory) {
    if (!m.active || !m.landmarks) continue;
    const pts = m.landmarks.map(mapLandmarkToCanvas);

    // Connections
    ctx.save();
    ctx.strokeStyle = m.pinching ? '#2dd4bf' : 'rgba(243, 246, 250, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();

    // Landmarks
    for (let i = 0; i < pts.length; i++) {
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = isTip ? (m.pinching && (i === 4 || i === 8) ? '#2dd4bf' : '#38bdf8') : 'rgba(255,255,255,0.72)';
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, isTip ? 5.2 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pinch indicator ring at midpoint
    const ringRadius = m.pinching ? 18 : 26;
    ctx.strokeStyle = m.pinching ? '#2dd4bf' : (m.gesture === 'fist' ? '#f59e0b' : 'rgba(243,246,250,0.4)');
    ctx.lineWidth = m.pinching ? 3 : 1.8;
    ctx.beginPath();
    ctx.arc(m.x, m.y, ringRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillStyle = '#f3f6fa';
    const label = m.gesture.charAt(0).toUpperCase() + m.gesture.slice(1);
    ctx.fillText(label, m.x + ringRadius + 8, m.y + 4);
    ctx.restore();
  }

  // Two-hand bridge line
  if (twoHandTransform.active) {
    ctx.save();
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(handMemory[0].x, handMemory[0].y);
    ctx.lineTo(handMemory[1].x, handMemory[1].y);
    ctx.stroke();
    ctx.restore();
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawObject(o) {
  if (o.trail.length > 1) {
    ctx.save();
    ctx.strokeStyle = o.color;
    ctx.lineCap = 'round';
    for (let i = 1; i < o.trail.length; i++) {
      ctx.globalAlpha = (i / o.trail.length) * 0.25;
      ctx.lineWidth = (i / o.trail.length) * (o.r * 0.5);
      ctx.beginPath();
      ctx.moveTo(o.trail[i - 1].x, o.trail[i - 1].y);
      ctx.lineTo(o.trail[i].x, o.trail[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.angle);

  if (o.glow > 0.04) {
    ctx.save();
    ctx.globalAlpha = o.glow * 0.3;
    ctx.fillStyle = o.color;
    ctx.beginPath();
    ctx.arc(0, 0, o.r + 12 + o.glow * 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.strokeStyle = o.color;
  ctx.fillStyle = o.color;
  ctx.lineWidth = 2.6;

  if (o.shape === 'orb') {
    const g = ctx.createRadialGradient(-o.r * 0.34, -o.r * 0.36, o.r * 0.08, 0, 0, o.r);
    g.addColorStop(0, 'rgba(255,255,255,0.68)');
    g.addColorStop(0.32, o.color);
    g.addColorStop(1, o.color);
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, o.r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (o.shape === 'cube') {
    const s = o.r * 1.56;
    ctx.globalAlpha = 0.24;
    roundRect(-s / 2, -s / 2, s, s, s * 0.22);
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.stroke();
    ctx.globalAlpha = 0.55;
    roundRect(-s * 0.22, -s * 0.22, s * 0.44, s * 0.44, s * 0.1);
    ctx.fill();
  } else if (o.shape === 'ring') {
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = Math.max(7, o.r * 0.28);
    ctx.beginPath();
    ctx.arc(0, 0, o.r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  } else if (o.shape === 'diamond') {
    const r = o.r * 1.08;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.84, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.84, 0);
    ctx.closePath();
    ctx.globalAlpha = 0.26;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const r = o.r * 1.02;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.24;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.stroke();
  }

  ctx.restore();
}

function render() {
  const w = state.width;
  const h = state.height;
  ctx.clearRect(0, 0, w, h);

  drawVideoBackground();

  for (const rp of ripples) {
    ctx.save();
    ctx.strokeStyle = rp.color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = Math.max(0, (rp.life / rp.maxLife) * 0.6);
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const o of objects) drawObject(o);

  for (const p of particles) {
    ctx.save();
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawHandRig();
}

// ---------------------------------------------------------
// Events & Controls
// ---------------------------------------------------------
function resize() {
  const prevW = state.width;
  const prevH = state.height;
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

  if (prevW > 0 && prevH > 0 && objects.length > 0) {
    const sx = state.width / prevW;
    const sy = state.height / prevH;
    for (const o of objects) {
      o.x = clamp(o.x * sx, o.r, state.width - o.r);
      o.y = clamp(o.y * sy, o.r, state.height - o.r);
    }
  }
}
window.addEventListener('resize', resize);

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointer.down = true;
  pointer.active = true;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.vx = 0;
  pointer.vy = 0;
  pointer.lastMove = performance.now();

  const hit = findNearestObject(e.clientX, e.clientY, 10);
  if (hit) {
    pointer.grabbedObjId = hit.id;
    pointer.grabOffsetX = hit.x - e.clientX;
    pointer.grabOffsetY = hit.y - e.clientY;
    spawnRipple(hit.x, hit.y, hit.color);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const now = performance.now();
  const dt = Math.max(0.008, (now - (pointer.lastMove || now)) / 1000);
  pointer.vx = ((e.clientX - pointer.x) / dt) * 0.55 + pointer.vx * 0.45;
  pointer.vy = ((e.clientY - pointer.y) / dt) * 0.55 + pointer.vy * 0.45;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  pointer.lastMove = now;
});

function releasePointer() {
  if (pointer.grabbedObjId !== null) {
    const obj = objects.find((o) => o.id === pointer.grabbedObjId);
    if (obj) {
      obj.vx = clamp(pointer.vx * 0.9, -950, 950);
      obj.vy = clamp(pointer.vy * 0.9, -950, 950);
    }
    pointer.grabbedObjId = null;
  }
  pointer.down = false;
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

cameraBtn.addEventListener('click', startCamera);
welcomeStartBtn.addEventListener('click', startCamera);
welcomeTryBtn.addEventListener('click', () => { welcomeOverlay.hidden = true; });

guideToggleBtn.addEventListener('click', () => {
  const next = gestureDrawer.hidden;
  gestureDrawer.hidden = !next;
  guideToggleBtn.setAttribute('aria-expanded', String(next));
});

spawnBtn.addEventListener('click', () => {
  if (objects.length >= 26) objects.shift();
  const o = createObject({ x: state.width * (0.3 + Math.random() * 0.4), y: state.height * 0.24 });
  objects.push(o);
  spawnParticles(o.x, o.y, 12, o.color);
});

burstBtn.addEventListener('click', () => {
  const cx = state.width * 0.5;
  const cy = state.height * 0.5;
  spawnParticles(cx, cy, 28);
  for (const o of objects) {
    const dx = o.x - cx;
    const dy = o.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    o.vx += (dx / d) * (420 + Math.random() * 240);
    o.vy += (dy / d) * (420 + Math.random() * 240);
    o.angVel += (Math.random() - 0.5) * 6;
    o.glow = 1;
  }
});

gravityBtn.addEventListener('click', () => {
  state.gravity = !state.gravity;
  gravityBtn.textContent = `Gravity: ${state.gravity ? 'On' : 'Off'}`;
  gravityBtn.classList.toggle('is-active', state.gravity);
  gravityBtn.setAttribute('aria-pressed', String(state.gravity));
});

skeletonBtn.addEventListener('click', () => {
  state.showRig = !state.showRig;
  skeletonBtn.classList.toggle('is-active', state.showRig);
  skeletonBtn.setAttribute('aria-pressed', String(state.showRig));
});

mirrorBtn.addEventListener('click', () => {
  state.mirror = !state.mirror;
  mirrorBtn.classList.toggle('is-active', state.mirror);
  mirrorBtn.setAttribute('aria-pressed', String(state.mirror));
});

dimSlider.addEventListener('input', () => {
  state.videoOpacity = parseInt(dimSlider.value, 10) / 100;
});

resetBtn.addEventListener('click', () => {
  seedWorld();
  spawnRipple(state.width * 0.5, state.height * 0.5, '#2dd4bf');
});

// ---------------------------------------------------------
// Main Animation Loop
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

  detectHands(now, dt);
  stepPhysics(dt);
  render();
  requestAnimationFrame(frame);
}

resize();
seedWorld();
requestAnimationFrame(frame);
