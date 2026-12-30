// Node 20+, no network or devices. Drive the live AnalyserNode and song code
// with timestamped buffers. The acoustic tests never call simulateVad().
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const flush = () => new Promise(resolve => setImmediate(resolve));

function lab(sample = () => 0) {
  let now = 0, seq = 0, requests = 0;
  const timers = new Map(), ids = new Map(), tracks = [], saved = new Map();
  function schedule(fn, ms, repeat = false) {
    timers.set(++seq, { fn, ms, at: now + ms, repeat });
    return seq;
  }
  async function advance(ms) {
    const limit = now + ms;
    await flush();
    for (;;) {
      let next;
      for (const item of timers) {
        if (item[1].at <= limit && (!next || item[1].at < next[1].at)) next = item;
      }
      if (!next) break;
      const [id, t] = next;
      now = t.at;
      if (t.repeat) t.at += t.ms;
      else timers.delete(id);
      t.fn();
      await flush();
    }
    now = limit;
    await flush();
  }
  function element(tag) {
    return Object.assign(new EventTarget(), {
      tagName: tag.toUpperCase(), children: [], dataset: {}, style: { setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, removeAttribute() {}, remove() {},
      append(...children) { this.children.push(...children); },
      appendChild(el) { this.append(el); return el; },
      replaceChildren(...children) { this.children = children; },
      click() {
        if (!this.disabled) { this.onclick?.(); this.dispatchEvent(new Event('click')); }
      }
    });
  }
  function el(id) {
    if (!ids.has(id)) ids.set(id, element(id));
    return ids.get(id);
  }
  const doc = Object.assign(element('document'), {
    body: el('body'), createElement: element, getElementById: el, querySelectorAll: () => []
  });
  const stream = () => {
    const t = { live: true, stop() { this.live = false; } };
    tracks.push(t);
    return { getTracks: () => [t] };
  };
  const param = new Proxy({}, { get: () => () => {} });
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: param, frequency: param });
  class AudioContext {
    get currentTime() { return now / 1000; }
    get state() { return 'running'; }
    close() {}
    createMediaStreamSource = node;
    createGain = node;
    createDynamicsCompressor = node;
    createOscillator = node;
    createBufferSource = node;
    createBuffer = node;
    decodeAudioData(_, success) { success({ duration: 6 }); }
    createAnalyser() {
      return { getFloatTimeDomainData(buf) {
        for (let i = 0; i < buf.length; i++) buf[i] = sample(now, i);
      } };
    }
  }
  const c = vm.createContext({
    document: doc, Event, AudioContext, performance: { now: () => now },
    Date: class extends Date { static now() { return now; } },
    navigator: { mediaDevices: { async getUserMedia() { requests++; return stream(); } } },
    localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) },
    setTimeout: (f, ms = 0) => schedule(f, ms), clearTimeout: id => timers.delete(id),
    setInterval: (f, ms) => schedule(f, ms, true), clearInterval: id => timers.delete(id),
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, scrollTo() {},
    addEventListener() {}, dispatchEvent() {}, fetch: async () => ({ ok: true, arrayBuffer: async () => [] }),
    console: { error: e => { throw e; } }
  });
  c.window = c;
  const run = file => vm.runInContext(fs.readFileSync(require.resolve(file), 'utf8'), c, { filename: file });
  run('./retry-flow.js');
  return {
    c, advance, el, run, stream, requests: () => requests, live: () => tracks.filter(t => t.live).length,
    ask: (opt = {}) => c.RetryFlow.ask({ target: 'car', useTts: false, ...opt }),
    garden: () => JSON.parse(saved.get('wordGarden.v1') || '[]'),
    turns: () => JSON.parse(saved.get('wordGarden.turns.v1') || '[]')
  };
}

const wave = (ms, i, hz = 223) => Math.sin(2 * Math.PI * hz * (ms / 1000 + i / 48000));
function noise() {
  let seed = 87;
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2147483648 - 1) * 0.31;
}

