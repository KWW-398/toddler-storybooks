// Move Along with Sunny: gesture checkpoints with on-device pose detection (MediaPipe Tasks, lite model).

const G = window.MoveAlongGestures;
const MP_VERSION = '0.10.21';
const MP_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const HINT_AFTER_MS = 15000;
const $ = (id) => document.getElementById(id);
const video = $('cam'), overlay = $('overlay'), octx = overlay.getContext('2d');

const ZH = {
  hands_up: '雙手舉高高！', clap: '拍拍手！', jump: '跳一跳！', wave: '揮揮手說哈囉！',
  touch_head: '摸摸頭！', airplane: '雙手張開像飛機！'
};
const STAR = { hands_up: '🙌', clap: '👏', jump: '⭐', wave: '👋', touch_head: '🙆', airplane: '✈️' };

const state = {
  phase: 'idle', // idle | loading | framing | found | demo | waiting | success
  landmarker: null, modelError: null, stream: null,
  idx: 0, detector: null, hints: 0, track: {},
  results: [], framingOkSince: 0, lastFrameState: '',
  debug: false, lastFeatures: null, lastResult: null, fps: 0
};
window.__moveAlong = state; // for tests

// Only one game, one pending transition and one spoken cue at a time.
let session = 0, raf = null, timer = null, audioTimer = null;
const voice = new Audio();
function silence() {
  clearTimeout(audioTimer);
  voice.onended = voice.onerror = null;
  voice.pause();
}
function audio(name, after) {
  silence();
  voice.src = 'audio/' + name + '.mp3';
  function end() {
    if (voice.onended !== end) return;
    silence();
    if (after) after();
  }
  voice.onended = voice.onerror = end;
  audioTimer = setTimeout(end, 8000); // stalled clip
  voice.play().catch(end);
}
function later(ms, fn) {
  clearTimeout(timer);
  timer = setTimeout(fn, ms);
}

function setCue(text, zh, success) {
  $('cue').textContent = text;
  $('cue').classList.toggle('success', !!success);
  $('cueZh').textContent = zh || '';
}
function setSunny(move, cheer) {
  $('sunny').dataset.move = move;
  $('sunny').classList.toggle('cheer', !!cheer);
}
function renderStars() {
  $('stars').innerHTML = G.MOVES.map((m, i) => '<span class="' + (state.results[i] && state.results[i] !== 'skipped' ? 'on' : '') + '" title="' + m.prompt + '">' + STAR[m.id] + '</span>').join('');
}
function setFound(s, text) {
  $('found').dataset.state = s;
  $('foundText').textContent = text;
}
function setRing(p, done) {
  $('ringFg').style.strokeDashoffset = String(289 * (1 - Math.max(0, Math.min(1, p))));
  $('ring').classList.toggle('done', !!done);
}

// Preload, Start and replay share in-flight work. Permit a retry on failure.
// Import lazily so the manual game still works when the CDN is blocked.
let modelPromise;
function loadModel() {
  if (!modelPromise) {
    const pending = createModel();
    modelPromise = pending;
    pending.catch(() => { if (modelPromise === pending) modelPromise = null; });
  }
  return modelPromise;
}
async function createModel() {
  const { FilesetResolver, PoseLandmarker } = window.PoseLandmarker && window.FilesetResolver
    ? window : await import(MP_BASE + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(MP_BASE + '/wasm');
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO', numPoses: 3,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
  });
  try { return await PoseLandmarker.createFromOptions(files, opts('GPU')); }
  catch (e) { return PoseLandmarker.createFromOptions(files, opts('CPU')); }
}

function stopCamera() {
  if (raf !== null) cancelAnimationFrame(raf);
  raf = null;
  if (state.stream) {
    state.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
    state.stream = null;
  }
  video.pause();
  video.srcObject = null;
  drawPose(null);
  state.track = {};
  state.lastFeatures = state.lastResult = null;
  state.lastFrameState = '';
  state.framingOkSince = 0;
  $('frameHint').classList.remove('ok');
  $('frameHint').hidden = true;
  setFound('off', 'Camera off 相機已關閉');
}
function stopGame() {
  session++;
  clearTimeout(timer);
  silence();
  stopCamera();
  state.phase = 'idle';
  state.detector = null;
  $('manual').hidden = true;
  $('camMsg').classList.remove('hide');
  $('camMsg').innerHTML = '📷 Camera off <span lang="zh-Hant">相機已關閉</span>';
  setSunny('idle');
  setRing(0, false);
  $('startBtn').hidden = false;
  $('startBtn').innerHTML = '↻ Play again <span lang="zh-Hant">再玩一次</span>';
}

