// Show Me! camera game (Labs prototype).
// Colors: HSV analysis of the center guide box. Things: MediaPipe Tasks Object Detector (on-device).
// Camera frames never leave the browser.

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.get('test') === '1';

const MP_VERSION = '0.10.21';
const MP_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

const STABLE_MS = 700;        // detection must hold this long
const GRACE_MS = 250;         // brief dropouts inside a hold are forgiven
const HINT_MS = 20000;        // gentle hint if nothing found
const GUIDE = { x: 0.27, y: 0.20, w: 0.46, h: 0.60 }; // in displayed (mirrored) coordinates

const ROUNDS = {
  red:    { kind: 'color', key: 'red', label: 'RED', emoji: '🔴', zh: '紅色', css: '#e53935', say: 'red', syn: ['read', '瑞德'] },
  blue:   { kind: 'color', key: 'blue', label: 'BLUE', emoji: '🔵', zh: '藍色', css: '#1e6fe0', say: 'blue', syn: ['boo', '布魯'] },
  yellow: { kind: 'color', key: 'yellow', label: 'YELLOW', emoji: '🟡', zh: '黃色', css: '#f2c200', say: 'yellow', syn: ['lellow', 'yeyo'] },
  green:  { kind: 'color', key: 'green', label: 'GREEN', emoji: '🟢', zh: '綠色', css: '#2e9e44', say: 'green', syn: ['geen'] },
  car:    { kind: 'object', key: 'car', label: 'CAR', article: 'a', emoji: '🚗', zh: '車子', css: '#e53935', say: 'car', syn: ['cah', '咔'], coco: ['car'] },
  ball:   { kind: 'object', key: 'ball', label: 'BALL', article: 'a', emoji: '⚽', zh: '球', css: '#1e6fe0', say: 'ball', syn: ['baw'] , coco: ['sports ball'] },
  cup:    { kind: 'object', key: 'cup', label: 'CUP', article: 'a', emoji: '🥤', zh: '杯子', css: '#8e5bd6', say: 'cup', syn: ['cuh'], coco: ['cup'] },
  book:   { kind: 'object', key: 'book', label: 'BOOK', article: 'a', emoji: '📕', zh: '書', css: '#2e9e44', say: 'book', syn: ['boo', 'bookuh'], coco: ['book'] },
  teddy_bear: { kind: 'object', key: 'teddy_bear', label: 'TEDDY BEAR', article: 'a', emoji: '🧸', zh: '泰迪熊', css: '#a0663a', say: 'teddy bear', syn: ['teddy', 'bear', 'dada bear'], coco: ['teddy bear'] },
};
const COLOR_KEYS = ['red', 'blue', 'yellow', 'green'];

const S = {
  phase: 'idle',        // idle | starting | asking | looking | hint | celebrate | sayback | done | error
  mode: 'colors',
  rounds: [],
  index: -1,
  facing: 'user',
  stream: null,
  sayBack: true,
  detector: null,
  detectorState: 'none', // none | loading | ready | failed
  detectorError: '',
  holdStart: 0,
  lastSeen: 0,
  lookStart: 0,
  hinted: false,
  lastOtherColor: null,
  lastOtherAt: 0,
  found: [],
  lastColor: null,      // debug
  lastObjects: [],      // debug
  log: [],
};

function logEvent(msg) {
  S.log.push(Math.round(performance.now()) + ' ' + msg);
  if (S.log.length > 60) S.log.shift();
}

// ---------------- audio ----------------
const audioCache = {};
let currentAudio = null;
function playClip(name) {
  return new Promise((resolve) => {
    try {
      if (currentAudio) { currentAudio.pause(); currentAudio = null; }
      const a = audioCache[name] || (audioCache[name] = new Audio('audio/' + name + '.mp3'));
      currentAudio = a;
      a.currentTime = 0;
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      a.onended = finish;
      a.onerror = finish;
      const p = a.play();
      if (p && p.catch) p.catch(finish);
      setTimeout(finish, 15000);
    } catch (e) { resolve(); }
  });
}
function stopClip() { if (currentAudio) { currentAudio.pause(); currentAudio = null; } }

