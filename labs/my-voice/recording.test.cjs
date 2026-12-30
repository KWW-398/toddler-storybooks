'use strict';
// Run the real recording UI with in-memory devices, browser events and storage.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

async function fixture() {
  const nodes = new Map(), requests = [], recorders = [], writes = [];
  const element = () => ({ value:'', style:{}, dataset:{}, classList:{toggle(){}, remove(){}},
    setAttribute(){}, getAttribute(){}, append(){}, replaceChildren(){} });
  for (const [, id] of read('index.html').matchAll(/\bid="([^"]+)"/g)) nodes.set(id, element());
  const get = id => nodes.get(id);
  const document = Object.assign(new EventTarget(), { hidden:false, getElementById:get,
    createElement:element, createTextNode:s=>s });
  const events = new EventTarget();
  const db = { transaction() {
    const tx = { objectStore: () => ({ getAll:()=>({result:[]}), get:()=>({result:null}), put:c=>writes.push(c) }) };
    queueMicrotask(()=>tx.oncomplete());
    return tx;
  } };
  let stopTimer;
  const env = {
    document, URL, URLSearchParams, Blob, atob, performance, confirm:()=>true,
    location:new URL('https://example.invalid/labs/my-voice/'), history:{replaceState(){}},
    addEventListener:events.addEventListener.bind(events),
    setInterval(){}, clearInterval(){}, setTimeout(fn){stopTimer=fn;}, clearTimeout(){stopTimer=null;},
    fetch:async()=>({ok:true, text:async()=>'window.BOOK={title:"Book",pages:[{text:"Hello",image:"1.png",audio:"1.mp3"}]}'}),
    indexedDB:{ open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r;} },
    navigator:{mediaDevices:{getUserMedia:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))}},
    MediaRecorder:class {
      start(){this.state='recording';recorders.push(this);}
      stop(){this.state='inactive';}
      finish(){this.ondataavailable({data:new Blob(['audio'])});return this.onstop();}
    },
    AudioContext:class {
      get state(){return 'running';}
      decodeAudioData(data, ok, fail){
        if (env.corrupt) return fail(new Error('Invalid recording'));
        ok({duration:1, sampleRate:100, length:100, numberOfChannels:1,
          getChannelData:()=>new Float32Array(100).fill(.08)});
      }
    }
  };
  env.window=env;
  vm.runInNewContext(read('app.js'),env);
  await flush();
  assert.equal(get('recordBtn').disabled,false);
  function grant(index) {
    const track = { stopped:false, stop(){this.stopped=true;} };
    requests[index].resolve({getAudioTracks:()=>[track],getTracks:()=>[track]});
    return track;
  }
  function hide(type) {
    if(type==='pagehide') events.dispatchEvent(new Event('pagehide'));
    else {document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));document.hidden=false;}
  }
  return {get,env,requests,recorders,writes,grant,hide,timeout:()=>stopTimer()};
}

test('Stop, visibilitychange and pagehide cancel pending permission, even after returning', async () => {
  const b = await fixture();
  for (const reason of ['Stop','visibilitychange','pagehide']) {
    const start = b.get('recordBtn').onclick();
    assert.equal(b.get('stopBtn').disabled,false);
    if(reason==='Stop') b.get('stopBtn').onclick();
    else b.hide(reason);
    assert.equal(b.get('recordBtn').disabled,false);
    const track = b.grant(b.requests.length-1);
    await start;
    assert.equal(track.stopped,true);
    assert.equal(b.recorders.length,0);
  }
});

test('A late grant or denial cannot disturb a newer recording', async () => {
  const b = await fixture();
  const one = b.get('recordBtn').onclick();
  b.hide('visibilitychange');
  const two = b.get('recordBtn').onclick();
  b.get('stopBtn').onclick();
  const three = b.get('recordBtn').onclick();
  const current = b.grant(2);
  await three;
  const old = b.grant(0);
  b.requests[1].reject(new Error('Denied'));
  await Promise.all([one,two]);
  assert.equal(old.stopped,true);
  assert.equal(current.stopped,false);
  assert.equal(b.recorders.length,1);
  assert.equal(b.get('stopBtn').disabled,false);
  b.hide('pagehide');
  assert.equal(current.stopped,true);
  assert.equal(b.recorders[0].state,'inactive');
  assert.equal(b.writes.length,0);
  await b.recorders[0].finish();
  assert.equal(b.writes.length,1);
});

test('A missing stop event or failed decode cannot overwrite a playable clip', async () => {
  const b = await fixture();
  for (let i=0;i<3;i++) {
    const start=b.get('recordBtn').onclick();
    const track=b.grant(i);
    await start;
    b.hide('visibilitychange');
    assert.equal(track.stopped,true);
    if (i===1) b.timeout();
    if (i===2) b.env.corrupt=true;
    await b.recorders[i].finish();
    assert.equal(b.writes.length,1);
    assert.equal(b.get('recordBtn').disabled,false);
    assert.equal(b.get('previewBtn').disabled,false);
  }
  const backup = { format:'toddler-storybooks-parent-voice', version:1, voice:{name:'Mama'},
    book:'why-does-the-moon-change', recordings:[{page:0,text:'Hello',audio:'YQ==',type:'audio/mp4',start:0,end:1,duration:1}] };
  const e = {target:{files:[{size:250,text:async()=>JSON.stringify(backup)}]}};
  await b.get('importFile').onchange(e);
  assert.equal(b.writes.length,1);
  b.env.corrupt=false;
  await b.get('importFile').onchange(e);
  assert.equal(b.writes.length,2);
});

test('recording telemetry includes page activity but never recording contents or voice labels', async () => {
  const b = await fixture();
  const events = require('../analytics-fixture.cjs')(b.env, 'my-voice');
  const pending = b.get('recordBtn').onclick();
  b.grant(0);
  await pending;
  b.get('stopBtn').onclick();
  await b.recorders[0].finish();
  const recorded = events('my_voice');
  assert.deepEqual(recorded.map(e => e.action), ['request', 'record', 'saved']);
  assert.equal(recorded[2].page, 1);
  assert.equal(recorded[2].duration_ms, 1000);
  assert.doesNotMatch(JSON.stringify(recorded), /Hello|Mama|Papa|audio|blob|base64/);
});
