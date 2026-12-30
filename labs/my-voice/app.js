(() => {
'use strict';
const $ = id => document.getElementById(id);
const pathAt = location.pathname.lastIndexOf('/labs/my-voice');
const ROOT = new URL(pathAt >= 0 ? location.pathname.slice(0,pathAt+1) : '../../',location.href);
const DEFAULT_BOOK = 'why-does-the-moon-change';
const AC = window.AudioContext || window.webkitAudioContext;
const MAX_SECONDS = 90;
let db = null, ctx = null, persistAsked=false;
let book = null, pages = [], clips = new Map(), idx = 0;
let mode = 'record', voice = 'mama';
let voices = [
  {id:'mama', name:'Mama', zh:'媽媽'},
  {id:'papa', name:'Papa', zh:'爸爸'}
];
let busy = true, recording = null, playback = null;
let catalog = [], discovered = new Map();
let sequence = false, ended = false;

function logMetric(method, ...args) {
  try {
    const a = window.Analytics;
    const sent = a && a[method](...args);
    if (sent && sent.catch) sent.catch(() => {});
  } catch (_) {}
}

// Record activity only. The clips, voice labels and file contents stay local.
function logActivity(action, duration) {
  const properties = { action, book_id: book && book.slug, page: idx + 1 };
  if (Number.isFinite(duration)) properties.duration_ms = Math.round(duration * 1000);
  logMetric('track', 'my_voice', properties);
}
function logPage(next, method) {
  if (idx === next) return;
  logMetric('track', 'page_turn', {
    from_page: idx + 1, to_page: next + 1, method,
    direction: Math.abs(next - idx) > 1 ? 'jump' : next > idx ? 'next' : 'back'
  });
}
function pair(en, zh) { return en + (zh ? ' · ' + zh : ''); }
function status(en, zh, error=false) {
  $('status').textContent = pair(en, zh);
  $('status').classList.toggle('error', error);
}
function clearStatus(){ $('status').textContent=''; $('status').classList.remove('error'); }
function bilingual(el, en, zh) {
  el.replaceChildren(document.createTextNode(en + ' '));
  if(zh){ const s=document.createElement('span'); s.lang='zh-Hant'; s.textContent=zh; el.append(s); }
}
function stored(key, value) {
  try {
    if(value===undefined) return localStorage.getItem(key);
    localStorage.setItem(key,value);
  } catch(e) { return null; }
}
function remember(){ stored('storybooks.myVoice.voice', voice); }
function voiceInfo(){ return voices.find(v=>v.id===voice) || voices[0]; }
function clipKey(bookId, voiceId, page){ return JSON.stringify([bookId,voiceId,page]); }

function openDB(){
  return new Promise((resolve,reject)=>{
    if(!window.indexedDB){ reject(new Error('IndexedDB unavailable')); return; }
    const req=indexedDB.open('storybooks-my-voice',1);
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('clips',{keyPath:'key'});
      req.result.createObjectStore('voices',{keyPath:'id'});
    };
    req.onsuccess=()=>{
      const d=req.result;
      d.onversionchange=()=>d.close();
      resolve(d);
    };
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>status('Close other tabs of this page to open saved recordings.','請關閉其他開啟此頁面的分頁。',true);
  });
}
function readStore(name, query){
  return new Promise((resolve,reject)=>{
    if(!db){reject(new Error('Storage unavailable'));return;}
    const tx=db.transaction(name,'readonly');
    const req=query ? query(tx.objectStore(name)) : tx.objectStore(name).getAll();
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error || new Error('Storage aborted'));
  });
}
function writeDB(operations){
  return new Promise((resolve,reject)=>{
    if(!db){reject(new Error('Storage unavailable'));return;}
    let tx;
    try {
      tx=db.transaction(['clips','voices'],'readwrite');
      for(const op of operations){
        const s=tx.objectStore(op.store);
        if(op.remove!==undefined) s.delete(op.remove);
        else s.put(op.value);
      }
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error || new Error('Storage aborted'));
    } catch(e){reject(e);}
  });
}

async function readBook(entry){
  if(discovered.has(entry.slug)) return discovered.get(entry.slug);
  const promise=(async()=>{
    const res=await fetch(new URL('books/'+entry.slug+'/book.js',ROOT));
    if(!res.ok) throw new Error('Book unavailable');
    const source=await res.text();
    // Same-origin book data, in the site's existing window.BOOK format.
    const holder={};
    new Function('window',source)(holder);
    const b=holder.BOOK;
    if(!b || !Array.isArray(b.pages)) throw new Error('Unsupported book');
    return Object.assign({},b,{slug:entry.slug});
  })();
  discovered.set(entry.slug,promise);
  try {return await promise;}
  catch(e){discovered.delete(entry.slug);throw e;}
}
function isPictureBook(b){
  return b && !b.videoSplit && b.pages.some(p=>p.text && p.image) &&
    b.pages.some(p=>p.audio);
}

function asset(path){ return new URL('books/'+book.slug+'/'+path,ROOT).href; }