async function startCamera(id) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
  });
  // getUserMedia can resolve long after hide, timeout or a new game.
  if (id !== session || state.phase !== 'loading') {
    stream.getTracks().forEach(track => track.stop());
    return;
  }
  state.stream = stream;
  stream.getTracks().forEach(track => { track.onended = () => {
    if (state.stream === stream) manualPlay();
  }; });
  video.srcObject = stream;
  await video.play();
}
function manualPlay() {
  stopCamera();
  $('manual').hidden = false;
  $('camMsg').classList.remove('hide');
  $('camMsg').innerHTML = 'Follow Sunny without the camera.<span lang="zh-Hant">相機或動作辨識無法使用，請跟著 Sunny 動一動，讓大人按完成。</span>';
  if (state.phase === 'loading' || state.phase === 'framing' || state.phase === 'found') nextMove();
}

async function onStart() {
  if (state.phase !== 'idle' || document.hidden) return;
  stopGame();
  const id = session;
  $('startBtn').hidden = true;
  state.phase = 'loading';
  state.idx = 0;
  state.results = [];
  state.camError = state.modelError = null;
  renderStars();
  setCue('Getting ready…', '準備中…');
  $('camMsg').innerHTML = '📷 Getting ready… <span lang="zh-Hant">正在準備相機…</span>';
  audio('intro');
  later(15000, manualPlay);
  try {
    const [model] = await Promise.all([loadModel(), startCamera(id)]);
    if (id !== session || state.phase !== 'loading') return;
    state.landmarker = model;
  } catch (e) {
    if (id !== session || state.phase !== 'loading') return;
    if (!modelPromise) state.modelError = String(e);
    else state.camError = String(e);
    manualPlay();
    return;
  }
  $('camMsg').classList.add('hide');
  $('frameHint').hidden = false;
  state.phase = 'framing';
  setSunny('wave');
  setCue('Stand in the middle so I can see you.', '請站在畫面中間，讓我看到你的全身。');
  later(8000, () => {
    if (!state.framingOkSince) audio(state.lastFrameState === 'close' ? 'back' : 'closer');
    later(6000, nextMove);
  });
  raf = requestAnimationFrame(loop);
}

function logMetric(method, ...args) {
  try {
    const a = window.Analytics;
    const sent = a && a[method](...args);
    if (sent && sent.catch) sent.catch(() => {});
  } catch (_) {}
}

let moveStarted = 0;
function logMove(action) {
  logMetric('track', 'gesture', {
    gesture: G.MOVES[state.idx].id, action, during_demo: state.phase === 'demo',
    hints: state.hints, manual: !state.stream, elapsed_ms: Date.now() - moveStarted
  });
}

function hint() {
  state.hints++;
  // One missed response per hint window, never one per camera frame.
  logMove('missed');
  audio('h_' + G.MOVES[state.idx].id);
  if (state.hints < 3) later(HINT_AFTER_MS, hint);
}
function nextMove() {
  clearTimeout(timer);
  if (state.idx >= G.MOVES.length) return finish();
  const m = G.MOVES[state.idx];
  state.phase = 'demo';
  state.hints = 0;
  moveStarted = Date.now();
  logMove('start');
  state.detector = new G.Detector(m.id);
  setRing(0, false);
  setSunny(m.id);
  setCue(m.prompt, ZH[m.id]);
  audio('p_' + m.id, () => later(900, () => {
    state.phase = 'waiting';
    later(HINT_AFTER_MS, hint);
  }));
}

function playing() { return state.phase === 'waiting' || state.phase === 'demo'; }
function succeed(how) {
  if (!playing()) return;
  clearTimeout(timer);
  const m = G.MOVES[state.idx];
  logMove(how === 'camera' ? 'detected' : 'parent');
  state.phase = 'success';
  state.results[state.idx] = how;
  if (state.idx === G.MOVES.length - 1) stopCamera(); // don't wait for the last cheer
  renderStars();
  setRing(1, true);
  setSunny(m.id, true);
  setCue(m.say, '太棒了！', true);
  audio('s_' + m.id, () => later(300, () => { state.idx++; nextMove(); }));
}

function skip() {
  if (state.phase === 'framing' || state.phase === 'found') return nextMove();
  if (!playing()) return;
  logMove('skipped');
  state.results[state.idx++] = 'skipped';
  renderStars();
  nextMove();
}

function finish() {
  stopGame();
  if (state.results.includes('skipped')) {
    setCue('All done!', '遊戲結束！');
  } else {
    setCue('Hooray! You did all the moves!', '全部完成，太棒了！', true);
    audio('end');
  }
}

