
'use strict';
// One narration or recognition turn at a time. Nothing is written to storage.
function storySpeech({report, reply, voiceChanged, question}) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const Context = window.AudioContext || window.webkitAudioContext;
  const forgiving = !!(window.StoryVoice && question);
  const supported = !!((Recognition || (forgiving && window.RetryFlow.getCapabilities().vad)) && window.isSecureContext);
  let flow = null;
  let ctx, playing, ticket = 0, session, pending, timer, timeout, interimTimer, endTimer;
  let enabled = false, busy = false, canAnswer = false, idleCount = 0;
  let warning = '', micProblem = '', active = false, paused = false;
  const files = new Map();
  const soundURL = file => '../../assets/talk/audio/' + file;

  function unlock() {
    if (forgiving) window.StoryVoice.unlock();
    try {
      if (!ctx && Context) ctx = new Context();
      if (ctx && ctx.state !== 'running') ctx.resume().catch(()=>{});
    } catch (_) { ctx = null; }
  }
  function fetchLine(file) {
    if (!files.has(file)) {
      const task=fetch(soundURL(file)).then(response=>{
        if (!response.ok) throw Error('Missing story line');
        return response.arrayBuffer();
      }).catch(err=>{ files.delete(file); throw err; });
      files.set(file,task);
    }
    return files.get(file);
  }
  function preload(...filesToRead) {
    filesToRead.filter(Boolean).forEach(file=>fetchLine(file).catch(()=>{}));
  }
  function stopFlow() {
    const f=flow; flow=null;
    if (f) f.cancel();
  }
  function stopRec() {
    stopFlow();
    clearTimeout(timer); clearTimeout(timeout); clearTimeout(interimTimer);
    const r=session; session=null;
    if (r) {
      r.onstart=r.onend=r.onaudiostart=r.onresult=r.onerror=r.onnomatch=null;
      try { r.abort(); } catch (_) { try { r.stop(); } catch (_) {} }
    }
  }
  function stopPlayer() {
    const p=playing; playing=null;
    if (p) {
      clearTimeout(p.limit);
      if (p.source) { p.source.onended=null; try {p.source.stop();} catch (_) {} }
      if (p.element) {p.element.onended=p.element.onerror=null; p.element.pause();}
    }
  }
  function reset() {
    clearTimeout(endTimer);
    ++ticket;
    stopRec(); stopPlayer();
    busy=false; pending=null;
  }
  function setMic(on) {
    enabled=!!(on&&supported);
    if (!enabled) {clearTimeout(endTimer);stopRec();}
    voiceChanged(enabled);
  }
  function listenSoon(ms) {
    stopRec();
    if (!enabled || !active || busy || paused || document.hidden) return;
    const id=ticket;
    timer=setTimeout(()=>{if (ticket===id) hear(false);},ms);
  }
  function finish() {
    setMic(false);
    report(warning || 'The end · 故事結束');
  }
  function waitForChild() {
    busy=false;
    if (!active || paused) return;
    if (!canAnswer) {
      // A voice session gets one short command window after the final line.
      if (!enabled) return finish();
      endTimer=setTimeout(finish,15000);
    }
    if (!enabled) {
      report(micProblem || warning || 'Tap a reply · 點選回答', micProblem ? 'retry' : undefined);
      return;
    }
    report(canAnswer?'Your turn · 換你了':'Say “again” or “home”');
    listenSoon(220);
  }
  function failMic(message) {
    if (!canAnswer) return finish();
    setMic(false);
    micProblem=message;
    if (pending) { const go=pending; pending=null; go(); }
    else if (!busy) report(message, 'retry');
  }
  function hear(prime) {
    if (!enabled || busy || paused || document.hidden) return;
    stopRec();
    if (forgiving && !prime && canAnswer) {
      const q=question();
      if (q) {
        const id=ticket;
        let mine=null;
        report(warning ? 'Listening · Audio unavailable' : 'Listening · 請說','live');
        mine=window.StoryVoice.ask({
          ...q,
          onRecognitionError(err,info) {
            if (!info.vadActive && ['not-allowed','service-not-allowed','audio-capture'].includes(err)) {
              setTimeout(()=>{ if (flow===mine) failMic('Mic unavailable · Tap a reply or enable Mic'); },0);
            }
          },
          onResult(res) {
            if (flow!==mine || ticket!==id) return;
            flow=null;
            if (res.passed) q.choose(res.choiceIndex,res);
          }
        });
        flow=mine;
        return;
      }
    }
    const id=ticket;
    let r, heard=false, started=false, interim='';
    const valid=()=>ticket===id && r===session && enabled && !busy && !paused;
    const retry=()=>{
      if (!valid()) return;
      stopRec();
      if (++idleCount>=3) return !canAnswer ? finish() : failMic('Tap to keep listening · 繼續聽');
      report(!canAnswer?'Say “again” or “home”':heard?'Try one reply or tap · 說一個答案':'Your turn · 換你了');
      listenSoon(heard?270:450);
    };
    const ready=()=>{
      if (!valid()||started) return;
      started=true; clearTimeout(timeout);
      if (prime) {
        stopRec();
        const go=pending; pending=null;
        if (go) go();
        return;
      }
      report(!canAnswer?'Listening · “again” or “home”':warning ? 'Listening · Audio unavailable' : 'Listening · 請說','live');
      timeout=setTimeout(retry,16000);
    };
    const respond=(phrases,final)=>{
      if (!valid() || prime) return;
      heard=true;
      if (reply(phrases,final)) return;
      report(canAnswer?'Listening · Say one choice or tap':'Listening · “again” or “home”', 'live');
    };
    try {
      r=new Recognition(); session=r;
      r.lang='en-US'; r.continuous=false; r.interimResults=true; r.maxAlternatives=3;
      r.onstart=ready; r.onaudiostart=ready;
      r.onresult=e=>{
        if (!valid() || prime) return;
        try { window.Analytics?.recognition(e, canAnswer ? 'fallback' : 'commands'); } catch (_) {}
        if (!started) ready();
        clearTimeout(interimTimer);
        for (let i=e.resultIndex||0;i<e.results.length;i++) {
          if (!valid()) break;
          const row=e.results[i], texts=Array.from(row,a=>a.transcript.trim()).filter(Boolean);
          if (!texts.length) continue;
          if (row.isFinal) {
            interim=''; respond(texts,true);
          } else {
            // Some mobile engines deliver only partials. Debounce before
            // trusting a whole button label. A visitor's name needs a final.
            interim=texts[0];
            interimTimer=setTimeout(()=>respond([interim],false),1100);
          }
        }
      };
      r.onnomatch=()=>{ if (valid()&&!prime) retry(); };
      r.onerror=e=>{
        if (!valid()) return;
        try { window.Analytics?.micError(e.error, canAnswer ? 'fallback' : 'commands'); } catch (_) {}
        if (!prime && (e.error==='no-speech'||e.error==='aborted')) return retry();
        const why=({'not-allowed':'Mic permission needed','service-not-allowed':'Speech unavailable',
          'audio-capture':'Mic unavailable','network':'Voice connection lost','language-not-supported':'English voice unavailable'})[e.error]||'Voice paused';
        failMic(why+' · Tap a reply or enable Mic');
      };
      r.onend=()=>{
        if (!valid()) return;
        if (prime) {failMic('Mic paused · Tap Mic to try again');return;}
        if (interim) respond([interim],false);
        if (valid()) retry();
      };
      timeout=setTimeout(()=>{if (valid()) failMic('Tap to keep listening · 繼續聽');},prime?12000:4500);
      r.start();
    } catch (error) {
      try { window.Analytics?.micError(error.name, canAnswer ? 'fallback' : 'commands'); } catch (_) {}
      failMic('Mic paused · Tap Mic to try again');
    }
  }

  // Web Audio is unlocked in the Start tap. A normal audio element is
  // available if a browser has no AudioContext or cannot decode an MP3.
  function speak(file,next) {
    if (!file) return next(true);
    const current={}; playing=current;
    const done=ok=>{
      if (current!==playing) return;
      stopPlayer(); next(ok);
    };
    current.limit=setTimeout(()=>done(false),13500);
    const fallback=()=>{
      if (current!==playing) return;
      try {
        const audio=current.element=new Audio(soundURL(file));
        audio.playsInline=true;
        audio.onended=()=>done(true);
        audio.onerror=()=>done(false);
        audio.play().catch(()=>done(false));
      } catch (_) {done(false);}
    };
    if (!ctx) return fallback();
    Promise.all([fetchLine(file),ctx.state==='running'?null:ctx.resume()]).then(([bytes])=>{
      if (current!==playing) return;
      return ctx.decodeAudioData(bytes.slice(0)).then(buf=>{
        if (current!==playing) return;
        const src=current.source=ctx.createBufferSource();
        src.buffer=buf; src.connect(ctx.destination);
        try { window.__feedbackNarration?.(src, soundURL(file)); } catch (_) {}
        src.onended=()=>done(true);src.start();
      });
    }).catch(fallback);
  }
  function turn(lines,answer,prime=false,after=()=>{}) {
    reset(); active=true; paused=false; canAnswer=answer; warning=''; idleCount=0;
    const id=ticket;
    const run=i=>{
      if (id!==ticket || paused) return;
      if (i===lines.length) {
        const pauseForAdult=after();
        if (pauseForAdult && canAnswer && enabled) {
          busy=false;setMic(false);report('Tap to listen after reading Duck’s line · 點一下開始聽','retry');
        } else waitForChild();
        return;
      }
      busy=true;
      const line=lines[i]; line.display();
      report('Reading · 朗讀中');
      speak(line.file,ok=>{
        if (!ok) warning='Audio unavailable · Replay or tap a reply';
        if (id===ticket) run(i+1);
      });
    };
    if (prime && supported) {
      setMic(true); micProblem=''; pending=()=>run(0);
      report('Allow the microphone · 請允許麥克風');
      hear(true);
    } else run(0);
  }
  function mic(on) {
    if (!active || paused || (on && !canAnswer)) return;
    unlock();
    micProblem=''; idleCount=0; setMic(on);
    if (!on && pending) {const go=pending; pending=null; go();}
    else if (!busy && enabled) hear(false);
    else if (!busy) waitForChild();
  }
  function pause() {
    paused=true; reset(); setMic(false); micProblem='';
    if (active) report('Paused · Tap Replay or Mic');
  }
  return {supported,unlock,preload,turn,mic,pause,get on(){return enabled;}};
}