function readClips(slug, voiceId, list){
  return new Promise((resolve,reject)=>{
    if(!db){resolve(new Map());return;}
    const result=new Map();
    try{
      const tx=db.transaction('clips','readonly');
      const s=tx.objectStore('clips');
      list.forEach(p=>{
        const req=s.get(clipKey(slug,voiceId,p.index));
        req.onsuccess=()=>{if(req.result)result.set(p.index,req.result);};
      });
      tx.oncomplete=()=>resolve(result);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error||new Error('Storage aborted'));
    }catch(e){reject(e);}
  });
}
async function refreshClips(){
  if(book) clips=await readClips(book.slug,voice,pages);
}
function audioContext(){
  try{if(navigator.audioSession)navigator.audioSession.type=recording&&!recording.released?'play-and-record':'playback';}catch(e){}
  if(!ctx && AC) ctx=new AC();
  if(ctx && ctx.state!=='running'){ try{ const p=ctx.resume(); if(p&&p.catch)p.catch(()=>{}); }catch(e){} }
  return ctx;
}
async function decode(blob){
  const c=audioContext();
  if(!c)throw new Error('Web Audio unavailable');
  const data=await blob.arrayBuffer();
  return await new Promise((resolve,reject)=>{
    let settled=false;
    const ok=b=>{if(!settled){settled=true;resolve(b);}};
    const fail=e=>{if(!settled){settled=true;reject(e||new Error('Cannot decode audio'));}};
    try{
      const p=c.decodeAudioData(data,ok,fail);
      if(p&&p.then)p.then(ok,fail);
    }catch(e){fail(e);}
  });
}
async function analyze(blob){
  const buffer=await decode(blob);
  const duration=buffer.duration;
  const rate=buffer.sampleRate;
  const size=Math.max(1,Math.floor(rate*.02));
  const frames=[];
  const channels=[];
  for(let c=0;c<buffer.numberOfChannels;c++)channels.push(buffer.getChannelData(c));
  let peak=0;
  for(let i=0;i<buffer.length;i+=size){
    let sum=0;
    const end=Math.min(buffer.length,i+size);
    for(let j=i;j<end;j++){
      for(const ch of channels)sum+=ch[j]*ch[j];
    }
    const rms=Math.sqrt(sum/Math.max(1,(end-i)*channels.length));
    frames.push(rms);
    if(rms>peak)peak=rms;
  }
  if(peak<.004)return {silent:true,duration};
  const threshold=Math.max(.004,Math.min(.025,peak*.06));
  let first=-1,last=-1;
  for(let i=0;i<frames.length;i++){
    if(frames[i]>=threshold){if(first<0)first=i;last=i;}
  }
  if(first<0)return {silent:true,duration};
  return {
    silent:false,duration,
    start:Math.max(0,first*size/rate-.15),
    end:Math.min(duration,(last+1)*size/rate+.25)
  };
}

function mimeType(){
  if(!window.MediaRecorder)return null;
  if(!MediaRecorder.isTypeSupported)return '';
  for(const t of ['audio/webm;codecs=opus','audio/webm','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/aac']){
    try{if(MediaRecorder.isTypeSupported(t))return t;}catch(e){}
  }
  return '';
}
function supported(){
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}
function setLevel(level){
  const n=Math.round(Math.max(0,Math.min(1,level))*100);
  $('meterFill').style.width=n+'%';
  $('meter').setAttribute('aria-valuenow',String(n));
}
function releaseRecording(r){
  if(r.released)return;
  r.released=true;
  clearInterval(r.timer);
  if(r.raf)cancelAnimationFrame(r.raf);
  if(r.stream)r.stream.getTracks().forEach(t=>{t.onended=null;t.stop();});
  try{if(r.source)r.source.disconnect();}catch(e){}
  try{if(r.analyser)r.analyser.disconnect();}catch(e){}
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch(e){}
  setLevel(0);
}
function formatTime(sec){
  sec=Math.max(0,Math.floor(sec||0));
  return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
}