// ---------- detection loop ----------
const CONNECTIONS = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[15,17],[16,18]];
function drawPose(lm, matched) {
  const w = overlay.width, h = overlay.height;
  octx.clearRect(0, 0, w, h);
  if (!lm) return;
  octx.lineWidth = Math.max(4, w / 120);
  octx.strokeStyle = matched ? 'rgba(80,230,140,.95)' : 'rgba(255,210,70,.9)';
  octx.lineCap = 'round';
  for (const [a, b] of CONNECTIONS) {
    if (!lm[a] || !lm[b]) continue;
    octx.beginPath(); octx.moveTo(lm[a].x * w, lm[a].y * h); octx.lineTo(lm[b].x * w, lm[b].y * h); octx.stroke();
  }
  octx.fillStyle = '#fff';
  for (const i of [0, 15, 16]) {
    if (!lm[i]) continue;
    octx.beginPath(); octx.arc(lm[i].x * w, lm[i].y * h, octx.lineWidth * 1.3, 0, Math.PI * 2); octx.fill();
  }
}

let lastDetect = 0, frames = 0, fpsT = 0;
function loop(now) {
  if (!state.stream) return;
  raf = requestAnimationFrame(loop);
  if (!state.landmarker || video.readyState < 2) return;
  if (now - lastDetect < 50) return; // ~20 fps is plenty
  lastDetect = now;
  if (video.videoWidth && (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight)) { overlay.width = video.videoWidth; overlay.height = video.videoHeight; }
  let res;
  try { res = state.landmarker.detectForVideo(video, now); }
  catch (e) { state.modelError = String(e); manualPlay(); return; }
  frames++;
  if (now - fpsT > 1000) { state.fps = frames; frames = 0; fpsT = now; }
  const aspect = video.videoWidth / video.videoHeight || 4 / 3;
  const previous = state.track.id;
  const pose = G.pickPerson(res.landmarks, aspect, state.track, now);
  if (state.detector && previous !== state.track.id) state.detector.reset();
  const f = G.features(pose, aspect);
  const fs = G.framing(f);
  state.lastFeatures = f;
  state.lastFrameState = fs;
  if (fs === 'ok') setFound('ok', 'I can see you! 看到你了');
  else if (fs === 'close') setFound('adjust', 'Step back a little 請站遠一點');
  else if (fs === 'far') setFound('adjust', 'Come a little closer 請靠近一點');
  else setFound('none', 'Looking for you… 找找你在哪');
  if (state.phase === 'framing') {
    if (fs !== 'ok') state.framingOkSince = 0;
    else if (!state.framingOkSince) state.framingOkSince = now;
    else if (now - state.framingOkSince >= 1200) {
      clearTimeout(timer);
      state.phase = 'found';
      audio('found', nextMove);
    }
    $('frameHint').classList.toggle('ok', fs === 'ok');
  }

  let matched = false;
  if (playing() && state.detector) {
    const r = state.detector.update(f, now);
    state.lastResult = r;
    matched = r.matched;
    setRing(r.progress, r.done);
    if (r.done) succeed('camera');
  }
  if (state.stream) drawPose(pose, matched);

  if (state.debug) {
    $('debug').textContent = JSON.stringify({
      phase: state.phase, move: G.MOVES[state.idx] && G.MOVES[state.idx].id, framing: fs, fps: state.fps,
      people: res.landmarks ? res.landmarks.length : 0, unit: f && +f.unit.toFixed(3),
      progress: state.lastResult && +state.lastResult.progress.toFixed(2), hints: state.hints,
      results: state.results, modelError: state.modelError, camError: state.camError
    }, null, 1);
  }
}

$('startBtn').addEventListener('click', onStart);
$('manualDone').addEventListener('click', () => succeed('parent-key'));
$('manualSkip').addEventListener('click', skip);
function onHide() {
  if (playing()) logMove('exit');
  if (state.phase !== 'idle') setCue('Play again?', '再玩一次？');
  stopGame();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) onHide(); });
window.addEventListener('pagehide', (e) => {
  onHide();
  if (!e.persisted && modelPromise) {
    modelPromise.then(model => model.close(), () => {});
    modelPromise = state.landmarker = null;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space') {
    if (e.target === $('manualDone') || e.target === $('manualSkip')) return;
    e.preventDefault();
    if (state.phase === 'idle' && !$('startBtn').hidden) { onStart(); return; }
    if (state.phase === 'framing' || state.phase === 'found') return nextMove();
    succeed('parent-key');
  } else if (e.code === 'ArrowRight') {
    e.preventDefault(); skip();
  } else if (e.key === 'd' || e.key === 'D') {
    state.debug = !state.debug; $('debug').hidden = !state.debug;
  }
});
renderStars();
// Preload the model so Start feels quick (no camera needed for this).
loadModel().catch((e) => { state.modelError = String(e); });