for (const [name, sample] of [
  ['steady tone', (t, i) => 0.1 * wave(t, i)],
  ['late steady tone', (t, i) => t > 700 ? 0.45 * wave(t, i) : 0],
  ['continuous clipped tone', (t, i) => Math.sign(wave(t, i))],
  ['steady fan and constant television hum', (t, i) => 0.15 * wave(t, i, 120) + 0.06 * wave(t, i, 350)],
  ['broadband noise', noise()],
  ['step up in background noise and back down', ((random) =>
    t => random() * (t > 800 && t < 16800 ? 1 : 0.03))(noise())]
]) {
  test(name + ' never counts on any try', async () => {
    const b = lab(sample), tries = [];
    const turn = b.ask({ storyMode: true, onState(s) { if (s.phase === 'listening') tries.push(s.tryNumber); } });
    await b.advance(33000);
    assert.equal(turn.getState().settled, true);
    const r = await turn.promise;
    assert.deepEqual(tries, [1, 2, 3]);
    assert.equal(r.outcome, 'modeled');
    assert.equal(r.vadTriggered, false);
    assert.deepEqual(b.garden(), []);
    assert.equal(b.live(), 0);
  });
}

for (const [name, amps, start] of [
  ['a single early shout', [.21,.55,.8,.92,.88,.85,.67,.74,.46,.32,.21,.08], 600],
  ['a loud 120 ms syllable', [.32,.7,.46], 14000],
  ['an 80 ms saturated burst', [8,8], 14000],
  ['a softer modulated word', [.07,.14,.05,.11,.12,.06,.1,.05], 14000]
]) {
  test(name + ' passes by try three without recognition', async () => {
    const b = lab((t, i) => {
      const v = (amps[Math.floor((t - start) / 40)] || 0) * wave(t, i);
      return Math.max(-1, Math.min(1, v));
    });
    const turn = b.ask({ storyMode: true });
    await b.advance(26000);
    assert.equal(turn.getState().settled, true);
    const r = await turn.promise;
    assert.equal(r.outcome, 'sound-attempt');
    assert.equal(r.tries, 3);
    assert.equal(r.vadTriggered, true);
    assert.equal(b.garden().length, 1);
    assert.equal(b.live(), 0);
  });
}

test('a longer clipped shout with varying pitch still counts', async () => {
  const b = lab((t, i) => {
    if (t < 14000 || t >= 14720) return 0;
    const hz = [190,290,355,260,385,240][Math.floor((t - 14000) / 120)];
    return Math.sign(wave(t, i, hz));
  });
  const turn = b.ask();
  await b.advance(22000);
  assert.equal((await turn.promise).outcome, 'sound-attempt');
});

test('a loud steady floor adapts, then permits a new short answer', async () => {
  let floor;
  const b = lab((t, i) => (t < 800 ? 0 : .18) * wave(t, i, 120) +
    (t >= 14000 && t < 14120 ? .85 * wave(t, i) : 0));
  const turn = b.ask({ onVadLevel(l) { floor = l.noiseFloor; } });
  await b.advance(13500);
  assert.ok(floor > .10, 'floor must rise above old ambient ceiling');
  turn.simulateRecognition(['unrelated'], true);
  assert.equal(turn.getState().listening, true);
  await b.advance(1200);
  assert.equal((await turn.promise).outcome, 'sound-attempt');
});

test('denial is terminal across restarts, language switches and retries', async () => {
  for (const err of ['not-allowed', 'service-not-allowed', 'audio-capture']) {
    let starts = 0;
    const b = lab();
    b.c.SpeechRecognition = class {
      start() { starts++; this.onerror({ error: err }); this.onend?.(); }
      abort() {}
    };
    const turn = b.ask({ langs: ['en-US', 'zh-TW'] });
    await b.advance(22000);
    assert.equal(starts, 1);
    assert.equal((await turn.promise).outcome, 'modeled');
  }
  const b = lab();
  b.c.navigator.mediaDevices.getUserMedia = async () => { throw { name: 'NotAllowedError' }; };
  const r = await b.ask().promise;
  assert.equal(r.outcome, 'modeled');
  assert.equal(r.tries, 1);
});

