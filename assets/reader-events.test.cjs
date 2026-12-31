// Node integration tests. No network, SDK, microphone or video files required.
// The real readers, command matching, RetryFlow and event filtering run in a VM.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { webcrypto } = require('node:crypto');
const lib = require('../shared/analytics.js');
const flush = () => new Promise(resolve => setImmediate(resolve));

function browser(pathname, options = {}) {
  let now = 10000, counter = 0, rec;
  const nodes = new Map(), created = [], events = [], timers = new Map();
  const schedule = (fn, ms = 0, repeat = false) => {
    timers.set(++counter, {fn, at: now + ms, ms, repeat});
    return counter;
  };
  async function advance(ms) {
    const until = now + ms;
    await flush();
    for (;;) {
      let selected;
      for (const item of timers) {
        if (item[1].at <= until && (!selected || item[1].at < selected[1].at)) selected = item;
      }
      if (!selected) break;
      const [id, job] = selected;
      now = job.at;
      if (job.repeat) job.at += job.ms; else timers.delete(id);
      job.fn();
      await flush();
    }
    now = until;
    await flush();
  }
  class Element extends EventTarget {
    constructor(tag) {
      super();
      Object.assign(this, {
        tagName:tag.toUpperCase(), readyState:4, dataset:{}, textContent:'', children:[],
        style:{setProperty() {}}, classList:{add() {}, remove() {}, toggle() {}, contains() { return false; }}
      });
      created.push(this);
    }
    append(...els) { this.children.push(...els); }
    prepend(...els) { this.children.unshift(...els); }
    appendChild(el) { this.append(el); return el; }
    insertBefore(el) { this.children.unshift(el); }
    setAttribute(key, val) { this[key] = String(val); }
    getAttribute(key) { return this[key] ?? null; }
    removeAttribute(key) { delete this[key]; }
    querySelector(q) { return q.startsWith('#') ? el(q.slice(1)) : null; }
    querySelectorAll(q) { return created.filter(n => q.startsWith('.') && n.className === q.slice(1)); }
    click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
    load() {}
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
  }
  function el(id) {
    if (!nodes.has(id)) nodes.set(id, Object.assign(new Element('div'), {id}));
    return nodes.get(id);
  }
  const document = Object.assign(new Element('document'), {
    head:el('head'), body:el('body'), documentElement:el('html'), visibilityState:'visible',
    createElement:t=>new Element(t), getElementById:el
  });
  const storage = () => {
    const data = new Map();
    return {getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k)};
  };
  class Recognition {
    start() { rec = this; this.onstart?.(); }
    abort() { if (rec === this) rec = null; }
  }
  const windowEvents = new EventTarget();
  const w = vm.createContext({
    document, SpeechRecognition:Recognition, crypto:webcrypto,
    location:{pathname,search:''}, isSecureContext:true, URLSearchParams, Event,
    navigator:{language:'zh-TW', userAgent:'Fake browser'}, Image:class {},
    Date:class extends Date { static now() { return now; } },
    performance:{now:()=>now}, localStorage:storage(), sessionStorage:storage(),
    addEventListener:windowEvents.addEventListener.bind(windowEvents),
    dispatchEvent:windowEvents.dispatchEvent.bind(windowEvents),
    setTimeout:schedule, clearTimeout:id=>timers.delete(id),
    setInterval:(f,ms)=>schedule(f,ms,true), clearInterval:id=>timers.delete(id),
    fetch:async()=>({ok:true,json:async()=>null})
  });
  w.window = w;
  w.Analytics = lib.create(w, {level:'full', POSTHOG_KEY:'phc_fake', ...options}, false);
  w.Analytics.registerAdapter('test', {
    enabled:c=>!!c.POSTHOG_KEY,
    start:(config, bridge)=>bridge.ready(),
    send:(name, properties)=>events.push({name, properties}),
    stop() {}
  });
  w.Analytics.useAdapter('test');
  function run(file) {
    const source = fs.readFileSync(require.resolve('../' + file),'utf8')
      .replace(/import\('\.\/fullscreen\.js(?:\?v=[A-Za-z0-9]+)?'\)/, "Promise.resolve({installFullscreen:()=>({start(){},showControls(){},isActive(){return false}})})");
    vm.runInContext(source, w, {filename:file});
  }
  function hear(final, ...texts) {
    assert.equal(typeof rec?.onresult,'function', 'the page must have started its recognizer');
    const row = texts.map((transcript,i)=>({transcript, confidence:i ? 0.31 : 0.89}));
    row.isFinal = final;
    rec.onresult({resultIndex:0,results:[row]});
  }
  const say = (...texts) => hear(true, ...texts);
  const key = key => document.dispatchEvent(Object.assign(new Event('keydown'), {key}));
  const properties = name => events.filter(e=>e.name===name).map(e=>e.properties);
  const hide = () => w.dispatchEvent(new Event('pagehide'));
  run('shared/page-commands.js');
  run('shared/retry-flow.js');
  return { w, run, say, hear, el, key, properties, hide, created, advance, events };
}

