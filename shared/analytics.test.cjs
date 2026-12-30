// Run: node shared/analytics.test.cjs
'use strict';
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const lib = require('./analytics.js');

function storage() {
  const m = new Map();
  return {
    getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k,v) => m.set(k,String(v)),
    removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null,
    get length() { return m.size; }
  };
}
function emitter() {
  const ls = {};
  return {
    addEventListener(t,f) { (ls[t] ||= []).push(f); },
    emit(t,e={}) { for (const f of ls[t] || []) f({type:t,...e}); }
  };
}
function env(opts={}) {
  const scripts = [];
  const initial = {src:'local'};
  const doc = Object.assign(emitter(), {
    visibilityState:'visible',
    getElementsByTagName: () => [initial,...scripts],
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => {
      const s=Object.assign(emitter(),{});
      return s;
    }
  });
  initial.parentNode={insertBefore:s=>scripts.push(s)};
  const win=Object.assign(emitter(),{
    document:doc, navigator:opts.navigator || {}, crypto:webcrypto,
    localStorage:storage(),sessionStorage:storage(),
    location:{pathname:opts.path || '/toddler-storybooks/books/why-does-the-moon-change/',search:''},
    URLSearchParams,setTimeout,doNotTrack:opts.windowDnt
  });
  return {win,doc,scripts};
}
let passed=0,failed=0;
function check(name,fn) {
  try {fn();passed++;console.log('  ok   '+name);}
  catch(e){failed++;console.log('  FAIL '+name+' -> '+e.stack);}
}
function stub(e,enabled=true,auto=true) {
  const state={sent:[],starts:0,stops:0,bridge:null};
  const config=enabled?{POSTHOG_KEY:'phc_fake'}:{POSTHOG_KEY:''};
  const a=lib.create(e.win,config,false);
  a.registerAdapter('test',{
    enabled:()=>enabled,
    start:(c,b)=>{state.starts++;state.bridge=b;if(!e.delay)b.ready();},
    send:(event,props,options)=>{if(e.throw)throw new Error('blocked');state.sent.push({event,props,options});},
    stop:()=>{state.stops++;}
  });
  if(enabled)a.useAdapter('test');
  else {
    // Selecting a disabled adapter must not start it.
    a.useAdapter('test');
  }
  if(auto&&enabled)a.track('app_open');
  return {a,state};
}
function loadPosthog(e) {
  const calls={init:[],capture:[],identify:0};
  const opts={};
  e.win.posthog={
    __loaded:true,
    init(k,o){calls.init.push([k,o]);Object.assign(opts,o);},
    capture(event,props,o){
      const filtered=this.options.before_send({event,properties:{...props,title:'private title',$current_url:'https://example.com/?name=secret',$referrer:'https://example.com',$ip:'1.2.3.4',$browser:'Chrome',$os:'Android',$device_type:'Mobile'}});
      if(filtered)calls.capture.push({...filtered,options:o});
    },
    identify(){calls.identify++;},
    opt_out_capturing(){this.out=true;},
    opt_in_capturing(){this.out=false;},
    has_opted_out_capturing(){return !!this.out;}
  };
  // The official snippet queued init on the stub. Apply it to the fake loaded SDK.
  const queued=e.stub._i[0];
  const ph=e.win.posthog;
  ph.options=queued[1];
  ph.init(queued[0],queued[1]);
  e.scripts[0].emit('load');
  return {calls,ph};
}
function posthogEnv(config={POSTHOG_KEY:'phc_fake'},opts={}) {
  const e=env(opts);
  e.a=lib.create(e.win,config,true);
  e.stub=e.win.posthog;
  return e;
}