test('parent skip and timeout each dispose of a late grant once', async () => {
  for (const skip of [false, true]) {
    let grant;
    const b = lab();
    b.c.navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
    const turn = b.ask();
    await b.advance(900);
    const help = b.el('body').children[0];
    assert.ok(help.textContent.includes('跳過'));
    if (skip) help.click();
    await b.advance(6000);
    assert.equal((await turn.promise).outcome, skip ? 'skipped' : 'modeled');
    grant(b.stream());
    await b.advance(500);
    assert.ok(help.hidden);
    assert.equal(b.live(), 0);
    assert.equal(b.turns().length, 1);
    assert.deepEqual(b.garden(), []);
  }
});

test('all five outcomes are distinct and only two grow words, with or without analytics', async () => {
  for (const analytics of [true, false]) {
    const b = lab();
    if (analytics) b.run('./analytics.js');
    for (const outcome of ['matched', 'parent', 'skipped', 'modeled', 'sound-attempt']) {
      const t = b.ask({ useMic: false, settings: { maxTries: 1, silenceTimeoutMs: 400 } });
      await flush();
      if (outcome === 'matched') t.simulateRecognition(['car']);
      if (outcome === 'parent') t.approve();
      if (outcome === 'skipped') t.skip();
      if (outcome === 'sound-attempt') t.simulateVad();
      await b.advance(500);
      assert.equal((await t.promise).outcome, outcome);
    }
    assert.deepEqual(b.turns().map(t => t.outcome), ['matched','parent','skipped','modeled','sound-attempt']);
    assert.deepEqual(b.garden().map(t => t.outcome), ['matched','sound-attempt']);
    assert.ok(b.turns().every(t => !('transcript' in t) && !('word' in t)));
    const choice = b.ask({ useMic: false, evaluate: () => ({ accept: 'boat', index: 1 }) });
    await flush();
    choice.simulateRecognition(['boat']);
    await choice.promise;
    assert.equal(b.garden().at(-1).word, 'boat');
    b.c.localStorage.setItem('wordGarden.off', '1');
    const off = b.ask({ useMic: false });
    await flush();
    off.simulateRecognition(['car']);
    await off.promise;
    assert.equal(b.garden().length, 3);
    assert.equal(b.turns().length, 6);
  }
});

function songs() {
  const b = lab();
  b.run('../labs/songs/song-data.js');
  b.run('../labs/songs/songs.js');
  return b;
}

test('songs lock the selection through preload and pause/resume cleanly', async () => {
  const b = songs();
  b.el('start').click();
  b.el('choices').children[1].click();
  await b.advance(300);
  assert.equal(b.c.SongLab.song, 'twinkle');
  assert.equal(b.c.SongLab.state, 'playing');
  assert.equal(b.requests(), 0);
  b.el('pause').click();
  assert.equal(b.c.SongLab.state, 'paused');
  b.el('pause').click();
  await b.advance(100);
  assert.equal(b.c.SongLab.state, 'playing');
  b.el('back').click();
  b.el('choices').children[1].click();
  assert.equal(b.c.SongLab.song, 'row');
});

test('all default songs model both blanks within eight seconds and finish', async () => {
  const targets = [['star','sky'], ['boat','dream'], ['moo','quack']];
  for (const [i, expected] of targets.entries()) {
    const b = songs();
    b.el('choices').children[i].click();
    b.el('start').click();
    const waits = [], results = [];
    let start;
    // Capture transitions while playing to avoid the bounded diagnostic log rolling over.
    for (let n = 0; n < 2000 && b.c.SongLab.state !== 'done'; n++) {
      await b.advance(50);
      const log = b.c.SongLab.log;
      for (const e of log) {
        if (e.state === 'preparing') start = e.at;
        if (e.state === 'result') results.push(e);
        if (e.state === 'playing' && start != null) { waits.push(e.at - start); start = null; }
      }
      log.splice(0, log.length);
    }
    assert.equal(b.c.SongLab.state, 'done');
    assert.deepEqual(results.map(r => r.target), expected);
    assert.ok(results.every(r => r.outcome === 'modeled'));
    assert.equal(waits.length, 2);
    assert.ok(waits.every(ms => ms <= 8000), JSON.stringify(waits));
    assert.equal(b.requests(), 2);
    assert.deepEqual(b.garden(), []);
    assert.equal(b.live(), 0);
  }
});

