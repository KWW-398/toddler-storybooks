// Drive the real recognizer callbacks and VAD with browser doubles. No network or media devices.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const flush = () => new Promise(resolve => setImmediate(resolve));

function browser({full = true, permission = 'prompt', blocked = false, fail} = {}) {
  const events = [], store = new Map(), timers = new Map(), tracks = [];
  let clock = 1000, next = 0, micRequests = 0, queries = 0, recognizer, tick, volume = 0;
  const element = () => Object.assign(new EventTarget(), {
    classList: { toggle() {}, remove() {} }, style: { setProperty() {} },
    setAttribute() {}, appendChild() {}, querySelector: element, querySelectorAll: () => []
  });
  const doc = Object.assign(element(), {
    head: element(), body: element(), createElement: element, querySelector: () => null
  });
  class AudioContext {
    state = 'running';
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() {
      return { getFloatTimeDomainData(a) {
        for (let i = 0; i < a.length; i++) a[i] = (i % 2 ? 1 : -1) * volume;
      } };
    }
    close() {}
  }
  const c = vm.createContext({
    Date: class extends Date { static now() { return clock; } }, Event, document: doc,
    addEventListener() {}, dispatchEvent() {},
    setTimeout(fn, ms) { timers.set(++next, {fn, ms}); return next; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn) { tick = fn; return ++next; }, clearInterval() { tick = null; },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v) },
    navigator: {
      permissions: { async query({name}) { queries++; return {state: name === 'microphone' ? permission : 'unknown'}; } },
      mediaDevices: { async getUserMedia() {
        micRequests++;
        if (blocked) throw Object.assign(Error('private message'), { name:'NotAllowedError' });
        const track = {live:true, stop() { this.live = false; }};
        tracks.push(track);
        return { getTracks: () => [track] };
      } }
    },
    AudioContext,
    SpeechRecognition: class { start() { recognizer = this; } abort() {} },
    Analytics: {
      fullEnabled: () => full,
      track(event, props) {
        if (fail === 'throw') throw Error('blocked');
        if (fail === 'reject') return Promise.reject(Error('blocked'));
        events.push({event, ...JSON.parse(JSON.stringify(props))});
      }
    }
  });
  c.window = c;
  for (const file of ['./retry-flow.js','./story-voice.js']) {
    vm.runInContext(fs.readFileSync(require.resolve(file), 'utf8'), c, { filename:file });
  }
  return {
    c, events, doc, store, all: name => events.filter(e => e.event === name),
    ask: (opts = {}) => c.RetryFlow.ask({target:'car', useTts:false, ...opts}),
    frame(value) { volume = value; clock += 40; tick(); },
    fire(ms) {
      const item = [...timers].find(([, timer]) => timer.ms === ms);
      assert.ok(item, 'missing timer ' + ms);
      clock += ms; timers.delete(item[0]); item[1].fn();
    },
    get recognizer() { return recognizer; }, get queries() { return queries; },
    get requests() { return micRequests; }, get live() { return tracks.filter(t => t.live).length; }
  };
}
function result(final, ...pairs) {
  return Object.assign(pairs.map(([transcript, confidence]) => ({ transcript, confidence })), { isFinal: final });
}

