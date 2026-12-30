// Move Along with Sunny: gesture checkpoints with on-device pose detection (MediaPipe Tasks, lite model).
import { PoseLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';

const G = window.MoveAlongGestures;
const MP_VERSION = '0.10.21';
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
  phase: 'idle', // idle | loading | framing | demo | waiting | success | done | nocam
  landmarker: null, modelError: null, stream: null,
  idx: 0, detector: null, waitStart: 0, hints: 0, lastFrameT: 0,
  results: [], framingOkSince: 0, framingStart: 0, lastSpoken: 0, lastFrameState: '',
  debug: false, lastFeatures: null, lastResult: null, fps: 0
};
window.__moveAlong = state; // for tests

function audio(name) {
  return new Promise((resolve) => {
    const a = new Audio('audio/' + name + '.mp3');
    a.onended = resolve; a.onerror = resolve;
    a.play().catch(resolve);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  $('stars').innerHTML = G.MOVES.map((m, i) => '<span class="' + (state.results[i] ? 'on' : '') + '" title="' + m.prompt + '">' + STAR[m.id] + '</span>').join('');
}
function setFound(s, text) {
  $('found').dataset.state = s;
  $('foundText').textContent = text;
}
function setRing(p, done) {
  $('ringFg').style.strokeDashoffset = String(289 * (1 - Math.max(0, Math.min(1, p))));
  $('ring').classList.toggle('done', !!done);
}

async function loadModel() {
  if (state.landmarker) return state.landmarker;
  const files = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION + '/wasm');
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO', numPoses: 3,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
  });
  try { state.landmarker = await PoseLandmarker.createFromOptions(files, opts('GPU')); }
  catch (e) { state.landmarker = await PoseLandmarker.createFromOptions(files, opts('CPU')); }
  return state.landmarker;
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
  });
  state.stream = stream;
  video.srcObject = stream;
  await video.play();
  $('camMsg').classList.add('hide');
}

async function onStart() {
  $('startBtn').hidden = true;
  state.phase = 'loading';
  state.results = [];
  renderStars();
  setCue('Getting ready…', '準備中…');
  const camP = startCamera().then(() => true, (e) => { state.camError = String(e && e.name || e); return false; });
  const modelP = loadModel().then(() => true, (e) => { state.modelError = String(e); return false; });
  const introP = audio('intro');
  const [camOk, modelOk] = await Promise.all([camP, modelP]);
  await introP;
  if (!camOk) {
    state.phase = 'nocam';
    $('camMsg').classList.remove('hide');
    $('camMsg').innerHTML = '📷 No camera found.<br>Grown-ups can still play with <kbd>Space</kbd>.<span lang="zh-Hant">找不到相機，大人可用空白鍵進行。</span>';
  }
  if (!modelOk && camOk) {
    $('camMsg').classList.remove('hide');
    $('camMsg').innerHTML = 'The move detector could not load.<br>Grown-ups can play with <kbd>Space</kbd>.';
  }
  requestAnimationFrame(loop);
  if (camOk && modelOk) await framing();
  state.idx = 0;
  nextMove();
}

async function framing() {
  state.phase = 'framing';
  state.framingStart = performance.now();
  state.framingOkSince = 0;
  setSunny('wave');
  setCue('Stand where you can see your whole body.', '站在鏡頭看得到全身的地方。');
  let lastNag = performance.now();
  while (state.phase === 'framing') {
    const now = performance.now();
    if (state.framingOkSince && now - state.framingOkSince > 1200) break;
    if (now - state.framingStart > 14000) break; // don't block the fun
    if (now - lastNag > 8000 && !state.framingOkSince) {
      lastNag = now;
      const fs = state.lastFrameState;
      audio(fs === 'close' ? 'back' : 'closer');
    }
    await sleep(100);
  }
  if (state.phase !== 'framing') return;
  if (state.framingOkSince) await audio('found');
}