test('an ignored song mic prompt cannot hold up either blank', async () => {
  const b = songs();
  let grant, calls = 0;
  b.c.navigator.mediaDevices.getUserMedia = () => new Promise(r => { calls++; grant = r; });
  b.el('start').click();
  await b.advance(50000);
  assert.equal(calls, 1);
  assert.equal(b.c.SongLab.state, 'done');
  grant(b.stream());
  await flush();
  assert.equal(b.live(), 0);
  assert.deepEqual(b.garden(), []);
});

test('a word sung in Songs goes to the garden without analytics, a touch approval does not', async () => {
  const b = songs();
  b.el('start').click();
  for (let i = 0; i < 2; i++) {
    for (let n = 0; n < 400 && b.c.SongLab.state !== 'listening'; n++) await b.advance(100);
    assert.equal(b.c.SongLab.state, 'listening');
    if (i === 0) b.c.SongLab.controller.simulateRecognition(['star']);
    else b.el('approve').click();
    await b.advance(1000);
  }
  assert.deepEqual(b.garden().map(r => r.word), ['star']);
  assert.deepEqual(b.turns().map(r => r.outcome), ['matched', 'parent']);
});

test('an unrelated transcript alone cannot become a sound attempt on the last try', async () => {
  const b = lab();
  const t = b.ask({ useMic: false, settings: { maxTries: 1, silenceTimeoutMs: 500 } });
  await flush();
  t.simulateRecognition(['unrelated']);
  await b.advance(600);
  assert.equal((await t.promise).outcome, 'modeled');
  assert.deepEqual(b.garden(), []);
});

test('the song deadline covers a long permission wait and outstanding hint', async () => {
  const b = songs();
  b.c.navigator.mediaDevices.getUserMedia = () => new Promise(r => b.c.setTimeout(() => r(b.stream()), 5200));
  b.el('start').click();
  await b.advance(13500);
  const log = b.c.SongLab.log;
  const start = log.find(e => e.state === 'preparing').at;
  const resume = log.find(e => e.state === 'playing' && e.at > start);
  assert.ok(resume && resume.at - start <= 8000);
  assert.equal(log.filter(e => e.state === 'result').length, 1);
  assert.equal(b.live(), 0);
  assert.equal(b.c.SongLab.state, 'playing');
});

test('a final story choice records the actual choice and honors a veto', async () => {
  const b = lab();
  for (const reject of [false, true]) {
    const t = b.ask({
      useMic: false, settings: { maxTries: 1, silenceTimeoutMs: 500 },
      evaluate: () => ({ reject, score: 1, finalChoice: 1 }),
      onResult: r => { r.choice = ['car','boat'].map(label => ({ label }))[r.choiceIndex]; }
    });
    await flush();
    t.simulateRecognition(['boat']);
    await b.advance(600);
    assert.equal((await t.promise).outcome, reject ? 'modeled' : 'matched');
  }
  assert.deepEqual(b.garden().map(r => r.word), ['boat']);
});

test('a routed page command cancels a word turn without growing anything', async () => {
  const b = lab();
  let command;
  const turn = b.ask({ useMic: false, routeRecognition: ([word], final) =>
    final ? { run() { command = word; } } : { wait: true } });
  await flush();
  turn.simulateRecognition(['back'], false);
  assert.equal(command, undefined);
  turn.simulateRecognition(['next'], true);
  assert.equal(command, 'next');
  assert.equal((await turn.promise).reason, 'cancelled');
  assert.deepEqual(b.garden(), []);
});
