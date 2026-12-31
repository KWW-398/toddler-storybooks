(() => {
  'use strict';
  function usage(method, ...args) {
    try { window.Analytics?.[method]?.(...args); } catch (_) {}
  }
  const $ = id => document.getElementById(id);
  const data = window.PICNIC, mic = window.PicnicMic;
  const synth = window.speechSynthesis;
  const canSpeak = !!(synth && window.SpeechSynthesisUtterance);
  const names = { song:'Song', story:'Story', talk:'Talk' };
  const descriptions = {
    song:'Listen to Bunny, then sing each line together. “Roll, roll, here we go!”',
    story:'Bunny’s wagon is stuck! Can you and Fox pull it out of the mud?',
    talk:'Take turns with Bunny. Try “Help!” and “I want water.”'
  };
  const file=pic=>'img/page'+String(pic).padStart(2,'0')+'.webp';
  $("coverArt").src=file(0);
  const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  let mode = 'story', draft = mode, pageIndex = 0, first = 0, last = 0;
  let active = false, enabled = false, paused = false, completed = false, answering = false;
  let listening = false, phase = '', wasPaused = false;
  let generation = 0, timers = [], noticeClock, speaking;
  const current = () => data[mode][pageIndex];
  const auto = () => $('automatic').value === 'yes';
  const prefs = ['subtitles','narration','language','automatic','tune'];
  const params = new URLSearchParams(location.search);
  for (const key of prefs) {
    try {
      const saved = localStorage.getItem('woodlandPicnic.' + key);
      if (Array.from($(key).options).some(o => o.value === saved)) $(key).value = saved;
    } catch (_) {}
  }
  if (!mic.supported) {
    $('silentMic').hidden = $('mic').hidden = true;
    $('note').textContent = 'Voice input unavailable here. Tap a picture or the yellow reply to join in. 點圖或黃色按鈕回答。';
    $('language').disabled = true;
  }
  if (!canSpeak) {
    $('narration').value = 'none';
    $('narration').disabled = true;
  }
  function selectMode(value) {
    mode = Object.prototype.hasOwnProperty.call(names, value) ? value : 'story';
    $('modes').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed', b.dataset.mode===mode));
    $('description').textContent = descriptions[mode];
    first = 0; last = data[mode].length-1;
  }
  selectMode(params.get('mode'));
  const starts=data[mode].map((p,i,pages)=>!i||pages[i-1].chapter!==p.chapter?i:-1).filter(i=>i>=0);
  const chapter=Number(params.get('chapter'))-1;
  if (starts[chapter]!==undefined) {
    first=starts[chapter];
    if (params.get('only')==='1') last=(starts[chapter+1]??data[mode].length)-1;
    $('only').checked=params.get('only')==='1';
    $('description').textContent=data[mode][first].chapter+($('only').checked?' · This chapter only':' · Start here');
  }
  for (const b of $('modes').children) b.onclick = () => {selectMode(b.dataset.mode);usage('track', 'settings_change',{key:'picnicMode',value:mode});};

  // Four five-syllable phrases. The same little tune comes back in each verse.
  const notes=[[64,64,67,69,67],[64,62,60,62,64],[69,67,64,62,67],[65,64,62,59,60]];
  const syllables=[[0,1,2,3,4],[0,1,2,3,4],[0,1,2,3,4],[0,1,1,2,3],
    [0,0,1,2,3],[0,1,1,2,3],[0,1,2,3,4],[0,0,1,2,2],
    [0,1,2,3,4],[0,1,2,3,3],[0,1,2,3,4],[0,1,2,3,4],
    [0,1,2,2,3],[0,1,2,3,4],[0,1,2,3,4],[0,1,2,3,4]];
  let sound=null, ringing=[];
  function unlockSound() {
    if(mode!=='song' || $('tune').value==='off') return;
    try {
      const Context=window.AudioContext||window.webkitAudioContext;
      if(!sound && Context) sound=new Context();
      if(sound && sound.state!=='running') sound.resume().catch(()=>{});
    } catch (_) {sound=null;}
  }
  function stopNotes() {
    ringing.forEach(o=>{try{o.stop();}catch(_){}});
    ringing=[];
    $('english').querySelector('.note')?.classList.remove('note');
  }
  function playLine(page,done) {
    if(!sound || sound.state!=='running' || $('tune').value==='off') return done();
    const base=sound.currentTime+.08;
    const indices=syllables[pageIndex], phrase=notes[pageIndex%4];
    const beats=[0,.45,.9,1.2,1.5];
    const words=$('english').textContent.trim().split(/\s+/);
    const spans=[];
    if(words[0]) {
      $('english').replaceChildren();
      words.forEach(word=>{
        const s=document.createElement('span');s.textContent=word;
        if(spans.length) $('english').append(' ');
        $('english').append(s);spans.push(s);
      });
    }
    try {
      phrase.forEach((key,i)=>{
        const at=base+beats[i], length=[.43,.43,.28,.28,.79][i];
        for(const harmonic of [1,2]){
          const osc=sound.createOscillator(),gain=sound.createGain();
          osc.frequency.value=440*Math.pow(2,(key-69)/12)*harmonic;
          gain.gain.setValueAtTime(.0001,at);
          gain.gain.exponentialRampToValueAtTime(harmonic===1?.092:.015,at+.014);
          gain.gain.exponentialRampToValueAtTime(.0001,at+length+.085);
          osc.connect(gain);gain.connect(sound.destination);
          osc.onended=()=>{osc.disconnect();gain.disconnect();};
          osc.start(at);osc.stop(at+length+.09);ringing.push(osc);
        }
        later(()=>spans.forEach((s,j)=>s.classList.toggle('note',j===indices[i])),80+1000*beats[i]);
      });
      later(()=>{stopNotes();done();},2520);
    }catch(_){stopNotes();done();}
  }

  // Fence every async speech callback, timeout and recognition session by page.
  function later(fn,ms) {
    const g=generation;
    timers.push(setTimeout(()=>{ if (g===generation) fn(); }, ms));
  }
  function hush() {
    ++generation;
    stopNotes();
    timers.forEach(clearTimeout); timers=[];
    mic.stop(); listening=false; $('listenDot').hidden=true;
    if (speaking) speaking.onend = speaking.onerror = null;
    speaking=null;
    if (canSpeak) synth.cancel();
  }
  function notice(text,ms=3300) {
    clearTimeout(noticeClock);
    $('status').textContent = text;
    $('status').hidden = !text;
    if (text && ms) noticeClock = setTimeout(()=>$('status').hidden=true,ms);
  }
  let fullscreenUI;
  function controls() {
    $('reader').classList.toggle('visible', !(fullscreenUI && fullscreenUI.isActive()));
  }
  function updateMic() {
    $('mic').setAttribute('aria-pressed',enabled);
    $('mic').classList.toggle('live',listening);
    $('micLabel').textContent = enabled ? (listening?'Listening':'Mic on') : 'Mic off';
    $('listenDot').hidden=!listening;
    $('cue').textContent = listening ? 'Say or tap · 換你了' : 'Tap · 點一下';
  }
  function setPaused(flag) {
    paused=flag;
    $('pause').innerHTML=icon(flag?'play':'pause');
    $('pause').setAttribute('aria-label',flag?'Resume':'Pause');
  }

  // Assign available device voices by role. On a one-voice device the pace
  // and pitch still distinguish the story's speakers.
  const profiles = {
    Narrator:[0,1,.83], Fox:[1,1.06,.84], Bunny:[2,1.18,.79],
    Bear:[3,.88,.78], Mouse:[4,1.09,.82], Bird:[5,1.14,.86]
  };
  function cast(speaker,zh) {
    const list = synth.getVoices().filter(v=>zh ? /^(zh|cmn)/i.test(v.lang) && !/HK|yue/i.test(v.lang) : /^en/i.test(v.lang));
    const rank = v => (zh?/TW/i:/US/i).test(v.lang)*10 + (v.localService ? 2:0) + Number(!!v.default);
    list.sort((a,b)=>rank(b)-rank(a));
    if (zh) return list[0];
    const american=list.filter(v=>/US/i.test(v.lang));
    const pool=american.length?american:list;
    return pool[profiles[speaker][0]%pool.length];
  }
  if (canSpeak) synth.getVoices();
  // Each tap area uses percentages of the illustration, independent of screen size.
  const faces={
    0:{Bear:[0,3,36,89],Bunny:[36,19,22,79],Fox:[62,23,37,34],Mouse:[56,57,23,43],Bird:[54,0,28,23]},
    4:{Bear:[0,3,40,96],Fox:[40,18,30,82],Bird:[67,0,30,38],Mouse:[70,38,29,62]}
  };
  const animals={
    Bunny:['小兔子','I can hop!','我會跳！'],Fox:['小狐狸','I can run!','我會跑！'],
    Bear:['大熊','I can push!','我會推！'],Bird:['小鳥','I can fly!','我會飛！'],Mouse:['小老鼠','I can help!','我會幫忙！']
  };
  let selected='Bunny';
  function sayHello(name){
    hush();selected=name;
    const [zh,action,translation]=animals[name];
    $('hello').querySelector('span').textContent=name+' · '+zh+'   '+action;
    if ($('narration').value==='none') return;
    talk("I'm "+name+"! "+action,name,false,()=>{
      if($('narration').value==='both') later(()=>talk('我是'+zh+'。'+translation,name,true,()=>{}),220);
    });
  }
  for(const [name,[x,y,w,h]] of Object.entries(faces[0])){
    const btn=document.createElement('button');
    btn.setAttribute('aria-label',name+' '+animals[name][0]);
    Object.assign(btn.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%'});
    btn.onclick=()=>sayHello(name);
    $('animals').append(btn);
  }
  $('hello').onclick=()=>sayHello(selected);
  function otherAnimal(e){
    const box=$('art').getBoundingClientRect();
    const x=100*(e.clientX-box.left)/box.width, y=100*(e.clientY-box.top)/box.height;
    const p=current();
    const match=Object.entries(faces[p.pic]).find(([k,[l,t,w,h]])=>x>=l && x<=l+w && y>=t && y<=t+h);
    if(!match) return false;
    const name=match[0];
    if(name===p.turn.friend) {answer();return true;}
    hush();clearTurn();updateMic();
    const [zh,action,translation]=animals[name];
    read([[name,"I'm "+name+". "+action,'我是'+zh+'。'+translation],p.lines[p.lines.length-1]],()=>waitTurn());
    return true;
  }

  function talk(text,speaker,zh,done,muted=false) {
    const g=generation;
    const time=Math.max(1700,zh ? text.length*245 : text.split(/\s+/).length*415+650);
    if (muted || !canSpeak) {later(()=>done(false),time);return;}
    let u,finished=false,watch;
    function end(ok) {
      if (finished || generation!==g) return;
      finished=true; clearTimeout(watch);
      if (u) u.onend=u.onerror=null;
      speaking=null;
      if (!ok) {
        if (active && !$('sheet').open) captions(lastCaption,zh,true);
        synth.cancel();
        if ($('sheet').open) return done(false);
        if(!active) return done(false);
        notice('Read together · 這台裝置無法朗讀，請一起念',2400);
        later(()=>done(false),time);
      } else done(true);
    }
    try {
      u=speaking=new SpeechSynthesisUtterance(text);
      u.lang=zh?'zh-TW':'en-US';
      const voice=cast(speaker,zh);
      if (voice) u.voice=voice;
      u.rate=zh ? .89 : profiles[speaker][2];
      u.pitch=zh?1:profiles[speaker][1];
      u.onend=()=>end(true); u.onerror=()=>end(false);
      watch=setTimeout(()=>end(false),Math.max(7000,time*2.6));
      timers.push(watch);
      if (synth.paused) synth.resume();
      synth.speak(u);
    } catch (_) {end(false);}
  }
  let lastCaption=['Narrator','',''];
  function captions(line,forceZh=false,forceShow=false) {
    lastCaption=line;
    const pref=$('subtitles').value;
    const showEnglish=pref!=='none'||forceShow||$('narration').value==='none';
    $('english').textContent=showEnglish ? line[1] : '';
    $('mandarin').textContent=forceZh||pref==='both' ? line[2] : '';
    $('caps').hidden=!$('english').textContent && !$('mandarin').textContent;
  }
  function read(lines,after,zhOnly=false) {
    phase='reading';
    const muted=$('narration').value==='none'&&!zhOnly;
    const bilingual=$('narration').value==='both';
    // Keep each English phrase intact before giving the Mandarin meaning.
    function step(i) {
      if (i>=lines.length) return after();
      const line=lines[i];
      captions(line,zhOnly);
      const next=()=>later(()=>step(i+1),i===lines.length-1?250:330);
      const sayZh=()=>{
        captions(line,true);
        talk(line[2],line[0],true,ok=>{ if(!ok) captions(line,true,true); next(); });
      };
      if (zhOnly) sayZh();
      else talk(line[1],line[0],false,ok=>{
        if (!ok) captions(line,false,true);
        if (bilingual) later(sayZh,280);
        else next();
      },muted);
    }
    step(0);
  }

  // Only accept a child reply once a question has finished. The small
  // listening badge is shown only when the browser actually starts hearing.
  function forgiveTurn(t) {
    const others=[];
    Object.keys(names).forEach(md=>{
      (data[md]||[]).forEach(pg=>{
        if(pg.turn && pg.turn.answer!==t.answer) others.push(pg.turn.answer);
      });
    });
    // Remove other answers that this turn also accepts.
    const distinct=others.filter((o,i)=>others.indexOf(o)===i && mic.match(o,t)!=='answer');
    return {
      choices:[{label:t.answer,zh:t.zh,synonyms:[t.zh,...(t.words||[])].filter(Boolean)}],
      others:distinct,
      modelText:t.answer,
      exact(text){return mic.match(text,t)==='answer'?0:-1;},
      command(texts){
        const first=texts[0]||'';
        if(mic.match(first,t)==='answer')return null;
        for(const words of texts.slice(0,1)){
          const cmd=mic.match(words,null);
          if(!cmd)continue;
          return ()=>{
            if(cmd==='home')home();
            else if(cmd==='off')toggleMic();
            else if(cmd==='pause')pauseToggle();
            else if(cmd==='start')show(firstIndex(),false,false,'voice','restart');
            else if(cmd==='next')move(1,'voice');
            else if(cmd==='back')move(-1,'voice');
            else if(cmd==='again')show(pageIndex);
          };
        }
        return null;
      },
      choose(res){
        if(!answering)return;
        listening=false;updateMic();
        if(res.reason==='final-model')answer(true);
        else answer(false,res.bestTranscript && res.bestTranscript!=='(voice attempt)'?res.bestTranscript:t.answer);
      }
    };
  }
  function firstIndex(){return first;}
  function listen(ready=()=>{}) {
    let once=false;
    const begin=()=>{if (!once) {once=true;ready();}};
    if (!enabled) {updateMic(); begin(); return;}
    mic.start({
      lang:$('language').value,
      pageNavigation: {
        count: last - first + 1,
        go: number => show(first + number - 1, false, false, 'voice', 'jump')
      },
      forgiving:answering && window.StoryVoice ? forgiveTurn(current().turn) : null,
      showIndicator:!!window.StoryVoice,
      onReady(){listening=true; updateMic(); begin();},
      onInput(phrases) {
        for (const words of phrases) {
          const cmd=mic.match(words,answering?current().turn:null);
          if (!cmd) continue;
          if (cmd==='answer') answer(false,words);
          else if (cmd==='home') home();
          else if (cmd==='off') toggleMic();
          else if (cmd==='pause') pauseToggle();
          else if (cmd==='start') show(first,false,false,'voice','restart');
          else if (cmd==='next') move(1,'voice');
          else if (cmd==='back') move(-1,'voice');
          else if (cmd==='again') show(pageIndex);
          return true;
        }
        return false;
      },
      onError(reason) {
        enabled=listening=false;updateMic();notice(reason+' · Tap to join in');
        begin();
        if(window.StoryVoice && answering && active){
          if(auto())later(()=>answer(true),5200);
        }
      }
    });
  }
  function prime(next) {
    if (!enabled) return next();
    // Request access during the Start tap. Never start recording on load.
    phase='permission';
    notice('Allow microphone access · 請允許麥克風',0);
    const go=reason=>{
      mic.stop(); notice('');
      if (reason) { enabled=false;notice(reason+' · Tap to join in',3700); }
      updateMic();next();
    };
    mic.start({lang:$('language').value,onReady:()=>go(),onError:go,onInput:()=>false});
  }
  function clearTurn() {
    answering=false;
    $('target').hidden=$('reply').hidden=true;
  }
  const spots={
    1:[44,5,41,87],2:[51,35,49,64],3:[9,5,51,93],6:[10,0,39,45],9:[2,3,72,94],
    12:[33,40,57,58],13:[57,15,39,54],14:[26,7,34,85],15:[0,5,40,84],16:[52,37,19,61],
    17:[49,27,30,72],18:[31,23,26,52],19:[11,7,80,88]
  };
  function waitTurn(hinted=false) {
    const p=current(), t=p.turn;
    phase='reply'; answering=true;
    $('model').textContent=t.answer;
    $('modelZh').textContent=$('subtitles').value==='both' ? t.zh : '';
    $('modelZh').hidden=!$('modelZh').textContent;
    $('reply').hidden=false;
    const [x,y,w,h]=(t.friend && faces[p.pic][t.friend]) || t.spot || spots[p.pic] || [8,8,84,84];
    Object.assign($('target').style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%'});
    $('target').setAttribute('aria-label',t.answer);
    $('target').hidden=false;
    if (hinted) captions(p.lines[p.lines.length-(t.finishLine?2:1)]);
    updateMic();
    listen(()=>{
      if (enabled && window.StoryVoice) return; // RetryFlow owns hints, retries and the final fallback.
      if (!hinted) later(hint,4400);
      else if (auto()) later(()=>answer(true),5200);
    });
  }
  function hint() {
    if (!answering) return;
    const t=current().turn;
    hush();updateMic();
    const prompt=mode==='song'?t.hint:'Try “'+t.hint+'”';
    read([['Narrator',prompt,t.hintZh||t.zh]],()=>waitTurn(true));
  }
  function answer(prompted=false,heard='') {
    if (!answering) return;
    hush();clearTurn();updateMic();
    const t=current().turn;
    // Repeat an expanded model for a short reply, a tap, or a quiet child.
    const lines=[];
    if (mode!=='song' && (prompted || !heard || /[\u3400-\u9fff]/.test(heard) ||
        heard.trim().split(/\s+/).length < t.answer.split(' ').length)) {
      lines.push(['Narrator',t.answer,t.zh]);
    }
    if (t.replyPic!==undefined) {
      $('art').src=file(t.replyPic);$('art').alt=data.alt[t.replyPic];
    }
    lines.push(t.reply);
    read(lines,()=>settled(true));
  }
  function settled(replied=false) {
    if (pageIndex===last) return finish();
    phase='between';
    if (!auto()) controls();
    listen(()=>{
      if (auto()) later(()=>move(1,'auto'),replied?1400:mode==='song'?1350:2400);
    });
  }
  function finish() {
    usage('complete');
    hush();clearTurn();completed=true;phase='end';updateMic();
    controls(false);$('finish').hidden=false;$('caps').hidden=true;
    listen();
    later(()=>{mic.stop();enabled=listening=false;updateMic();},15000);
  }
  function show(index,zhOnly=false,primeMic=false,method,direction) {
    hush();clearTurn();completed=false;setPaused(false);
    $('finish').hidden=$('caps').hidden=true;notice('');updateMic();
    const next=Math.max(first,Math.min(last,index));
    if (active && method && (next!==pageIndex || direction==='restart')) {
      usage('track', 'page_turn', { from_page:pageIndex+1, to_page:next+1, method,
        direction:direction || (next<pageIndex?'back':'next') });
      if (direction==='restart') usage('open','picture',null,true);
    }
    pageIndex=next;
    const p=current();
    $('art').src=file(p.pic);$('art').alt=data.alt[p.pic];
    $('location').textContent=names[mode]+' · '+(pageIndex-first+1)+' / '+(last-first+1);
    if(active)usage('page', pageIndex+1,'picture',false);
    $('progress').style.width=100*(pageIndex-first+1)/(last-first+1)+'%';
    if (pageIndex<last) (new Image()).src=file(data[mode][pageIndex+1].pic);
    controls(false);
    if (p.turn?.replyPic!==undefined) (new Image()).src=file(p.turn.replyPic);
    const lines=p.turn?.finishLine ? p.lines.slice(0,-1) : p.lines;
    const ready=()=>p.turn ? waitTurn() : settled();
    const say=()=>read(lines,()=>mode==='song' && !zhOnly ? playLine(p,ready) : ready(),zhOnly);
    if (primeMic) prime(say);else say();
  }
  function move(delta,method='tap') {
    if (delta>0 && pageIndex===last) {
      if (completed) return cover();
      return finish();
    }
    show(pageIndex+delta,false,false,method);
  }
  function toggleMic() {
    if (enabled) {
      mic.stop();listening=enabled=false;updateMic();
      if (phase==='permission') show(pageIndex);
      else if (phase==='reply' || phase==='between') {
        hush();
        if (phase==='reply') waitTurn(); else settled();
      }
    } else {
      enabled=mic.supported;updateMic();
      show(pageIndex,false,true);
    }
  }
  function pauseToggle() {
    if (paused) return show(pageIndex);
    hush();clearTurn();updateMic();setPaused(true);controls();notice('Paused · 暫停',1400);
  }
  controls();
  import('../../assets/fullscreen.js?v=4').then(ui => {
    fullscreenUI = ui.installFullscreen(null, null, () => controls(), {
      button: $('full'), surface: $('reader'), picture: $('art'), preserveSurface: true,
      onPrev: () => { if (pageIndex > first) $('back').click(); },
      onNext: () => $('next').click(),
      ignoreClick: e => {
        if (completed || $('sheet').open || e.target.closest('#finish,#sheet')) return true;
        if (answering && current().turn.friend && e.target === $('art')) {
          const box=$('art').getBoundingClientRect();
          const x=100*(e.clientX-box.left)/box.width, y=100*(e.clientY-box.top)/box.height;
          return Object.values(faces[current().pic]).some(([l,t,w,h]) => x>=l && x<=l+w && y>=t && y<=t+h);
        }
        return false;
      }
    });
  });
  function start(withMic) {
    active=true;enabled=withMic&&mic.supported;
    if(enabled&&window.StoryVoice)window.StoryVoice.unlock();
    unlockSound();
    document.body.classList.add('reading');
    $('welcome').hidden=true;$('reader').hidden=false;
    show(first,false,enabled);
  }
  function stop() {
    hush();clearTurn();active=enabled=false;
    notice('');updateMic();
  }
  function home() {stop();location.assign('../../');}
  function cover() {
    usage('close');
    stop();
    if (fullscreenUI) fullscreenUI.showControls();
    document.body.classList.remove('reading');
    $('welcome').hidden=false;$('reader').hidden=true;
    selectMode(mode);
  }
  function openPanel(type) {
    wasPaused=paused;
    if (active) {hush();clearTurn();updateMic();setPaused(true);}
    for (const id of ['directory','guide','prefs']) $(id).hidden=id!==type;
    $('sheetTitle').textContent={directory:'Chapters 章節',guide:'Song words 歌詞對照',prefs:'For parents 家長設定'}[type];
    if (!active) hush();
    $('sheet').showModal();$('sheet').scrollTop=0;
  }
  function closePanel(resume=true) {
    hush();$('sheet').close();
    if (!resume || !active) return;
    unlockSound();
    if (wasPaused) {setPaused(true);controls();}
    else if (completed) {setPaused(false);finish();}
    else show(pageIndex);
  }
  function chapters(nextMode) {
    draft=nextMode;
    $('switchModes').replaceChildren();
    for (const key of Object.keys(names)) {
      const b=document.createElement('button');
      b.dataset.mode=key;b.setAttribute('aria-pressed',key===draft);
      b.innerHTML=icon(key)+names[key];b.onclick=()=>chapters(key);
      $('switchModes').append(b);
    }
    $('bookCover').hidden=!active;
    $('chapterNote').textContent=active ? 'Tap a chapter to read it. 點章節開始。' : 'Pick a chapter, then choose Start or No mic. 選好章節後，再按開始。';
    $('chapterList').replaceChildren();
    const pages=data[draft];
    for (let i=0;i<pages.length;i++) {
      const p=pages[i];
      if (i && pages[i-1].chapter===p.chapter) continue;
      let j=i;
      while (j+1<pages.length && pages[j+1].chapter===p.chapter) j++;
      const b=document.createElement('button'), img=document.createElement('img');
      img.src=file(p.pic);img.alt='';
      b.append(img,document.createTextNode(p.chapter));
      if (mode===draft && (active?pageIndex:first)>=i && (active?pageIndex:first)<=j) b.setAttribute('aria-current','true');
      b.onclick=()=>{
        selectMode(draft);first=i;
        if ($('only').checked) last=j;
        closePanel(false);
        if (active) {unlockSound();show(first,false,false,'tap','jump');}
        else {
          $('description').textContent=p.chapter+($('only').checked?' · This chapter only':' · Start here');
          $('start').focus({preventScroll:true});
        }
      };
      $('chapterList').append(b);
    }
  }
  function showGuide() {
    $('lyricList').replaceChildren();
    for (const page of data.song) {
      const b=document.createElement('button'), text=document.createElement('span'), meaning=document.createElement('small');
      const translation=page.lines.map(l=>l[2]).join('');
      meaning.lang='zh-Hant';meaning.textContent=translation;
      text.append(page.lines.map(l=>l[1]).join(' '),meaning);
      b.append(text);b.insertAdjacentHTML('beforeend',icon('voice'));
      b.onclick=()=>{
        hush();
        $('lyricList').querySelector('.playing')?.classList.remove('playing');
        b.classList.add('playing');
        talk(translation,'Narrator',true,ok=>{
          b.classList.remove('playing');
          if(!ok) $('guide').querySelector('p').textContent='Mandarin audio unavailable. You can read the translations together. 此裝置無法朗讀國語。';
        });
      };
      $('lyricList').append(b);
    }
    openPanel('guide');
  }
  function bind(ids,fn) {for (const id of ids.split(' ')) $(id).onclick=fn;}
  bind('lyrics',showGuide);
  bind('start',()=>start(true));bind('silentMic',()=>start(false));
  bind('menu chapters chooseMode',()=>{
    $('only').checked=last<data[mode].length-1;chapters(mode);openPanel('directory');
  });
  bind('settings parents',()=>openPanel('prefs'));
  bind('close apply',()=>closePanel());
  $('sheet').oncancel=e=>{e.preventDefault();closePanel();};
  $('sheet').onclick=e=>{
    const r=$('sheet').getBoundingClientRect();
    if (e.target===$('sheet') && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)) closePanel();
  };
  for (const key of prefs) $(key).onchange=()=>{
    try {localStorage.setItem('woodlandPicnic.'+key,$(key).value);} catch (_) {}
    usage('track', 'settings_change',{key:key,value:$(key).value});
  };
  bind('bookCover',()=>{closePanel(false);cover();});
  bind('home shelfEnd',home);
  bind('pause',pauseToggle);bind('mic',toggleMic);
  bind('next',()=>move(1));bind('back',()=>move(-1));
  bind('repeat',()=>show(pageIndex));bind('restart',()=>show(first,false,false,'tap','restart'));
  bind('translate',()=>show(pageIndex,true));
  bind('reply target',e=>{e.stopPropagation();answer();});
  $('reader').onclick=e=>{
    if (e.target.closest('button')) return;
    if (answering && current().turn.friend && e.target===$('art')) otherAnimal(e);
  };
  let origin=null;
  $('stage').addEventListener('touchstart',e=>{
    origin = !fullscreenUI?.isActive() && e.touches.length === 1 ? e.touches[0] : null;
  },{passive:true});
  $('stage').addEventListener('touchend',e=>{
    if (!origin) return;
    const t=e.changedTouches[0],dx=t.clientX-origin.clientX,dy=t.clientY-origin.clientY;
    if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.5) {
      if (e.cancelable) e.preventDefault();
      move(dx<0?1:-1);
    }
    origin=null;
  },{passive:false});
  document.addEventListener('keydown',e=>{
    if (!active||$('sheet').open||e.altKey||e.ctrlKey||e.metaKey) return;
    const handler={ArrowLeft:()=>move(-1,'key'),ArrowRight:()=>move(1,'key'),Home:home,
      r:()=>show(pageIndex),Escape:()=>{if(fullscreenUI)fullscreenUI.showControls();},Tab:()=>controls(),' ':pauseToggle}[e.key];
    if (typeof handler!=='function'||(e.key===' '&&e.target.closest('button'))) return;
    if (e.key!=='Tab')e.preventDefault();
    handler();
  });
  function suspend() {
    hush();enabled=false;updateMic();
    if (active) {
      wasPaused=true;clearTurn();setPaused(true);controls();
      notice('Paused · Tap play to continue');
    }
  }
  document.addEventListener('visibilitychange',()=>{if (document.hidden) suspend();});
  window.addEventListener('pagehide',suspend);
})();