async function startRecording(){
  if(document.hidden||busy||recording||!book||!pages[idx])return;
  stopPlayback(); clearStatus();
  if(!db){status('This browser cannot save recordings. Try a regular browser window.','此瀏覽器無法儲存錄音，請使用一般瀏覽視窗。',true);return;}
  if(!supported()){status('Recording needs a browser with microphone support, such as Chrome or Safari, over HTTPS.','錄音需要支援麥克風的瀏覽器（如 Chrome 或 Safari）及 HTTPS 連線。',true);return;}
  audioContext();
  const p=pages[idx];
  const r={slug:book.slug,voice,page:p.index,text:p.text,chunks:[]};
  recording=r;
  busy=true;render();
  logActivity('request');
  status('Waiting for microphone permission…','等待麥克風權限…');
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    // A permission prompt can outlive Stop, a page hide, or even a new take.
    if(recording!==r||document.hidden){
      stream.getTracks().forEach(t=>t.stop());
      if(recording===r)stopRecording();
      return;
    }
    r.stream=stream;
    const type=mimeType();
    const options={audioBitsPerSecond:64000};
    if(type)options.mimeType=type;
    let rec;
    try{rec=new MediaRecorder(r.stream,options);}
    catch(e){rec=type?new MediaRecorder(r.stream,{mimeType:type}):new MediaRecorder(r.stream);}
    r.rec=rec;
    rec.ondataavailable=e=>{if(e.data&&e.data.size)r.chunks.push(e.data);};
    rec.onstop=()=>finishRecording(r);
    rec.onerror=()=>{
      r.error=true;
      if(recording===r)stopRecording();
    };
    rec.start(250);
    r.started=performance.now();
    logActivity('record');
    busy=false;
    try{
      const c=audioContext();
      r.source=c.createMediaStreamSource(r.stream);
      r.analyser=c.createAnalyser();
      r.analyser.fftSize=1024;
      r.source.connect(r.analyser);
      const data=new Float32Array(r.analyser.fftSize);
      const tick=()=>{
        if(recording!==r||r.released)return;
        r.analyser.getFloatTimeDomainData(data);
        let sum=0;for(const n of data)sum+=n*n;
        setLevel(Math.sqrt(sum/data.length)*4.5);
        r.raf=requestAnimationFrame(tick);
      };
      tick();
    }catch(e){ /* Recording still works if the level meter is unavailable. */ }
    r.timer=setInterval(()=>{
      const sec=(performance.now()-r.started)/1000;
      $('timer').textContent=formatTime(sec);
      if(sec>=MAX_SECONDS)stopRecording();
    },200);
    r.stream.getAudioTracks().forEach(t=>{t.onended=()=>{if(recording===r)stopRecording();};});
    $('timer').textContent='0:00';
    status('Recording. Read the page, then tap Stop.','錄音中，請朗讀這一頁，完成後點選停止。');
    render();
  }catch(e){
    if(recording!==r)return;
    releaseRecording(r);
    recording=null;busy=false;
    const denied=e && (e.name==='NotAllowedError'||e.name==='SecurityError');
    logActivity(denied?'denied':'error');
    if(denied)
      status('Microphone access was blocked. Allow the microphone in your browser and try again.','麥克風權限遭到封鎖，請在瀏覽器中允許使用麥克風後再試一次。',true);
    else if(e && e.name==='NotFoundError')
      status('No microphone was found. Connect a microphone and try again.','找不到麥克風，請連接麥克風後再試一次。',true);
    else status('Could not start recording. Please try again.','無法開始錄音，請再試一次。',true);
    render();
  }
}
function stopRecording(){
  const r=recording;
  if(!r||r.released)return;
  if(!r.rec){
    recording=null;busy=false;
    logActivity('cancel');
    status('Recording canceled.','已取消錄音。');
    render();
    return;
  }
  busy=true;
  // A suspended browser may never deliver the recorder's final event. In
  // that case unlock the controls without saving a potentially partial take.
  r.stopTimer=setTimeout(()=>{r.error=true;finishRecording(r);},5000);
  try{
    if(r.rec.state!=='inactive')r.rec.stop();
  }catch(e){r.error=true;finishRecording(r);}
  // Stop capturing now, even if the final dataavailable/stop events are delayed.
  releaseRecording(r);
  render();
}
async function finishRecording(r){
  if(recording!==r||r.finishing)return;
  clearTimeout(r.stopTimer);
  r.finishing=true;busy=true;
  releaseRecording(r);
  render();
  try{
    if(r.error)throw new Error('Recording interrupted');
    const blob=new Blob(r.chunks,{type:r.rec.mimeType||r.chunks[0]?.type||'audio/webm'});
    if(!blob.size)throw new Error('Empty recording');
    // Playback needs this same decoder. Never replace a good take on failure.
    const trim=await analyze(blob);
    if(trim.silent){
      logActivity('silent');
      status('We could not hear any sound. Please try recording again.','沒有聽到聲音，請再錄一次。',true);
      return;
    }
    const clip={
      key:clipKey(r.slug,r.voice,r.page),book:r.slug,voice:r.voice,page:r.page,
      text:r.text,blob,start:trim.start,end:trim.end,duration:trim.duration,created:Date.now()
    };
    try{await writeDB([{store:'clips',value:clip}]);}
    catch(e){
      logActivity('error');
      status('Could not save the recording. Device storage may be full; export a backup or delete an old recording.','無法儲存錄音，裝置空間可能不足；請匯出備份或刪除舊錄音。',true);
      return;
    }
    clips.set(r.page,clip);
    logActivity('saved',clip.end-clip.start);
    const removed=Math.max(0,clip.duration-(clip.end-clip.start));
    status('Saved on this device.'+(removed>.15?' Silence trimmed.':''),'已儲存在這台裝置。'+(removed>.15?'已修剪靜音。':''));
    if(!persistAsked&&navigator.storage&&navigator.storage.persist){persistAsked=true;navigator.storage.persist().catch(()=>{});}
  }catch(e){
    logActivity('error');
    status('Could not finish the recording. Please try again.','無法完成錄音，請再試一次。',true);
  }finally{
    recording=null;busy=false;render();
  }
}

