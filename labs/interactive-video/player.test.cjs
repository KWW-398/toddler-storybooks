// node --test labs/interactive-video/player.test.cjs — no network or mic.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = file => require('node:fs').readFileSync(require.resolve('./' + file), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function video({ youtube = true, blocked = false, delayPause = false } = {}) {
  const elements = new Map(), timers = new Map();
  let id = 0, now = 0, player, active = 0, lastAsk;
  function element(key) {
    if (!elements.has(key)) elements.set(key, Object.assign(new EventTarget(), {
      style: { setProperty() {} }, classList: { remove() {}, toggle() {} },
      setAttribute() {}, removeAttribute() {}, appendChild(el) { this.children.push(el); },
      replaceChildren() { this.children = []; }, children: [], readyState: 4, currentTime: 0,
      pause() { this.paused = true; },
      async play() { this.paused = false; this.dispatchEvent(new Event('play')); }
    }));
    return elements.get(key);
  }
  const doc = Object.assign(element('document'), {
    getElementById: element, createElement: () => element(Symbol()), querySelectorAll: () => [], head: element('head')
  });
  function timer(fn, ms, repeat) {
    timers.set(++id, { fn, end: now + ms, repeat: repeat && ms });
    return id;
  }
  const win = Object.assign(new EventTarget(), {
    document: doc, location: { search: youtube ? '' : '?episode=test' }, URLSearchParams,
    performance: { now: () => now },
    setTimeout: (fn, ms) => timer(fn, ms), setInterval: (fn, ms) => timer(fn, ms, true),
    clearTimeout: key => timers.delete(key), clearInterval: key => timers.delete(key),
    RetryFlow: { ask(options) {
      active++;
      lastAsk = options;
      function finish(outcome) { active--; options.onResult({ outcome }); }
      return { skip() { finish('skipped'); }, approve() { finish('parent'); }, cancel() { active--; } };
    } }
  });
  win.window = win;
  function enable() {
    win.YT = { Player: class {
      constructor(holder, config) {
        player = this;
        this.events = config.events;
        this.state = 2;
        queueMicrotask(() => this.events.onReady());
      }
      getCurrentTime() { return this.time; }
      getPlayerState() { return this.state; }
      seekTo(t) { this.time = t; }
      playVideo() { this.state = 1; this.events.onStateChange({ data: 1 }); }
      pauseVideo() { if (!delayPause) { this.state = 2; this.events.onStateChange({ data: 2 }); } }
      destroy() { this.destroyed = true; }
    } };
  }
  if (youtube && !blocked) enable();
  vm.createContext(win);
  for (const file of ['episode-rachel.js', 'episode-test.js', 'player.js']) vm.runInContext(source(file), win);
  const app = win.InteractiveVideo;
  function advance(ms = 100) {
    for (const end = now + ms; now < end;) {
      now += 100;
      for (const [key, t] of timers) if (t.end <= now) {
        if (t.repeat) t.end += t.repeat;
        else timers.delete(key);
        t.fn();
      }
    }
  }
  const click = async id => { element(id).dispatchEvent(new Event('click')); await flush(); };
  async function first() {
    await click('startBtn');
    app.seek(youtube ? 1019.6 : 4);
    advance();
  }
  return { app, click, first, advance, element, win, doc, enable, state: app.state, timers,
    active: () => active, player: () => player, ask: () => lastAsk };
}

test('only Start contacts YouTube, script errors and timeouts allow a fresh attempt', async () => {
  const v = video({ blocked: true });
  assert.equal(v.app.adapter(), null);
  assert.equal(v.doc.head.children.length, 0);
  await v.click('startBtn');
  assert.equal(v.doc.head.children.length, 1);
  v.doc.head.children[0].onerror();
  await flush();
  assert.equal(v.state().phase, 'idle');
  assert.equal(v.element('startLayer').hidden, false);
  await v.click('startBtn');
  const lateReady = v.win.onYouTubeIframeAPIReady;
  v.advance(16000);
  assert.equal(v.element('startLayer').hidden, false);
  assert.equal(v.element('startError').hidden, false);
  v.enable();
  lateReady();
  await flush();
  assert.equal(v.player(), undefined);
  await v.first();
  assert.equal(v.active(), 1);
  v.player().events.onError({ data: 150 });
  assert.equal(v.player().destroyed, true);
  assert.equal(v.active(), 0);
  assert.equal(v.state().phase, 'idle');
});