// ---------------- camera ----------------
async function openCamera() {
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  const constraints = { audio: false, video: { facingMode: S.facing, width: { ideal: 640 }, height: { ideal: 480 } } };
  S.stream = await navigator.mediaDevices.getUserMedia(constraints);
  const v = $('cam');
  v.srcObject = S.stream;
  v.muted = true;
  await v.play().catch(() => {});
  $('stage').classList.toggle('mirror', S.facing === 'user');
  if (!v.videoWidth) await new Promise((r) => { v.onloadedmetadata = r; setTimeout(r, 3000); });
}

// ---------------- color detection ----------------
const sample = document.createElement('canvas');
const SW = 160, SH = 120;
sample.width = SW; sample.height = SH;
const sctx = sample.getContext('2d', { willReadFrequently: true });

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, max === 0 ? 0 : d / max, max];
}

function classifyPixel(r, g, b) {
  const [h, s, v] = rgbToHsv(r, g, b);
  if (v < 0.2) return null;
  if ((h < 12 || h >= 335) && s >= 0.45 && v >= 0.25) return 'red';
  if (h >= 42 && h < 70 && s >= 0.4 && v >= 0.45) return 'yellow';
  if (h >= 75 && h < 170 && s >= 0.3 && v >= 0.2) return 'green';
  if (h >= 185 && h < 262 && s >= 0.3 && v >= 0.2) return 'blue';
  return null;
}

// Returns fractions of the guide box for each color, and the center-weighted fraction.
function analyzeColors() {
  const v = $('cam');
  if (!v.videoWidth) return null;
  sctx.drawImage(v, 0, 0, SW, SH);
  // Guide is defined on the displayed image; un-mirror for the front camera.
  let gx = GUIDE.x;
  if (S.facing === 'user') gx = 1 - GUIDE.x - GUIDE.w;
  const x0 = Math.floor(gx * SW), x1 = Math.ceil((gx + GUIDE.w) * SW);
  const y0 = Math.floor(GUIDE.y * SH), y1 = Math.ceil((GUIDE.y + GUIDE.h) * SH);
  const data = sctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  const counts = { red: 0, blue: 0, yellow: 0, green: 0 };
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    total++;
    const c = classifyPixel(data[i], data[i + 1], data[i + 2]);
    if (c) counts[c]++;
  }
  const frac = {};
  for (const k of COLOR_KEYS) frac[k] = total ? counts[k] / total : 0;
  return frac;
}

function colorDecision(frac, target) {
  if (!frac) return { match: false };
  const t = frac[target];
  let bestOther = null, bestOtherVal = 0;
  for (const k of COLOR_KEYS) if (k !== target && frac[k] > bestOtherVal) { bestOther = k; bestOtherVal = frac[k]; }
  const match = t >= 0.30 && t >= bestOtherVal * 1.25;
  const other = !match && bestOtherVal >= 0.30 && bestOtherVal >= t * 1.25 ? bestOther : null;
  return { match, other, targetFrac: t };
}

// ---------------- object detection ----------------
async function loadDetector() {
  if (S.detectorState === 'ready' || S.detectorState === 'loading') return;
  S.detectorState = 'loading';
  try {
    const vision = await import(MP_BASE + '/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_BASE + '/wasm');
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 8,
    });
    try {
      S.detector = await vision.ObjectDetector.createFromOptions(fileset, opts('GPU'));
    } catch (e) {
      S.detector = await vision.ObjectDetector.createFromOptions(fileset, opts('CPU'));
    }
    S.detectorState = 'ready';
    logEvent('detector ready');
  } catch (e) {
    S.detectorState = 'failed';
    S.detectorError = String(e && e.message || e);
    logEvent('detector failed ' + S.detectorError);
  }
}