function openBook(b) {
  b.run(b.w.location.pathname.slice(1)+'book.js');
  b.run('assets/reader.js');
  b.el('startBtn').click();
}

test('voice page requests are one-based and wait for a complete target', async () => {
  const b = browser('/books/where-does-the-sun-go-at-night/');
  openBook(b);
  const r = b.w.__reader;
  const ordinals = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth'.split(' ');
  assert.equal(b.w.BOOK.pages.length, ordinals.length);
  for (const [i, word] of ordinals.entries()) {
    assert.equal(r.classify([word+' page']), 'page:'+(i+1));
    assert.equal(r.classify(['page '+(i+1)]), 'page:'+(i+1));
  }
  b.say('last page');
  assert.equal(r.index, 14);
  await b.advance(800);
  b.hear(false, 'go back');
  b.hear(false, 'go back to the first');
  b.hear(false, 'could you go back to the');
  assert.equal(r.index, 14);
  b.say('Go back to the first page.');
  assert.equal(r.index, 0);
  await b.advance(800);
  b.hear(false, 'page 1');
  b.say('Page eleven, please');
  assert.equal(r.index, 10);
  await b.advance(800);
  for (const bad of ['page 0','page -1','page 1.5','16th page','go back to page 99','last page of the book is blue']) {
    b.say(bad, 'back');
    assert.equal(r.index, 10);
  }
  b.say('previous page');
  assert.equal(r.index, 9);
  assert.deepEqual(b.properties('page_turn').map(t=>[t.to_page,t.direction]), [
    [15,'jump'],[1,'jump'],[11,'jump'],[10,'back']
  ]);
});

test('invalid page requests preserve the active word prompt and valid jumps bypass scoring', async () => {
  const b = browser('/books/what-can-momo-do/');
  openBook(b);
  b.el('player').onended();
  await b.advance(1200);
  const r = b.w.__reader, controller = r.momo.controller;
  await controller.simulateVad({graceMs:900});
  b.say('go back to page 100', 'jump');
  await b.advance(1000);
  assert.equal(controller.getState().tryNumber, 1);
  assert.equal(controller.getState().listening, true);
  b.hear(false, 'turn');
  b.hear(false, 'turn to page 1');
  assert.equal(r.index, 0);
  b.say('turn to the 3rd page');
  assert.equal(r.index, 2);
  assert.equal(b.properties('voice_turn').at(-1).outcome, 'skipped');
  assert.equal(b.properties('voice_turn').at(-1).vad_triggered, false);
  assert.equal(b.properties('garden_growth').length, 0);
});

test('What Can Momo Do records its voice answer, tap and key turns, and drop-off', async () => {
  const b = browser('/books/what-can-momo-do/');
  openBook(b);
  b.el('player').onended();
  await b.advance(1200);
  assert.equal(b.w.__reader.momo.controller.getState().target, 'jump');
  b.say('jump','run');
  await b.advance(100);
  assert.equal(b.w.__reader.index,1);
  b.el('next').click();
  b.key('ArrowLeft');
  assert.equal(b.w.__reader.index,1);
  b.hide();
  assert.equal(b.properties('story_open')[0].story_id,'what-can-momo-do');
  assert.deepEqual(b.properties('page_turn').map(t=>[t.from_page,t.to_page,t.method,t.direction]), [
    [1,2,'voice','next'],[2,3,'tap','next'],[3,2,'key','back']
  ]);
  assert.equal(b.properties('story_exit')[0].last_page,2);
  assert.equal(b.properties('story_complete').length,0);
  assert.equal(b.properties('voice_turn')[0].outcome,'matched');
  assert.equal(b.properties('voice_turn')[0].target,'jump');
  assert.ok(b.properties('voice_start')[0].choices.includes('sit'));
  const alts = b.properties('voice_result')[0].alternatives;
  assert.equal(alts.length,2);
  assert.equal(alts[0].transcript,'jump');
  assert.equal(alts[0].confidence,0.89);
  assert.equal(alts[1].confidence,0.31);
});

test('narration starts with Original, then ElevenLabs changes apply immediately', () => {
  const b = browser('/books/why-does-the-moon-change/');
  openBook(b);
  b.created.find(n=>n['data-narration']==='elevenlabs').click();
  assert.equal(b.w.__reader.narrationSource,'elevenlabs');
  assert.deepEqual(b.properties('narration_choice').map(e=>e.voice),['Original','ElevenLabs']);
});

test('the command listener keeps every rank, confidence and the raw recognized text and still turns the page', async () => {
  const b = browser('/books/what-can-momo-do/');
  openBook(b);
  await b.advance(500);
  b.say('next', 'back', 'sensitive details');
  await b.advance(100);
  const result = b.properties('speech_result')[0];
  assert.equal(result.source,'commands');
  assert.equal(result.is_final,true);
  assert.deepEqual(Array.from(result.alternatives,a=>[a.rank,a.transcript,a.confidence]),[
    [1,'next',0.89],[2,'back',0.31],[3,'sensitive details',0.31]
  ]);
  assert.equal(JSON.stringify(b.events).includes('sensitive details'),true);
  assert.equal(b.w.__reader.index,1);
  assert.equal(b.properties('page_turn')[0].method,'voice');
});

