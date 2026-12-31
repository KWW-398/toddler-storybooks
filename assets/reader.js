/* Voice-controlled read-along reader. Book data comes from window.BOOK (book.js). */
(function () {
  'use strict';
  function usage(method, ...args) {
    try { window.Analytics?.[method]?.(...args); } catch (_) {}
  }

  var BOOK = window.BOOK;
  if (!BOOK || !BOOK.pages || !BOOK.pages.length) { return; }
  var pages = BOOK.pages;
  // All action-word books use the forgiving spoken-word ladder.
  var MOMO = (BOOK.id === 'what-can-momo-do' || !!(BOOK.verbs && BOOK.verbs.length)) && !!window.RetryFlow;
  var SHARED_VOICE = !MOMO && !!window.StoryVoice;
  var sharedVoice = null;
  var momo = null;
  // Branching book (choose-your-own-adventure): pages link with "next" (page id) and choice pages
  // carry "choice": [{ label, emoji, to, words: "regex alternatives" }, ...]. Only such books change behaviour.
  var BRANCH = pages.some(function (p) { return p.choice && p.choice.length; });
  var ID = {};
  pages.forEach(function (p, i) { if (p.id) ID[p.id] = i; });
  function pageIndex(ref) { return typeof ref === 'number' ? ref : (ref in ID ? ID[ref] : -1); }
  function isChoice(i) { return !!(pages[i] && pages[i].choice && pages[i].choice.length); }
  function nextOf(i) {
    if (!BRANCH) return i < pages.length - 1 ? i + 1 : -1;
    if (isChoice(i)) return -1;                       // a choice page waits for a choice
    if (pages[i].next != null) return pageIndex(pages[i].next);
    return pages[i].end ? -1 : (i < pages.length - 1 ? i + 1 : -1);
  }
  var hist = [];                                     // pages actually visited, for Back

  var $ = function (id) { return document.getElementById(id); };
  var img = $('pageImg'), player = $('player');
  var prevBtn = $('prev'), nextBtn = $('next'), replayBtn = $('replay');
  var micBtn = $('micBtn'), micLabel = $('micLabel'), alwaysBtn = $('alwaysBtn'), alwaysLabel = $('alwaysLabel');
  var listen = $('listen'), listenText = $('listenText');
  var flash = $('flash'), note = $('note'), dots = $('dots'), startEl = $('start'), frame = $('frame');
  var debugEl = $('debug');
  var DEBUG = /[?&]debug=1\b/.test(location.search);
  var FORCE_IOS = /[?&]ios=1\b/.test(location.search);   // test hook: use the iOS audio path elsewhere
  var IS_IOS = FORCE_IOS || /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (debugEl && DEBUG) debugEl.hidden = false;

  var TITLE = BOOK.title + (BOOK.titleZh ? ' · ' + BOOK.titleZh : '');
  document.title = TITLE;
  $('title').textContent = TITLE;
  $('startCover').src = pages[0].image;
  $('startCover').alt = BOOK.title;

  var idx = 0;
  var narrIdx = -1;            // page whose narration playPage() last started
  var questionDoneIdx = -1;    // page whose narration has finished (question spoken)
  var CHOICE_TAIL_MS = 1500;   // recognizer may deliver the end of the narration just after it stopped
  var voice = 'female';      // Mama by default (video book: Grok Imagine voice, set below)
  // ElevenLabs narration option (books whose pages carry audio.eleven). "Original" is whatever the
  // book's own voice buttons select (Grok Imagine voice, Mama, Papa); "ElevenLabs" plays the
  // ElevenLabs mp3 instead. The choice is remembered in localStorage and shared by both books.
  var HAS_ELEVEN = pages.some(function (p) { return p.audio && p.audio.eleven; });
  var ELEVEN_KEY = 'storybooks.narrationSource';
  var elevenOn = false;
  if (HAS_ELEVEN) { try { elevenOn = localStorage.getItem(ELEVEN_KEY) === 'elevenlabs'; } catch (e) {} }
  function elevenFor(i) { var a = pages[i] && pages[i].audio; return elevenOn && a && a.eleven ? a.eleven : null; }
  var started = false;
  var audioPlaying = false;  // page narration is playing (or about to play)
  var playToken = 0;         // increments on every stop/play so stale events are ignored
  var pausedByHide = false;
  var audioEndedAt = 0;      // when the current page's narration last finished
  var audioEndedIdx = -1;

  // Voice modes: 'off', 'turn' (listen after each page is read), 'always' (listen all the time)
  var mode = 'off';

  // Reuse each book's controls in one row below the picture, including the
  // read-together book, which has its own listening prompt.
  var reader = $('reader'), stage = $('stage'), bar = $('bottombar');
  bar.insertBefore(prevBtn, bar.firstChild);
  bar.appendChild(listen);
  bar.appendChild(flash);
  bar.appendChild(nextBtn);

  var fullscreen;
  import('./fullscreen.js?v=4').then(function (ui) {
    fullscreen = ui.installFullscreen(bar, nextBtn, function () {
      fitPage();
      layoutVideo();
      layoutChoices();
    }, {
      picture: img,
      onPrev: function () { prevBtn.click(); },
      onNext: function () { nextBtn.click(); }
    });
  });

  // On a wide screen the page is height-limited. Only tuck the top controls
  // into the margins if they fit beside the full-height, uncropped page.
  function fitPage() {
    if (!img.naturalHeight) return;
    if (document.body.classList.contains('picture-mode')) {
      // Match the actual image bounds so video overlays stay aligned.
      var fullWidth = Math.min(frame.clientWidth, frame.clientHeight * img.naturalWidth / img.naturalHeight);
      img.style.setProperty('--full-width', fullWidth + 'px');
      return;
    }
    var top = $('topbar').offsetTop;
    var bottom = ($('verbBar') || bar).offsetTop;
    var pageWidth = (bottom - top - 6) * img.naturalWidth / img.naturalHeight;
    var margin = (stage.clientWidth - pageWidth) / 2;
    reader.classList.toggle('wide', margin >= 87 && bottom - top >= 210);
    reader.style.setProperty('--side', Math.max(0, Math.min(140, Math.floor(margin - 12))) + 'px');
  }
  img.addEventListener('load', fitPage);
  window.addEventListener('resize', fitPage);
  if (window.ResizeObserver) {
    var pageObserver = new ResizeObserver(fitPage);
    pageObserver.observe(reader);
    pageObserver.observe(bar);
  }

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
  // iOS: HTMLAudioElement playback takes over the audio session and breaks SpeechRecognition
  // (and can be silent while the mic is held). On iOS we play through Web Audio instead,
  // which is reported to coexist with recognition. Other platforms keep the <audio> element.
  var AC = window.AudioContext || window.webkitAudioContext;
  var actx = null;
  var useWA = !!(IS_IOS && AC);
  var bufCache = {};
  var waSource = null;
  var waUnlocked = false;

  function unlockWebAudio() {
    if (!useWA) return;
    try {
      if (!actx) actx = new AC();
      if (actx.state !== 'running' && actx.resume) { var rp = actx.resume(); if (rp && rp.catch) rp.catch(function () {}); }
      var b = actx.createBuffer(1, 1, 22050);
      var src = actx.createBufferSource(); src.buffer = b; src.connect(actx.destination); src.start(0);
      waUnlocked = true;
      dbg('audio: WebAudio unlocked, state ' + actx.state);
    } catch (e) { dbg('audio: WebAudio unlock failed ' + e); useWA = false; }
  }
  function loadBuffer(url) {
    if (bufCache[url]) return bufCache[url];
    bufCache[url] = fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
      return new Promise(function (resolve, reject) {
        var p = actx.decodeAudioData(ab, resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
    });
    bufCache[url].catch(function () { delete bufCache[url]; });
    return bufCache[url];
  }
  function stopWA() {
    if (waSource) { var s0 = waSource; waSource = null; try { s0.onended = null; s0.stop(0); } catch (e) {} }
  }
  function playWA(url, token) {
    if (actx && actx.state !== 'running' && actx.resume) { var rp = actx.resume(); if (rp && rp.catch) rp.catch(function () {}); }
    loadBuffer(url).then(function (buf) {
      if (token !== playToken) return;
      stopWA();
      var src = actx.createBufferSource();
      src.buffer = buf; src.connect(actx.destination);
      try { window.__feedbackNarration?.(src, url); } catch (_) {}
      src.onended = function () { if (waSource === src) waSource = null; dbg('audio: ended (WebAudio)'); audioFinished(token); };
      waSource = src;
      src.start(0);
      dbg('audio: playing (WebAudio) ' + url.split('/').slice(-2).join('/') + ' ctx=' + actx.state);
    }, function (e) {
      if (token !== playToken) return;
      dbg('audio: WebAudio decode failed, falling back to <audio>: ' + e);
      playElement(url, token);
    });
  }

  function audioFor(i) {
    var a = pages[i].audio;
    if (!a) return null;
    if (elevenFor(i)) return a.eleven;
    if (voice === 'grok') return a.female || a.male || null;
    return a[voice] || a.female || a.male || null;
  }

  var spokenPage = null;
  function stopAudio() {
    playToken++;
    audioPlaying = false;
    if (spokenPage) {
      spokenPage.onend = spokenPage.onerror = null;
      spokenPage = null;
      window.speechSynthesis.cancel();
    }
    stopWA();
    try { player.pause(); } catch (e) {}
    if (typeof stopVideoSound === 'function') stopVideoSound();
  }

  // Narration of the current page finished, failed, or the page has none: listen again.
  function audioFinished(token) {
    if (token !== playToken) return;
    // A looping video reports each wrap. Only the first one ends the narration.
    if (MOMO && momo && videoNarrates(idx) && token === vidNarrToken && momo.ready && !audioPlaying) return;
    if (SHARED_VOICE && sharedVoice && videoNarrates(idx) && token === vidNarrToken && sharedVoice.ready && !audioPlaying) return;
    questionDoneIdx = narrIdx;
    if (BRANCH) setTimeout(updateChoiceUI, 0);
    var wasPlaying = audioPlaying;
    audioPlaying = false;
    pausedForAudio = false;
    if (wasPlaying) { audioEndedAt = Date.now(); audioEndedIdx = idx; }
    updateListen();
    if (SHARED_VOICE && sharedVoice) sharedVoice.narrationDone(wasPlaying);
    if (MOMO) {
      if (momo) momo.narrationDone();
      scheduleRec(450);
      return;
    }
    if (mode === 'turn') scheduleRec(350);
  }

  function playPage() {
    if (MOMO && momo) momo.narrationStart();
    if (SHARED_VOICE && sharedVoice) sharedVoice.narrationStart();
    stopAudio();
    var token = playToken;
    narrIdx = idx;
    if (HAS_VIDEO && grokNarrates(idx)) {
      // Grok Imagine voice: the video's own English voice, from the start, no separate mp3
      replayBtn.disabled = false;
      audioPlaying = true;
      if (mode === 'turn') pauseRecForAudio();
      updateListen();
      if (useWA) {
        grokWA = true;
        updateVideo(true);
        playWA(videoSrcFor(idx), token);     // decodeAudioData reads the mp4's audio track
      } else {
        updateVideo(true, token);
      }
      return;
    }
    grokWA = false;
    playPageAudioOnly();
  }
  function playPageAudioOnly() {
    if (MOMO && momo) momo.narrationStart();
    if (SHARED_VOICE && sharedVoice) sharedVoice.narrationStart();
    stopAudio();
    var token = playToken;
    var src = audioFor(idx);
    replayBtn.disabled = !src && !canSpeakPage();
    if (!replayBtn.disabled) replayBtn.hidden = false;
    if (!src) { audioFinished(token); return; }
    audioPlaying = true;
    if (mode === 'turn') pauseRecForAudio();   // in "turn" mode the book must not hear itself
    updateListen();
    if (useWA) playWA(src, token); else playElement(src, token);
    preloadNext();
  }

  function playElement(src, token) {
    player.onended = function () { dbg('audio: ended'); audioFinished(token); };
    player.onerror = function () { dbg('audio: <audio> error'); audioFinished(token); };
    player.src = src;
    var p;
    try { p = player.play(); } catch (e) { p = null; dbg('audio: play() threw ' + e); audioFinished(token); }
    if (p && p.then) {
      p.then(function () { dbg('audio: play() ok ' + src.split('/').slice(-2).join('/')); },
             function (e) { dbg('audio: play() REJECTED ' + (e && e.name) + ' ' + (e && e.message)); audioFinished(token); });
    }
  }

  function preloadNext() {
    if (!useWA || !actx) return;
    var n = pages[idx + 1], p = pages[idx - 1];
    [n, p].forEach(function (pg) {
      if (pg && pg.audio) { var u = pg.audio[voice] || pg.audio.female; if (u) loadBuffer(u); }
    });
  }

  // ---------- verb videos (only pages that define "video") ----------
  // The page image is the full page with the cream text band baked in. The video is laid over the
  // illustration area only (top 1080/1410 of the page), so the bilingual text band stays visible.
  // Each verb video (page.video = "video/jump.mp4") keeps Grok Imagine's own English voice track.
  // Voice choice on this book: "Grok Imagine voice" (default), Mama, Papa.
  // Grok voice, desktop/Android: the video plays with its own sound; the separate page mp3 is NOT played.
  //   The picture loops, but the video is muted after its first pass so the sentence is said once.
  // Grok voice, iPhone/iPad: a <video> playing sound takes over the audio session and breaks speech
  //   recognition, so the video stays muted and the video file's own audio track is decoded and played
  //   through Web Audio (the same path the iOS narration fix uses).
  // Mama / Papa: the video plays muted and the existing edge-tts mp3 for that voice plays as before.
  // Until the video is actually playing, and whenever it fails, the still page image shows through.
  function videoSrcFor(i) {
    var v = pages[i] && pages[i].video;
    if (!v) return null;
    if (typeof v === 'string') return v;
    return v.src || v.grok || null;
  }
  var HAS_VIDEO = pages.some(function (p) { return !!p.video; });
  var VIDEO_SPLIT = typeof BOOK.videoSplit === 'number' ? BOOK.videoSplit : 1080 / 1410;
  var vid = null, vidShown = -1, vidToken = 0;
  var vidSound = false;          // the current video is the narration source (not iOS)
  var vidVoice = null;           // voice the current video file belongs to
  var vidFailed = {};            // video urls that failed to load: fall back to still + mp3
  var vidLastT = 0;
  var vidNarrToken = 0;
  var vidIntentionalPause = false;
  function pauseVideoQuietly() {
    vidIntentionalPause = true;
    try { vid.pause(); } catch (e) {}
    setTimeout(function () { vidIntentionalPause = false; }, 0);
  }
  // Grok voice chosen and this page has a usable video: the video's own voice is the narration.
  function grokNarrates(i) {
    var src = videoSrcFor(i);
    if (elevenFor(i)) return false;          // ElevenLabs narration: the video plays muted
    return voice === 'grok' && !!src && !vidFailed[src] && !vidAudioMissing[src];
  }
  // ...and the <video> element itself may carry the sound (not on iOS, where Web Audio plays it).
  function videoNarrates(i) { return grokNarrates(i) && !useWA; }
  var vidAudioMissing = {};      // videos without an audio track
  var HOLD = BOOK.holdAndContinue === true;
  var grokWA = false;            // iOS: narration is the video's audio played through Web Audio
  if (HAS_VIDEO) {
    vid = document.createElement('video');
    vid.id = 'pageVideo';
    vid.muted = true; vid.defaultMuted = true;
    vid.setAttribute('muted', '');
    vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
    vid.setAttribute('disablepictureinpicture', ''); vid.setAttribute('disableremoteplayback', '');
    vid.setAttribute('aria-hidden', 'true');
    vid.loop = true;
    // Hold-and-continue (only books with "holdAndContinue": true, e.g. The Vehicle Trip): a page marked
    // "hold": true plays its video once, keeps showing its last frame, and then continues by itself to
    // its "next" page, which begins on that same picture. Other books and pages keep looping.
    var HOLD_MS = 800;              // how long the final frame is held before continuing
    var holdTimer = null;
    var holdGen = 0;               // invalidates pending continues when the page changes or restarts
    var holdVideoDone = false;     // this page's video has reached its end (in the current play)
    var holdNarrDone = false;      // this page's narration has finished (video sound, Web Audio, or mp3)
    var holdFailed = false;        // this page's video failed: never continue by itself
    var holdPage = function (i) {
      var p = pages[i];
      return HOLD && !!p && p.hold === true && !isChoice(i) && nextOf(i) >= 0;
    }
    var cancelHold = function () { holdGen++; if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } }
    var resetHold = function () { cancelHold(); holdVideoDone = false; holdNarrDone = false; holdFailed = false; }
    var maybeHoldContinue = function () {
      if (!holdPage(idx) || holdTimer || holdFailed) return;
      if (!holdVideoDone || !holdNarrDone) return;
      if (!vid || vid.hidden || vidShown !== idx || !vid.classList.contains('show')) return;   // video never played
      if (document.hidden) return;
      var gen = holdGen, from = idx;
      dbg('video: ended, holding last frame before continuing');
      holdTimer = setTimeout(function () {
        holdTimer = null;
        if (gen !== holdGen || idx !== from || document.hidden || !holdPage(idx)) return;
        if (!vid.ended || vidShown !== idx) return;         // replayed meanwhile
        var n = nextOf(idx);
        if (n < 0) return;
        dbg('video: continuing to ' + (pages[n].id || n));
        show(n, false, 'auto', 'next');
      }, HOLD_MS);
    }
    vid.preload = 'auto';
    vid.playsInline = true;
    vid.hidden = true;
    vid.addEventListener('playing', function () { vid.classList.add('show'); layoutVideo(); });
    vid.addEventListener('error', function () {
      var src = vid.getAttribute('data-src');
      dbg('video: error, showing still image');
      if (src) vidFailed[src] = true;
      var wasNarration = vidSound && audioPlaying;
      if (HOLD) { holdFailed = true; cancelHold(); }
      hideVideo();
      if (wasNarration) { vidSound = false; playPageAudioOnly(); }   // still image + Mama mp3
    });
    // the loop point: after the first pass the picture keeps looping silently
    vid.addEventListener('timeupdate', function () {
      var t = vid.currentTime;
      if (t + 0.25 < vidLastT) {                     // wrapped around to the start: loop silently
        if (!vid.muted) { vid.muted = true; dbg('video: loop, muted after first pass'); }
        videoNarrationEnded();
      }
      vidLastT = t;
    });
    vid.addEventListener('ended', function () {
      if (vidSound) videoNarrationEnded();
      if (HOLD && holdPage(idx) && vidShown === idx) { holdVideoDone = true; if (useWA || !grokNarrates(idx)) holdNarrDone = holdNarrDone || !audioPlaying; maybeHoldContinue(); }
    });
    // replay / seek back to the start on a held page: a new play, so forget the earlier end
    vid.addEventListener('seeked', function () {
      if (HOLD && holdPage(idx) && vid.currentTime < 0.5 && !vid.ended) { holdVideoDone = false; cancelHold(); }
    });
    // some browsers pause video when the tab changes; resume quietly
    vid.addEventListener('pause', function () {
      if (!vidIntentionalPause && !vid.hidden && !document.hidden && vidShown === idx && !vid.ended) {
        var p = vid.play(); if (p && p.catch) p.catch(function () {});
      }
    });
    frame.insertBefore(vid, img.nextSibling);   // before the listening badge, flash and debug overlays
  }
  function videoNarrationEnded() {
    if (!vidSound) return;
    audioFinished(vidNarrToken);
  }
  if (HOLD) {
    // narration finished (any path): remember it for hold-and-continue pages
    var audioFinishedBase = audioFinished;
    audioFinished = function (token) {
      var cur = token === playToken && narrIdx === idx;
      audioFinishedBase(token);
      if (cur && holdPage(idx)) { holdNarrDone = true; if (!vid.loop && vid.ended && vidShown === idx) holdVideoDone = true; maybeHoldContinue(); }
    };
  }
  function layoutVideo() {
    if (!vid || vid.hidden) return;
    var iw = img.offsetWidth, ih = img.offsetHeight;
    if (!iw || !ih) return;
    vid.style.left = img.offsetLeft + 'px';
    vid.style.top = img.offsetTop + 'px';
    vid.style.width = iw + 'px';
    vid.style.height = (ih * VIDEO_SPLIT) + 'px';
    var r = Math.min(14, iw * 0.01 + 6);
    vid.style.borderRadius = r + 'px ' + r + 'px 0 0';
  }
  function hideVideo() {
    if (!vid) return;
    vidToken++;
    vid.classList.remove('show');
    pauseVideoQuietly();
    vid.hidden = true;
    vidShown = -1;
  }
  function stopVideoSound() {
    if (vid && vidSound) { try { vid.muted = true; } catch (e) {} pauseVideoQuietly(); }
  }
  // restart=true: start from the beginning (page shown or replayed). narrToken: playToken of this narration.
  function updateVideo(restart, narrToken) {
    if (!vid) return;
    var src = videoSrcFor(idx);
    if (!src || vidFailed[src]) { hideVideo(); vidSound = false; return; }
    var same = vidShown === idx && vid.getAttribute('data-src') === src;
    vidShown = idx;
    vid.hidden = false;
    layoutVideo();
    vidSound = videoNarrates(idx);
    if (vidSound) vidNarrToken = narrToken;
    if (HOLD) {
      if (restart || !same) resetHold();
      vid.loop = !holdPage(idx);
      if (vid.loop) vid.setAttribute('loop', ''); else vid.removeAttribute('loop');
    }
    if (!same) {
      vidToken++;
      vid.classList.remove('show');
      vid.setAttribute('data-src', src);
      vidVoice = voice;
      vid.src = src;
      try { vid.load(); } catch (e) {}
    } else if (restart) {
      try { vid.currentTime = 0; } catch (e) {}
    }
    vidLastT = 0;
    vid.muted = !vidSound;
    if (!vidSound) vid.setAttribute('muted', ''); else vid.removeAttribute('muted');
    var token = vidToken, want = idx;
    var p;
    try { p = vid.play(); } catch (e) { p = null; dbg('video: play() threw ' + e); }
    if (p && p.then) {
      p.then(function () { if (token === vidToken) dbg('video: playing ' + src + (vidSound ? ' with sound' : ' muted')); },
             function (e) {
               if (token !== vidToken || want !== idx) return;
               dbg('video: play() rejected ' + (e && e.name));
               if (vidSound) {
                 // sound not allowed: show the video muted and speak with the separate mp3 instead
                 vidSound = false;
                 vid.muted = true; vid.setAttribute('muted', '');
                 var q = vid.play(); if (q && q.catch) q.catch(function () { vid.classList.remove('show'); });
                 playPageAudioOnly();
               } else {
                 vid.classList.remove('show');
               }
             });
    }
  }
  img.addEventListener('load', layoutVideo);
  window.addEventListener('resize', layoutVideo);
  window.addEventListener('orientationchange', function () { setTimeout(layoutVideo, 300); });
  if (window.ResizeObserver) { try { new ResizeObserver(layoutVideo).observe(frame); } catch (e) {} }

  // ---------- navigation ----------
  function answerMethod(result) {
    if (result.outcome === 'parent') return result.parentMethod || 'key';
    if (result.outcome === 'modeled') return 'auto';
    if (result.outcome === 'skipped') return 'tap';
    return 'voice';
  }
  function show(i, keepHistory, method, direction) {
    i = Math.max(0, Math.min(pages.length - 1, i));
    if (HOLD) resetHold();
    if (BRANCH && started && !keepHistory && i !== idx) hist.push(idx);
    if (i !== idx && method) {
      usage('track', 'page_turn', { from_page: idx + 1, to_page: i + 1, method,
        direction: direction || (i === idx + 1 ? 'next' : 'jump') });
    }
    idx = i;
    if (BRANCH) updateChoiceUI();
    setTimeout(highlightVerb, 0);
    img.src = pages[idx].image;
    img.alt = BOOK.title + ' page ' + (idx + 1);
    prevBtn.disabled = BRANCH ? hist.length === 0 : idx === 0;
    nextBtn.disabled = BRANCH ? (nextOf(idx) < 0 && !isChoice(idx)) : idx === pages.length - 1;
    updateDots();
    usage('page', idx + 1, HAS_VIDEO ? 'video' : 'picture', BRANCH ? !isChoice(idx) && nextOf(idx) < 0 : idx === pages.length - 1);
    playPage();
    if (!(vid && videoNarrates(idx))) updateVideo(true);
  }
  function goNext(method = 'tap') {
    if (BRANCH) {
      if (isChoice(idx)) { promptChoice(); return false; }   // never pick a branch silently
      var n = nextOf(idx);
      if (n >= 0) { show(n, false, method, 'next'); return true; }
      flashMsg('The End!\n故事結束！'); return false;
    }
    if (idx < pages.length - 1) { show(idx + 1, false, method, 'next'); return true; } flashMsg('The End!\n故事結束！'); return false;
  }
  function goPrev(method = 'tap') {
    if (BRANCH) {
      if (!hist.length) return false;
      show(hist.pop(), true, method, 'back'); return true;
    }
    if (idx > 0) { show(idx - 1, false, method, 'back'); return true; } return false;
  }
  function choose(k, method = 'tap') {
    if (!isChoice(idx)) return false;
    var opt = pages[idx].choice[k];
    var t = pageIndex(opt.to);
    if (t < 0) return false;
    flashMsg(opt.label + '!');
    show(t, false, method, 'jump');
    return true;
  }
  function promptChoice() {
    var c = pages[idx].choice;
    flashMsg('Choose: ' + c[0].label + ' or ' + c[1].label + '?');
    if (choiceBar) { choiceBar.classList.remove('nudge'); void choiceBar.offsetWidth; choiceBar.classList.add('nudge'); }
  }

  prevBtn.addEventListener('click', function () { goPrev(); });
  nextBtn.addEventListener('click', function () { goNext(); });
  // Only an explicit replay reads a text-only page aloud.
  function canSpeakPage() {
    return !!(pages[idx].text && window.speechSynthesis && window.SpeechSynthesisUtterance);
  }
  function speakPage() {
    if (MOMO && momo) momo.narrationStart();
    if (SHARED_VOICE && sharedVoice) sharedVoice.narrationStart();
    stopAudio();
    narrIdx = idx;
    var token = playToken;
    function done(event) {
      if (token !== playToken) return;
      spokenPage = null;
      if (event.type === 'error') flashMsg('Voice unavailable');
      audioFinished(token);
    }
    audioPlaying = true;
    if (mode === 'turn') pauseRecForAudio();
    updateListen();
    try {
      spokenPage = new SpeechSynthesisUtterance(pages[idx].text);
      spokenPage.lang = 'en-US';
      spokenPage.onend = spokenPage.onerror = done;
      window.speechSynthesis.speak(spokenPage);
    } catch (e) { done({ type: 'error' }); }
  }
  function replayPage() {
    if (HOLD) resetHold();
    if (!audioFor(idx) && !grokNarrates(idx)) {
      if (canSpeakPage()) { speakPage(); return; }
      flashMsg('No narration');
    }
    playPage();
    if (!(vid && videoNarrates(idx))) updateVideo(true);
  }
  replayBtn.addEventListener('click', replayPage);

  document.addEventListener('keydown', function (e) {
    if (!started) return;
    if (e.key === ' ' && e.target.id === 'fullscreenBtn') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goNext('key'); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goPrev('key'); }
    else if (e.key === ' ' || e.key === 'r') { e.preventDefault(); replayPage(); }
  });

  // swipe
  var sx = null, sy = null;
  frame.addEventListener('touchstart', function (e) {
    if ((fullscreen && fullscreen.isActive()) || e.touches.length !== 1) { sx = null; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  frame.addEventListener('touchend', function (e) {
    if (sx === null) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { if (dx < 0) goNext(); else goPrev(); }
  }, { passive: true });

  // video book: add "Grok Imagine voice" and make it the default
  if (HAS_VIDEO) {
    var vb = document.createElement('button');
    vb.className = 'vbtn'; vb.type = 'button'; vb.setAttribute('data-voice', 'grok');
    vb.textContent = 'Grok voice 影片原音';
    var vbox = $('voices');
    vbox.insertBefore(vb, vbox.firstChild);
    voice = 'grok';
  }
  function markVoice() {
    Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function (x) { x.classList.toggle('on', x.getAttribute('data-voice') === voice); });
  }
  markVoice();
  // No Mama/Papa recordings for this book: hide those buttons instead of showing broken ones.
  var HAS_RECORDED = pages.some(function (p) { return p.audio && (p.audio.female || p.audio.male); });
  if (!HAS_RECORDED) {
    Array.prototype.forEach.call(document.querySelectorAll('.vbtn[data-voice="female"], .vbtn[data-voice="male"]'), function (x) { x.hidden = true; x.style.display = 'none'; });
  }
  // ElevenLabs option: a clear "Voice: Original | ElevenLabs" switch in the top bar
  var elevenBox = null;
  if (HAS_ELEVEN) {
    elevenBox = document.createElement('div');
    elevenBox.id = 'narrationSwitch';
    elevenBox.setAttribute('role', 'group');
    elevenBox.setAttribute('aria-label', 'Narration voice 旁白聲音');
    var lab = document.createElement('span');
    lab.className = 'nlabel'; lab.textContent = 'Voice:';
    elevenBox.appendChild(lab);
    [['original', HAS_VIDEO ? 'Original (Grok)' : 'Original'], ['elevenlabs', 'ElevenLabs']].forEach(function (o) {
      var b = document.createElement('button');
      b.className = 'nbtn'; b.type = 'button'; b.setAttribute('data-narration', o[0]);
      b.textContent = o[1];
      b.addEventListener('click', function () { setEleven(o[0] === 'elevenlabs', true); });
      elevenBox.appendChild(b);
    });
    var vbox2 = $('voices');
    // inside the voice group, so it follows the voice buttons in every layout (top bar, or the
    // side column on wide screens) instead of landing in an unplaced grid cell
    vbox2.appendChild(elevenBox);
  }
  function markEleven() {
    if (!elevenBox) return;
    Array.prototype.forEach.call(elevenBox.querySelectorAll('.nbtn'), function (x) {
      var on = (x.getAttribute('data-narration') === 'elevenlabs') === elevenOn;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var vb0 = $('voices');
    if (vb0) vb0.classList.toggle('overridden', elevenOn);
  }
  function trackNarration() {
    var selected = HAS_ELEVEN ? (elevenOn ? 'ElevenLabs' : 'Original') :
      ({ female: 'Mama', male: 'Papa', grok: 'Grok' })[voice] || 'Other';
    usage('track', 'narration_choice', { voice: selected });
  }
  function setEleven(on, replay) {
    elevenOn = !!on;
    trackNarration();
    try { localStorage.setItem(ELEVEN_KEY, elevenOn ? 'elevenlabs' : 'original'); } catch (e) {}
    markEleven();
    dbg('narration -> ' + (elevenOn ? 'elevenlabs' : 'original'));
    if (replay && started) { playPage(); if (!(vid && videoNarrates(idx))) updateVideo(true); }
  }
  markEleven();
  // another tab/book changed the choice: follow it
  window.addEventListener('storage', function (e) {
    if (HAS_ELEVEN && e.key === ELEVEN_KEY) setEleven(e.newValue === 'elevenlabs', true);
  });

  // voice switch (Grok / Mama / Papa) re-reads the current page
  Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function (b) {
    b.addEventListener('click', function () {
      voice = b.getAttribute('data-voice');
      markVoice();
      if (HAS_ELEVEN && elevenOn) {
        elevenOn = false;
        try { localStorage.setItem(ELEVEN_KEY, 'original'); } catch (e) {}
        markEleven();
      }
      trackNarration();
      dbg('voice -> ' + voice);
      if (started) { playPage(); if (!(vid && videoNarrates(idx))) updateVideo(true); }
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
    if (debugLines.length > 9) debugLines.shift();
    debugEl.textContent = debugLines.join('\n');
  }

  // ---------- verb commands (only for books that define BOOK.verbs) ----------
  // Each verb: page index, button labels, and a lenient pattern of toddler forms + common mishearings.
  var VERB_FORMS = {
    jump:  'jump|jumps|jumped|jumping|jumpy|jamp|jump up',
    sit:   'sit down|sits down|sitting down|sitdown|sit|sits|sat|sitting|seat|set down|sid down|sid|siting down|siting',
    eat:   'eat|eats|ate|eaten|eating|eat up|eating up',
    sleep: 'sleep|sleeps|slept|sleeping|sleepy|asleep|go to sleep|going to sleep',
    run:   'run run|run|runs|ran|running',
    clap:  'clap|claps|clapped|clapping|clap hands|clapping hands|klap',
    wave:  'wave|waves|waved|waving|wave bye|bye bye wave|waive|waiving',
    drink: 'drink|drinks|drank|drinking|drink water|drinking water',
    hug:   'hug|hugs|hugged|hugging|huggy|hog|give a hug|giving a hug',
    dance: 'dance|dances|danced|dancing|dancy|dense',
    turn:  'turnarounds?|(?:turn|turns|turned|turning|tun|tuns|tuning|tunning|tern|terns|terning|torn|tuhn|tur)(?: (?:around and around|a round|aroundd|around|aroun|alound|round|lound))?|dun (?:around|aroun)'
  };
  var VERBS = [];
  if (BOOK.verbs && BOOK.verbs.length) {
    BOOK.verbs.forEach(function (v) {
      var forms = v.forms || VERB_FORMS[v.verb];
      if (!forms || typeof v.page !== 'number') return;
      VERBS.push({ verb: v.verb, page: v.page, zh: v.zh || '', re: new RegExp('\\b(?:' + forms + ')\\b', 'g') });
    });
  }
  var VERB_BOOK = VERBS.length > 0;
  function verbByName(name) {
    for (var i = 0; i < VERBS.length; i++) if (VERBS[i].verb === name) return VERBS[i];
    return null;
  }
  // Last verb mentioned in a normalized transcript (later words win, as for next/back).
  function lastVerb(s) {
    var best = { pos: -1, word: null, verb: null };
    for (var i = 0; i < VERBS.length; i++) {
      var m = lastMatch(VERBS[i].re, s);
      if (m.pos > best.pos) best = { pos: m.pos, word: m.word, verb: VERBS[i] };
    }
    return best;
  }
  function textHasVerb(txt, v) { return !!txt && lastMatch(v.re, norm(txt)).pos >= 0; }

  // ---------- command matching ----------
  // Lenient, word-boundary patterns, including common mishearings.
  var BACK_RE = /\b(?:previous(?:ly)?|previews?|privious|pervious|prev|free views|previous page|go back|goes back|come back|back|backs|bag|bags|bak|bac|buck|pack|black|before|page before)\b/g;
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
  // ---------- choices (branching book only) ----------
  // Options of page i, each with a word-boundary pattern of accepted variants.
  function choiceOptions(i) {
    if (!BRANCH || !isChoice(i)) return [];
    return pages[i].choice.map(function (o, k) {
      if (!o.re) o.re = new RegExp('\\b(?:' + o.words + ')\\b', 'g');
      return { k: k, opt: o, re: o.re };
    });
  }
  function choiceIn(t, i) {
    var hits = [];
    choiceOptions(i).forEach(function (o) { var m = lastMatch(o.re, norm(t)); if (m.pos >= 0) hits.push({ k: o.k, pos: m.pos, word: m.word }); });
    return hits;
  }
  // A transcript that repeats the narrator's question ("Should we ride the car, or the train?") is not an answer.
  function looksLikeQuestion(t, i) {
    if (/\b(?:should|shall|which)\b/.test(norm(t))) return true;
    return choiceIn(t, i).length > 1;          // names both options: the question, not a choice
  }

  // Replay and exit require the whole phrase. "Toys go home" is story text.
  function classifyOne(t) {
    var s = norm(t), phrase = s.trim();
    if (phrase === 'home') return { cmd: 'home', word: phrase };
    if (phrase === 'again' || phrase === 'read again') return { cmd: 'again', word: phrase };
    var b = lastMatch(BACK_RE, s), n = lastMatch(NEXT_RE, s);
    if (BRANCH && b.pos < 0 && n.pos < 0 && isChoice(idx)) {
      var hits = choiceIn(t, idx);
      if (hits.length === 1 && !looksLikeQuestion(t, idx)) return { cmd: 'choice:' + hits[0].k, word: hits[0].word };
    }
    var v = VERB_BOOK ? lastVerb(s) : { pos: -1 };
    if (b.pos < 0 && n.pos < 0 && v.pos < 0) return null;
    // the command word that comes last in the utterance wins
    if (v.pos >= 0 && v.pos > b.pos && v.pos > n.pos) return { cmd: 'verb:' + v.verb.verb, word: v.word, verb: v.verb.verb, page: v.verb.page };
    if (b.pos >= 0 && b.pos >= n.pos) return { cmd: 'prev', word: b.word };
    return { cmd: 'next', word: n.word };
  }
  // A page request takes priority over a partial "go back" or a verb like "turn".
  // Like Home and Again, only the top transcript may trigger it.
  var pageNavigation = {
    count: pages.length,
    go: function (number) { handleCommand('page:' + number); }
  };
  function classifyAlts(alts, final = true) {
    var page = window.pageRequest && window.pageRequest(alts[0], pages.length, final);
    if (page != null) return page ? { cmd: 'page:' + page, word: alts[0], alt: 0 } : null;
    for (var i = 0; i < alts.length; i++) {
      var c = classifyOne(alts[i]);
      if (i && c && (c.cmd === 'again' || c.cmd === 'home')) continue;
      if (c) { c.alt = i; return c; }
    }
    return null;
  }
  function classify(texts) { var c = classifyAlts(texts); return c ? c.cmd : null; }

  // Does the current page's spoken text contain a word of this command's family?
  function pageEchoes(cmd) {
    var txt = pages[idx].text;
    if (!txt) return false;
    if (cmd.indexOf('verb:') === 0) {
      var v = verbByName(cmd.slice(5));
      // the shown verb's own narration ("Momo is jumping!") must not retrigger it,
      // nor any verb that the current page's sentence happens to say
      return !!v && (v.page === idx || textHasVerb(txt, v));
    }
    var s = norm(txt);
    if (cmd.indexOf('page:') === 0) return /\bpage\b/.test(s);
    if (cmd === 'home' || cmd === 'again') return s.indexOf(' ' + cmd + ' ') >= 0;
    return lastMatch(cmd === 'prev' ? BACK_RE : NEXT_RE, s).pos >= 0;
  }

  // ---------- speech recognition ----------
  var SR = null;
  try { SR = window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { SR = null; }
  var supported = (!!SR || ((MOMO || (SHARED_VOICE && BRANCH)) && window.RetryFlow.getCapabilities().vad)) && window.isSecureContext;
  var rec = null;
  var recRunning = false;
  var recStarting = false;
  var pausedForAudio = false;   // "turn" mode only
  var recTimer = null;
  var backoff = 300;
  var errStreak = 0;
  var lastAct = { cmd: null, time: 0 };
  var utt = { index: -1, final: false, text: '', consumed: false };  // per-utterance dedupe state
  var restartFails = 0;
  var startWatch = null;
  var resumeBtn = null;
  var session = 0;

  function debounceMs() { return mode === 'always' ? 1200 : 1500; }

  // Keep the indicator in the corner, with the same button to stop listening.
  var reconnectHint = null;
  function updateAlwaysButton() {
    if (!alwaysBtn) return;
    var active = mode === 'always';
    alwaysBtn.classList.toggle('on', active);
    alwaysBtn.setAttribute('aria-pressed', String(active));
    alwaysBtn.setAttribute('aria-label', 'Always listening 一直聽');
    alwaysBtn.title = active ? listenText.textContent : '';

    if (!active || recRunning) {
      clearTimeout(reconnectHint);
      reconnectHint = null;
      alwaysBtn.classList.remove('waiting');
    } else if (reconnectHint === null) {
      // A normal speech session restart on iOS lasts only a moment.
      reconnectHint = setTimeout(function () {
        if (mode !== 'always' || recRunning) return;
        alwaysBtn.classList.add('waiting');
        alwaysLabel.textContent = 'Reconnecting…\n重新連線中';
      }, 400);
    }
    if (!alwaysBtn.classList.contains('waiting')) {
      alwaysLabel.textContent = active ? 'Always listening\n一直聽' : 'Always 一直聽';
    }
  }

  function updateListen() {
    var on = mode !== 'off' && started;
    if (MOMO && momo && momo.renderListen()) return;
    listen.classList.toggle('show', !!on);
    listen.classList.toggle('always', mode === 'always');
    var reading = mode === 'turn' && (audioPlaying || pausedForAudio);
    listen.classList.toggle('reading', !!reading);
    if (mode === 'always') {
      listenText.textContent = recRunning || recStarting ? 'Always listening · 一直聽 · ' + (VERB_BOOK ? 'say a verb, ' : 'say ') + '“next”, “back”, “again” or “home”'
        : 'Always listening · 一直聽 · reconnecting…';
    } else {
      listenText.textContent = reading ? 'Listening after the story… 讀完再說'
        : (recRunning ? (VERB_BOOK ? 'Listening… 請說動作 / “next” / “back”' : 'Listening… 請說 “next page” / “back”') : 'Getting ready… 準備中');
    }
    micBtn.classList.toggle('on', mode === 'turn');
    micBtn.setAttribute('aria-pressed', mode === 'turn' ? 'true' : 'false');
    micLabel.textContent = !supported ? 'No voice 無語音' : (mode === 'turn' ? 'Voice on 語音開' : 'Voice 語音');
    updateAlwaysButton();
  }

  function dropRec() {
    if (!rec) return;
    var old = rec; rec = null;
    old.onend = null; old.onresult = null; old.onerror = null; old.onstart = null; old.onaudiostart = null;
    try { old.abort(); } catch (e) { try { old.stop(); } catch (e2) {} }
  }

  function makeRec(fresh) {
    if (!supported) return null;
    if (rec && !fresh) return rec;
    if (rec && fresh) dropRec();
    try { rec = new SR(); } catch (e) { supported = false; return null; }
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = function () {
      recRunning = true; recStarting = false; session++;
      utt = { index: -1, final: false, text: '', consumed: false };
      clearTimeout(startWatch); restartFails = 0; showResume(false);
      dbg('session #' + session + ' started');
      updateListen();
    };
    rec.onaudiostart = function () { recRunning = true; recStarting = false; updateListen(); };
    rec.onresult = function (ev) {
      if (mode === 'off') return;
      usage('recognition', ev, 'commands');
      var results = ev.results;
      var from = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      // Look at the changed results and everything after them (interim and final alike).
      for (var i = from; i < results.length; i++) {
        var r = results[i];
        var alts = [];
        var n = Math.min(r.length || 1, 3);
        for (var j = 0; j < n; j++) { if (r[j] && r[j].transcript) alts.push(r[j].transcript); }
        if (!alts.length) continue;
        var c = classifyAlts(alts, r.isFinal);
        var heard = '"' + alts.join('" | "') + '"' + (r.isFinal ? ' (final)' : ' (interim)');
        if (!c) {
          dbg('heard ' + heard + ' -> no command');
          if (i === utt.index && r.isFinal) utt.final = true;
          continue;
        }
        var control = c.cmd === 'again' || c.cmd === 'home' || c.cmd.indexOf('page:') === 0;
        if (control && !r.isFinal) continue;  // wait for the whole utterance
        if (!isNewForUtterance(i, r, alts[0])) { dbg('heard ' + heard + ' -> ' + c.cmd + ' (already acted on this utterance)'); if (r.isFinal) utt.final = true; continue; }
        if (c.cmd.indexOf('choice:') === 0) {
          // choices: never while this page's narration is playing, and only after its question has been spoken
          if (audioPlaying || pausedForAudio) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (page is reading)'); continue; }
          if (questionDoneIdx !== idx) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (question not spoken yet)'); continue; }
          if (audioEndedIdx === idx && Date.now() - audioEndedAt < CHOICE_TAIL_MS) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (tail echo)'); continue; }
        }
        if (mode === 'turn' && (audioPlaying || pausedForAudio)) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (page is reading)'); continue; }
        var controlTail = control && audioEndedIdx === idx && Date.now() - audioEndedAt < 1000;
        if (mode === 'always' && (audioPlaying || controlTail) && pageEchoes(c.cmd)) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (page text echo)'); continue; }
        if (c.cmd.indexOf('verb:') === 0 && c.page === idx && audioPlaying) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (same verb, page still reading)'); continue; }
        // tail echo: the recognizer can deliver the end of the narration just after playback stopped
        if (mode === 'always' && c.cmd.indexOf('verb:') === 0 && c.page === idx && audioEndedIdx === idx && Date.now() - audioEndedAt < 1000) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (tail echo)'); continue; }
        var now = Date.now();
        // Debounce only repeats of the SAME command, so "back" right after "next" always works.
        if (lastAct.cmd === c.cmd && now - lastAct.time < debounceMs()) { dbg('heard ' + heard + ' -> ' + c.cmd + ' ignored (debounce)'); continue; }
        utt = { index: i, final: !!r.isFinal, text: norm(alts[0]), consumed: true };
        dbg('heard ' + heard + ' -> ' + c.cmd + ' [' + c.word + '] @' + i);
        handleCommand(c.cmd);
        return;
      }
    };
    rec.onerror = function (ev) {
      var err = ev && ev.error;
      usage('micError', err, 'commands');
      recStarting = false;
      dbg('recognition error: ' + err);
      if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
        micUnavailable(err === 'audio-capture');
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
      clearTimeout(startWatch);
      utt = { index: -1, final: false, text: '', consumed: false };   // a new session numbers results from 0 again
      dbg('session ended');
      updateListen();
      if (mode === 'off' || document.hidden) return;
      if (mode === 'turn' && (pausedForAudio || audioPlaying)) return;
      // iOS Safari ends after each result even in continuous mode, so always restart while on
      scheduleRec(errStreak > 0 ? backoff : (mode === 'always' ? 80 : 300));
    };
    return rec;
  }

  // Is this result a new utterance we may act on, or a continuation of one we already handled?
  function isNewForUtterance(i, r, text) {
    if (!utt.consumed) return true;
    if (i > utt.index) return true;          // a later slot: new utterance
    if (i < utt.index) return false;         // older slot
    // same slot reused: new if the previous utterance finished and this is a fresh interim,
    // or a different final phrase arriving a moment later
    if (utt.final && !r.isFinal) return true;
    if (utt.final && r.isFinal && norm(text) !== utt.text && Date.now() - lastAct.time > 600) return true;
    return false;
  }

  function showResume(on) {
    if (!resumeBtn) {
      resumeBtn = document.createElement('button');
      resumeBtn.id = 'resumeBtn'; resumeBtn.type = 'button';
      resumeBtn.textContent = 'Tap to keep listening · 點一下繼續聽';
      resumeBtn.addEventListener('click', function () {
        dbg('resume tapped');
        restartFails = 0; showResume(false);
        dropRec(); recRunning = false; recStarting = false;
        startRec();
      });
      frame.appendChild(resumeBtn);
    }
    resumeBtn.hidden = !on;
  }

  function startFailed(why) {
    restartFails++;
    dbg('start failed (' + why + '), attempt ' + restartFails);
    recStarting = false; recRunning = false;
    if (restartFails >= 3) { showResume(true); updateListen(); return; }
    dropRec();
    scheduleRec([300, 1000, 2000][Math.min(restartFails, 2)]);
  }

  function startRec() {
    if (mode === 'off' || document.hidden) return;
    if (SHARED_VOICE && sharedVoice && sharedVoice.start()) return;
    if (MOMO && momo) {
      var own = momo.start();
      if (own) return;
    }
    if (!SR) return;
    if (mode === 'turn' && (pausedForAudio || audioPlaying)) return;
    if (resumeBtn && !resumeBtn.hidden) return;     // waiting for the user's tap
    // iOS: use a fresh instance for every session
    var r = makeRec(IS_IOS && !recRunning && !recStarting);
    if (!r) { micUnavailable(true); return; }
    if (recRunning || recStarting) return;
    recStarting = true;
    try { r.start(); dbg('start() called'); }
    catch (e) {
      usage('micError', e.name, 'commands');
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') micUnavailable(false);
      else if (e.name === 'NotFoundError' || e.name === 'NotReadableError') micUnavailable(true);
      else startFailed('threw ' + e.name);
      return;
    }
    if (!recStarting) return;
    updateListen();
    // Allow time to answer the first permission prompt. Subsequent iOS
    // restarts keep the short timeout for an unresponsive recognizer.
    clearTimeout(startWatch);
    startWatch = setTimeout(function () {
      if (recStarting && !recRunning) startFailed('no onstart');
    }, session === 0 && restartFails === 0 ? 15000 : 2500);
  }
  function scheduleRec(ms) {
    clearTimeout(recTimer);
    if (mode === 'off') return;
    recTimer = setTimeout(startRec, ms == null ? 300 : ms);
  }
  function stopRec() {
    clearTimeout(recTimer);
    clearTimeout(startWatch);
    if (!rec) return;
    // A delayed permission response must not reactivate a muted session.
    if (mode === 'off') dropRec();
    else { try { rec.abort(); } catch (e) { try { rec.stop(); } catch (e2) {} } }
    recRunning = false; recStarting = false;
  }
  function pauseRecForAudio() {
    if (mode !== 'turn') return;
    pausedForAudio = true;
    stopRec();
    updateListen();
  }

  function handleCommand(cmd, method = 'voice') {
    if (!cmd) return;
    if (cmd.indexOf('page:') === 0) {
      var number = Number(cmd.slice(5));
      // show() clamps indexes, so validate here before touching playback or history.
      if (!Number.isInteger(number) || number < 1 || number > pages.length) return;
      lastAct = { cmd: cmd, time: Date.now() };
      if (mode === 'turn') stopRec();
      if (BRANCH && number === 1) hist.length = 0;
      show(number - 1, number === 1, method, 'jump');
      // A choice prompt may have owned and released the only recognizer.
      if (mode === 'always' && !recRunning && !recStarting) startRec();
      return;
    }
    lastAct = { cmd: cmd, time: Date.now() };
    if (cmd === 'home') {
      setMode('off');
      if (HOLD) resetHold();
      stopAudio();
      hideVideo();
      location.assign($('home').href);
      return;
    }
    if (mode === 'turn') stopRec();   // drop buffered results; restarts after the new page is read
    if (cmd === 'again') {
      flashMsg('Again!\n再一次！');
      replayPage();
      return;
    }
    // in always mode recognition keeps running; resultIndex tracking prevents a second fire
    if (cmd.indexOf('verb:') === 0) {
      var v = verbByName(cmd.slice(5));
      if (!v) return;
      flashMsg(v.verb.charAt(0).toUpperCase() + v.verb.slice(1) + '!\n' + v.zh);
      if (idx === v.page) replayPage();   // same verb again: say the sentence again
      else show(v.page, false, method);
      return;
    }
    if (BRANCH && cmd.indexOf('choice:') === 0) { choose(parseInt(cmd.slice(7), 10), method); return; }
    if (BRANCH && cmd === 'next') {
      if (isChoice(idx)) { promptChoice(); if (mode === 'turn') scheduleRec(350); return; }
      flashMsg('Next page!\n下一頁！');
      goNext(method);
      return;
    }
    if (BRANCH && cmd === 'prev') {
      flashMsg('Previous page!\n上一頁！');
      if (!goPrev(method)) show(idx, true);
      return;
    }
    if (cmd === 'next') {
      flashMsg('Next page!\n下一頁！');
      if (idx < pages.length - 1) show(idx + 1, false, method, 'next');
      else { stopAudio(); flashMsg('The End!\n故事結束！'); if (mode === 'turn') scheduleRec(1800); }
    } else {
      flashMsg('Previous page!\n上一頁！');
      if (idx > 0) show(idx - 1, false, method, 'back'); else { show(0); }
    }
  }

  // ---------- mode switching ----------
  function micUnavailable(noDevice) {
    setMode('off');
    showNote(noDevice
      ? 'Mic unavailable. Use the arrows. 麥克風無法使用，請用箭頭翻頁。'
      : 'Mic not allowed. Use the arrows. 麥克風未允許，請用箭頭翻頁。');
  }

  // Each reading starts with the mode chosen on its cover.
  function setMode(newMode) {
    if (!started) return;
    if (MOMO && momo) {
      window.RetryFlow.unlockAudio();
      momo.cancel();
    }
    if (SHARED_VOICE && sharedVoice) sharedVoice.modeChange();
    var was = mode;
    mode = newMode;
    restartFails = 0;
    if (resumeBtn) showResume(false);
    pausedForAudio = false;
    errStreak = 0; backoff = 300;
    if (mode === 'off') {
      stopRec();
    } else {
      if (was !== 'off' && was !== mode) stopRec();   // switching between modes: restart cleanly
      if (mode === 'turn' && audioPlaying) { pausedForAudio = true; stopRec(); }
      else startRec();                                 // inside the tap
    }
    updateListen();
    dbg('mode -> ' + mode + (IS_IOS ? (useWA ? ' (iOS, WebAudio)' : ' (iOS)') : ''));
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
      if (MOMO && momo) momo.cancel();
      if (SHARED_VOICE && sharedVoice) sharedVoice.stop();
      stopRec();
      if (spokenPage) stopAudio();
      if (vid && !vid.hidden) pauseVideoQuietly();
      if (audioPlaying && !player.paused) { pausedByHide = true; try { player.pause(); } catch (e) {} }
    } else {
      if (((MOMO && momo) || (SHARED_VOICE && sharedVoice)) && mode !== 'off') scheduleRec(450);
      if (actx && actx.state !== 'running' && actx.resume) { try { actx.resume(); } catch (e) {} }
      if (vid && !vid.hidden && !(HOLD && holdPage(idx) && vid.ended)) { var vp = vid.play(); if (vp && vp.catch) vp.catch(function () {}); }
      if (HOLD && !document.hidden) maybeHoldContinue();
      if (pausedByHide) { pausedByHide = false; var p = player.play(); if (p && p.catch) p.catch(function () { audioFinished(playToken); }); }
      if (mode === 'always') scheduleRec(300);
      else if (mode === 'turn' && !audioPlaying) { pausedForAudio = false; scheduleRec(400); }
    }
  });

  // ---------- verb buttons (verb book only): a parent can tap a verb if the mic fails ----------
  var verbBar = null, verbBtns = {};
  function highlightVerb() {
    if (!verbBar) return;
    VERBS.forEach(function (v) { verbBtns[v.verb].classList.toggle('on', v.page === idx); });
  }
  if (VERB_BOOK) {
    verbBar = document.createElement('div');
    verbBar.id = 'verbBar';
    verbBar.setAttribute('role', 'group');
    verbBar.setAttribute('aria-label', 'Verbs 動作');
    VERBS.forEach(function (v) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'verbBtn'; b.setAttribute('data-verb', v.verb);
      var e = document.createElement('span'); e.className = 've'; e.textContent = v.verb;
      var z = document.createElement('span'); z.className = 'vz'; z.textContent = v.zh;
      b.appendChild(e); b.appendChild(z);
      b.addEventListener('click', function () {
        if (!started) return;
        dbg('verb button: ' + v.verb);
        lastAct = { cmd: 'verb:' + v.verb, time: Date.now() };
        handleCommand('verb:' + v.verb, 'tap');
      });
      verbBtns[v.verb] = b;
      verbBar.appendChild(b);
    });
    reader.insertBefore(verbBar, bar);
    if (pageObserver) pageObserver.observe(verbBar);
    document.body.classList.add('verbbook');
  }

  // ---------- choice buttons (branching book only) ----------
  var choiceBar = null, choiceBtns = [];
  function layoutChoices() {
    if (!choiceBar || choiceBar.hidden) return;
    // sit along the bottom of the illustration, just above the text band, so the sentence stays readable
    var split = HAS_VIDEO ? VIDEO_SPLIT : 1;
    choiceBar.style.left = img.offsetLeft + 'px';
    choiceBar.style.width = img.offsetWidth + 'px';
    choiceBar.style.bottom = (frame.offsetHeight - img.offsetTop - img.offsetHeight * split) + 'px';
  }
  function updateChoiceUI() {
    if (!choiceBar) return;
    var on = started && isChoice(idx);
    choiceBar.hidden = !on;
    choiceBtns.forEach(function (b) { b.remove(); });
    choiceBtns = [];
    if (!on) { document.body.classList.remove('choosing'); return; }
    document.body.classList.add('choosing');
    pages[idx].choice.forEach(function (o, k) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'choiceBtn choice' + k; b.setAttribute('data-choice', String(k));
      if (o.emoji) { var e = document.createElement('span'); e.className = 'ce'; e.textContent = o.emoji; b.appendChild(e); }
      var l = document.createElement('span'); l.className = 'cl'; l.textContent = o.label; b.appendChild(l);
      b.addEventListener('click', function (ev) { ev.stopPropagation(); if (!started) return; dbg('choice button: ' + o.label); choose(k); });
      choiceBar.appendChild(b);
      choiceBtns.push(b);
    });
    layoutChoices();
  }
  if (BRANCH) {
    choiceBar = document.createElement('div');
    choiceBar.id = 'choiceBar';
    choiceBar.hidden = true;
    choiceBar.setAttribute('role', 'group');
    choiceBar.setAttribute('aria-label', 'Choose');
    // a swipe that starts on a button must not turn the page
    choiceBar.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    choiceBar.addEventListener('touchend', function (e) { e.stopPropagation(); }, { passive: true });
    frame.appendChild(choiceBar);
    img.addEventListener('load', function () { setTimeout(layoutChoices, 0); });
    window.addEventListener('resize', layoutChoices);
    if (window.ResizeObserver) { try { new ResizeObserver(layoutChoices).observe(frame); } catch (e) {} }
    document.body.classList.add('branchbook');
  }

  // ---------- What Can Momo Do?: forgiving listener ----------
  if (MOMO) {
    momo = (function () {
      var ctrl = null, ready = false, current = null;
      var state = { phase: 'idle', tryNumber: 1, maxTries: 3 };
      var history = [], results = [];
      var smooth = 0, heardUntil = 0;
      var box = document.createElement('div');
      box.id = 'momoHear';
      box.hidden = true;
      box.innerHTML =
        '<div class="mh-bunny" aria-hidden="true"><svg viewBox="0 0 100 110">' +
        '<g class="mh-ears"><ellipse cx="35" cy="29" rx="12" ry="26" fill="#fffaf0" stroke="#9a6545" stroke-width="3" transform="rotate(-14 35 29)"/>' +
        '<ellipse cx="35" cy="29" rx="5.5" ry="17" fill="#f4b8ad" transform="rotate(-14 35 29)"/>' +
        '<ellipse cx="65" cy="29" rx="12" ry="26" fill="#fffaf0" stroke="#9a6545" stroke-width="3" transform="rotate(14 65 29)"/>' +
        '<ellipse cx="65" cy="29" rx="5.5" ry="17" fill="#f4b8ad" transform="rotate(14 65 29)"/></g>' +
        '<ellipse cx="50" cy="76" rx="35" ry="29" fill="#fffaf0" stroke="#9a6545" stroke-width="3"/>' +
        '<circle cx="38" cy="73" r="4" fill="#493326"/><circle cx="62" cy="73" r="4" fill="#493326"/>' +
        '<ellipse cx="29" cy="83" rx="6" ry="3.5" fill="#f4b8ad"/><ellipse cx="71" cy="83" rx="6" ry="3.5" fill="#f4b8ad"/>' +
        '<path d="M47 81 Q50 84 53 81 M42 88 Q50 96 58 88" fill="none" stroke="#493326" stroke-width="2.6" stroke-linecap="round"/>' +
        '</svg></div>' +
        '<div class="mh-copy"><div class="mh-word" id="momoWord"></div>' +
        '<div class="mh-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="mh-tries" id="momoTries"></div></div>';
      frame.appendChild(box);
      var wordEl = box.querySelector('#momoWord');
      var triesEl = box.querySelector('#momoTries');
      var bars = box.querySelectorAll('.mh-meter i');

      // Parent override: double-tap this small corner spot, or press Enter.
      var corner = document.createElement('button');
      corner.type = 'button';
      corner.id = 'momoApprove';
      corner.hidden = true;
      corner.setAttribute('aria-label', 'Parent: accept as correct');
      corner.title = 'Parent: double-tap here (or press Enter) if the child said it';
      corner.textContent = '✓';
      frame.appendChild(corner);
      var lastTap = 0;
      corner.addEventListener('click', function (e) {
        e.stopPropagation();
        var now = Date.now();
        if (now - lastTap < 800) { lastTap = 0; approve('tap'); }
        else lastTap = now;
      });
      ['touchstart', 'touchend'].forEach(function (name) {
        corner.addEventListener(name, function (e) { e.stopPropagation(); }, { passive: true });
      });

      function targetVerb() {
        for (var k = idx + 1; k < pages.length; k++) {
          if (pages[k].verb) {
            for (var j = 0; j < VERBS.length; j++) if (VERBS[j].page === k) return VERBS[j];
          }
        }
        return null;
      }
      function formsFor(v) {
        for (var j = 0; j < BOOK.verbs.length; j++) {
          var d = BOOK.verbs[j];
          if (d.verb === v.verb) return (d.forms || VERB_FORMS[v.verb] || v.verb).split('|');
        }
        return [v.verb];
      }
      function synonymsFor(v) {
        return formsFor(v).filter(function (f) { return f !== v.verb; }).concat(v.zh ? [v.zh] : []).concat(v.verb === 'sit' ? ['坐'] : []).concat(v.verb === 'run' ? ['跑'] : []);
      }
      function question(v) { return 'Can you say ' + v.verb + '?'; }
      function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
      function dropLegacy() {
        clearTimeout(recTimer);
        clearTimeout(startWatch);
        dropRec();
        recRunning = false;
        recStarting = false;
      }
      function setLevel(n) {
        smooth = Math.max(n, smooth * 0.55);
        box.style.setProperty('--level', smooth.toFixed(3));
        for (var i = 0; i < bars.length; i++) {
          var threshold = (i + 0.5) / bars.length;
          bars[i].classList.toggle('on', smooth >= threshold * 0.85);
        }
        var hearing = state.phase === 'listening' && (n > 0.12 || Date.now() < heardUntil);
        if (n > 0.12 && state.phase === 'listening') heardUntil = Date.now() + 500;
        box.classList.toggle('hearing', hearing);
      }
      function render() {
        var showBox = !!(ctrl && mode !== 'off');
        box.hidden = !showBox;
        corner.hidden = !(started && mode !== 'off' && targetVerb());
        if (!current || !showBox) return;
        box.setAttribute('data-phase', state.phase);
        // Keep the same reading cue visible as the microphone changes state.
        wordEl.textContent = state.phase === 'success'
          ? (state.reason === 'voice-attempt-pass' ? 'Great trying!' : 'Yes! Great job!')
          : question(current);
        triesEl.textContent = 'Try ' + state.tryNumber + ' of ' + state.maxTries;
        updateListen();
      }
      function cancel() {
        var c = ctrl;
        ctrl = null;
        if (c) { try { c.cancel(); } catch (e) {} }
        state = { phase: 'idle', tryNumber: 1, maxTries: 3 };
        smooth = 0; heardUntil = 0;
        box.hidden = true;
        corner.hidden = !(started && mode !== 'off' && targetVerb());
      }

      function route(texts, isFinal, target) {
        for (var i = 0; i < texts.length; i++) {
          var text = String(texts[i] || '');
          var c = classifyOne(text);
          if (!c) {
            for (var j = 0; j < VERBS.length; j++) {
              // Single-character Chinese answers must be the whole answer to avoid accidental matches.
              var zh = VERBS[j].zh;
              var cleaned = window.RetryFlow.normalizeText(text);
              if (VERBS[j].verb === 'sit' && cleaned === '坐') zh = '坐';
              if (VERBS[j].verb === 'run' && cleaned === '跑') zh = '跑';
              if (zh && (cleaned === zh || (zh.length > 1 && cleaned.indexOf(zh) >= 0))) {
                c = { cmd: 'verb:' + VERBS[j].verb, verb: VERBS[j].verb, word: zh };
                break;
              }
            }
          }
          if (!c) continue;
          if ((c.cmd === 'again' || c.cmd === 'home') && i > 0) continue;
          if (c.cmd === 'again' || c.cmd === 'home') {
            if (!isFinal) return { wait: true };
          }
          if (c.cmd.indexOf('verb:') === 0) {
            var accepted = c.verb;
            return {
              accept: accepted,
              acceptTest: function (t) {
                var cl = classifyOne(t);
                return !!cl && cl.verb === accepted;
              }
            };
          }
          var command = c.cmd;
          return { run: function () { handleCommand(command); } };
        }
        return null;
      }

      function start() {
        if (!ready || audioPlaying) {
          // Keep the previous "always" behaviour during narration: the child or parent can
          // still say another action or turn the page while the book is reading.
          if (mode === 'always' && SR) {
            if (ctrl) return true;
            return false;
          }
          return true;
        }
        var target = targetVerb();
        if (!target) {
          // Last page: keep voice commands available, without starting another ladder.
          corner.hidden = true;
          return false;
        }
        if (ctrl) return true;
        dropLegacy();
        current = target;
        var pageAtStart = idx;
        var mine = null;
        state = { phase: 'prompting', tryNumber: 1, maxTries: window.RetryFlow.loadSettings().maxTries };
        mine = window.RetryFlow.ask({
          pageNavigation: pageNavigation,
          target: target.verb,
          synonyms: synonymsFor(target),
          analyticsChoices: VERBS.map(function (v) { return { label: v.verb }; }),
          // The recorded narration says "Momo is jumping!", not the bare action word,
          // so model the exact word with RetryFlow's slow English voice.
          modelText: cap(target.verb) + '! ' + cap(target.verb) + '!',
          promptText: question(target),
          storyMode: true,
          routeRecognition: function (texts, isFinal) { return route(texts, isFinal, target); },
          onState: function (st) {
            if (mine && ctrl !== mine) return;
            var chosen = st.phase === 'success' ? chosenFrom(st, target) : null;
            state = Object.assign({}, st, { chosen: chosen });
            history.push({ page: pageAtStart, phase: st.phase, tryNumber: st.tryNumber, threshold: st.threshold, target: target.verb, message: st.message });
            if (history.length > 80) history.shift();
            if (st.phase !== 'listening') { smooth = 0; setLevel(0); box.classList.remove('hearing'); }
            if (mine) render();
          },
          onVadLevel: function (l) {
            if (!mine || ctrl !== mine) return;
            if (state.phase !== 'listening' || l.gated) { if (smooth) setLevel(0); return; }
            var rms = Math.max(0, l.rms || 0);
            // Logarithmic display: quiet voices are visible and shouts stay within range.
            var n = 0;
            if (rms > Math.max(0.008, l.noiseFloor * 1.35)) {
              n = (20 * Math.log10(rms / 0.008)) / 36;
              n = Math.max(0, Math.min(1, n));
            }
            setLevel(n);
          },
          onDebug: function (e) {
            if (e.type === 'vad-attempt' || e.type === 'vad-init') {
              vadEvents.push(e);
              if (vadEvents.length > 80) vadEvents.shift();
            }
            if (DEBUG && (e.type === 'asr-error' || e.type === 'vad-error' || e.type === 'vad-init')) dbg('retry: ' + e.type + ' ' + (e.error || ''));
          },
          onRecognitionError: function (err, info) {
            if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
              if (!info.vadActive) {
                setTimeout(function () { if (ctrl && ctrl === mine && mode !== 'off') micUnavailable(err === 'audio-capture'); }, 0);
              } else {
                showNote('Speech recognition is unavailable. Voice volume still works on the last try.', 5000);
              }
            }
          },
          onResult: function (res) {
            if (ctrl !== mine) {
              return;
            }
            ctrl = null;
            results.push(res);
            box.hidden = true;
            corner.hidden = true;
            if (!res.passed || idx !== pageAtStart || mode === 'off') { updateListen(); return; }
            var v = verbByName(res.chosen || res.target) || target;
            handleCommand('verb:' + v.verb, answerMethod(res));
            if (res.reason === 'final-model') flashMsg(cap(v.verb) + '!\n' + v.zh);
            else flashMsg('Yay! ' + cap(v.verb) + '!\n' + v.zh);
            corner.hidden = !(mode !== 'off' && targetVerb());
          }
        });
        ctrl = mine;
        render();
        return true;
      }
      var vadEvents = [];
      function chosenFrom(st, target) {
        if (!st.transcript || st.reason !== 'match') return target.verb;
        var c = classifyOne(st.transcript);
        if (c && c.verb) return c.verb;
        for (var j = 0; j < VERBS.length; j++) {
          var said = window.RetryFlow.normalizeText(st.transcript);
          if (VERBS[j].zh && said.indexOf(VERBS[j].zh) >= 0) return VERBS[j].verb;
          if (VERBS[j].verb === 'sit' && said === '坐') return 'sit';
          if (VERBS[j].verb === 'run' && said === '跑') return 'run';
        }
        return target.verb;
      }
      function approve(method = 'key') {
        if (!started) return;
        var target = targetVerb();
        if (!target) return;
        if (ctrl) {
          ctrl.approve(method);
          return;
        }
        if (mode === 'off') {
          usage('track', 'parent_override', { action: 'approve', method, try: 1, target: target.verb });
          handleCommand('verb:' + target.verb, method);
          return;
        }
        // During narration: stop reading and count the next action as said.
        dropLegacy();
        stopAudio();
        questionDoneIdx = idx;
        ready = true;
        start();
        if (ctrl) ctrl.approve(method);
      }

      document.addEventListener('keydown', function (e) {
        if (!started || e.key !== 'Enter') return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        var tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        // Let focused links and buttons keep their normal keyboard behaviour only when
        // there is nothing to approve.
        if (!targetVerb()) return;
        e.preventDefault();
        if (!e.repeat) approve();
      });
      window.addEventListener('pagehide', function () { cancel(); });

      return {
        get ready() { return ready; },
        start: start,
        cancel: function () { cancel(); },
        approve: approve,
        narrationStart: function () {
          ready = false;
          cancel();
          // Always mode: continue offering voice commands during the new narration.
          setTimeout(function () {
            if (!ready && mode === 'always' && started && !document.hidden) scheduleRec(300);
          }, 0);
        },
        narrationDone: function () {
          ready = true;
          if (mode !== 'off') dropLegacy();
        },
        renderListen: function () {
          corner.hidden = !(started && mode !== 'off' && targetVerb());
          if (!ctrl || mode === 'off') {
            if (mode !== 'off' && started && (!ready || audioPlaying)) {
              listen.classList.add('show');
              listen.classList.toggle('always', mode === 'always');
              listen.classList.add('reading');
              listenText.textContent = 'Listening after the story… 讀完再說';
              micBtn.classList.toggle('on', mode === 'turn');
              micBtn.setAttribute('aria-pressed', String(mode === 'turn'));
              micLabel.textContent = mode === 'turn' ? 'Voice on 語音開' : 'Voice 語音';
              alwaysBtn.classList.toggle('on', mode === 'always');
              alwaysBtn.setAttribute('aria-pressed', String(mode === 'always'));
              alwaysBtn.classList.remove('waiting');
              alwaysLabel.textContent = mode === 'always' ? 'Always listening\n一直聽' : 'Always 一直聽';
              return true;
            }
            return false;
          }
          // Announce the same cue without displaying a second copy in the footer.
          listen.classList.add('show', 'always');
          listen.classList.remove('reading');
          listenText.textContent = wordEl.textContent;
          micBtn.classList.toggle('on', mode === 'turn');
          micBtn.setAttribute('aria-pressed', String(mode === 'turn'));
          micLabel.textContent = mode === 'turn' ? 'Voice on 語音開' : 'Voice 語音';
          alwaysBtn.classList.toggle('on', mode === 'always');
          alwaysBtn.setAttribute('aria-pressed', String(mode === 'always'));
          alwaysBtn.classList.remove('waiting');
          alwaysLabel.textContent = mode === 'always' ? 'Always listening\n一直聽' : 'Always 一直聽';
          return true;
        },
        get controller() { return ctrl; },
        get state() { return state; },
        get history() { return history; },
        get results() { return results; },
        get vadEvents() { return vadEvents; }
      };
    })();
  }

  if (SHARED_VOICE) {
    sharedVoice = (function () {
      var done = false, ctrl = null;
      function stop() {
        var c = ctrl; ctrl = null;
        if (c) c.cancel();
        window.StoryVoice.stopMonitor();
      }
      function choices() {
        return pages[idx].choice.map(function (o) {
          var label = o.label.toLowerCase();
          var zh = ({ car: '汽車', train: '火車', rocket: '火箭', airplane: '飛機', beach: '海灘', park: '公園' })[label] || '';
          var extra = ({
            car: ['cars', 'car car'],
            train: ['trains', 'choo choo'],
            rocket: ['rockets'],
            airplane: ['aeroplane', 'plane', 'planes', 'airplanes'],
            beach: ['beaches'],
            park: ['parks']
          })[label] || [];
          return { label: label, zh: zh, synonyms: extra.concat(zh ? [zh] : []) };
        });
      }
      function start() {
        if (isChoice(idx)) {
          if (!done || audioPlaying) return mode !== 'always';
          if (ctrl) return true;
          clearTimeout(recTimer); clearTimeout(startWatch);
          dropRec(); recRunning = false; recStarting = false;
          var pageAt = idx, list = choices(), mine = null;
          var others = [];
          pages.forEach(function (p) {
            (p.choice || []).forEach(function (o) {
              var l = o.label.toLowerCase();
              if (!list.some(function (c) { return c.label === l; }) && others.indexOf(l) < 0) others.push(l);
            });
          });
          mine = window.StoryVoice.ask({
            pageNavigation: pageNavigation,
            choices: list,
            others: others,
            reject: function (texts) { return looksLikeQuestion(texts[0] || '', pageAt); },
            exact: function (text, i) {
              if (i > 0) return -1;
              var hits = choiceIn(text, pageAt);
              return hits.length === 1 ? hits[0].k : -1;
            },
            command: function (texts, final) {
              var first = classifyOne(texts[0]);
              if (!first || first.cmd.indexOf('choice:') === 0) return null;
              if ((first.cmd === 'again' || first.cmd === 'home') && !final) return 'wait';
              return function () { handleCommand(first.cmd); };
            },
            onRecognitionError: function (err, info) {
              if ((err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') && !info.vadActive) {
                setTimeout(function () { if (ctrl === mine) micUnavailable(err === 'audio-capture'); }, 0);
              }
            },
            onResult: function (res) {
              if (ctrl !== mine) return;
              ctrl = null;
              if (idx === pageAt && res.passed) choose(res.choiceIndex, answerMethod(res));
            }
          });
          ctrl = mine;
          return true;
        }
        // Pages without a spoken answer only listen for navigation and replay commands.
        // Show the volume indicator, but leave those commands exactly as they were.
        if (!audioPlaying && done) {
          window.StoryVoice.showCommands({
            label: 'Next / Back',
            position: 'bottom',
            onApprove: nextOf(idx) >= 0 ? function (method) { goNext(method || 'key'); } : null
          });
        }
        return false;
      }
      return {
        start: start,
        stop: stop,
        get ready() { return done; },
        narrationStart: function () { done = false; stop(); },
        narrationDone: function () {
          done = true;
          if (mode !== 'off' && isChoice(idx)) {
            dropRec(); recRunning = false; recStarting = false;
            scheduleRec(450);
          } else if (mode === 'always') {
            scheduleRec(450);
          }
        },
        modeChange: function () {
          stop();
        }
      };
    })();
    document.addEventListener('click', function (e) {
      var id = e.target && e.target.closest ? e.target.closest('#startBtn, #micBtn, #alwaysBtn') : null;
      if (id) window.StoryVoice.unlock();
    }, true);
    window.addEventListener('pagehide', function () { sharedVoice.stop(); });
  }

  // ---------- start ----------
  // Keep one bookshelf link and only expose the active screen to keyboard users.
  var home = $('home');
  startEl.prepend(home);
  reader.inert = true;

  function beginStory(withMic) {
    if (started) return;
    started = true;
    startEl.classList.add('gone');
    $('topbar').prepend(home);
    reader.inert = false;
    unlockWebAudio();
    if (MOMO && withMic) window.RetryFlow.unlockAudio();
    show(0);
    trackNarration();
    // Keep recognition inside the Start gesture.
    if (withMic && supported) setMode('always');
    else updateListen();
  }

  var startBtn = $('startBtn');
  if (supported) {
    var actions = document.createElement('div');
    actions.id = 'startActions';
    var noMic = document.createElement('button');
    noMic.id = 'startNoMic';
    noMic.type = 'button';
    noMic.innerHTML = 'No mic<small>不開麥克風</small>';
    noMic.addEventListener('click', function () { beginStory(false); });
    startBtn.innerHTML = '▶ Start 開始<small>Always listening · 一直聽</small>';
    actions.append(startBtn, noMic);
    var privacy = document.createElement('div');
    privacy.id = 'micPrivacy';
    privacy.textContent = 'Your browser may process speech online. 瀏覽器可能會在線上處理語音。';
    startBtn.setAttribute('aria-describedby', privacy.id);
    startEl.append(actions, privacy);
  } else {
    micBtn.classList.add('unavailable');
    if (alwaysBtn) alwaysBtn.classList.add('unavailable');
  }
  startBtn.addEventListener('click', function () { beginStory(supported); });

  prevBtn.disabled = true;
  updateDots();
  updateListen();

  // expose for tests
  window.__reader = {
    get index() { return idx; },
    get voice() { return voice; },
    get narrationSource() { return elevenFor(idx) ? 'elevenlabs' : 'original'; },
    narrationSrc: function () { return audioFor(idx); },
    get voiceOn() { return mode === 'turn'; },
    get mode() { return mode; },
    get listening() { return recRunning; },
    get audioPlaying() { return audioPlaying; },
    get supported() { return supported; },
    classify: classify,
    classifyAlts: classifyAlts,
    pageEchoes: pageEchoes,
    verbBook: VERB_BOOK,
    verbs: VERBS.map(function (v) { return v.verb; }),
    video: vid,
    command: handleCommand,
    branch: BRANCH,
    history: function () { return hist.slice(); },
    questionDone: function () { return questionDoneIdx === idx; },
    pageId: function () { return pages[idx].id || String(idx); },
    player: player,
    get momo() { return momo; }
  };
})();