let lastDetectTs = 0;
function detectObjects() {
  const v = $('cam');
  if (S.detectorState !== 'ready' || !v.videoWidth) return [];
  let ts = performance.now();
  if (ts <= lastDetectTs) ts = lastDetectTs + 1;
  lastDetectTs = ts;
  try {
    const res = S.detector.detectForVideo(v, ts);
    return (res.detections || []).map((d) => {
      const c = d.categories && d.categories[0];
      const b = d.boundingBox;
      return { label: c ? c.categoryName : '', score: c ? c.score : 0,
        x: b.originX / v.videoWidth, y: b.originY / v.videoHeight, w: b.width / v.videoWidth, h: b.height / v.videoHeight };
    });
  } catch (e) { return []; }
}

// Is the object held up in the guide? Its center must be inside the guide (with a small margin).
function inGuide(o) {
  let cx = o.x + o.w / 2;
  if (S.facing === 'user') cx = 1 - cx;
  const cy = o.y + o.h / 2;
  const m = 0.06;
  return cx >= GUIDE.x - m && cx <= GUIDE.x + GUIDE.w + m && cy >= GUIDE.y - m && cy <= GUIDE.y + GUIDE.h + m;
}

function objectDecision(objs, round) {
  const hits = objs.filter((o) => round.coco.includes(o.label) && o.score >= 0.3);
  const held = hits.filter(inGuide);
  return { match: held.length > 0, hits, held };
}

// ---------------- UI helpers ----------------
function setMessage(t) { $('message').textContent = t; }
function setStatus(t) { const s = $('status'); if (!t) { s.hidden = true; } else { s.hidden = false; s.textContent = t; } }
function setRing(p) { $('ringRect').style.strokeDashoffset = String(100 - Math.max(0, Math.min(1, p)) * 100); }

function renderDots() {
  const d = $('dots');
  d.innerHTML = '';
  S.rounds.forEach((r, i) => {
    const s = document.createElement('span');
    s.title = r.label;
    if (S.found[i]) s.className = 'done';
    else if (i === S.index && S.phase !== 'done') s.className = 'now';
    d.appendChild(s);
  });
}

function showPrompt(round) {
  const p = $('prompt');
  if (!round) { $('promptEmoji').textContent = '👀'; $('promptLine').textContent = 'Show me!'; $('promptZh').textContent = '拿給我看！找找看，拿起來給鏡頭看。'; p.classList.remove('asking'); return; }
  $('promptEmoji').textContent = round.emoji;
  const what = round.kind === 'color' ? 'something <b style="background:' + round.css + ';color:#fff">' + round.label + '</b>!'
    : round.article + ' <b style="background:' + round.css + ';color:#fff">' + round.label + '</b>!';
  $('promptLine').innerHTML = 'Show me ' + what;
  $('promptZh').textContent = '請拿' + (round.kind === 'color' ? round.zh + '的東西' : round.zh) + '給鏡頭看，放在中間的框框裡。';
  p.classList.add('asking');
}

function confetti(color) {
  const c = $('confetti');
  c.innerHTML = '';
  const colors = [color, '#ffd166', '#6ccf7a', '#ff6f61', '#5aa9ff', '#ffffff'];
  for (let i = 0; i < 40; i++) {
    const el = document.createElement('i');
    el.style.left = Math.random() * 100 + '%';
    el.style.background = colors[i % colors.length];
    el.style.animationDelay = Math.random() * 0.4 + 's';
    c.appendChild(el);
  }
  setTimeout(() => { c.innerHTML = ''; }, 2600);
}

function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function buildRounds(mode) {
  const colors = COLOR_KEYS.map((k) => ROUNDS[k]);
  const objects = ['car', 'ball', 'cup', 'book', 'teddy_bear'].map((k) => ROUNDS[k]);
  if (params.get('order') === 'fixed' || TEST) {
    if (mode === 'colors') return colors;
    if (mode === 'objects') return objects;
    return colors.concat(objects);
  }
  if (mode === 'colors') return shuffle(colors);
  if (mode === 'objects') return shuffle(objects);
  return shuffle(colors).concat(shuffle(objects));
}

