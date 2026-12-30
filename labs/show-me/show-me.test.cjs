// node --test labs/show-me/show-me.test.cjs — no camera, network or audio needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('./show-me.js'), 'utf8')
  .replace("import(MP_BASE + '/vision_bundle.mjs')", 'loadVision()');
const flush = () => new Promise(resolve => setImmediate(resolve));

function game({ mode = 'colors', camera, interrupted, loadVision = () => Promise.reject(Error('offline')) } = {}) {
  const elements = new Map(), frames = new Map(), timers = new Map(), tracks = [];
  let id = 0, now = 1000, cancelled = false;
  const canvas = { clearRect() {}, drawImage() {}, getImageData: () => ({ data: [255, 0, 0, 255] }) };
  function element(id) {
    if (!elements.has(id)) elements.set(id, Object.assign(new EventTarget(), {
      style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {},
      currentTime: 0, readyState: 4, videoWidth: 640, videoHeight: 480,
      getContext: () => canvas, async play() {}, pause() {}
    }));
    return elements.get(id);
  }
  const doc = Object.assign(element('document'), {
    getElementById: element, querySelectorAll: () => [], createElement: () => element(Symbol())
  });
  function stream() {
    const track = { live: true, stop() { this.live = false; } };
    tracks.push(track);
    return { getTracks: () => [track] };
  }
  const win = Object.assign(new EventTarget(), {
    document: doc, location: { search: '?order=fixed&mode=' + mode }, URLSearchParams, loadVision,
    navigator: { mediaDevices: { getUserMedia: camera || stream } },
    performance: { now: () => now },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(n) { frames.delete(n); },
    setTimeout(fn, ms) { timers.set(++id, { fn, end: now + ms }); return id; },
    clearTimeout(n) { timers.delete(n); },
    Audio: class {
      constructor(src) { this.src = src; }
      pause() {}
      async play() {
        if (!interrupted || !this.src.includes('ask_red')) queueMicrotask(() => this.onended?.());
      }
    },
    RetryFlow: { ask() {
      let finish;
      const promise = new Promise(resolve => { finish = resolve; });
      return { promise, skip: finish, cancel() { cancelled = true; finish(); } };
    } }
  });
  win.window = win;
  vm.runInNewContext(source, win);
  async function frame(ms = 100, fresh = true) {
    now += ms;
    if (fresh) element('cam').currentTime += ms / 1000;
    for (const [k, t] of timers) if (t.end <= now) { timers.delete(k); t.fn(); }
    const due = [...frames.values()];
    frames.clear();
    due.forEach(fn => fn(now));
    await flush();
  }
  function stopped() {
    assert.equal(tracks.filter(t => t.live).length, 0);
    assert.equal(element('cam').srcObject, null);
    assert.equal(frames.size, 0);
  }
  const click = async id => { element(id).dispatchEvent(new Event('click')); await flush(); };
  const key = async key => { doc.dispatchEvent(Object.assign(new Event('keydown'), { key, code: key })); await flush(); };
  return { state: win.ShowMe.state, stream, frames, frame, stopped, key, win, doc, element, click, cancelled: () => cancelled };
}

test('fresh frames must hold for 700 ms, done/replay release every track and frame', async () => {
  const g = game();
  await g.click('startBtn');
  await g.frame();
  await g.frame(3000);
  assert.equal(g.state().found[0], false);
  for (let i = 0; i < 10; i++) await g.frame(100, false);
  assert.equal(g.state().found[0], false);
  for (let i = 0; i < 7; i++) await g.frame();
  assert.equal(g.state().found[0], false);
  await g.frame();
  assert.equal(g.state().found[0], true);
  await g.frame(1000);
  for (let i = 0; i < 3; i++) await g.key('ArrowRight');
  assert.equal(g.state().phase, 'done');
  g.stopped();
  await g.click('againBtn');
  assert.equal(g.frames.size, 1);
  for (let i = 0; i < 4; i++) await g.key('ArrowRight');
  assert.equal(g.state().phase, 'done');
  g.stopped();
});

test('Space interrupts a prompt, stale timer cannot reopen detection and touch skips say-back', async () => {
  const g = game({ interrupted: true });
  g.element('sayBack').checked = true;
  await g.click('startBtn');
  assert.equal(g.state().phase, 'asking');
  await g.key('Space');
  assert.equal(g.state().phase, 'sayback');
  await g.frame(16000);
  assert.equal(g.state().phase, 'sayback');
  await g.click('parentHelp');
  assert.equal(g.state().round, 'blue');
  await g.key('Space');
  g.doc.hidden = true;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(g.cancelled(), true);
  g.stopped();
  g.doc.hidden = false;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  await g.frame();
  g.stopped();
  await g.click('resumeBtn');
  assert.equal(g.state().round, 'yellow');
  assert.equal(g.frames.size, 1);
});