function fallbackOptions(){
  const keys=new Set();
  for(const p of pages){
    if(p.audio&&typeof p.audio==='object')Object.keys(p.audio).forEach(k=>keys.add(k));
    else if(typeof p.audio==='string')keys.add('default');
  }
  return [...keys];
}
function setupFallback(){
  const sel=$('fallbackSelect'), previous=sel.value;
  sel.replaceChildren();
  const labels={female:'Site narration: Mama · 網站朗讀：媽媽',male:'Site narration: Papa · 網站朗讀：爸爸',eleven:'ElevenLabs · 網站朗讀',default:'Site narration · 網站朗讀'};
  const opts=fallbackOptions();
  for(const k of opts){
    const o=document.createElement('option');o.value=k;o.textContent=labels[k]||k;sel.append(o);
  }
  if(!opts.length){
    const o=document.createElement('option');o.value='device';o.textContent='Device voice · 裝置朗讀';sel.append(o);
  }
  let initial=voice==='papa'?'male':'female';
  if(stored('storybooks.narrationSource')==='elevenlabs'&&opts.includes('eleven'))initial='eleven';
  sel.value=opts.includes(initial)?initial:(opts[0]||'device');
  if(initial!==previous && previous && sel.dataset.user===book.slug && opts.includes(previous))sel.value=previous;
}
function fallbackUrl(p){
  if(!p.audio)return null;
  if(typeof p.audio==='string')return asset(p.audio);
  const a=p.audio;
  const path=a[$('fallbackSelect').value]||a.female||a.male||Object.values(a)[0];
  return path?asset(path):null;
}

// Each playback object is invalidated when the parent changes pages or stops.
async function playCurrent(auto=false, original=false){
  stopPlayback();
  if(!book||!pages[idx])return;
  ended=false;
  const page=pages[idx];
  const clip=!original&&clips.get(page.index);
  const p={auto,kind:clip?'recording':'fallback',paused:false,offset:0};
  playback=p;sequence=auto;
  logActivity(clip?'play_saved':'play_original');
  audioContext();
  render();
  if(clip){
    try{
      const buffer=await decode(clip.blob);
      if(!active(p))return;
      p.buffer=buffer;
      p.offset=clip.start||0;
      p.end=Math.min(buffer.duration,clip.end||buffer.duration);
      if(ctx.state!=='running')await ctx.resume();
      if(!active(p))return;
      if(!p.paused)startBuffer(p);
      render();
    }catch(e){
      if(!active(p))return;
      cancelSource(p);
      p.buffer=null;
      status('Could not play this recording. Try recording this page again.','無法播放這段錄音，請重新錄製這一頁。',true);
      stopPlayback();render();
    }
  }else{
    const url=fallbackUrl(page);
    if(!url){speak(p,page.text);return;}
    try{
      const res=await fetch(url);
      if(!res.ok)throw new Error('Narration unavailable');
      const buffer=await decode(await res.blob());
      if(!active(p))return;
      p.buffer=buffer;p.offset=0;p.end=buffer.duration;
      if(ctx.state!=='running')await ctx.resume();
      if(!active(p))return;
      if(!p.paused)startBuffer(p);
      render();
    }catch(e){
      if(!active(p))return;
      status('Site narration could not play. Trying the device voice.','網站朗讀無法播放，正在改用裝置朗讀。');
      speak(p,page.text);
    }
  }
}
function stopPlayback(){
  const p=playback;
  playback=null;sequence=false;
  if(p){
    p.dead=true;
    clearTimeout(p.timer);
    cancelSource(p);
    if(p.utterance){
      p.utterance.onend=null;p.utterance.onerror=null;
      try{window.speechSynthesis.cancel();}catch(e){}
    }
  }
}
function active(p){return playback===p&&!p.dead;}
function cancelSource(p){
  if(p.source){p.source.onended=null;try{p.source.stop();}catch(e){}try{p.source.disconnect();}catch(e){}p.source=null;}
}
function finished(p){
  if(!active(p)||p.waiting)return;
  cancelSource(p);
  p.waiting=true;
  if(p.auto){
    p.timer=setTimeout(()=>{
      if(!active(p))return;
      if(idx<pages.length-1){
        logPage(idx+1,'auto');
        stopPlayback();idx++;render(true);playCurrent(true);
      }else{
        logActivity('complete');
        stopPlayback();ended=true;
        status('The end! Thank you for reading together, friend.','故事結束了！謝謝你一起陪小朋友聽故事。');
        render();
      }
    },650);
  }else{stopPlayback();render();}
}
function startBuffer(p){
  if(!active(p))return;
  const source=ctx.createBufferSource();
  source.buffer=p.buffer;source.connect(ctx.destination);
  p.source=source;p.clock=ctx.currentTime;
  source.onended=()=>{if(active(p)&&p.source===source)finished(p);};
  source.start(0,p.offset,Math.max(.01,p.end-p.offset));
  document.dispatchEvent(new CustomEvent('myvoice:play',{detail:{book:book.slug,page:idx,kind:p.kind,start:p.offset,end:p.end}}));
}
function speak(p,text){
  if(!active(p))return;
  if(window.speechSynthesis&&window.SpeechSynthesisUtterance&&text){
    p.kind=p.kind==='recording'?'recording':'device';
    const u=new SpeechSynthesisUtterance(text);
    u.lang='en-US';u.rate=.9;
    p.utterance=u;
    u.onend=()=>{if(active(p))finished(p);};
    u.onerror=()=>{
      if(!active(p))return;
      stopPlayback();status('Could not read this page aloud. Use Next to continue.','無法朗讀這一頁，請按下一頁繼續。',true);render();
    };
    if(!p.paused)window.speechSynthesis.speak(u);
    render();
  }else{
    stopPlayback();
    status('No narration is available for this page. Use Next to continue.','這一頁沒有可用的朗讀，請按下一頁繼續。',true);
    render();
  }
}
function pausePlayback(){
  const p=playback;
  if(!p||p.paused)return;
  p.paused=true;
  if(p.waiting){
    clearTimeout(p.timer);p.waitingPaused=true;
  }else if(p.source){
    p.offset=Math.min(p.end,p.offset+(ctx.currentTime-p.clock));
    cancelSource(p);
  }else if(p.utterance){
    try{window.speechSynthesis.pause();}catch(e){}
  }
  render();
}
function resumePlayback(){
  const p=playback;
  if(!p||!p.paused)return;
  audioContext();
  p.paused=false;
  if(p.waitingPaused){
    p.waitingPaused=false;p.waiting=false;finished(p);
  }else if(p.buffer){
    startBuffer(p);
  }else if(p.utterance){
    window.speechSynthesis.resume();
  }
  render();
}

