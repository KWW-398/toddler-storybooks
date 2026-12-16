/* Voice-controlled read-along reader. Book data comes from window.BOOK (book.js). */
(function () {
  'use strict';

  var BOOK = window.BOOK;
  if (!BOOK || !BOOK.pages || !BOOK.pages.length) { return; }
  var pages = BOOK.pages;

  var $ = function (id) { return document.getElementById(id); };
  var img = $('pageImg'), player = $('player');
  var prevBtn = $('prev'), nextBtn = $('next'), replayBtn = $('replay');
  var micBtn = $('micBtn'), micLabel = $('micLabel'), listen = $('listen'), listenText = $('listenText');
  var flash = $('flash'), note = $('note'), dots = $('dots'), startEl = $('start'), frame = $('frame');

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
    scheduleRec(350);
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
    pauseRecForAudio();          // the book must not hear itself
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

  // ---------- flash / note ----------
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

  // ---------- speech recognition ----------
  var SR = null;
  try { SR = window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { SR = null; }
  var supported = !!SR;
  var rec = null;
  var voiceOn = false;       // user wants voice control
  var recRunning = false;    // recognition currently active
  var recStarting = false;
  var pausedForAudio = false;
  var recTimer = null;
  var backoff = 400;
  var lastCmd = 0;
  var DEBOUNCE = 1500;

  function updateListen() {
    var showIt = voiceOn && started;
    listen.classList.toggle('show', !!showIt);
    var reading = audioPlaying || pausedForAudio;
    listen.classList.toggle('reading', !!reading);
    listenText.textContent = reading ? 'Listening after the story… 讀完再說'
      : (recRunning ? 'Listening… 請說 “next page”' : 'Getting ready… 準備中');
    micBtn.classList.toggle('on', voiceOn);
    micBtn.setAttribute('aria-pressed', voiceOn ? 'true' : 'false');
    micLabel.textContent = !supported ? 'No voice 無語音' : (voiceOn ? 'Voice on 語音開' : 'Voice off 語音關');
  }

  function makeRec() {
    if (rec || !supported) return rec;
    try { rec = new SR(); } catch (e) { supported = false; return null; }
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = function () { recRunning = true; recStarting = false; backoff = 400; updateListen(); };
    rec.onaudiostart = function () { recRunning = true; recStarting = false; updateListen(); };
    rec.onresult = function (ev) {
      if (!voiceOn || audioPlaying || pausedForAudio) return;
      var texts = [];
      try {
        for (var i = 0; i < ev.results.length; i++) {
          var r = ev.results[i];
          var n = Math.min(r.length || 1, 3);
          for (var j = 0; j < n; j++) { if (r[j] && r[j].transcript) texts.push(r[j].transcript); }
        }
      } catch (e) {}
      var cmd = classify(texts);
      if (cmd) handleCommand(cmd);
    };
    rec.onerror = function (ev) {
      var err = ev && ev.error;
      recStarting = false;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        voiceOn = false; recRunning = false;
        showNote('Mic not allowed. Please allow the microphone, or use the arrows. 麥克風未允許，請用箭頭翻頁。');
        updateListen();
        return;
      }
      if (err === 'audio-capture') {
        voiceOn = false; recRunning = false;
        showNote('No microphone found. Use the arrows. 找不到麥克風，請用箭頭翻頁。');
        updateListen();
        return;
      }
      if (err === 'network') backoff = Math.min(backoff * 2, 8000);
      // 'no-speech', 'aborted', etc.: onend restarts if voice mode is still on
    };
    rec.onend = function () {
      recRunning = false; recStarting = false;
      updateListen();
      // iOS Safari ends after each result even in continuous mode, so always restart while on
      if (voiceOn && !pausedForAudio && !audioPlaying && !document.hidden) scheduleRec(backoff);
    };
    return rec;
  }

  function startRec() {
    if (!voiceOn || pausedForAudio || audioPlaying || document.hidden) return;
    var r = makeRec();
    if (!r || recRunning || recStarting) return;
    recStarting = true;
    try { r.start(); }
    catch (e) { recStarting = false; /* already started */ }
    // safety: if neither onstart nor onend arrives, allow a retry
    setTimeout(function () { if (recStarting && !recRunning) { recStarting = false; scheduleRec(1000); } }, 4000);
  }
  function scheduleRec(ms) {
    clearTimeout(recTimer);
    if (!voiceOn) return;
    recTimer = setTimeout(startRec, ms || 300);
  }
  function stopRec() {
    clearTimeout(recTimer);
    if (!rec) return;
    try { rec.abort(); } catch (e) { try { rec.stop(); } catch (e2) {} }
    recRunning = false; recStarting = false;
  }
  function pauseRecForAudio() {
    if (!voiceOn) return;
    pausedForAudio = true;
    stopRec();
    updateListen();
  }

  var NEXT_WORDS = ['next', 'forward', 'nex', 'neck'];
  var BACK_WORDS = ['previous', 'go back', 'back', 'before'];
  function classify(texts) {
    var best = null, bestPos = -1;
    for (var t = 0; t < texts.length; t++) {
      var s = ' ' + String(texts[t]).toLowerCase().replace(/[^a-z' ]+/g, ' ') + ' ';
      var fwdPos = -1, backPos = -1;
      NEXT_WORDS.forEach(function (w) { var p = s.lastIndexOf(w); if (p > fwdPos) fwdPos = p; });
      BACK_WORDS.forEach(function (w) { var p = s.lastIndexOf(w); if (p > backPos) backPos = p; });
      // if both appear, the one said last wins
      if (fwdPos >= 0 && fwdPos >= backPos && fwdPos > bestPos) { best = 'next'; bestPos = fwdPos; }
      if (backPos >= 0 && backPos > fwdPos && backPos > bestPos) { best = 'prev'; bestPos = backPos; }
    }
    return best;
  }

  function handleCommand(cmd) {
    var now = Date.now();
    if (now - lastCmd < DEBOUNCE) return;
    lastCmd = now;
    stopRec(); // drop buffered results so one phrase isn't matched twice
    if (cmd === 'next') {
      flashMsg('Next page!\n下一頁！');
      if (idx < pages.length - 1) show(idx + 1); else { flashMsg('The End!\n故事結束！'); scheduleRec(1800); }
    } else {
      flashMsg('Previous page!\n上一頁！');
      if (idx > 0) show(idx - 1); else playPage();
    }
  }

  micBtn.addEventListener('click', function () {
    if (!supported) {
      showNote('Voice control is not supported in this browser. Use the arrows. 這個瀏覽器不支援語音，請用箭頭翻頁。');
      return;
    }
    if (voiceOn) {
      voiceOn = false; pausedForAudio = false; stopRec(); showNote('');
    } else {
      voiceOn = true;
      showNote('');
      makeRec();
      if (audioPlaying) { pausedForAudio = true; }   // starts when the narration ends
      else { pausedForAudio = false; startRec(); }    // started inside the tap (needed on iOS)
    }
    updateListen();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopRec();
      if (audioPlaying && !player.paused) { pausedByHide = true; try { player.pause(); } catch (e) {} }
    } else {
      if (pausedByHide) { pausedByHide = false; var p = player.play(); if (p && p.catch) p.catch(function () { audioFinished(playToken); }); }
      else if (voiceOn && !audioPlaying) { pausedForAudio = false; scheduleRec(400); }
    }
  });

  // ---------- start ----------
  $('startBtn').addEventListener('click', function () {
    started = true;
    startEl.classList.add('gone');
    show(0);                   // playing inside the tap unlocks audio on iOS
    if (supported) makeRec();  // prepare the recognizer object
    else micBtn.classList.add('unavailable');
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
    get voiceOn() { return voiceOn; },
    get listening() { return recRunning; },
    supported: supported,
    classify: classify,
    command: handleCommand,
    player: player
  };
})();