test('a parent can approve manually when speech recognition is unavailable', () => {
  const b = browser('/books/what-can-momo-do/');
  delete b.w.SpeechRecognition;
  openBook(b);
  b.key('Enter');
  assert.equal(b.w.__reader.index,1);
  const approval = b.properties('parent_override')[0];
  assert.equal(approval.target,'jump');
  assert.equal(approval.method,'key');
  assert.equal(b.properties('page_turn')[0].method,'key');
});

test('a synchronous mic denial reports only the error code and permits tapping', () => {
  const b = browser('/books/what-can-momo-do/');
  b.w.SpeechRecognition = class extends b.w.SpeechRecognition {
    start() { throw Object.assign(Error('sensitive details'),{name:'NotAllowedError'}); }
  };
  openBook(b);
  b.el('next').click();
  assert.equal(b.w.__reader.index,1);
  assert.equal(b.properties('mic_error')[0].error,'NotAllowedError');
  assert.equal(JSON.stringify(b.events).includes('sensitive details'), false);
});

async function openEpisode(b) {
  b.run('shared/story-voice.js');
  b.run('episodes/miss-sunny-messy-clean/episode.js');
  b.run('episodes/miss-sunny-messy-clean/player.js');
  b.el('startBtn').click();
  await b.advance(100);
  return () => {
    const v = [b.el('v0'),b.el('v1')].find(n=>!n.paused && n.onended);
    assert.ok(v, 'a clip should be playing');
    v.onended();
  };
}

test('Miss Sunny skips a live checkpoint once on the parent key', async () => {
  const b = browser('/episodes/miss-sunny-messy-clean/');
  const finishClip = await openEpisode(b);
  finishClip();
  await b.advance(650);
  b.key('ArrowRight');
  await b.advance(50);
  assert.deepEqual(b.properties('parent_override').map(e=>[e.target,e.action,e.method]),[['messy','skip','key']]);
  assert.deepEqual(b.properties('voice_turn').map(e=>e.outcome),['skipped']);
  assert.equal(b.properties('page_turn').at(-1).to_page,3);
});

test('Miss Sunny logs checkpoint answer, parent skip, approval and completion', async () => {
  const b = browser('/episodes/miss-sunny-messy-clean/');
  const finishClip = await openEpisode(b);
  finishClip();
  await b.advance(650);
  b.say('messy','mess');
  await b.advance(50);
  finishClip();
  await b.advance(50);
  b.key('ArrowRight');
  await b.advance(50);
  finishClip();
  await b.advance(650);
  b.key(' ');
  await b.advance(50);
  finishClip();
  await b.advance(50);
  finishClip();
  await b.advance(50);
  assert.equal(b.w.__episodeState().phase,'end');
  b.hide();
  const steps = b.properties('episode_step').filter(e=>e.action!=='enter');
  assert.deepEqual(steps.map(s=>[s.step,s.kind,s.method,s.action]), [
    [2,'checkpoint','voice','matched'],[3,'clip','key','skipped'],[5,'checkpoint','key','parent']
  ]);
  assert.deepEqual(b.properties('voice_turn').map(t=>[t.target,t.outcome]), [['messy','matched'],['clean','parent']]);
  assert.equal(b.properties('story_complete')[0].story_id,'miss-sunny-messy-clean');
  assert.equal(b.properties('story_exit').length,1);
});

test('no events when off or keyless, and blocked analytics cannot interrupt the book', async () => {
  for (const options of [{level:'off'},{POSTHOG_KEY:''},{throw:true}]) {
    const b = browser('/books/what-can-momo-do/',options);
    if (options.throw) b.w.Analytics = new Proxy({}, { get() { throw Error('blocked'); } });
    openBook(b);
    b.el('player').onended();
    await b.advance(1200);
    b.say('jump');
    await b.advance(100);
    b.el('next').click();
    assert.equal(b.w.__reader.index,2);
    b.hide();
    assert.equal(b.events.length,0);
  }
});

test('the real adapter tolerates a throwing PostHog during Momo', async () => {
  const b = browser('/books/what-can-momo-do/');
  const attempted = [];
  b.w.posthog = {
    __loaded:true, init() {}, set_config() {},
    capture(name) { attempted.push(name); throw Error('blocked'); }
  };
  b.w.Analytics = lib.create(b.w, {level:'full', POSTHOG_KEY:'phc_fake'}, true);
  openBook(b);
  b.el('player').onended();
  await b.advance(1200);
  b.say('jump');
  await b.advance(100);
  b.el('next').click();
  await b.advance(500);
  assert.ok(attempted.includes('story_open'));
  assert.ok(attempted.includes('page_turn'));
  assert.equal(b.w.__reader.index,2);
});