test('waits for actual pause and cancels immediately on native Play, ignoring late recognition', async () => {
  const v = video({ delayPause: true });
  await v.first();
  assert.equal(v.state().phase, 'pausing');
  assert.equal(v.active(), 0);
  v.player().state = 2;
  v.advance();
  assert.equal(v.active(), 1);
  v.player().playVideo();
  assert.equal(v.active(), 0);
  assert.equal(v.app.controller(), null);
  assert.equal(v.state().cueVisible, false);
  v.ask().onResult({ outcome: 'matched' });
  assert.deepEqual(Array.from(v.state().results, r => r.outcome), ['skipped']);
  v.player().time += 0.2;
  v.advance();
  assert.equal(v.state().phase, 'playing');
});

for (const event of ['visibilitychange', 'pagehide']) {
  test(event + ' during a question stops listening and polling until Continue', async () => {
    const v = video();
    await v.first();
    assert.equal(v.active(), 1);
    if (event === 'visibilitychange') { v.doc.hidden = true; v.doc.dispatchEvent(new Event(event)); }
    else v.win.dispatchEvent(new Event(event));
    assert.equal(v.state().phase, 'paused');
    assert.equal(v.active(), 0);
    assert.equal(v.timers.size, 0);
    v.doc.hidden = false;
    v.doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(v.state().phase, 'paused');
    await v.click('startBtn');
    v.player().time += 0.1;
    v.advance();
    assert.equal(v.state().phase, 'playing');
  });
}

test('touch skip cannot claim playback on a frozen clock, then Continue recovers', async () => {
  const v = video();
  await v.first();
  assert.equal(v.element('skipQuestion').hidden, false);
  await v.click('skipQuestion');
  assert.equal(v.active(), 0);
  v.advance(1000);
  assert.equal(v.state().phase, 'resuming');
  v.advance(4000);
  assert.equal(v.state().phase, 'paused');
  assert.equal(v.element('startLayer').hidden, false);
  await v.click('startBtn');
  v.player().time += 0.2;
  v.advance();
  assert.equal(v.state().phase, 'playing');
});

test('MP4 handles rejected playback, checkpoints, explicit resumeAt, end and replay', async () => {
  const v = video({ youtube: false });
  await v.first();
  assert.equal(v.active(), 1);
  const el = v.app.adapter().el;
  const play = el.play;
  el.play = async function () { throw Error('blocked'); };
  await v.click('skipQuestion');
  assert.equal(v.state().phase, 'paused');
  el.play = play;
  await v.click('startBtn');
  v.app.seek(10);
  v.advance();
  assert.equal(v.state().phase, 'question');
  v.app.controller().approve();
  v.app.seek(16);
  v.advance();
  v.app.controller().approve();
  assert.equal(v.state().time, 18);
  v.app.seek(26);
  v.advance();
  assert.equal(v.state().phase, 'ended');
  assert.equal(v.timers.size, 0);
  await v.click('replayBtn');
  assert.equal(v.state().time, 0);
  assert.ok(v.state().done.every(done => !done));
});

test('scrubbing backwards from a question interrupts listening and re-arms the question', async () => {
  const v = video();
  await v.first();
  v.app.seek(1000);
  v.player().playVideo();
  v.advance();
  assert.equal(v.active(), 0);
  assert.equal(v.state().done[0], false);
  v.player().time += 0.2;
  v.advance();
  assert.equal(v.state().phase, 'playing');
  v.app.seek(1019.6);
  v.advance();
  assert.equal(v.active(), 1);
});

test('pagehide during API load clears the timeout and ignores the stale callback', async () => {
  const v = video({ blocked: true });
  await v.click('startBtn');
  const lateReady = v.win.onYouTubeIframeAPIReady;
  v.win.dispatchEvent(new Event('pagehide'));
  assert.equal(v.timers.size, 0);
  v.enable();
  lateReady();
  await flush();
  assert.equal(v.player(), undefined);
  assert.equal(v.state().phase, 'idle');
});

test('checkpoint telemetry includes question, parent result and interruption', async () => {
  const v = video({youtube: false});
  const events = require('../analytics-fixture.cjs')(v.win, 'interactive-video');
  await v.first();
  await v.click('skipQuestion');
  const records = events('video_checkpoint');
  assert.deepEqual(records.map(p => [p.story_id, p.checkpoint, p.target, p.action, p.outcome]), [
    ['interactive-video-test', 1, 'blue', 'open', undefined],
    ['interactive-video-test', 1, 'blue', 'result', 'skipped']
  ]);
  assert.equal(records[0].position_ms, 4000);
  const yt = video();
  const ytEvents = require('../analytics-fixture.cjs')(yt.win, 'interactive-video');
  await yt.first();
  yt.player().playVideo();
  assert.equal(ytEvents('video_checkpoint').at(-1).action, 'interrupted');
  assert.equal(yt.active(), 0);
});