// ---------------- game flow ----------------
let roundToken = 0;

async function startGame() {
  $('startNote').textContent = '';
  S.sayBack = $('sayBack').checked;
  try { localStorage.setItem('tsb_show_me_prefs', JSON.stringify({ mode: S.mode, sayBack: S.sayBack })); } catch (e) {}
  S.phase = 'starting';
  $('startBtn').disabled = true;
  try {
    await openCamera();
  } catch (e) {
    $('startBtn').disabled = false;
    S.phase = 'idle';
    $('startNote').textContent = 'Could not open the camera (' + (e && e.name || e) + '). Please allow camera access. · 無法開啟攝影機，請允許使用相機。';
    return;
  }
  $('startBtn').disabled = false;
  $('startPanel').hidden = true;
  $('donePanel').hidden = true;
  $('flipBtn').hidden = false;
  if (S.mode !== 'colors') loadDetector();
  S.rounds = buildRounds(S.mode);
  S.found = S.rounds.map(() => false);
  S.index = -1;
  logEvent('start ' + S.mode);
  await playClip('welcome');
  nextRound();
}

async function nextRound() {
  roundToken++;
  const token = roundToken;
  S.index++;
  if (S.index >= S.rounds.length) return finishGame();
  const round = S.rounds[S.index];
  S.phase = 'asking';
  S.holdStart = 0; S.lastSeen = 0; S.hinted = false; S.lastOtherColor = null;
  setRing(0);
  $('guide').classList.remove('seen');
  $('stage').classList.remove('hinting');
  $('celebrate').hidden = true;
  showPrompt(round);
  renderDots();
  setStatus(null);
  setMessage('Look and find it! · 找找看！');
  if (round.kind === 'object' && S.detectorState !== 'ready') {
    if (S.detectorState === 'none') loadDetector();
    setMessage('Getting the toy finder ready… · 準備中…');
    const t0 = performance.now();
    while (S.detectorState === 'loading' && performance.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 200));
    if (token !== roundToken) return;
    if (S.detectorState !== 'ready') setMessage('Toy finder could not load. A grown-up can press Space. · 無法載入，請大人按空白鍵');
  }
  await playClip('ask_' + round.key);
  if (token !== roundToken) return;
  S.phase = 'looking';
  S.lookStart = performance.now();
  logEvent('looking ' + round.key);
}

async function succeed(reason) {
  if (!['looking', 'hint', 'asking'].includes(S.phase)) return;
  const token = roundToken;
  const round = S.rounds[S.index];
  S.phase = 'celebrate';
  stopClip();
  S.found[S.index] = reason !== 'skipped';
  logEvent('success ' + round.key + ' ' + reason);
  renderDots();
  $('stage').classList.remove('hinting');
  setStatus(null);
  setRing(reason === 'skipped' ? 0 : 1);
  if (reason !== 'skipped') {
    $('celebrateEmoji').textContent = round.emoji;
    $('celebrateWord').textContent = round.label + '!';
    $('celebrateWord').style.color = round.css === '#f2c200' ? '#fff3b0' : '#fff';
    $('celebrate').hidden = false;
    confetti(round.css);
    setMessage(reason === 'parent' ? 'Found it! ⭐ (grown-up)' : 'Found it! ⭐');
    await playClip('win_' + round.key);
    if (token !== roundToken) return;
    if (S.sayBack && window.RetryFlow) {
      S.phase = 'sayback';
      $('celebrate').hidden = true;
      setMessage('Can you say "' + round.say + '"? · 跟著說「' + round.say + '」');
      setStatus('🎤 Your turn! Say "' + round.say + '"');
      try {
        sayCtrl = RetryFlow.ask({
          target: round.say,
          synonyms: round.syn || [],
          modelText: round.say + '! ... ' + round.say + '!',
          promptText: 'Can you say ' + round.say + '?',
        });
        await sayCtrl.promise;
      } catch (e) { logEvent('retryflow error ' + e); }
      sayCtrl = null;
      setStatus(null);
      if (token !== roundToken) return;
    } else {
      await new Promise((r) => setTimeout(r, 900));
    }
  } else {
    setMessage('Next one!');
  }
  if (token !== roundToken) return;
  $('celebrate').hidden = true;
  nextRound();
}
let sayCtrl = null;

