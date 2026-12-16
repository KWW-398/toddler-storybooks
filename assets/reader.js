/* Voice-controlled read-along reader. Book data comes from window.BOOK (book.js). */
(function () {
  'use strict';

  var BOOK = window.BOOK;
  if (!BOOK || !BOOK.pages || !BOOK.pages.length) { return; }
  var pages = BOOK.pages;

  var $ = function (id) { return document.getElementById(id); };
  var img = $('pageImg'), player = $('player');
  var prevBtn = $('prev'), nextBtn = $('next'), replayBtn = $('replay');
  var micBtn = $('micBtn'), micLabel = $('micLabel'), alwaysBtn = $('alwaysBtn'), alwaysLabel = $('alwaysLabel');
  var listen = $('listen'), listenText = $('listenText');
  var flash = $('flash'), note = $('note'), dots = $('dots'), startEl = $('start'), frame = $('frame');
  var debugEl = $('debug');
  var DEBUG = /[?&]debug=1\b/.test(location.search);
  if (debugEl && DEBUG) debugEl.hidden = false;

  document.title = BOOK.title + ' · ' + BOOK.titleZh;
  $('title').textContent = BOOK.title + ' · ' + BOOK.titleZh;
  $('startCover').src = pages[0].image;
  $('startCover').alt = BOOK.title;

  var idx = 0;
  var voice = 'female';      // Mama by default
  var started = false;
  var audioPlaying = false;  // page narration is playing (or about to play)
  var playToken = 0;         // increments on every stop/play so stale events are ignored
  var pausedByHide = false;

  // Voice modes: 'off', 'turn' (listen after each page is read), 'always' (listen all the time)
  var mode = 'off';
  var STORE_KEY = 'storybooks.voiceMode';

  // ---------- dots ----------
  for (var d = 0; d < pages.length; d++) {
    var s = document.createElement('span'); s.className = 'dot'; dots.appendChild(s);
  }
  function updateDots() {
    for (var i = 0; i < dots.children.length; i++) dots.children[i].classList.toggle('on', i === idx);
  }

  // ---------- images: preload ----------
  var cache = pages.map(function (p) { var im = new Image(); im.src = p.image; return im; });

  // ---------- audio ----------
  function audioFor(i) {
    var a = pages[i].audio;
    if (!a) return null;
    return a[voice] || a.female || a.male || null;
  }

  function stopAudio() {
    playToken++;
    audioPlaying = false;
    try { player.pause(); } catch (e) {}
  }

  // Narration of the current page finished, failed, or the page has none: listen again.
  function audioFinished(token) {
    if (token !== playToken) return;
    audioPlaying = false;
    pausedForAudio = false;
    updateListen();
    if (mode === 'turn') scheduleRec(350);
  }

  function playPage() {
    stopAudio();
    var token = playToken;
    var src = audioFor(idx);
    replayBtn.disabled = !src;
    if (!src) { audioFinished(token); return; }
    player.onended = function () { audioFinished(token); };
    player.onerror = function () { audioFinished(token); };
    player.src = src;
    audioPlaying = true;
    if (mode === 'turn') pauseRecForAudio();   // in "turn" mode the book must not hear itself
    updateListen();
    var p;
    try { p = player.play(); } catch (e) { p = null; audioFinished(token); }
    if (p && p.then) {
      p.then(function () {}, function () { audioFinished(token); });
    }
  }

  // ---------- navigation ----------
  function show(i) {
    i = Math.max(0, Math.min(pages.length - 1, i));
    idx = i;
    img.src = pages[idx].image;
    img.alt = BOOK.title + ' page ' + idx;
    prevBtn.disabled = idx === 0;
    nextBtn.disabled = idx === pages.length - 1;
    updateDots();
    playPage();
  }
  function goNext() { if (idx < pages.length - 1) { show(idx + 1); return true; } flashMsg('The End!\n故事結束！'); return false; }
  function goPrev() { if (idx > 0) { show(idx - 1); return true; } return false; }

  prevBtn.addEventListener('click', function () { goPrev(); });
  nextBtn.addEventListener('click', function () { goNext(); });
  replayBtn.addEventListener('click', function () { playPage(); });

  document.addEventListener('keydown', function (e) {
    if (!started) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goNext(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goPrev(); }
    else if (e.key === ' ' || e.key === 'r') { e.preventDefault(); playPage(); }
  });

  // swipe
  var sx = null, sy = null;
  frame.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { sx = null; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  frame.addEventListener('touchend', function (e) {
    if (sx === null) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { if (dx < 0) goNext(); else goPrev(); }
  }, { passive: true });

  // voice switch (Mama / Papa) re-reads the current page
  Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function (b) {
    b.addEventListener('click', function () {
      voice = b.getAttribute('data-voice');
      Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function (x) { x.classList.toggle('on', x === b); });
      if (started) playPage();
    });
  });

  // ---------- flash / note / debug ----------
  var flashTimer = null;
  function flashMsg(text) {
    flash.textContent = text;
    flash.classList.add('show');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flash.classList.remove('show'); }, 1600);
  }
  var noteTimer = null;
  function showNote(text, ms) {
    note.textContent = text;
    clearTimeout(noteTimer);
    if (ms) noteTimer = setTimeout(function () { note.textContent = ''; }, ms);
  }
  var debugLines = [];
  function dbg(line) {
    if (!DEBUG || !debugEl) return;
    var t = new Date();
    debugLines.push(('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2) + ' ' + line);
    if (debugLines.length > 6) debugLines.shift();
    debugEl.textContent = debugLines.join('\n');
  }

  // ---------- command matching ----------
  // Lenient, word-boundary patterns, including common mishearings.
  var BACK_RE = /\b(?:previous(?:ly)?|previews?|privious|pervious|prev|free views|previous page|go back|goes back|come back|back|backs|bag|bags|bak|bac|buck|pack|black|before|last page|page before)\b/g;
  var NEXT_RE = /\b(?:next|nex|neck|next page|next one|forward|forwards)\b/g;

  function norm(t) {
    return ' ' + String(t || '').toLowerCase()
      .replace(/[\u2018\u2019']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ') + ' ';
  }
  function lastMatch(re, s) {
    var m, pos = -1, word = null;
    re.lastIndex = 0;
    while ((m = re.exec(s)) !== null) { pos = m.index; word = m[0]; if (m[0].length === 0) re.lastIndex++; }
    return { pos: pos, word: word };
  }
  // Classify one transcript: returns {cmd:'next'|'prev', word} or null.
  function classifyOne(t) {
    var s = norm(t);
    var b = lastMatch(BACK_RE, s), n = lastMatch(NEXT_RE, s);
    if (b.pos < 0 && n.pos < 0) return null;
    if (b.pos >= 0 && b.pos >= n.pos) return { cmd: 'prev', word: b.word };
    return { cmd: 'next', word: n.word };
  }
  // Across alternatives: the first (most confident) alternative that contains a command wins.
  function classifyAlts(alts) {
    for (var i = 0; i < alts.length; i++) {
      var c = classifyOne(alts[i]);
      if (c) { c.alt = i; return c; }
    }
    return null;
  }
  function classify(texts) { var c = classifyAlts(texts); return c ? c.cmd : null; }

  // Does the current page's spoken text contain a word of this command's family?
  function pageEchoes(cmd) {
    var txt = pages[idx].text;
    if (!txt) return false;
    var s = norm(txt);
    return lastMatch(cmd === 'prev' ? BACK_RE : NEXT_RE, s).pos >= 0;
  }

  // ---------- speech recognition ----------
  var SR = null;
  try { SR = window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { SR = null; }
  var supported = !!SR;
  var rec = null;
  var recRunning = false;
  var recStarting = false;
  var pausedForAudio = false;   // "turn" mode only
  var recTimer = null;
  var backoff = 300;
  var errStreak = 0;
  var lastAct = { cmd: null, time: 0 };
  var lastActIndex = -1;        // result index of the utterance that last triggered an action
  var session = 0;

  function debounceMs() { return mode === 'always' ? 1200 : 1500; }

  function updateListen() {
    var on = mode !== 'off' && started;
    listen.classList.toggle('show', !!on);
    listen.classList.toggle('always', mode === 'always');
    var reading = mode === 'turn' && (audioPlaying || pausedForAudio);
    listen.classList.toggle('reading', !!reading);
    if (mode === 'always') {
      listenText.textContent = recRunning || recStarting ? 'Always listening · 一直聽 · say “next” or “back”'
        : 'Always listening · 一直聽 · reconnecting…';
    } else {
      listenText.textContent = reading ? 'Listening after the story… 讀完再說'
        : (recRunning ? 'Listening… 請說 “next page” / “back”' : 'Getting ready… 準備中');
    }
    micBtn.classList.toggle('on', mode === 'turn');
    micBtn.setAttribute('aria-pressed', mode === 'turn' ? 'true' : 'false');
    micLabel.textContent = !supported ? 'No voice 無語音' : (mode === 'turn' ? 'Voice on 語音開' : 'Voice 語音');
    if (alwaysBtn) {
      alwaysBtn.classList.toggle('on', mode === 'always');
      alwaysBtn.setAttribute('aria-pressed', mode === 'always' ? 'true' : 'false');
      alwaysLabel.textContent = mode === 'always' ? 'Always: ON 一直聽：開' : 'Always 一直聽';
    }
  }

  function makeRec() {
    if (rec || !supported) return rec;
    try { rec = new SR(); } catch (e) { supported = false; return null; }
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = function () { recRunning = true; recStarting = false; session++; lastActIndex = -1; updateListen(); };
    rec.onaudiostart = function () { recRunning = true; recStarting = false; updateListen(); };
    rec.onresult = function (ev) {
      if (mode === 'off') return;
      var results = ev.results;
      var from = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      // Look at the changed results and everything after them (interim and final alike).
      for (var i = from; i < results.length; i++) {
        var r = results[i];
        var alts = [];
        var n = Math.min(r.length || 1, 3);
        for (var j = 0; j < n; j++) { if (r[j] && r[j].transcript) alts.push(r[j].transcript); }
        if (!alts.length) continue;
        var c = classifyAlts(alts);
        var heard = '"' + alts.join('" | "') + '"' + (r.isFinal ? ' (final)' : ' (interim)');
        if (!c) { dbg('heard ' + heard + ' -> no command'); continue; }
        if (i <= lastActIndex) { dbg('heard ' + heard + ' -> ' + c.cmd + ' (already acted on this utterance)'); continue; }
        if (mode === 'turn' && (audioPlaying || pausedForAudio)) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (page is reading)'); continue; }
        if (mode === 'always' && audioPlaying && pageEchoes(c.cmd)) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (page text echo)'); continue; }
        var now = Date.now();
        // Debounce only repeats of the SAME command, so "back" right after "next" always works.
        if (lastAct.cmd === c.cmd && now - lastAct.time < debounceMs()) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (debounce)'); continue; }
        lastActIndex = i;
        dbg('heard ' + heard + ' -> ' + c.cmd + ' [' + c.word + ']');
        handleCommand(c.cmd);
        return;
      }
    };
    rec.onerror = function (ev) {
      var err = ev && ev.error;
      recStarting = false;
      dbg('recognition error: ' + err);
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setMode('off', true);
        showNote('Mic not allowed. Please allow the microphone, or use the arrows. 麥克風未允許，請用箭頭翻頁。');
        return;
      }
      if (err === 'audio-capture') {
        setMode('off', true);
        showNote('No microphone found. Use the arrows. 找不到麥克風，請用箭頭翻頁。');
        return;
      }
      if (err !== 'no-speech' && err !== 'aborted') {
        errStreak++;
        backoff = Math.min(300 * Math.pow(2, errStreak - 1), mode === 'always' ? 4000 : 8000);
      }
      // onend follows and restarts while a voice mode is on
    };
    rec.onend = function () {
      recRunning = false; recStarting = false;
      lastActIndex = -1;   // a new session starts numbering results from 0 again
      updateListen();
      if (mode === 'off' || document.hidden) return;
      if (mode === 'turn' && (pausedForAudio || audioPlaying)) return;
      // iOS Safari ends after each result even in continuous mode, so always restart while on
      scheduleRec(errStreak > 0 ? backoff : (mode === 'always' ? 80 : 300));
    };
    return rec;
  }

  function startRec() {
    if (mode === 'off' || document.hidden) return;
    if (mode === 'turn' && (pausedForAudio || audioPlaying)) return;
    var r = makeRec();
    if (!r || recRunning || recStarting) return;
    recStarting = true;
    try { r.start(); }
    catch (e) { recStarting = false; }
    updateListen();
    // safety: if neither onstart nor onend arrives, allow a retry
    setTimeout(function () { if (recStarting && !recRunning) { recStarting = false; scheduleRec(800); } }, 4000);
  }
  function scheduleRec(ms) {
    clearTimeout(recTimer);
    if (mode === 'off') return;
    recTimer = setTimeout(startRec, ms == null ? 300 : ms);
  }
  function stopRec() {
    clearTimeout(recTimer);
    if (!rec) return;
    try { rec.abort(); } catch (e) { try { rec.stop(); } catch (e2) {} }
    recRunning = false; recStarting = false;
  }
  function pauseRecForAudio() {
    if (mode !== 'turn') return;
    pausedForAudio = true;
    stopRec();
    updateListen();
  }

  function handleCommand(cmd) {
    lastAct = { cmd: cmd, time: Date.now() };
    if (mode === 'turn') stopRec();   // drop buffered results; restarts after the new page is read
    // in always mode recognition keeps running; resultIndex tracking prevents a second fire
    if (cmd === 'next') {
      flashMsg('Next page!\n下一頁！');
      if (idx < pages.length - 1) show(idx + 1);
      else { stopAudio(); flashMsg('The End!\n故事結束！'); if (mode === 'turn') scheduleRec(1800); }
    } else {
      flashMsg('Previous page!\n上一頁！');
      if (idx > 0) show(idx - 1); else { show(0); }
    }
  }

  // ---------- mode switching ----------
  function saveMode(m) { try { localStorage.setItem(STORE_KEY, m); } catch (e) {} }
  function loadMode() { try { return localStorage.getItem(STORE_KEY); } catch (e) { return null; } }

  // newMode: 'off' | 'turn' | 'always'. Must be called from a tap when turning listening on (iOS).
  function setMode(newMode, keepSaved) {
    var was = mode;
    mode = newMode;
    if (!keepSaved) saveMode(newMode);
    pausedForAudio = false;
    errStreak = 0; backoff = 300;
    if (mode === 'off') {
      stopRec();
    } else {
      makeRec();
      if (was !== 'off' && was !== mode) stopRec();   // switching between modes: restart cleanly
      if (mode === 'turn' && audioPlaying) { pausedForAudio = true; stopRec(); }
      else startRec();                                 // inside the tap
    }
    updateListen();
    dbg('mode -> ' + mode);
  }

  micBtn.addEventListener('click', function () {
    if (!supported) {
      showNote('Voice control is not supported in this browser. Use the arrows. 這個瀏覽器不支援語音，請用箭頭翻頁。');
      return;
    }
    showNote('');
    setMode(mode === 'turn' ? 'off' : 'turn');
  });
  if (alwaysBtn) alwaysBtn.addEventListener('click', function () {
    if (!supported) {
      showNote('Voice control is not supported in this browser. Use the arrows. 這個瀏覽器不支援語音，請用箭頭翻頁。');
      return;
    }
    showNote('');
    setMode(mode === 'always' ? 'off' : 'always');
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopRec();
      if (audioPlaying && !player.paused) { pausedByHide = true; try { player.pause(); } catch (e) {} }
    } else {
      if (pausedByHide) { pausedByHide = false; var p = player.play(); if (p && p.catch) p.catch(function () { audioFinished(playToken); }); }
      if (mode === 'always') scheduleRec(300);
      else if (mode === 'turn' && !audioPlaying) { pausedForAudio = false; scheduleRec(400); }
    }
  });

  // ---------- start ----------
  $('startBtn').addEventListener('click', function () {
    started = true;
    startEl.classList.add('gone');
    show(0);                   // playing inside the tap unlocks audio on iOS
    if (supported) makeRec();  // prepare the recognizer object
    else { micBtn.classList.add('unavailable'); if (alwaysBtn) alwaysBtn.classList.add('unavailable'); }
    var saved = loadMode();
    if (supported && (saved === 'always' || saved === 'turn')) {
      showNote(saved === 'always'
        ? 'Tap “Always listening” once to turn it back on. 請點一下「一直聽」重新開啟。'
        : 'Tap “Voice” once to turn it back on. 請點一下「語音」重新開啟。');
    }
    updateListen();
    try {                      // fullscreen where allowed (Android Chrome)
      var el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) { var fp = el.requestFullscreen(); if (fp && fp.catch) fp.catch(function () {}); }
    } catch (e) {}
  });

  prevBtn.disabled = true;
  updateDots();
  updateListen();

  // expose for tests
  window.__reader = {
    get index() { return idx; },
    get voice() { return voice; },
    get voiceOn() { return mode === 'turn'; },
    get mode() { return mode; },
    get listening() { return recRunning; },
    get audioPlaying() { return audioPlaying; },
    supported: supported,
    classify: classify,
    classifyAlts: classifyAlts,
    pageEchoes: pageEchoes,
    command: handleCommand,
    player: player
  };
})();
