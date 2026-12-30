// Run with node --test labs/move-along/app.test.cjs. No devices or network.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('./app.js'), 'utf8');
const G = require('./gestures.js');
const flush = () => new Promise(resolve => setImmediate(resolve));

function game({ camera, noModel, videoError } = {}) {
  let now = 1000, nextId = 0, models = 0, voice;
  const timers = new Map(), frames = new Map(), elements = new Map(), tracks = [];
  const canvas = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {} };
  function element(id) {
    if (!elements.has(id)) elements.set(id, Object.assign(new EventTarget(), {
      style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
      videoWidth: 640, videoHeight: 480, readyState: 4, getContext: () => canvas,
      pause() {}, async play() { if (videoError) throw Error('Playback failed'); }
    }));
    return elements.get(id);
  }
  const doc = element('document');
  doc.getElementById = element;
  function stream() {
    const track = { live: true, stop() { this.live = false; } };
    tracks.push(track);
    return { getTracks: () => [track] };
  }
  const model = {
    poses: [], count: 0, closed: false,
    detectForVideo() { this.count++; return { landmarks: this.poses }; },
    close() { this.closed = true; }
  };
  const win = Object.assign(new EventTarget(), {
    document: doc, MoveAlongGestures: G, navigator: { mediaDevices: { getUserMedia: camera || stream } },
    FilesetResolver: { async forVisionTasks() { return {}; } },
    PoseLandmarker: { async createFromOptions() { models++; if (noModel) throw Error('Offline'); return model; } },
    Audio: class { constructor() { voice = this; } async play() {} pause() {} },
    setTimeout(fn, ms) { timers.set(++nextId, { fn, at: now + ms }); return nextId; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) { frames.set(++nextId, fn); return nextId; },
    cancelAnimationFrame(id) { frames.delete(id); }
  });
  win.window = win;
  vm.runInNewContext(source, win);
  function advance(ms) {
    const end = now + ms;
    for (;;) {
      const first = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!first || first[1].at > end) break;
      timers.delete(first[0]);
      now = first[1].at;
      first[1].fn();
    }
    now = end;
  }
  function frame() {
    advance(50);
    const due = [...frames.values()];
    frames.clear();
    due.forEach(fn => fn(now));
  }
  const click = id => element(id).dispatchEvent(new Event('click'));
  const key = code => doc.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  function stopped() {
    assert.equal(tracks.filter(t => t.live).length, 0);
    assert.equal(element('cam').srcObject, null);
    assert.equal(frames.size, 0);
  }
  return { state: win.__moveAlong, model, models: () => models, stream, win, doc, frame, voice,
    advance, frames, timers, stopped, click, key, element, start: async () => { click('startBtn'); await flush(); } };
}

test('concurrent preload, finish and replay use one model and release each stream and loop', async () => {
  const g = game();
  for (let i = 0; i < 2; i++) {
    await g.start();
    assert.equal(g.state.phase, 'framing');
    g.frame();
    assert.equal(g.model.count, i + 1);
    assert.equal(g.frames.size, 1);
    g.key('ArrowRight');
    for (const move of G.MOVES) g.key('ArrowRight');
    assert.equal(g.state.phase, 'idle');
    assert.ok(g.state.results.every(r => r === 'skipped'));
    assert.doesNotMatch(g.element('stars').innerHTML, /class="on"/);
    assert.equal(g.timers.size, 0);
    g.stopped();
  }
  assert.equal(g.models(), 1);
});

test('the final approved move releases the camera before the cheer ends', async () => {
  const g = game();
  await g.start();
  g.key('Space');
  for (const move of G.MOVES) {
    assert.equal(g.state.detector.move, move.id);
    g.key('Space');
    if (move === G.MOVES.at(-1)) g.stopped();
    g.voice.onended();
    g.advance(300);
  }
  assert.equal(g.state.phase, 'idle');
  assert.ok(g.state.results.every(r => r === 'parent-key'));
  g.stopped();
});

test('actual pose detection can finish a move while its spoken demo is playing', async () => {
  const g = game();
  const events = require('../analytics-fixture.cjs')(g.win, 'move-along');
  await g.start();
  g.key('ArrowRight');
  assert.equal(g.state.phase, 'demo');
  const stale = g.voice.onended;
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  pose[11] = { x: 0.42, y: 0.32 };
  pose[12] = { x: 0.58, y: 0.32 };
  pose[15].y = 0.12;
  g.model.poses = [pose];
  for (let i = 0; i < 11; i++) g.frame();
  assert.equal(g.state.results[0], 'camera');
  const detected = events('gesture').filter(e => e.action === 'detected');
  assert.equal(detected.length, 1);
  assert.equal(detected[0].gesture, 'hands_up');
  assert.equal(detected[0].during_demo, true);
  assert.equal(detected[0].manual, false);
  assert.doesNotMatch(JSON.stringify(detected), /poses|landmarks|data:image/);
  assert.match(g.element('stars').innerHTML, /class="on"/);
  stale();
  g.advance(1000);
  assert.equal(g.state.phase, 'success');
  g.doc.hidden = true;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  g.stopped();
  assert.equal(g.timers.size, 0);
  assert.equal(g.state.phase, 'idle');
});

test('pagehide releases a late camera grant and disposes the model', async () => {
  let grant;
  const g = game({ camera: () => new Promise(resolve => { grant = resolve; }) });
  await g.start();
  g.win.dispatchEvent(new Event('pagehide'));
  grant(g.stream());
  await flush();
  g.stopped();
  assert.equal(g.model.closed, true);
  assert.equal(g.state.phase, 'idle');
});

test('late permission after timeout cannot reactivate the camera', async () => {
  let grant;
  const g = game({ camera: () => new Promise(resolve => { grant = resolve; }) });
  await g.start();
  g.advance(15000);
  grant(g.stream());
  await flush();
  assert.equal(g.state.phase, 'demo');
  g.stopped();
});

for (const [reason, options] of [
  ['camera denied', { camera: async () => { throw Error('Denied'); } }],
  ['model unavailable', { noModel: true }],
  ['video rejected', { videoError: true }]
]) {
  test(reason + ' leaves no camera or loop and permits hints and parent controls', async () => {
    const g = game(options);
    await g.start();
    g.stopped();
    assert.equal(g.element('manual').hidden, false);
    g.voice.onended();
    g.advance(15900);
    assert.equal(g.state.hints, 1);
    assert.match(g.voice.src, /h_hands_up/);
    g.click('manualSkip');
    g.click('manualDone');
    assert.deepEqual([...g.state.results], ['skipped', 'parent-key']);
    g.stopped();
  });
}

test('gesture telemetry reports one missed window per hint, then parent and skip outcomes', async () => {
  const g = game({noModel: true});
  const events = require('../analytics-fixture.cjs')(g.win, 'move-along');
  await g.start();
  g.voice.onended();
  g.advance(16000);
  g.key('Space');
  g.voice.onended();
  g.advance(300);
  g.key('ArrowRight');
  const moves = events('gesture').filter(e => e.action !== 'start');
  assert.deepEqual(moves.map(e => [e.gesture, e.action, e.hints, e.manual]), [
    ['hands_up', 'missed', 1, true], ['hands_up', 'parent', 1, true], ['clap', 'skipped', 0, true]
  ]);
  assert.equal(moves[0].during_demo, false);
});
