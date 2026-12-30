// Real Songs and analytics scripts, a controlled audio clock and a scripted answer.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const flush = () => new Promise(resolve => setImmediate(resolve));

function songPlayer(config) {
  const elements = new Map(), timers = new Set();
  function element() {
    return Object.assign(new EventTarget(), {
      children: [], dataset: {}, style: {setProperty() {}}, classList: {add(){},remove(){},toggle(){}},
      setAttribute(){},removeAttribute(){},append(...children){this.children.push(...children);},
      replaceChildren(){this.children.length = 0;}
    });
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  }
  const document = Object.assign(element(), {
    body: element(), getElementById: get, createElement: element, querySelectorAll: () => []
  });
  let now = 0, answer;
  const node = () => {
    const parameter = new Proxy({}, {get: () => () => {}});
    return {connect(){}, disconnect(){}, start(){}, stop(){}, frequency:parameter, gain:parameter};
  };
  const win = Object.assign(new EventTarget(), {
    document, performance:{now:()=>now}, navigator:{}, scrollTo(){},
    setInterval(fn){timers.add(fn);return fn;},clearInterval(fn){timers.delete(fn);},
    requestAnimationFrame(){return 1;},cancelAnimationFrame(){},
    AudioContext: class {
      get state(){return 'running';}
      get currentTime(){return now / 1000;}
      createGain = node;
      createDynamicsCompressor = node;
      createOscillator = node;
      createBuffer = node;
      createBufferSource = node;
      decodeAudioData(_, done){done({duration:6});}
    },
    fetch:async()=>({ok:true,arrayBuffer:async()=>[]}),
    RetryFlow: {ask(opts) {
      const promise = new Promise(resolve => {answer=resolve;});
      opts.onState({phase:'listening',tryNumber:1});
      return {promise, cancel(){answer({reason:'cancelled', outcome:'skipped', tries:1});}};
    }}
  });
  win.window=win;
  const events = require('../analytics-fixture.cjs')(win, 'songs', config);
  const context=vm.createContext(win);
  for (const name of ['song-data.js','songs.js']) {
    vm.runInContext(fs.readFileSync(require.resolve('./'+name),'utf8'), context, {filename:name});
  }
  const click = async id => {get(id).dispatchEvent(new Event('click'));await flush();};
  const tick = async ms => { now+=ms; for (const run of [...timers]) run(); await flush(); };
  return {events, win, click, tick, answer: async () => {
    answer({reason:'match',outcome:'matched',tries:2}); await flush();
  }};
}

test('Songs reports blank location, result, duration and exit at the last active line', async () => {
  const b=songPlayer();
  await b.click('start');
  await b.tick(5000);
  assert.equal(b.win.SongLab.state,'listening');
  await b.tick(1200);
  await b.answer();
  await b.click('back');
  const blanks=b.events('song_blank');
  assert.deepEqual(blanks.map(e=>[e.song,e.mode,e.line,e.word_index,e.target,e.action]),[
    ['twinkle','last',1,4,'star','open'], ['twinkle','last',1,4,'star','result']
  ]);
  assert.deepEqual([blanks[1].outcome,blanks[1].tries,blanks[1].elapsed_ms],['matched',2,1200]);
  assert.deepEqual(b.events('song_session').map(e=>[e.action,e.line,e.answered]),[['start',1,0],['exit',1,1]]);
});

test('Songs still works with basic, off, an empty key or failing analytics', async () => {
  for (const config of [{level:'basic'},{level:'off'},{POSTHOG_KEY:''},{throwing:true}]) {
    const b=songPlayer(config);
    if (config.throwing) b.win.Analytics.track=()=>{throw Error('blocked');};
    await b.click('start');
    await b.tick(5000);
    await b.answer();
    assert.equal(b.win.SongLab.state,'celebrating');
    await b.click('back');
    assert.deepEqual(b.events('song_blank'),[]);
    assert.deepEqual(b.events('song_session'),[]);
  }
});

test('Songs distinguishes a cancelled blank from a completed response', async () => {
  const b=songPlayer();
  await b.click('start');
  await b.tick(5000);
  await b.click('pause');
  assert.deepEqual(b.events('song_blank').map(e=>e.action),['open','cancel']);
  assert.equal(b.win.SongLab.state,'paused');
});