async function giveHint() {
  const token = roundToken;
  const round = S.rounds[S.index];
  S.phase = 'hint';
  S.hinted = true;
  $('stage').classList.add('hinting');
  setMessage('Hint: hold it up in the middle box! · 提示：拿起來放在中間的框框裡');
  logEvent('hint ' + round.key);
  await playClip('hint_' + round.key);
  if (token !== roundToken) return;
  if (S.phase === 'hint') { S.phase = 'looking'; S.lookStart = performance.now(); }
}

async function finishGame() {
  S.phase = 'done';
  roundToken++;
  showPrompt(null);
  renderDots();
  setStatus(null);
  const n = S.found.filter(Boolean).length;
  $('doneStars').textContent = '⭐'.repeat(Math.max(1, n));
  $('donePanel').hidden = false;
  setMessage('All done! · 完成了！');
  confetti('#ffd166');
  logEvent('done ' + n);
  await playClip('finish');
}

// ---------------- detection loop ----------------
let lastLoop = 0;
let otherSpokenAt = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (now - lastLoop < 90) return;
  lastLoop = now;
  const active = S.phase === 'looking' || S.phase === 'hint';
  if (!active) { drawOverlay(null); return; }
  const round = S.rounds[S.index];
  let match = false, other = null, objs = null;
  if (round.kind === 'color') {
    const frac = analyzeColors();
    S.lastColor = frac;
    const d = colorDecision(frac, round.key);
    match = d.match; other = d.other;
  } else {
    objs = detectObjects();
    S.lastObjects = objs;
    match = objectDecision(objs, round).match;
  }
  drawOverlay(objs);

  if (match) {
    S.lastSeen = now;
    if (!S.holdStart) S.holdStart = now;
    setRing((now - S.holdStart) / STABLE_MS);
    $('guide').classList.add('seen');
    setStatus('👀 I see it! Hold still…');
    if (now - S.holdStart >= STABLE_MS) { succeed('detected'); return; }
  } else {
    if (S.holdStart && now - S.lastSeen > GRACE_MS) { S.holdStart = 0; setRing(0); }
    $('guide').classList.toggle('seen', !!S.holdStart);
    if (other) {
      setStatus(ROUNDS[other].emoji + ' I see ' + other + '!');
      if (other !== S.lastOtherColor && now - otherSpokenAt > 6000 && !S.holdStart) {
        S.lastOtherColor = other; otherSpokenAt = now;
        // gentle feedback naming the other color, without failing the round
        playClip('see_' + other);
      }
    } else {
      S.lastOtherColor = null;
      setStatus(round.kind === 'object' && S.detectorState === 'loading' ? '⏳ loading…' : '🔍 Looking…');
    }
  }

  if (S.phase === 'looking' && !S.hinted && now - S.lookStart > HINT_MS && !S.holdStart) giveHint();
  updateDebug();
}