async function nextMove() {
  if (state.idx >= G.MOVES.length) return finish();
  const m = G.MOVES[state.idx];
  state.phase = 'demo';
  state.detector = new G.Detector(m.id);
  setRing(0, false);
  setSunny(m.id);
  setCue(m.prompt, ZH[m.id]);
  await audio('p_' + m.id);
  if (state.phase !== 'demo') return;
  await sleep(900); // let the child watch Sunny
  if (state.phase !== 'demo') return;
  state.phase = 'waiting';
  state.waitStart = performance.now();
  state.hints = 0;
}

async function succeed(how) {
  if (state.phase !== 'waiting' && state.phase !== 'demo') return;
  const m = G.MOVES[state.idx];
  state.phase = 'success';
  state.results[state.idx] = how;
  renderStars();
  setRing(1, true);
  setSunny(m.id, true);
  setCue(m.say, '太棒了！', true);
  await audio('s_' + m.id);
  await sleep(300);
  if (state.phase !== 'success') return;
  state.idx++;
  nextMove();
}

function skip() {
  if (state.phase === 'framing') { state.phase = 'framing-skip'; return; }
  if (state.phase !== 'waiting' && state.phase !== 'demo') return;
  state.results[state.idx] = 'skipped';
  state.phase = 'success';
  state.idx++;
  renderStars();
  nextMove();
}

async function finish() {
  state.phase = 'done';
  setSunny('hands_up', true);
  setCue('Hooray! You did all the moves!', '全部完成，太棒了！', true);
  setRing(0, false);
  await audio('end');
  $('startBtn').hidden = false;
  $('startBtn').innerHTML = '↻ Play again <span lang="zh-Hant">再玩一次</span>';
  state.phase = 'idle';
  setSunny('idle');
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
  requestAnimationFrame(loop);
  if (!state.landmarker || video.readyState < 2) return;
  if (now - lastDetect < 50) return; // ~20 fps is plenty
  lastDetect = now;
  if (video.videoWidth && overlay.width !== video.videoWidth) { overlay.width = video.videoWidth; overlay.height = video.videoHeight; }
  let res;
  try { res = state.landmarker.detectForVideo(video, now); } catch (e) { return; }
  frames++;
  if (now - fpsT > 1000) { state.fps = frames; frames = 0; fpsT = now; }
  const aspect = video.videoWidth / video.videoHeight || 4 / 3;
  const pose = G.pickPerson(res.landmarks, aspect);
  const f = G.features(pose, aspect);
  const fs = G.framing(f);
  state.lastFeatures = f;
  state.lastFrameState = fs;
  if (fs === 'ok') setFound('ok', 'I can see you! 看到你了');
  else if (fs === 'close') setFound('adjust', 'Step back a little 請站遠一點');
  else if (fs === 'far') setFound('adjust', 'Come a little closer 請靠近一點');
  else setFound('none', 'Looking for you… 找找你在哪');
  if (state.phase === 'framing') {
    if (fs === 'ok') { if (!state.framingOkSince) state.framingOkSince = now; }
    else state.framingOkSince = 0;
    $('frameHint').classList.toggle('ok', fs === 'ok');
  }

  let matched = false;
  if (state.phase === 'waiting' && state.detector) {
    const r = state.detector.update(f, now);
    state.lastResult = r;
    matched = r.matched;
    setRing(r.progress, r.done);
    if (r.done) succeed('camera');
    else {
      const waited = now - state.waitStart;
      if (waited > HINT_AFTER_MS * (state.hints + 1) && state.hints < 3) {
        state.hints++;
        const m = G.MOVES[state.idx];
        setSunny(m.id);
        audio('h_' + m.id);
      }
    }
  }
  drawPose(pose, matched);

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
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (state.phase === 'idle' && !$('startBtn').hidden) { onStart(); return; }
    if (state.phase === 'framing') { state.framingOkSince = performance.now() - 5000; return; }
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