function locked(){return busy||!!recording;}
function renderVoices(){
  const box=$('voices');box.replaceChildren();
  for(const v of voices){
    const b=document.createElement('button');b.type='button';
    b.dataset.voice=v.id;
    bilingual(b,v.name,v.zh||'');
    b.setAttribute('aria-pressed',String(v.id===voice));
    b.disabled=locked();
    b.onclick=()=>changeVoice(v.id);
    box.append(b);
  }
  const add=document.createElement('button');add.type='button';add.id='customBtn';add.className='add';
  bilingual(add,'+ Custom','自訂名稱');add.disabled=locked()||!db;
  add.onclick=()=>{$('customForm').hidden=false;$('customName').focus();};
  box.append(add);
}
function render(animate=false){
  const lock=locked();
  $('bookSelect').disabled=lock;
  if(book)$('bookSelect').value=book.slug;
  renderVoices();
  $('recordMode').disabled=lock;$('playMode').disabled=lock;
  $('recordMode').setAttribute('aria-pressed',String(mode==='record'));
  $('playMode').setAttribute('aria-pressed',String(mode==='play'));
  $('recordPanel').hidden=mode!=='record';$('playPanel').hidden=mode!=='play';
  const capturing=!!recording&&!!recording.rec&&!recording.released;
  $('workspace').classList.toggle('recording',capturing);
  $('workspace').classList.toggle('playing-mode',mode==='play');
  $('workspace').setAttribute('aria-busy',String(busy));
  if(!book||!pages.length)return;
  const p=pages[idx], clip=clips.get(p.index);
  const v=voiceInfo();
  const img=p.image?asset(p.image):'';
  if($('pageImage').getAttribute('src')!==img)$('pageImage').src=img;
  $('pageImage').alt=p.text||book.title;
  $('pageCount').textContent=(idx+1)+' / '+pages.length;
  $('bookTitle').textContent=pair(book.title,book.titleZh);
  $('pageText').textContent=p.text;
  $('pageText').classList.toggle('long',(p.text||'').length>100);
  $('progress').textContent=v.name+' · '+clips.size+' / '+pages.length+' recorded · 已錄音';
  if(recording&&!recording.rec){
    $('pageState').textContent=pair('Waiting for microphone permission','等待麥克風權限');
  }else if(recording&&recording.released){
    $('pageState').textContent=pair('Checking recording','正在檢查錄音');
  }else if(capturing){
    $('pageState').textContent=pair('● Recording as '+v.name,'正在錄製');
  }else if(mode==='play'){
    $('pageState').textContent=ended?pair('The end','故事結束'):clip?pair('♥ '+v.name+"'s recording",'家庭錄音'):pair('Site narration', '網站朗讀');
  }else if(clip){
    const changed=clip.text&&clip.text!==p.text;
    $('pageState').textContent=pair('✓ '+v.name+' · '+(clip.end-clip.start).toFixed(1)+' seconds','已儲存'+(changed?'；此頁文字已更新，建議重新錄音':''));
  }else $('pageState').textContent=pair('Not recorded yet','這一頁尚未錄音');

  bilingual($('recordLabel'),clip?'Re-record':'Record',clip?'重新錄音':'開始錄音');
  $('recordBtn').disabled=lock||!db;
  $('recordBtn').hidden=!!recording;
  $('stopBtn').disabled=!recording||!!recording.released;
  $('previewBtn').disabled=lock||!clip;
  const previewing=mode==='record'&&playback;
  if(previewing)bilingual($('previewBtn'),'■ Stop listening','停止試聽');
  else bilingual($('previewBtn'),'▶ Play recording','試聽錄音');
  if(previewing&&clip)$('previewBtn').disabled=lock;
  $('deleteBtn').disabled=lock||!clip;
  $('listenOriginal').disabled=lock;
  if(previewing&&playback.kind!=='recording')bilingual($('listenOriginal'),'Stop listening','停止試聽');
  else bilingual($('listenOriginal'),'Listen to site narration','聽聽網站朗讀');
  bilingual($('meterState'),capturing?'● Recording':'Microphone',capturing?'錄音中':'麥克風');

  if(playback&&mode==='play'){
    if(playback.paused)bilingual($('playBtn'),'▶ Resume','繼續播放');
    else bilingual($('playBtn'),'Ⅱ Pause','暫停');
  }else if(ended)bilingual($('playBtn'),'▶ Play again','再播放一次');
  else if(idx>0)bilingual($('playBtn'),'▶ Play from this page','從這一頁播放');
  else bilingual($('playBtn'),'▶ Play from the beginning','從頭播放');
  $('playBtn').disabled=lock;$('replayBtn').disabled=lock;
  $('fallbackSelect').disabled=lock;
  $('prevBtn').disabled=lock||idx===0;
  $('nextBtn').disabled=lock||idx===pages.length-1;
  $('exportBtn').disabled=lock||!clips.size;
  $('importBtn').disabled=lock||!db;

  const strip=$('pages');strip.replaceChildren();
  pages.forEach((pg,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent=String(i+1);
    const saved=clips.has(pg.index);
    if(saved)b.className='saved';
    if(i===idx)b.setAttribute('aria-current','true');
    b.setAttribute('aria-label','Page '+(i+1)+' 第 '+(i+1)+' 頁'+(saved?' · recorded 已錄音':''));
    b.disabled=lock;b.onclick=()=>go(i);
    strip.append(b);
  });
  if(animate){
    const s=$('spread');s.classList.remove('flip');void s.offsetWidth;s.classList.add('flip');
  }
}
function go(i,method='tap'){
  if(locked()||i<0||i>=pages.length)return;
  logPage(i,method);
  const auto=mode==='play'&&sequence&&playback&&!playback.paused;
  stopPlayback();ended=false;clearStatus();idx=i;
  $('timer').textContent='0:00';
  render(true);
  if(auto)playCurrent(true);
}
async function changeVoice(id){
  if(locked()||id===voice)return;
  stopPlayback();busy=true;render();clearStatus();
  const previous=voice;
  try{
    voice=id;await refreshClips();remember();setupFallback();
    logActivity('select_voice');
  }catch(e){
    voice=previous;
    try{await refreshClips();}catch(_){}
    status('Could not load saved recordings.','無法讀取已儲存的錄音。',true);
  }finally{busy=false;ended=false;render();}
}
async function loadBook(slug){
  stopPlayback();busy=true;render();
  const previous={book,pages,clips,idx};
  try{
    const b=await readBook({slug});
    if(!isPictureBook(b))throw new Error('Unsupported book');
    const list=b.pages.map((p,index)=>Object.assign({},p,{index})).filter(p=>typeof p.text==='string'&&p.text.trim());
    const loaded=await readClips(slug,voice,list);
    book=b;pages=list;clips=loaded;idx=0;ended=false;
    logActivity('open');
    $('fallbackSelect').dataset.user='';
    setupFallback();
    try{
      const u=new URL(location.href);u.searchParams.set('book',slug);
      history.replaceState(null,'',u);
    }catch(e){}
    return true;
  }catch(e){
    ({book,pages,clips,idx}=previous);
    status('Could not open this book. Please try again.','無法開啟這本書，請再試一次。',true);
    return false;
  }finally{busy=false;render();}
}
function setMode(next){
  if(locked()||mode===next)return;
  stopPlayback();mode=next;ended=false;clearStatus();
  if(mode==='play')idx=0;
  render();
}
function blobToBase64(blob){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>resolve(String(r.result).split(',')[1]||'');
    r.onerror=()=>reject(r.error);r.readAsDataURL(blob);
  });
}
function base64ToBlob(data,type){
  const raw=atob(data);
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return new Blob([bytes],{type});
}
async function exportClips(){
  if(locked()||!book||!clips.size)return;
  busy=true;render();
  try{
    const v=voiceInfo(), records=[];
    for(const p of pages){
      const c=clips.get(p.index);if(!c)continue;
      records.push({page:c.page,text:c.text,type:c.blob.type,start:c.start,end:c.end,duration:c.duration,audio:await blobToBase64(c.blob)});
    }
    const data={format:'toddler-storybooks-parent-voice',version:1,book:book.slug,voice:{id:v.id,name:v.name},recordings:records};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    const a=document.createElement('a');
    // The temporary download element contains a personalized filename.
    a.className='ph-no-capture';
    const safe=v.name.replace(/[^\p{L}\p{N}_-]+/gu,'_')||'voice';
    a.href=url;a.download=book.slug+'-'+safe+'.json';
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    logActivity('export');
    status('Your recordings were exported as a file.','已將錄音匯出成檔案。');
  }catch(e){status('Could not export these recordings.','無法匯出這些錄音。',true);}
  finally{busy=false;render();}
}
function customId(){
  return 'custom-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
}
async function importClips(file){
  if(!file||locked())return;
  stopPlayback();busy=true;render();clearStatus();
  try{
    if(file.size>100*1024*1024)throw new Error('File too large');
    const data=JSON.parse(await file.text());
    if(!data||data.format!=='toddler-storybooks-parent-voice'||data.version!==1||
       typeof data.book!=='string'||!catalog.some(e=>e.slug===data.book)||
       !data.voice||typeof data.voice.name!=='string'||!Array.isArray(data.recordings)||!data.recordings.length)
      throw new Error('Invalid file');
    const name=data.voice.name.trim();
    if(!name||name.length>24)throw new Error('Invalid voice');
    const b=await readBook({slug:data.book});
    if(!isPictureBook(b))throw new Error('Invalid book');
    let target=voices.find(v=>v.name.toLocaleLowerCase()===name.toLocaleLowerCase());
    const isNew=!target;
    if(!target)target={id:customId(),name};
    const list=b.pages.map((p,index)=>Object.assign({},p,{index})).filter(p=>typeof p.text==='string'&&p.text.trim());
    const seen=new Set(), imported=[];
    if(data.recordings.length>list.length)throw new Error('Too many recordings');
    for(const c of data.recordings){
      if(!c||!Number.isInteger(c.page)||!list.some(p=>p.index===c.page)||seen.has(c.page)||
         typeof c.audio!=='string'||!c.audio||typeof c.type!=='string'||
         !/^audio\/(webm|mp4|aac|ogg|wav|mpeg|x-m4a)(;[\w =.,;+\-/]*)?$/i.test(c.type)||
         ![c.start,c.end,c.duration].every(n=>typeof n==='number'&&Number.isFinite(n))||
         c.start<0||c.end<=c.start||c.duration<c.end-.05||c.duration>300)
        throw new Error('Invalid recording');
      seen.add(c.page);
      const page=list.find(p=>p.index===c.page);
      if(c.text!==page.text)throw new Error('Page text changed');
      const blob=base64ToBlob(c.audio,c.type);
      const duration=(await decode(blob)).duration;
      if(!Number.isFinite(duration)||duration<=c.start||duration+.05<c.end)throw new Error('Invalid audio');
      imported.push({key:clipKey(b.slug,target.id,c.page),book:b.slug,voice:target.id,page:c.page,
        text:c.text,blob,start:c.start,end:Math.min(c.end,duration),duration,created:Date.now()});
    }
    const existing=await readClips(b.slug,target.id,list);
    const overlaps=imported.filter(c=>existing.has(c.page)).length;
    if(overlaps&&!confirm('Replace '+overlaps+' existing recording(s) for '+target.name+' in '+b.title+'?\n要取代 '+target.name+' 已有的 '+overlaps+' 頁錄音嗎？')){
      status('Import canceled.','已取消匯入。');return;
    }
    const ops=imported.map(value=>({store:'clips',value}));
    if(isNew)ops.push({store:'voices',value:target});
    try{await writeDB(ops);}
    catch(e){status('Could not save imported recordings. Check available device storage.','無法儲存匯入的錄音，請檢查裝置儲存空間。',true);return;}
    if(isNew)voices.push(target);
    voice=target.id;remember();
    book=b;pages=list;idx=0;ended=false;
    await refreshClips();setupFallback();
    const u=new URL(location.href);u.searchParams.set('book',b.slug);history.replaceState(null,'',u);
    logActivity('import');
    status('Imported '+imported.length+' recording(s) for '+target.name+'.','已匯入 '+imported.length+' 頁錄音。');
  }catch(e){
    status('Could not import this file. Choose a recording backup exported from this page.','無法匯入此檔案，請選擇由此頁面匯出的錄音備份。',true);
  }finally{busy=false;$('importFile').value='';render();}
}

