// Interactive voice-checkpoint player for Miss Sunny episodes.
// The episode flow comes from window.EPISODE (episode.js). Voice only for the child; grown-up keys are hidden.
(() => {
  'use strict';
  function usage(method, ...args) {
    try { window.Analytics?.[method]?.(...args); } catch (_) {}
  }
  const EP = window.EPISODE;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const num = (k, d) => { const v = parseFloat(params.get(k)); return isFinite(v) && v > 0 ? v : d; };
  const LISTEN_MS = num('listen', (EP.listenMs || 8000) / 1000) * 1000;
  const MISSING_MS = num('missing', 2.5) * 1000;   // how long a "clip not ready" card stays up
  const RATE = num('rate', 1);
  const TAIL_MS = 350;                              // ignore recognizer results right after a clip ends
  const LANG_SWITCH_MS = 3000;                      // alternate en-US / zh-TW recognizers while listening

  const stage = $('stage'), startEl = $('start'), startBtn = $('startBtn');
  const vids = [$('v0'), $('v1')];
  const listenEl = $('listen'), qEn = $('qEn'), qZh = $('qZh');
  const missingEl = $('missing'), missingName = $('missingName');
  const endEl = $('end'), heardEl = $('heard'), noteEl = $('note');

  // ---------- debug ----------
  let DEBUG = params.get('debug') === '1';
  const debugLines = [];
  function dbg(line) {
    const t = new Date();
    debugLines.push(('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2) + '.' + String(t.getMilliseconds()).padStart(3, '0') + ' ' + line);
    if (debugLines.length > 12) debugLines.shift();
    heardEl.textContent = debugLines.join('\n');
  }
  function setDebug(on) { DEBUG = on; heardEl.hidden = !on; }
  setDebug(DEBUG);

  // ---------- answer matching ----------
  // Simplified -> Traditional for the words this episode uses (and a few common neighbours).
  const S2T = { '乱': '亂', '干': '乾', '净': '淨', '脏': '髒', '齐': '齊', '这': '這', '个': '個', '么': '麼' };
  function normalize(t) {
    let s = String(t || '').normalize('NFKC').toLowerCase();
    s = s.replace(/[\u2018\u2019']/g, '');
    s = s.replace(/[\u4e00-\u9fff]/g, (c) => S2T[c] || c);
    s = s.replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ');
    return ' ' + s.replace(/\s+/g, ' ').trim() + ' ';
  }
  const isZh = (w) => /[\u4e00-\u9fff]/.test(w);
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // All positions where one of the words occurs. English: whole words. Chinese: substring (no spaces in Chinese).
  function findAll(s, words) {
    const hits = [];
    const compact = s.replace(/ /g, '');
    for (const w of words || []) {
      const nw = normalize(w).trim();
      if (!nw) continue;
      if (isZh(nw)) {
        let i = compact.indexOf(nw);
        while (i >= 0) { hits.push({ pos: i, word: nw }); i = compact.indexOf(nw, i + 1); }
      } else {
        const re = new RegExp(' ' + esc(nw).replace(/ /g, ' +') + ' ', 'g');
        let m;
        while ((m = re.exec(s)) !== null) { hits.push({ pos: m.index, word: nw }); re.lastIndex = m.index + 1; }
      }
    }
    return hits;
  }
  // Judge one transcript for a checkpoint: 'correct', 'other' or null.
  // If both choices are said ("messy or clean", repeating the question), the later word wins,
  // unless it is a plain "A or B" question, which is not an answer.
  function judge(text, cp) {
    const s = normalize(text);
    const a = findAll(s, cp.answers), o = findAll(s, cp.others);
    if (!a.length && !o.length) return null;
    if (a.length && o.length) {
      if (/ (?:or|還是) /.test(s)) return 'other';
      const lastA = Math.max(...a.map(h => h.pos)), lastO = Math.max(...o.map(h => h.pos));
      return lastA > lastO ? 'correct' : 'other';
    }
    return a.length ? 'correct' : 'other';
  }
  // Several transcripts (alternatives): correct if any is correct.
  function judgeAny(texts, cp) {
    let sawOther = false;
    for (const t of texts) { const j = judge(t, cp); if (j === 'correct') return 'correct'; if (j === 'other') sawOther = true; }
    return sawOther ? 'other' : null;
  }

  // ---------- state ----------
  const steps = EP.steps;
  let started = false;
  let stepIdx = -1;
  let phase = 'idle';        // idle | clip | listen | feedback | missing | end
  let cp = null;             // current checkpoint step
  let attempt = 0;           // 1 or 2
  let token = 0;             // invalidates stale callbacks
  let front = 0;             // index of the visible <video>
  let currentClip = null;
  let listenTimer = null, tailTimer = null, langTimer = null, missingTimer = null;
  let listenEndsAt = 0;
  const log = [];            // state transitions, for tests
  function setPhase(p, detail) {
    phase = p;
    log.push({ phase: p, step: stepIdx, clip: currentClip, attempt, detail: detail || '', t: Date.now() });
    if (log.length > 200) log.shift();
    dbg('-> ' + p + (detail ? ' ' + detail : ''));
  }

  // ---------- clip loading / preloading ----------
  const pool = {};           // clip id -> hidden <video> used to preload
  const missing = new Set();
  function clipUrl(id) { return (EP.clips && EP.clips[id]) || ('video/' + id + '.mp4'); }
  function preload(id) {
    if (!id || pool[id] || missing.has(id)) return;
    const v = document.createElement('video');
    v.preload = 'auto'; v.muted = true; v.playsInline = true;
    v.addEventListener('error', () => { missing.add(id); });
    v.src = clipUrl(id);
    v.load();
    pool[id] = v;
  }
  // Preload everything that could come next from step i.
  function preloadFrom(i) {
    for (let k = i; k < Math.min(steps.length, i + 3); k++) {
      const s = steps[k];
      if (s.type === 'clip') preload(s.clip);
      if (s.type === 'checkpoint') { preload(s.praise); preload(s.hint); preload(s.model); }
    }
  }
  // available.json (written by prepare-clips.sh) lists the clips that exist, so missing clips are never requested.
  const availReady = fetch('available.json', { cache: 'no-cache' })
    .then(r => r.ok ? r.json() : null)
    .then(list => { if (Array.isArray(list)) Object.keys(EP.clips || {}).forEach(id => { if (!list.includes(id)) missing.add(id); }); })
    .catch(() => {});
  function clipKnownMissing(id) {
    return availReady.then(() => new Promise((resolve) => {
      if (missing.has(id)) return resolve(true);
      fetch(clipUrl(id), { method: 'HEAD' }).then(r => { if (!r.ok) missing.add(id); resolve(!r.ok); }).catch(() => resolve(false));
    }));
  }

  // ---------- playback ----------
  function showVideo(v) { vids.forEach(x => x.classList.toggle('front', x === v)); }
  function pauseAll() { vids.forEach(v => { try { v.pause(); } catch (e) {} }); }

  // Play clip id, then call done(). Missing clips show a short card instead.
  async function playClip(id, done) {
    const my = ++token;
    currentClip = id;
    hideListen();
    missingEl.hidden = true;
    if (await clipKnownMissing(id)) {
      if (my !== token) return;
      return showMissing(id, done, my);
    }
    // Use the other element so the current last frame stays visible until the next clip can draw.
    const next = vids[1 - front];
    const prev = vids[front];
    next.onended = null; next.onerror = null;
    if (next.getAttribute('src') !== clipUrl(id)) { next.src = clipUrl(id); next.load(); }
    usage('video', next, stepIdx + 1, id);
    next.playbackRate = RATE;
    next.muted = false;
    const begin = () => {
      if (my !== token) return;
      front = 1 - front;
      showVideo(next);
      try { prev.pause(); } catch (e) {}
    };
    next.onended = () => { if (my === token) done(); };
    next.onerror = () => { if (my !== token) return; missing.add(id); showMissing(id, done, my); };
    setPhase(cp && (id === cp.praise || id === cp.hint || id === cp.model) ? 'feedback' : 'clip', id);
    const p = next.play();
    if (next.readyState >= 2) begin(); else next.addEventListener('playing', begin, { once: true });
    if (p && p.catch) p.catch((e) => {
      if (my !== token) return;
      dbg('play failed: ' + (e && e.name));
      if (e && e.name === 'NotAllowedError') {
        note('Tap the screen to continue · 請點一下畫面');
        stage.addEventListener('click', () => { note(''); next.play().catch(() => {}); }, { once: true });
      }
    });
  }
  function showMissing(id, done, my) {
    trackStep('missing', 'auto');
    setPhase('missing', id);
    missingName.textContent = id;
    missingEl.hidden = false;
    clearTimeout(missingTimer);
    const finish = () => { if (my !== token) return; clearTimeout(missingTimer); missingEl.hidden = true; done(); };
    missingTimer = setTimeout(finish, MISSING_MS);
    missingEl._finish = finish;
  }
  let noteTimer = null;
  function note(text) { noteEl.textContent = text; noteEl.hidden = !text; clearTimeout(noteTimer); if (text) noteTimer = setTimeout(() => { noteEl.hidden = true; }, 5000); }

  // ---------- flow ----------
  function trackStep(action, method) {
    const step = steps[stepIdx];
    if (step) usage('track', 'episode_step', { step: stepIdx + 1, kind: step.type, action, method });
  }
  function runStep(i, method = 'auto') {
    if (stepIdx >= 0 && i !== stepIdx) {
      usage('track', 'page_turn', { from_page: stepIdx + 1, to_page: i + 1, method,
        direction: i === 0 ? 'restart' : 'next' });
    }
    if (i === 0 && stepIdx >= 0) usage('open', 'episode', null, true);
    stepIdx = i;
    if (steps[i]) usage('page', i + 1, 'episode', false);
    trackStep('enter', method);
    preloadFrom(i);
    const s = steps[i];
    if (!s || s.type === 'end') return showEnd();
    if (s.type === 'clip') return playClip(s.clip, () => runStep(i + 1));
    if (s.type === 'checkpoint') { cp = s; attempt = 1; return startListening(); }
  }
  function afterCheckpoint(method = 'auto') { const i = stepIdx; cp = null; attempt = 0; runStep(i + 1, method); }

  let voiceFlow = null;
  function endVoiceFlow() {
    const f = voiceFlow; voiceFlow = null;
    if (f) f.cancel();
  }

  function startForgiving(my) {
    const c = cp;
    let modelCount = 0;
    let mine = null;
    const langs = ['en-US'];
    if (!zhUnsupported) langs.push('zh-TW');
    mine = window.StoryVoice.ask({
      choices: [{label:c.answer, zh:c.answerZh, synonyms:c.answers}],
      others:c.others,
      modelText:c.answer.charAt(0).toUpperCase()+c.answer.slice(1)+'! '+c.answer.charAt(0).toUpperCase()+c.answer.slice(1)+'!',
      langs,
      position:'top',
      settings:{silenceTimeoutMs:LISTEN_MS},
      evaluate(texts, final, n, threshold) {
        const j = judgeAny(texts,c);
        dbg('heard "'+texts.join('" | "')+'" -> '+(j||'no answer')+' @ '+c.id);
        // The top transcript decides if the child repeated the question or named the wrong choice.
        const primary=judge(texts[0]||'',c);
        const s0=normalize(texts[0]||'');
        const echoed=(/ (?:or|還是) /.test(s0)) || s0.trim()===normalize(c.question||'').trim();
        if(echoed || primary==='other') return {reject:true,score:0};
        if(primary==='correct') return {accept:c.answer,index:0,score:1,transcript:texts[0]};
        if(j==='correct'){
          const t=texts.find(x=>judge(x,c)==='correct');
          return {accept:c.answer,index:0,score:1,transcript:t};
        }
        let best=0,bestText='';
        for(const t of texts){
          if(!t)continue;
          const own=window.RetryFlow.scoreAttempt([t],c.answer,c.answers).score;
          let other=0;
          for(const o of c.others){
            if(/[\u3400-\u9fff]/.test(o))continue;
            other=Math.max(other,window.RetryFlow.scoreAttempt([t],o).score);
          }
          // A clearly different choice remains wrong on tries before the last one.
          if(other>=threshold && other>own && threshold>0)continue;
          if(own>best){best=own;bestText=t;}
        }
        if(threshold>0 && best>=threshold)return {accept:c.answer,index:0,score:best,transcript:bestText};
        return {score:best};
      },
      feedback(which,text) {
        if(voiceFlow!==mine) return Promise.resolve(true);
        let clip=null;
        if(which==='success')return Promise.resolve(true); // Miss Sunny's praise clip follows.
        if(which==='modeling'){
          modelCount++;
          if(modelCount===1)clip=c.hint;
          else return Promise.resolve(false);
        }
        if(which==='final-model')clip=c.model;
        if(!clip)return Promise.resolve(false);
        return new Promise(resolve=>{
          listenEl.hidden=true;
          setPhase('feedback',(which==='final-model'?'model ':'hint ')+c.id);
          playClip(clip,resolve);
        });
      },
      onState(st) {
        if(voiceFlow!==mine)return;
        attempt=st.tryNumber;
        if(st.phase==='listening'){
          listenEl.hidden=false;
          setPhase('listen',c.id+' try '+attempt);
        } else if(st.phase==='modeling'||st.phase==='final-model'){
          listenEl.hidden=true;
        } else if(st.phase==='success'){
          listenEl.hidden=true;
        }
      },
      onRecognitionError(err) {
        if(err==='not-allowed'||err==='service-not-allowed'){
          micBlocked=true;
          note('Microphone blocked. A grown-up can press Space when the child answers. · 麥克風被封鎖，大人可按空白鍵');
        }
      },
      onResult(res) {
        if(voiceFlow!==mine)return;
        voiceFlow=null;
        if(cp!==c)return;
        listenEl.hidden=true;
        const method = res.outcome === 'parent' ? res.parentMethod || 'key' :
          res.outcome === 'modeled' ? 'auto' : res.outcome === 'skipped' ? 'tap' : 'voice';
        trackStep(res.outcome, method);
        if(res.reason==='final-model'){
          afterCheckpoint(method);
          return;
        }
        if(res.passed){
          setPhase('feedback','praise '+c.id+' ('+res.reason+')');
          playClip(c.praise, () => afterCheckpoint(method));
        }
      }
    });
    voiceFlow=mine;
  }

  function startListening() {
    const my = ++token;
    pauseAll();                         // stay on the last frame
    attempt = attempt || 1;
    qEn.textContent = cp.question || '';
    qZh.textContent = cp.questionZh || '';
    setPhase('listen', cp.id + ' try ' + attempt);
    // Small tail so the end of her question can't be matched.
    clearTimeout(tailTimer);
    tailTimer = setTimeout(() => {
      if (my !== token) return;
      if (window.StoryVoice) { listenEl.hidden = false; startForgiving(my); return; }
      listenEl.hidden = false;
      listenEndsAt = Date.now() + LISTEN_MS;
      startRec('en-US');
      scheduleLangSwitch(my);
      clearTimeout(listenTimer);
      listenTimer = setTimeout(() => { if (my === token) onListenTimeout(); }, LISTEN_MS);
    }, TAIL_MS);
  }
  function scheduleLangSwitch(my) {
    clearTimeout(langTimer);
    langTimer = setTimeout(() => {
      if (my !== token || phase !== 'listen') return;
      if (Date.now() > listenEndsAt - 1200) return;   // not worth a restart near the end
      if (!zhUnsupported) startRec(recLang === 'en-US' ? 'zh-TW' : 'en-US', true);
      scheduleLangSwitch(my);
    }, LANG_SWITCH_MS);
  }
  let zhUnsupported = false;
  function stopListening() {
    endVoiceFlow();
    clearTimeout(listenTimer); clearTimeout(tailTimer); clearTimeout(langTimer);
    stopRec();
    listenEl.hidden = true;
  }
  function hideListen() { listenEl.hidden = true; }

  function onHeard(texts, source) {
    if(voiceFlow && source==='simulated'){
      if(phase==='listen')voiceFlow.simulateRecognition(texts,true);
      return;
    }
    if (phase !== 'listen' || !cp || listenEl.hidden) { dbg('heard "' + texts.join('" | "') + '" ignored (' + phase + ')'); return; }
    const j = judgeAny(texts, cp);
    dbg('heard "' + texts.join('" | "') + '" (' + source + ') -> ' + (j || 'no answer') + ' @' + cp.id);
    if (j === 'correct') onCorrect('voice');
    // a wrong answer: keep listening until the window ends, he may try again
  }
  function onCorrect(why) {
    if(voiceFlow && why==='grown-up key'){
      voiceFlow.approve('key');
      return;
    }
    if (phase !== 'listen' || !cp) return;
    const method = why === 'voice' ? 'voice' : 'key';
    trackStep(why === 'voice' ? 'matched' : 'parent', method);
    if (why === 'voice') {
      usage('track', 'retry_attempt', { word: cp.answer, try: attempt, passed: true, score: 1 });
      usage('track', 'retry_pass', { word: cp.answer, pass_try: attempt });
    } else {
      usage('track', 'parent_override', { target: cp.answer, try: attempt, action: 'approve', method });
    }
    stopListening();
    const c = cp;
    setPhase('feedback', 'praise ' + c.id + ' (' + why + ')');
    playClip(c.praise, () => afterCheckpoint(method));
  }
  function onListenTimeout() {
    if (phase !== 'listen' || !cp) return;
    stopListening();
    const c = cp;
    usage('track', 'retry_attempt', { word: c.answer, try: attempt, passed: false, score: 0 });
    if (attempt === 1) {
      attempt = 2;
      setPhase('feedback', 'hint ' + c.id);
      playClip(c.hint, startListening);
    } else {
      setPhase('feedback', 'model ' + c.id);
      trackStep('modeled', 'auto');
      playClip(c.model, afterCheckpoint);
    }
  }
  // Grown-up skip: go to the next main step.
  function skipAhead() {
    if (!started || phase === 'end' || phase === 'idle') return;
    trackStep('skipped', 'key');
    if (cp && phase === 'listen') {
      usage('track', 'parent_override', { target: cp.answer, try: attempt, action: 'skip', method: 'key' });
    }
    const wasMissing = phase === 'missing';
    stopListening();
    clearTimeout(missingTimer);
    missingEl.hidden = true;
    token++;
    dbg('skip (' + phase + ')');
    if (cp) return afterCheckpoint('key');
    if (wasMissing && missingEl._finish) { /* fallthrough */ }
    return runStep(stepIdx + 1, 'key');
  }

  function showEnd() {
    usage('complete');
    token++;
    stopListening();
    pauseAll();
    currentClip = null;
    setPhase('end');
    endEl.hidden = false;
  }
  function restart(method = 'tap') {
    endEl.hidden = true;
    missingEl.hidden = true;
    cp = null; attempt = 0;
    runStep(0, method);
  }

  // ---------- speech recognition ----------
  let SR = null;
  try { SR = window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { SR = null; }
  const supported = !!SR && window.isSecureContext;
  let rec = null, recLang = 'en-US', wantRec = false, recRestartTimer = null, recFails = 0;
  let micBlocked = false;

  function dropRec() {
    if (!rec) return;
    const old = rec; rec = null;
    old.onend = old.onresult = old.onerror = old.onstart = null;
    try { old.abort(); } catch (e) {}
  }
  function startRec(lang, switching) {
    if (!supported || micBlocked) return;
    wantRec = true;
    recLang = lang || recLang;
    if (rec) dropRec();
    try { rec = new SR(); } catch (e) { return; }
    const me = rec;
    rec.lang = recLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = (ev) => {
      if (me !== rec) return;
      usage('recognition', ev, 'fallback');
      const from = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      for (let i = from; i < ev.results.length; i++) {
        const r = ev.results[i];
        const alts = [];
        for (let j = 0; j < Math.min(r.length || 1, 5); j++) if (r[j] && r[j].transcript) alts.push(r[j].transcript);
        if (alts.length) onHeard(alts, recLang + (r.isFinal ? ' final' : ' interim'));
      }
    };
    rec.onerror = (ev) => {
      if (me !== rec) return;
      const err = ev && ev.error;
      usage('micError', err, 'fallback');
      dbg('recognition error (' + recLang + '): ' + err);
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        micBlocked = true; wantRec = false;
        note('Microphone blocked. A grown-up can press Space when the child answers. · 麥克風被封鎖，大人可按空白鍵');
      } else if (err === 'language-not-supported' && recLang === 'zh-TW') {
        zhUnsupported = true;
      } else if (err !== 'no-speech' && err !== 'aborted') {
        recFails++;
      }
    };
    rec.onend = () => {
      if (me !== rec) return;
      if (!wantRec || phase !== 'listen') return;
      clearTimeout(recRestartTimer);
      recRestartTimer = setTimeout(() => { if (wantRec && phase === 'listen') startRec(recLang); }, Math.min(150 * Math.pow(2, recFails), 1500));
    };
    try { rec.start(); dbg('listen ' + recLang + (switching ? ' (switch)' : '')); }
    catch (e) { usage('micError', e.name, 'fallback'); dbg('start failed: ' + e.message); }
  }
  function stopRec() {
    wantRec = false;
    clearTimeout(recRestartTimer);
    dropRec();
  }
  // Ask for mic permission inside the Start gesture.
  function primeMic() {
    if (!supported) { note('Voice answers need Chrome or Edge. A grown-up can press Space. · 語音需要 Chrome 或 Edge'); return; }
    try {
      const r = new SR();
      r.lang = 'en-US';
      r.onerror = (ev) => { usage('micError', ev.error, 'fallback'); if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') micBlocked = true; };
      r.start();
      setTimeout(() => { try { r.abort(); } catch (e) {} }, 300);
    } catch (e) { usage('micError', e.name, 'fallback'); }
  }

  // ---------- start ----------
  const fullscreenBtn = $('fullscreenBtn');
  let fullscreenReady = false;
  import('../../assets/fullscreen.js?v=4').then(ui => {
    // No page turns here. The grown-up skip key can bypass a checkpoint.
    ui.installFullscreen(null, null, () => {}, {
      button: fullscreenBtn, surface: document.body, picture: stage, preserveSurface: true,
      ignoreClick: e => !started || !!e.target.closest('#end, #listen, #heard, #missing')
    });
    fullscreenReady = true;
    fullscreenBtn.hidden = !started;
  }).catch(e => dbg('fullscreen unavailable: ' + e));

  function start(method = 'tap') {
    if (started) return;
    started = true;
    if(window.StoryVoice)window.StoryVoice.unlock();
    primeMic();
    startEl.classList.add('gone');
    fullscreenBtn.hidden = !fullscreenReady;
    runStep(0, method);
  }
  startBtn.addEventListener('click', () => start());

  // ---------- grown-up keys (hidden) ----------
  const CORRECT_KEYS = [' ', 'Spacebar', 'Enter', 'MediaPlayPause', 'MediaPlay', 'Select', 'Accept'];
  const SKIP_KEYS = ['ArrowRight', 'MediaFastForward', 'MediaTrackNext', 'PageDown'];
  document.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'd' || k === 'D') { setDebug(!DEBUG); return; }
    if (!started) { if (CORRECT_KEYS.includes(k)) { e.preventDefault(); start('key'); } return; }
    if (CORRECT_KEYS.includes(k) && e.target === fullscreenBtn && (k === ' ' || k === 'Spacebar' || k === 'Enter')) return;
    if (CORRECT_KEYS.includes(k)) {
      e.preventDefault();
      if (voiceFlow && cp) voiceFlow.approve('key');
      else if (phase === 'listen') onCorrect('grown-up key');
      else if (phase === 'end') restart('key');
      return;
    }
    if (SKIP_KEYS.includes(k)) {
      e.preventDefault();
      if (phase !== 'end') skipAhead();
    }
  });
  $('againBtn').addEventListener('click', () => restart());
  window.addEventListener('pagehide', endVoiceFlow);

  // Preload the opening clips while the start screen is up (after we know which clips exist).
  availReady.then(() => preloadFrom(0));
  if (EP.poster) vids[0].poster = EP.poster;
  document.title = EP.title + ' · ' + EP.titleZh;

  // ---------- test hooks ----------
  window.__simulateHeard = function (text) {
    onHeard(Array.isArray(text) ? text : [text], 'simulated');
  };
  window.__episodeState = function () {
    return { started, phase, step: stepIdx, stepType: steps[stepIdx] && steps[stepIdx].type, clip: currentClip,
      checkpoint: cp && cp.id, attempt, recLang, supported, missing: Array.from(missing), log: log.slice() };
  };
  window.__judge = (text, cpId) => judge(text, steps.find(s => s.id === cpId));
  window.__skip = skipAhead;
})();