check('no key: no SDK, no storage, no events',()=>{
  const e=posthogEnv({POSTHOG_KEY:''});
  assert.equal(e.a.track('app_open'),false);
  e.a.page(1,'picture');
  e.doc.visibilityState='hidden';e.doc.emit('visibilitychange');
  assert.equal(e.scripts.length,0);
  assert.equal(e.win.posthog,undefined);
  assert.equal(e.win.localStorage.length,0);
  assert.equal(e.win.sessionStorage.length,0);
  e.a.setOptOut(true);
  assert.equal(e.a.status().optedOut,true);
});
check('private PostHog keys are not loaded',()=>{
  const e=posthogEnv({POSTHOG_KEY:'phx_private'});
  assert.equal(e.scripts.length,0);
});
for(const [name,opts] of [
 ['navigator Do Not Track',{navigator:{doNotTrack:'1'}}],
 ['window Do Not Track',{windowDnt:'1'}],
 ['legacy Do Not Track',{navigator:{msDoNotTrack:'1'}}],
 ['Global Privacy Control',{navigator:{globalPrivacyControl:true}}]
]) check(name+' prevents loading and sending',()=>{
  const e=posthogEnv(undefined,opts);
  assert.equal(e.a.track('shelf_view'),false);
  assert.equal(e.scripts.length,0);
  assert.equal(e.win.localStorage.length,0);
});
check('saved opt-out prevents loading',()=>{
  const e=env();e.win.localStorage.setItem('tsb_analytics_opt_out','1');
  const a=lib.create(e.win,{POSTHOG_KEY:'phc_fake'},true);
  assert.equal(a.track('app_open'),false);
  assert.equal(e.scripts.length,0);
});
check('opt-out drops queued events, deletes ID, and persists',()=>{
  const e=env();e.delay=true;
  const {a,state}=stub(e);
  a.track('shelf_view');
  const id=state.bridge.id();
  e.win.localStorage.setItem('tsb_analytics_id',id);
  a.setOptOut(true);
  state.bridge.ready();
  assert.equal(state.sent.length,0);
  assert.equal(e.win.localStorage.getItem('tsb_analytics_id'),null);
  assert.equal(e.win.localStorage.getItem('tsb_analytics_opt_out'),'1');
  assert.equal(a.track('shelf_view'),false);
  a.setOptOut(false);
  assert.equal(a.track('shelf_view'),true);
  assert.notEqual(state.bridge.id(),id);
});
check('sanitization removes free text, unknown fields, and invalid values',()=>{
  assert.deepEqual(lib.sanitize('story_open',{
    story_id:'why-does-the-moon-change',format:'picture',
    name:'Child',audio:'abc',transcript:'hello',extra:'text'
  }),{story_id:'why-does-the-moon-change',format:'picture'});
  assert.equal(lib.sanitize('unknown',{}),null);
  assert.equal(lib.sanitize('__proto__',{}),null);
  assert.equal(lib.sanitize('page_view',{story_id:'My child name',page:1}),null);
  assert.equal(lib.sanitize('page_view',{story_id:'little-rocket',page:'one'}),null);
  assert.equal(lib.sanitize('video_progress',{story_id:'little-rocket',page:1,pct:30}),null);
  assert.equal(lib.sanitize('settings_change',{key:'strictness',value:'some free text'}),null);
  assert.equal(lib.sanitize('settings_change',{key:'childName',value:'x'}),null);
  assert.deepEqual(lib.sanitize('settings_change',{key:'strictness',value:'loose'}),{key:'strictness',value:'loose'});
  assert.deepEqual(lib.sanitize('retry_attempt',{word:'my name is Sam',try:1,passed:false,score:.2,transcript:'secret'}),
    {word:'other',try:1,passed:false,score:.2});
  assert.deepEqual(lib.sanitize('shelf_view',{shelf:{text:'x'}}),{});
});
check('PostHog loads official CDN script with privacy settings',()=>{
  const e=posthogEnv();
  assert.equal(e.scripts.length,1);
  assert.equal(e.scripts[0].src,'https://us-assets.i.posthog.com/static/array.js');
  const {calls}=loadPosthog(e);
  const o=calls.init[0][1];
  assert.equal(o.api_host,'https://us.i.posthog.com');
  assert.equal(o.person_profiles,'identified_only');
  assert.equal(o.disable_session_recording,true);
  for(const k of ['autocapture','capture_pageview','capture_pageleave','capture_heatmaps','enable_heatmaps','capture_exceptions','capture_performance','rageclick']) assert.equal(o[k],false,k);
  for(const k of ['disable_surveys','disable_surveys_automatic_display','respect_dnt']) assert.equal(o[k],true,k);
  assert.equal(calls.capture.length,1);
  const p=calls.capture[0].properties;
  assert.equal(p.distinct_id,e.win.localStorage.getItem('tsb_analytics_id'));
  assert.equal(p.$process_person_profile,false);
  assert.equal(p.$geoip_disable,true);
  for(const k of ['title','$current_url','$referrer','$ip'])assert.equal(k in p,false,k);
  assert.equal(o.before_send({event:'$autocapture',properties:{}}),null);
  e.a.page(1,'picture');
  e.doc.visibilityState='hidden';e.doc.emit('visibilitychange');
  e.win.emit('pagehide');
  const exits=calls.capture.filter(c=>c.event==='story_exit');
  assert.equal(exits.length,1);
  assert.deepEqual({transport:exits[0].options.transport,instant:exits[0].options.send_instantly},{transport:'sendBeacon',instant:true});
  assert.equal(calls.identify,0);
  e.a.setOptOut(true);
  assert.equal(o.before_send({event:'app_open',properties:{}}),null);
});
check('blocked CDN and adapter errors never throw',()=>{
  const e=posthogEnv();
  assert.doesNotThrow(()=>e.scripts[0].emit('error'));
  assert.equal(e.a.track('shelf_view'),false);
  const e2=env();const {a}=stub(e2,true,false);e2.throw=true;
  assert.doesNotThrow(()=>a.track('shelf_view'));
});
check('unavailable browser storage does not break analytics',()=>{
  const e=env();
  Object.defineProperty(e.win,'localStorage',{get(){throw new Error('denied');}});
  const a=lib.create(e.win,{POSTHOG_KEY:'phc_fake'},true);
  assert.equal(a.track('shelf_view'),true);
  a.setOptOut(true);
  assert.equal(a.track('shelf_view'),false);
});
check('story pages, completion, and returning after hiding',()=>{
  const e=env();const {a,state}=stub(e,true,false);
  a.page(1,'picture',false);
  a.page(1,'picture',false);
  a.page(2,'picture',true);
  e.doc.visibilityState='hidden';e.doc.emit('visibilitychange');e.win.emit('pagehide');
  e.doc.visibilityState='visible';e.doc.emit('visibilitychange');
  a.close();
  assert.deepEqual(state.sent.map(x=>x.event),['story_open','page_view','page_view','story_complete','story_exit','story_exit']);
});
check('privacy page sends no usage events',()=>{
  const e=posthogEnv(undefined,{path:'/privacy/'});
  assert.equal(e.scripts.length,0);
  assert.equal(e.a.track('app_open'),false);
});
console.log('\n'+passed+' passed, '+failed+' failed');
process.exit(failed?1:0);