$('recordBtn').onclick=startRecording;
$('stopBtn').onclick=stopRecording;
$('previewBtn').onclick=()=>{
  if(locked())return;
  if(playback&&playback.kind==='recording'){stopPlayback();render();return;}
  playCurrent(false);
};
$('listenOriginal').onclick=()=>{
  if(locked())return;
  if(playback&&playback.kind!=='recording'){stopPlayback();render();return;}
  playCurrent(false,true);
};
$('deleteBtn').onclick=async()=>{
  if(locked())return;
  const c=clips.get(pages[idx].index);if(!c)return;
  if(!confirm('Delete this page’s recording?\n要刪除這一頁的錄音嗎？'))return;
  stopPlayback();busy=true;render();
  try{await writeDB([{store:'clips',remove:c.key}]);clips.delete(c.page);logActivity('delete');status('Recording deleted.','已刪除錄音。');}
  catch(e){status('Could not delete the recording.','無法刪除錄音。',true);}
  finally{busy=false;render();}
};
$('recordMode').onclick=()=>setMode('record');
$('playMode').onclick=()=>setMode('play');
$('prevBtn').onclick=()=>go(idx-1);
$('nextBtn').onclick=()=>go(idx+1);
$('bookSelect').onchange=()=>{if(!locked()){clearStatus();loadBook($('bookSelect').value);}};
$('playBtn').onclick=()=>{
  if(locked())return;
  if(playback){if(playback.paused)resumePlayback();else pausePlayback();}
  else{clearStatus();if(ended){idx=0;ended=false;}playCurrent(true);}
};
$('replayBtn').onclick=()=>{if(!locked()){clearStatus();playCurrent(true);}};
$('fallbackSelect').onchange=()=>{
  const choice=$('fallbackSelect').value;
  logMetric('track','narration_choice',{voice:choice==='eleven'?'ElevenLabs':choice==='device'?'Other':'Original'});
  $('fallbackSelect').dataset.user=book.slug;
  if(playback&&playback.kind!=='recording')playCurrent(sequence);
};
$('customCancel').onclick=()=>{$('customForm').hidden=true;$('customName').value='';};
$('customForm').onsubmit=async e=>{
  e.preventDefault();if(locked())return;
  const name=$('customName').value.trim().slice(0,24);
  if(!name)return;
  let v=voices.find(v=>v.name.toLocaleLowerCase()===name.toLocaleLowerCase());
  if(!v){
    v={id:customId(),name};
    busy=true;render();
    try{await writeDB([{store:'voices',value:v}]);voices.push(v);}
    catch(err){status('Could not save this name.','無法儲存這個名稱。',true);return;}
    finally{busy=false;render();}
  }
  $('customForm').hidden=true;$('customName').value='';
  await changeVoice(v.id);
};
$('exportBtn').onclick=exportClips;
$('importBtn').onclick=()=>{if(!locked())$('importFile').click();};
$('importFile').onchange=e=>importClips(e.target.files[0]);
document.addEventListener('keydown',e=>{
  if(e.target.closest('input,select,textarea,summary')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='ArrowRight'){e.preventDefault();go(idx+1,'key');}
  if(e.key==='ArrowLeft'){e.preventDefault();go(idx-1,'key');}
});
function onHide(){
  stopRecording();
  if(playback)pausePlayback();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)onHide();});