test('permission resolving after pagehide cannot reopen a camera', async () => {
  let grant;
  const g = game({ camera: () => new Promise(resolve => { grant = resolve; }) });
  await g.click('startBtn');
  g.win.dispatchEvent(new Event('pagehide'));
  grant(g.stream());
  await flush();
  g.stopped();
  assert.equal(g.state().phase, 'paused');
});

for (const timeout of [false, true]) {
  test('detector ' + (timeout ? 'timeout' : 'failure') + ' switches to colors with parent touch approval', async () => {
    const g = game({ mode: 'objects', loadVision: timeout ? () => new Promise(() => {}) : undefined });
    await g.click('startBtn');
    if (timeout) await g.frame(12000);
    assert.deepEqual([...g.state().rounds], ['red', 'blue', 'yellow', 'green']);
    assert.equal(g.element('fallbackNote').hidden, false);
    assert.equal(g.element('parentHelp').hidden, false);
    await g.click('parentHelp');
    assert.equal(g.state().found[0], true);
  });
}

test('mixed mode retains completed colors and finishes if detection is unavailable', async () => {
  const g = game({ mode: 'mix' });
  await g.click('startBtn');
  await g.click('parentHelp');
  await g.frame(1000);
  for (let i = 0; i < 3; i++) await g.key('ArrowRight');
  assert.equal(g.state().phase, 'done');
  assert.deepEqual([...g.state().found], [true, false, false, false]);
  g.stopped();
});

function vision(createFromOptions) {
  return { FilesetResolver: { async forVisionTasks() { return {}; } }, ObjectDetector: { createFromOptions } };
}

test('successful toy detection, replay shares the model and pagehide closes it', async () => {
  let loads = 0, closed = 0;
  const g = game({ mode: 'objects', loadVision: () => vision(async () => {
    loads++;
    return {
      close() { closed++; },
      detectForVideo: () => ({ detections: [{
        categories: [{ categoryName: 'car', score: .95 }],
        boundingBox: { originX: 240, originY: 160, width: 160, height: 160 }
      }] })
    };
  }) });
  await g.click('startBtn');
  assert.equal(g.state().round, 'car');
  for (let i = 0; i < 8; i++) await g.frame();
  assert.equal(g.state().found[0], true);
  await g.frame(1000);
  for (let i = 0; i < 4; i++) await g.key('ArrowRight');
  g.stopped();
  await g.click('againBtn');
  assert.equal(loads, 1);
  g.win.dispatchEvent(new Event('pagehide'));
  assert.equal(closed, 1);
  g.stopped();
});

test('a late model closes without restarting detection after pagehide', async () => {
  let ready, closed = 0;
  const g = game({ mode: 'objects', loadVision: () => vision(() => new Promise(resolve => { ready = resolve; })) });
  await g.click('startBtn');
  g.win.dispatchEvent(new Event('pagehide'));
  ready({ close() { closed++; } });
  await flush();
  assert.equal(closed, 1);
  assert.equal(g.state().phase, 'paused');
  g.stopped();
});

test('Show Me logs fallback and found/skip/parent outcomes without frame data', async () => {
  const g = game({mode: 'objects'});
  const events = require('../analytics-fixture.cjs')(g.win, 'show-me');
  g.element('sayBack').checked = false;
  await g.click('startBtn');
  for (let i = 0; i < 8; i++) await g.frame();
  await g.frame(1000);
  await g.key('ArrowRight');
  await g.click('parentHelp');
  await g.frame(1000);
  await g.key('ArrowRight');
  const results = events('show_me').filter(e => e.action !== 'start');
  assert.deepEqual(results.map(e => [e.action, e.target, e.found_count]), [
    ['fallback', 'car', 0], ['found', 'red', 1], ['skipped', 'blue', 1],
    ['parent', 'yellow', 2], ['skipped', 'green', 2], ['complete', undefined, 2]
  ]);
  assert.equal(results[0].reason, 'model');
  assert.equal(results[1].round, 1);
  assert.equal(results[1].elapsed_ms, 800);
  assert.equal(results[1].say_back, false);
  assert.doesNotMatch(JSON.stringify(results), /data:image|videoWidth|canvas|srcObject|landmarks/i);
  g.stopped();
});
