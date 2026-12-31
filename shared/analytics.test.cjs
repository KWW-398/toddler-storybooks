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
  const scripts = [], timers = new Map();
  let timer = 0;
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
    URL,URLSearchParams,doNotTrack:opts.windowDnt,
    setTimeout(fn) { timers.set(++timer,fn);return timer; },
    clearTimeout(id) { timers.delete(id); }
  });
  function drain() {
    while (timers.size) {
      const [id,fn] = timers.entries().next().value;
      timers.delete(id); fn();
    }
  }
  return {win,doc,scripts,drain};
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
function loadPosthog(e,previousOptOut=false) {
  const calls={init:[],capture:[],identify:0};
  const opts={};
  e.win.posthog={
    __loaded:true, out:previousOptOut,
    get_distinct_id:()=> '01982a58-8162-7d28-b751-7fb04d7ff83d',
    stopSessionRecording(){this.stopped=true;this.options.disable_session_recording=true;},
    set_config(config){Object.assign(this.options, config);},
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
  assert.equal(o.person_profiles,'never');
  assert.equal(o.bootstrap,undefined);
  assert.equal(o.request_batching,true);
  assert.equal(o.disable_session_recording,true);
  for(const k of ['autocapture','capture_pageview','capture_pageleave','capture_heatmaps','enable_heatmaps','capture_exceptions','capture_performance','rageclick']) assert.equal(o[k],false,k);
  for(const k of ['disable_surveys','disable_surveys_automatic_display','respect_dnt']) assert.equal(o[k],true,k);
  assert.equal(calls.capture.length,0,'capture must yield to playback');
  e.drain();
  assert.deepEqual(calls.capture.map(x=>x.event), ['app_open','page_open']);
  const p=calls.capture[0].properties;
  assert.equal(p.distinct_id,e.win.posthog.get_distinct_id());
  assert.equal(e.win.localStorage.getItem('tsb_analytics_id'),null);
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
const FULL={POSTHOG_KEY:'phc_fake',level:'full'};
check('privacy has page analytics and its opt-out stops click, replay and queued events',()=>{
  const e=posthogEnv(FULL,{path:'/privacy/'});
  const {ph,calls}=loadPosthog(e);
  e.drain();
  assert.equal(calls.capture.find(x=>x.event==='page_open').properties.page_id,'privacy');
  const count=calls.capture.length;
  e.a.track('shelf_view');
  e.a.setOptOut(true);
  assert.equal(ph.stopped,true);
  assert.equal(ph.out,true);
  assert.equal(e.a.track('app_open'),false);
  assert.equal(ph.options.before_send({event:'$snapshot',properties:{$snapshot_data:[{}]}}),null);
  e.drain();
  assert.equal(calls.capture.length,count);
});

check('re-enabling from privacy restores only the configured capture level, even after reload',()=>{
  for (const level of ['basic','full']) {
    const e=posthogEnv({...FULL,level},{path:'/privacy/'});
    const {ph}=loadPosthog(e);
    e.a.setOptOut(true);
    assert.equal(ph.options.disable_session_recording,true);
    e.a.setOptOut(false);
    assert.equal(ph.out,false);
    assert.equal(ph.options.disable_session_recording,level==='basic');
    const next=env({path:'/privacy/'});
    next.win.localStorage.setItem('tsb_analytics_opt_out','1');
    next.a=lib.create(next.win,{...FULL,level},true);
    assert.equal(next.scripts.length,0);
    next.a.setOptOut(false);
    next.stub=next.win.posthog;
    const {ph:fresh}=loadPosthog(next,true);
    assert.equal(fresh.has_opted_out_capturing(),false);
    assert.equal(fresh.options.disable_session_recording,level==='basic');
  }
});

check('off, invalid level and empty key never initialize or persist an ID',()=>{
  for(const cfg of [{...FULL,level:'off'},{...FULL,level:'oops'},{...FULL,POSTHOG_KEY:''},{...FULL,POSTHOG_KEY:' '}]) {
    const e=posthogEnv(cfg);
    assert.equal(e.a.fullEnabled(),false);
    e.a.open('picture'); e.a.page(3,'picture'); e.a.track('app_open');
    e.win.emit('load'); e.win.emit('error',{message:'private'}); e.win.emit('pagehide');
    e.drain();
    assert.equal(e.scripts.length,0);
    assert.equal(e.win.posthog,undefined);
    assert.equal(e.win.localStorage.length+e.win.sessionStorage.length,0);
  }
});

check('full preserves masked replay packets and click structure, never form attributes',()=>{
  const e=posthogEnv(FULL,{path:'/labs/my-voice/'});
  const {ph}=loadPosthog(e);
  const o=ph.options, r=o.session_recording;
  assert.equal(o.disable_session_recording,false);
  assert.equal(o.disable_external_dependency_loading,false);
  assert.equal(o.advanced_disable_flags,false);
  assert.equal(o.enable_recording_console_log,false);
  assert.deepEqual(o.autocapture.dom_event_allowlist,['click']);
  assert.ok(o.mask_all_text && o.mask_all_element_attributes && r.maskAllInputs && r.maskAllElementAttributes);
  assert.equal(r.maskTextSelector,'*');
  assert.equal(r.captureCanvas.recordCanvas,false);
  assert.equal(r.recordHeaders || r.recordBody || r.recordCrossOriginIframes,false);
  for(const blocked of ['input','textarea','select','[contenteditable]','video','audio','canvas','img','iframe','a[download]']) {
    assert.ok(r.blockSelector.split(',').includes(blocked),blocked);
  }
  const url='https://example.invalid/labs/my-voice/?email=secret#private';
  assert.equal(r.maskCapturedNetworkRequestFn({name:url,method:'POST'}),null);
  assert.ok(!r.maskCapturedNetworkRequestFn({name:url}).name.includes('secret'));
  const sent=o.before_send({event:'$autocapture',properties:{$event_type:'click',
    $elements:[{tag_name:'button',nth_child:2,attr__value:'secret',text:'private',href:url}],
    $elements_chain:'a[href=secret]', $el_text:'secret', $ip:'1.2.3.4'}});
  assert.deepEqual(sent.properties.$elements,[{tag_name:'button',nth_child:2}]);
  assert.equal(sent.properties.page_id,'my-voice');
  assert.doesNotMatch(JSON.stringify(sent),/secret|private|1\.2\.3\.4/);
  assert.equal(o.before_send({event:'$autocapture',properties:{$event_type:'change'}}),null);
  const packet={$snapshot_bytes:200,$snapshot_data:[{type:3,data:{x:11,y:12}}],$session_id:ph.get_distinct_id()};
  const snap=o.before_send({event:'$snapshot',properties:{...packet,$current_url:url,$ip:'1.2.3.4'}});
  assert.deepEqual(snap.properties.$snapshot_data,packet.$snapshot_data);
  assert.equal(snap.properties.$session_id,packet.$session_id);
  assert.equal(snap.properties.$geoip_disable,true);
  assert.doesNotMatch(JSON.stringify(snap),/secret|private|1\.2\.3\.4/);
  e.drain();
});

check('basic keeps reading progress and excludes detailed speech, errors, clicks and replay',()=>{
  const e=posthogEnv({...FULL,level:'basic'});
  const {ph,calls}=loadPosthog(e);
  assert.equal(e.a.fullEnabled(),false);
  e.a.page(2,'picture');
  assert.equal(e.a.track('page_turn',{from_page:1,to_page:2,method:'tap',direction:'next'}),true);
  assert.equal(e.a.track('retry_attempt',{word:'car',try:1,passed:false,score:.1}),false);
  e.win.emit('error',{message:'secret'});
  assert.equal(ph.options.autocapture,false);
  assert.equal(ph.options.disable_session_recording,true);
  for(const event of ['$snapshot','$autocapture','voice_turn','voice_result','my_story','gesture','js_error']) {
    assert.equal(ph.options.before_send({event,properties:{$snapshot_data:[{}],$event_type:'click'}}),null);
  }
  e.drain();
  assert.deepEqual(calls.capture.map(x=>x.event),['app_open','page_open','story_open','page_view','page_turn']);
  assert.equal(calls.capture[1].properties.device,undefined);
});

check('performance, device and coarse exception events never retain messages or URLs',()=>{
  const e=env({navigator:{language:'zh-TW',standalone:true,userAgent:'Mozilla/5.0 (iPhone) Safari/605.1.15'}});
  e.win.screen={width:390,height:844};
  e.win.performance={getEntriesByType: type=>type==='navigation'
    ? [{type:'navigate',loadEventEnd:351.2,responseStart:51.4,domContentLoadedEventEnd:203.1,transferSize:1500}]
    : [{name:'first-contentful-paint',startTime:110}]};
  e.a=lib.create(e.win,FULL,true);e.stub=e.win.posthog;
  const {calls}=loadPosthog(e);
  e.win.emit('load');
  e.win.emit('error',{filename:'https://example.invalid/assets/reader.js?name=secret',lineno:99,colno:7,
    error:new TypeError('private@example.test'),message:'private'});
  e.win.emit('unhandledrejection',{reason:'secret'});
  e.drain();
  const props=event=>calls.capture.find(x=>x.event===event).properties;
  const page=props('page_open');
  assert.deepEqual([page.os,page.browser,page.device,page.screen_width,page.language,page.standalone],
    ['iOS','Safari','phone',390,'zh-TW',true]);
  const perf=props('load_performance');
  assert.deepEqual([perf.load_ms,perf.ttfb_ms,perf.dom_ready_ms,perf.first_contentful_paint_ms],[351,51,203,110]);
  const errors=calls.capture.filter(x=>x.event==='js_error').map(x=>x.properties);
  assert.equal(errors.length,2);
  assert.equal(errors[0].error_type,'TypeError');assert.equal(errors[0].file,'reader.js');
  assert.equal(errors[1].kind,'unhandledrejection');
  assert.doesNotMatch(JSON.stringify(calls.capture),/private|secret|@|https:|1\.2\.3\.4/);
});

check('one exit per visible interval, including a restore from back/forward cache',()=>{
  const e=posthogEnv(FULL);
  const {calls}=loadPosthog(e);
  e.a.page(3,'picture',false);
  e.doc.visibilityState='hidden';e.doc.emit('visibilitychange');e.win.emit('pagehide');
  e.doc.visibilityState='visible';e.win.emit('pageshow',{persisted:true});e.doc.emit('visibilitychange');
  e.a.page(4,'picture',true);e.win.emit('pagehide');e.drain();
  const rows=name=>calls.capture.filter(e=>e.event===name).map(x=>x.properties);
  assert.deepEqual(rows('page_open').map(p=>p.resumed),[false,true]);
  for(const key of ['page_close','story_exit']) {
    assert.deepEqual(rows(key).map(p=>[p.last_page,p.completed]),[[3,false],[4,true]]);
    assert.ok(rows(key).every(p=>p.elapsed_ms>=0));
  }
});

check('speech alternatives keep their raw text with contact details masked, and nested properties are dropped',()=>{
  const e=posthogEnv(FULL,{path:'/labs/my-story/'});
  e.win.MyStoryGen=require('../labs/my-story/stories.js');
  const {calls}=loadPosthog(e);
  e.a.track('my_story',{action:'generated',toy_index:-1,place_index:-1,word_index:-1,shape_index:2,
    has_nickname:true,translated:true,story_en:'Secret',nickname:'private'});
  e.a.track('voice_result',{turn_id:3,target:'jump',try:1,is_final:false,elapsed_ms:200,result_index:0,
    alternatives:['Jump!','secret@example.test','0912-555-555','陳小明','1.2.3.4','jumping'].map((transcript,i)=>
      ({transcript,confidence:i/10,extra:'private',audio:'secret'}))});
  e.drain();
  const story=calls.capture.find(x=>x.event==='my_story').properties;
  assert.equal(story.story_en, 'secret'); // page-supplied story text is kept (contact details masked)
  const alts=calls.capture.find(x=>x.event==='voice_result').properties.alternatives;
  assert.deepEqual(alts.map(a=>a.transcript),['jump!','[email]','[number]','陳小明','[ip]','jumping']);
  assert.deepEqual(alts.map(a=>a.confidence),[0,.1,.2,.3,.4,.5]);
  assert.doesNotMatch(JSON.stringify(calls.capture),/@|private|1\.2\.3\.4|0912/i);
  assert.match(story.story_en || '', /./);
  assert.ok(!('nickname' in story));
});

check('every source page loads config and analytics once and has a distinct safe route label',()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const base=path.resolve(__dirname,'..'), routes=new Set();
  const win={}; vm.runInNewContext(fs.readFileSync(path.join(__dirname,'analytics-config.js'),'utf8'),{window:win});
  assert.equal(win.AnalyticsConfig.level,'full');
  const files=['index.html','privacy/index.html','retry-demo/index.html'];
  for (const dir of ['books','episodes','labs']) {
    for(const name of fs.readdirSync(path.join(base,dir))) {
      const f=path.posix.join(dir,name,'index.html');
      if (fs.existsSync(path.join(base,f))) files.push(f);
    }
  }
  for (const f of files) {
    const html=fs.readFileSync(path.join(base,f),'utf8');
    const scripts=[...html.matchAll(/<script[^>]*src="([^"?]*analytics(?:-config)?\.js)[^"]*"/g)].map(m=>m[1]);
    assert.deepEqual(scripts.map(s=>path.relative(base,path.resolve(base,path.dirname(f),s)).split(path.sep).join('/')),
      ['shared/analytics-config.js','shared/analytics.js'],f);
    const e=posthogEnv(FULL,{path:'/'+f});
    const {calls}=loadPosthog(e);e.drain();
    const open=calls.capture.find(c=>c.event==='page_open').properties;
    assert.notEqual(open.page_id,'other',f);routes.add(open.page_id);
  }
  assert.ok(files.length>=27);
  assert.equal(routes.size,files.length);
});
console.log('\n'+passed+' passed, '+failed+' failed');
process.exit(failed?1:0);