window.addEventListener('pagehide',onHide);
window.addEventListener('beforeunload',e=>{
  if(recording){e.preventDefault();e.returnValue='';}
});

async function discover(){
  const shelf=Array.isArray(window.BOOKSHELF)?window.BOOKSHELF:[];
  const seen=new Set();
  catalog=[];
  for(const b of shelf){
    const m=/^books\/([a-z0-9-]+)\/$/.exec(b.href||'');
    if(m&&!seen.has(m[1])){seen.add(m[1]);catalog.push({slug:m[1],title:b.title,titleZh:b.titleZh});}
  }
  if(!seen.has(DEFAULT_BOOK))catalog.unshift({slug:DEFAULT_BOOK,title:'Why Does the Moon Change?',titleZh:'月亮為什麼會變臉？'});
  // Populate the picker without delaying the initial moon book.
  const results=await Promise.all(catalog.map(async e=>{
    try{
      // Books without their own book.js use a different reader.
      const b=await readBook(e);
      return isPictureBook(b)?e:null;
    }catch(_){return null;}
  }));
  catalog=results.filter(Boolean);
  const sel=$('bookSelect');sel.replaceChildren();
  const ordered=catalog.slice().sort((a,b)=>(b.slug===DEFAULT_BOOK)-(a.slug===DEFAULT_BOOK));
  for(const e of ordered){
    const o=document.createElement('option');o.value=e.slug;o.textContent=e.title+' · '+e.titleZh;sel.append(o);
  }
  if(book)sel.value=book.slug;
  return catalog;
}
async function init(){
  try{
    db=await openDB();
    const custom=await readStore('voices');
    for(const v of custom)if(!voices.some(x=>x.id===v.id))voices.push(v);
  }catch(e){
    status('Saved recordings are unavailable in this browser. Try a regular Chrome or Safari window.','此瀏覽器無法使用儲存的錄音，請使用一般的 Chrome 或 Safari 視窗。',true);
  }
  const saved=stored('storybooks.myVoice.voice');
  if(saved&&voices.some(v=>v.id===saved))voice=saved;
  const requested=new URLSearchParams(location.search).get('book');
  const initial=requested&&/^[a-z0-9-]+$/.test(requested)?requested:DEFAULT_BOOK;
  let ok=await loadBook(initial);
  if(!ok&&initial!==DEFAULT_BOOK){clearStatus();await loadBook(DEFAULT_BOOK);}
  await discover();
}
init();
})();