// Debug overlay: object boxes (drawn mirrored with the video when the stage is mirrored).
const overlay = $('overlay');
function drawOverlay(objs) {
  const ctx = overlay.getContext('2d');
  if (overlay.width !== overlay.clientWidth || overlay.height !== overlay.clientHeight) { overlay.width = overlay.clientWidth; overlay.height = overlay.clientHeight; }
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!objs || !debugOn) return;
  ctx.lineWidth = 3; ctx.font = 'bold 16px sans-serif';
  for (const o of objs) {
    ctx.strokeStyle = inGuide(o) ? '#7CFC9A' : '#ffd166';
    ctx.strokeRect(o.x * overlay.width, o.y * overlay.height, o.w * overlay.width, o.h * overlay.height);
    ctx.fillStyle = ctx.strokeStyle;
    // text is mirrored too when the canvas is flipped; acceptable for a debug view
    ctx.fillText(o.label + ' ' + o.score.toFixed(2), o.x * overlay.width + 4, o.y * overlay.height + 18);
  }
}

let debugOn = params.get('debug') === '1';
function updateDebug() {
  const el = $('debug');
  el.hidden = !debugOn;
  if (!debugOn) return;
  const r = S.rounds[S.index];
  let t = 'phase: ' + S.phase + '\nround: ' + (r ? r.key : '-') + ' (' + S.mode + ')\ndetector: ' + S.detectorState + (S.detectorError ? ' ' + S.detectorError : '') + '\n';
  if (S.lastColor) t += COLOR_KEYS.map((k) => k + ' ' + (S.lastColor[k] * 100).toFixed(0) + '%').join('  ') + '\n';
  if (S.lastObjects && S.lastObjects.length) t += S.lastObjects.map((o) => o.label + ' ' + o.score.toFixed(2) + (inGuide(o) ? ' [in box]' : '')).join('\n') + '\n';
  t += S.log.slice(-6).join('\n');
  el.textContent = t;
}
setInterval(() => { if (debugOn && !['looking', 'hint'].includes(S.phase)) updateDebug(); }, 500);

// ---------------- controls ----------------
document.querySelectorAll('.mode').forEach((b) => {
  b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    document.querySelectorAll('.mode').forEach((x) => x.classList.toggle('on', x === b));
  });
});
try {
  const prefs = JSON.parse(localStorage.getItem('tsb_show_me_prefs') || 'null');
  if (prefs) {
    if (prefs.mode) { S.mode = prefs.mode; document.querySelectorAll('.mode').forEach((x) => x.classList.toggle('on', x.dataset.mode === S.mode)); }
    $('sayBack').checked = prefs.sayBack !== false;
  }
} catch (e) {}
if (params.get('mode') && ['colors', 'objects', 'mix'].includes(params.get('mode'))) {
  S.mode = params.get('mode');
  document.querySelectorAll('.mode').forEach((x) => x.classList.toggle('on', x.dataset.mode === S.mode));
}

$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', () => { $('donePanel').hidden = true; startGame(); });
$('flipBtn').addEventListener('click', async () => {
  S.facing = S.facing === 'user' ? 'environment' : 'user';
  try { await openCamera(); } catch (e) { setMessage('Could not switch camera.'); }
});

document.addEventListener('keydown', (e) => {
  if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (S.phase === 'sayback' && sayCtrl) { sayCtrl.skip(); }
    else succeed('parent');
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    if (S.phase === 'sayback' && sayCtrl) { sayCtrl.skip(); }
    else if (['looking', 'hint', 'asking'].includes(S.phase)) succeed('skipped');
  } else if (e.key === 'd' || e.key === 'D') {
    debugOn = !debugOn; updateDebug();
  }
});

if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
  $('startNote').textContent = 'This browser cannot use the camera here. · 這個瀏覽器無法使用攝影機';
}

requestAnimationFrame(loop);

// Test hooks
window.ShowMe = {
  state() {
    const r = S.rounds[S.index];
    return { phase: S.phase, mode: S.mode, index: S.index, round: r ? r.key : null, rounds: S.rounds.map((x) => x.key),
      found: S.found.slice(), detector: S.detectorState, detectorError: S.detectorError, color: S.lastColor, objects: S.lastObjects,
      holdMs: S.holdStart ? performance.now() - S.holdStart : 0, hinted: S.hinted, log: S.log.slice() };
  },
  classifyPixel, colorDecision, analyzeColors,
  succeed, nextRound,
};