test('a recognizer update keeps every alternative, including results after an immediately accepted interim', async () => {
  const b = browser();
  const turn = b.ask({ synonyms:['車','cars'], childId:'unused', promptText:'private prompt' });
  await flush();
  assert.equal(b.queries, 1);
  assert.equal(b.requests, 1);
  assert.equal(b.all('voice_mic').at(-1).permission, 'granted');
  const start = b.all('voice_start')[0];
  assert.deepEqual(start.synonyms, ['車','cars']);
  assert.deepEqual(start.choices, ['car']);
  assert.equal(start.max_tries, 3);
  for (let i=0;i<6;i++) b.frame(.003);
  b.frame(1);
  b.frame(.32);
  assert.equal(b.events.some(e => 'rms_peak' in e), false);
  b.recognizer.onresult({ resultIndex:1, results:[
    result(true, ['unchanged',.94]),
    result(false, ['car',.81], ['cars',0], ['車',.72], ['cah'], ['cart',.07]),
    result(true, ['car',.95])
  ] });
  const res = await turn.promise;
  assert.equal(res.reason, 'match');
  const sets = b.all('voice_result');
  assert.deepEqual(sets.map(e => [e.result_index,e.is_final,e.try]), [[1,false,1],[2,true,1]]);
  assert.deepEqual(sets[0].alternatives.map(a => [a.transcript,a.confidence]),
    [['car',.81],['cars',0],['車',.72],['cah',null],['cart',.07]]);
  assert.equal(sets[0].turn_id, start.turn_id);
  const end = b.all('voice_turn')[0];
  assert.equal(end.outcome, 'matched');
  assert.equal(end.match_type, 'exact');
  assert.equal(end.target, 'car');
  assert.equal(end.first_sound_ms, 280);
  assert.equal(end.samples, 8);
  assert.equal(end.clipped_samples, 1);
  assert.equal(end.rms_peak, 1);
  assert.ok(end.rms_mean > .15 && end.noise_floor_mean >= .003);
  assert.ok(end.noise_floor_min <= end.noise_floor_max);
  assert.equal(b.all('garden_growth')[0].word, 'car');
  assert.equal(b.live, 0);
  assert.doesNotMatch(JSON.stringify(b.events), /private prompt|unused|unchanged/);
  assert.doesNotMatch(JSON.stringify([...b.store.values()]), /cart|cah|confidence/);
});

test('StoryVoice preserves the requested word, actual choice and synonym match separately', async () => {
  const b = browser();
  const turn = b.c.StoryVoice.ask({useTts:false, skipPrompt:false,
    choices:[{label:'car', synonyms:['車']}, {label:'boat', synonyms:['小船']}]});
  await flush();
  turn.simulateRecognition(['小船'], true);
  assert.equal((await turn.promise).choice.label, 'boat');
  assert.deepEqual(b.all('voice_start')[0].choices, ['car','boat']);
  assert.deepEqual(b.all('voice_start')[0].choice_synonyms, [['車'],['小船']]);
  const end = b.all('voice_turn')[0];
  assert.equal(end.target, 'car');
  assert.equal(end.chosen, 'boat');
  assert.equal(end.match_type, 'synonym');
  assert.deepEqual(end.synonyms, ['車']);
  assert.equal(b.all('garden_growth')[0].word, 'boat');
});

test('outcomes, parent actions and actual local garden writes are independent', async () => {
  const b = browser();
  for (const action of ['approve','skip','cancel','model','sound']) {
    const t = b.ask({ useMic:false, settings:{maxTries:1, silenceTimeoutMs:500} });
    await flush();
    if (action === 'model') b.fire(500);
    else if (action === 'sound') await t.simulateVad();
    else t[action](action === 'approve' ? 'key' : 'tap');
    await t.promise;
    t.cancel();
  }
  assert.deepEqual(b.all('voice_turn').map(e => e.outcome), ['parent','skipped','skipped','modeled','sound-attempt']);
  assert.deepEqual(b.all('parent_override').map(e => [e.action,e.method]), [['approve','key'],['skip','tap']]);
  assert.deepEqual(b.all('garden_growth').map(e => e.outcome), ['sound-attempt']);
  assert.equal(b.queries, 0);
  b.store.set('wordGarden.off','1');
  const off = b.ask({ useMic:false });
  await flush();
  off.simulateRecognition(['car']);
  assert.equal((await off.promise).outcome, 'matched');
  assert.equal(b.all('garden_growth').length, 1);
});

test('a command logs its alternatives before it routes and cancels the word', async () => {
  const b = browser();
  let page = 1;
  const t = b.ask({ routeRecognition: ([text]) => text === 'next' && {run() { page++; }} });
  await flush();
  b.recognizer.onresult({results:[result(true, ['next',.82], ['nest',.67])]});
  assert.equal(page, 2);
  assert.equal((await t.promise).reason, 'cancelled');
  assert.equal(b.all('voice_result')[0].alternatives.length, 2);
  assert.equal(b.all('voice_turn').length, 1);
  assert.equal(b.all('parent_override').length, 0);
  assert.equal(b.all('garden_growth').length, 0);
});

test('mic denial and recognizer failure have distinct sources, including on retry', async () => {
  const b = browser({blocked:true});
  const refused = await b.ask().promise;
  assert.equal(refused.outcome, 'modeled');
  const denial = b.all('voice_mic').at(-1);
  assert.deepEqual([denial.source,denial.permission,denial.error], ['vad','denied','NotAllowedError']);
  assert.equal(b.all('voice_turn')[0].mic_permission,'denied');
  assert.doesNotMatch(JSON.stringify(b.events), /private message/);

  const a = browser();
  const t = a.ask({settings:{silenceTimeoutMs:350}});
  await flush();
  a.fire(350);
  await flush();
  a.recognizer.onerror({error:'not-allowed'});
  const error = a.all('voice_mic').at(-1);
  assert.deepEqual([error.source,error.permission,error.error,error.try], ['recognition','denied','not-allowed',2]);
  t.cancel();
  assert.equal(a.all('voice_turn')[0].mic_permission,'granted');
  assert.equal(a.live,0);
});

test('non-full mode avoids even the permission-state query and detailed event construction', async () => {
  const b = browser({full:false});
  const t = b.ask();
  await flush();
  b.recognizer.onresult({results:[result(true,['car',.9])]});
  assert.equal((await t.promise).outcome,'matched');
  assert.equal(b.queries,0);
  assert.deepEqual(b.events.map(e => e.event),['retry_attempt','retry_pass']);
});

test('throwing and rejected analytics never interrupt a match or local progress', async () => {
  for (const fail of ['throw','reject']) {
    const b = browser({fail});
    const t = b.ask();
    await flush();
    b.recognizer.onresult({results:[result(true,['car',.9])]});
    assert.equal((await t.promise).outcome,'matched');
    assert.equal(JSON.parse(b.store.get('wordGarden.v1')).length,1);
    assert.equal(b.live,0);
    await flush();
  }
});

test('the central filter keeps rank, confidence and the raw recognized speech, masking contact details', async () => {
  const { sanitize } = require('./analytics.js');
  const b = browser();
  const t = b.ask({ synonyms:['cars', 'not a known alias'] });
  await flush();
  b.recognizer.onresult({results:[result(true, ['car',.76], ['private@example.invalid',.21], ['192.0.2.1'], ['not a known word',.02])]});
  await t.promise;
  const events = b.events.map(e => sanitize(e.event, e));
  assert.ok(events.every(Boolean), 'voice events must satisfy the active central schema');
  const alts = events.find(e => e.alternatives).alternatives;
  assert.equal(alts.length, 4);
  assert.deepEqual(alts[0], {rank:1, transcript:'car', confidence:.76});
  assert.equal(alts[1].confidence,.21);
  assert.equal(alts[2].confidence,null);
  assert.doesNotMatch(JSON.stringify(events), /private@|192\.0/);
  assert.equal(alts[1].transcript, '[email]');
  assert.equal(alts[2].transcript, '[ip]');
  assert.equal(alts[3].transcript, 'not a known word');
  assert.match(JSON.stringify(events), /not a known alias/);
});

test('a pending permission times out and ignores any delayed stream', async () => {
  const b = browser();
  let release;
  b.c.navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { release = resolve; });
  const t = b.ask();
  await flush();
  b.fire(6000);
  assert.equal((await t.promise).outcome, 'modeled');
  let stopped = false;
  release({getTracks:() => [{stop() { stopped = true; }}]});
  await flush();
  assert.ok(stopped);
  assert.equal(b.all('voice_turn').length,1);
  assert.equal(b.all('voice_turn')[0].mic_permission,'timeout');
  assert.equal(b.all('voice_mic').at(-1).error,'timeout');
});
