/* Interactive existing-video player (proof of concept).
 * Plays a YouTube embed (official IFrame API, youtube-nocookie) or a local mp4,
 * pauses right after each configured question, cues the child, listens with the
 * forgiving listener (shared/retry-flow.js), then resumes the video.
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var episodeKey = params.get('episode') || 'rachel';
  var EP = (window.IV_EPISODES || {})[episodeKey] || window.IV_EPISODES.rachel;
  var TEST = params.get('test') === '1';
  var POLL_MS = 100;
  var SEEK_JUMP_S = 1.5; // a forward jump bigger than this between polls is treated as a seek

  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage'), cue = $('cue'), startLayer = $('startLayer'), endLayer = $('endLayer');
  var statusEl = $('cueStatus'), micEl = $('mic'), bars = document.querySelectorAll('#meter i');

  var log = [];
  function note(msg) {
    log.push({ t: Math.round(performance.now()), msg: msg });
    if (log.length > 200) log.shift();
    if (TEST) console.log('[iv] ' + msg);
  }

  // ---------------------------------------------------------------- analytics
  function track(ev, props) {
    try { if (window.Analytics && typeof Analytics.track === 'function') Analytics.track(ev, props); } catch (_) {}
  }

  // ---------------------------------------------------------------- adapters
  // Both adapters expose: ready (Promise), play(), pause(), seek(s), time() -> seconds,
  // paused() -> bool, ended() -> bool, muteForListening(bool), destroy().

  function Mp4Adapter(src, mount) {
    var v = document.createElement('video');
    v.id = 'mp4';
    v.src = src.src;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.controls = false;
    mount.appendChild(v);
    var endedFlag = false;
    v.addEventListener('ended', function () { endedFlag = true; });
    v.addEventListener('play', function () { endedFlag = false; });
    return {
      kind: 'mp4',
      el: v,
      ready: new Promise(function (res, rej) {
        if (v.readyState >= 1) return res();
        v.addEventListener('loadedmetadata', function () { res(); }, { once: true });
        v.addEventListener('error', function () { rej(new Error('Could not load ' + src.src)); }, { once: true });
      }),
      play: function () { var p = v.play(); if (p && p.catch) p.catch(function (e) { note('play rejected: ' + e.name); }); },
      pause: function () { v.pause(); },
      seek: function (s) { try { v.currentTime = s; } catch (_) {} },
      time: function () { return v.currentTime || 0; },
      paused: function () { return v.paused; },
      ended: function () { return endedFlag || v.ended; },
      muteForListening: function () {},
      destroy: function () { v.pause(); }
    };
  }

  var ytApiPromise = null;
  function loadYouTubeApi() {
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise(function (resolve) {
      if (window.YT && window.YT.Player) return resolve(window.YT);
      var prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof prev === 'function') prev();
        resolve(window.YT);
      };
      var s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
    return ytApiPromise;
  }

  function YouTubeAdapter(src, mount) {
    var holder = document.createElement('div');
    holder.id = 'yt';
    mount.appendChild(holder);
    var player = null, readyFlag = false, lastState = -1;
    var ready = loadYouTubeApi().then(function (YT) {
      return new Promise(function (resolve, reject) {
        player = new YT.Player(holder, {
          host: 'https://www.youtube-nocookie.com',
          videoId: src.id,
          playerVars: {
            playsinline: 1, rel: 0, modestbranding: 1, controls: 1, fs: 0,
            start: Math.floor(src.start || 0),
            origin: location.origin
          },
          events: {
            onReady: function () { readyFlag = true; note('youtube ready'); resolve(); },
            onStateChange: function (e) { lastState = e.data; note('youtube state ' + e.data); },
            onError: function (e) { note('youtube error ' + e.data); reject(new Error('YouTube error ' + e.data)); }
          }
        });
      });
    });
    function st() { try { return player.getPlayerState(); } catch (_) { return lastState; } }
    return {
      kind: 'youtube',
      ready: ready,
      play: function () { if (readyFlag) player.playVideo(); },
      pause: function () { if (readyFlag) player.pauseVideo(); },
      seek: function (s) { if (readyFlag) player.seekTo(s, true); },
      time: function () { try { return readyFlag ? (player.getCurrentTime() || 0) : 0; } catch (_) { return 0; } },
      paused: function () { var s = st(); return s !== 1 && s !== 3; },
      ended: function () { return st() === 0; },
      // Not used: kept so both adapters share one interface.
      muteForListening: function () {},
      destroy: function () { try { player.destroy(); } catch (_) {} }
    };
  }

  // ---------------------------------------------------------------- state
  var src = EP.source;
  var segStart = src.start || 0;
  var segEnd = src.end || Infinity;
  var cps = (EP.checkpoints || []).slice().sort(function (a, b) { return a.pauseAt - b.pauseAt; });
  cps.forEach(function (c, i) { c.index = i; c.done = false; });

  var adapter = null;
  var phase = 'idle'; // idle | playing | paused-by-user | question | resuming | ended
  var lastT = segStart;
  var current = null, ctrl = null;
  var started = false, completed = false;
  var smooth = 0, heardUntil = 0;
  var results = [];

  $('title').textContent = EP.title;
  $('titleZh').textContent = EP.titleZh || '';
  $('pocNote').textContent = EP.pocNote || '';
  document.title = EP.title + ' · Interactive video (Labs)';

  function setPhase(p) { phase = p; stage.setAttribute('data-phase', p); note('phase ' + p); }

  function showCue(cp) {
    $('qEn').textContent = cp.prompt.en;
    $('qZh').textContent = cp.prompt.zh || '';
    $('tries').textContent = '';
    cue.hidden = false;
    setLevel(0);
  }
  function hideCue() { cue.hidden = true; micEl.classList.remove('hearing'); }

  function setLevel(n) {
    smooth = Math.max(n, smooth * 0.55);
    micEl.style.setProperty('--level', smooth.toFixed(3));
    for (var i = 0; i < bars.length; i++) bars[i].classList.toggle('on', smooth >= ((i + 0.5) / bars.length) * 0.85);
    var listening = phase === 'question' && current && current.listenPhase === 'listening';
    var hearing = listening && (n > 0.12 || Date.now() < heardUntil);
    if (n > 0.12 && listening) heardUntil = Date.now() + 500;
    micEl.classList.toggle('hearing', !!hearing);
    if (listening) statusEl.textContent = hearing ? 'I hear you! 我聽到了！' : 'Your turn! 換你說！';
  }

  // ---------------------------------------------------------------- checkpoints
  function beginQuestion(cp) {
    current = cp;
    cp.done = true;
    adapter.pause();
    setPhase('question');
    cp.listenPhase = 'prompting';
    showCue(cp);
    statusEl.textContent = 'Your turn! 換你說！';
    track('page_view', { story_id: EP.id, page: cp.index + 1 });
    note('checkpoint ' + cp.index + ' at ' + adapter.time().toFixed(2) + ' target ' + cp.target);

    if (!window.RetryFlow) { statusEl.textContent = 'Listener not available'; return; }
    var mine = window.RetryFlow.ask({
      target: cp.target,
      synonyms: cp.synonyms || [],
      modelText: cp.modelText || cp.target,
      promptText: cp.prompt.en,
      skipPrompt: true,      // the video already asked the question
      storyMode: true,       // tolerate shouting
      useMic: !TEST || params.get('mic') === '1',
      onState: function (s) {
        if (ctrl !== mine || !current) return;
        current.listenPhase = s.phase;
        $('tries').textContent = 'Try ' + s.tryNumber + ' of ' + s.maxTries;
        cue.setAttribute('data-listen', s.phase);
        if (s.phase === 'listening') statusEl.textContent = 'Your turn! 換你說！';
        else if (s.phase === 'modeling') statusEl.textContent = 'Listen: ' + (cp.modelText || cp.target);
        else if (s.phase === 'final-model') statusEl.textContent = "Let's say it together: " + cp.target + '!';
        else if (s.phase === 'success') statusEl.textContent = s.reason === 'voice-attempt-pass' ? 'Great trying! 你做到了！' : 'Yes! Great job! 好棒！';
        if (s.phase !== 'listening') setLevel(0);
      },
      onVadLevel: function (l) {
        if (ctrl !== mine || !current) return;
        if (current.listenPhase !== 'listening' || l.gated) { if (smooth) setLevel(0); return; }
        var rms = Math.max(0, l.rms || 0), n = 0;
        if (rms > Math.max(0.008, (l.noiseFloor || 0) * 1.35)) {
          n = (20 * Math.log10(rms / 0.008)) / 36;
          n = Math.max(0, Math.min(1, n));
        }
        setLevel(n);
      },
      onResult: function (r) {
        if (ctrl !== mine) return;
        results.push({ checkpoint: cp.index, target: cp.target, passed: r.passed, reason: r.reason, tries: r.tries });
        note('result ' + cp.index + ' ' + r.reason);
        ctrl = null;
        resumeAfter(cp);
      }
    });
    ctrl = mine;
  }

  function resumeAfter(cp) {
    if (phase !== 'question') return;
    hideCue();
    if (typeof cp.resumeAt === 'number') { adapter.seek(cp.resumeAt); lastT = cp.resumeAt; }
    else lastT = adapter.time();
    setPhase('resuming');
    adapter.play();
    setTimeout(function () { if (phase === 'resuming') setPhase('playing'); }, 400);
    current = null;
  }

  function finishSegment() {
    if (phase === 'ended') return;
    adapter.pause();
    if (ctrl) { try { ctrl.cancel(); } catch (_) {} ctrl = null; }
    hideCue();
    setPhase('ended');
    endLayer.hidden = false;
    if (!completed) {
      completed = true;
      track('story_complete', { story_id: EP.id });
    }
  }

  function tick() {
    if (!adapter || !started) return;
    var t = adapter.time();
    if (phase === 'playing' || phase === 'resuming') {
      if (adapter.ended() || t >= segEnd) { finishSegment(); lastT = t; return; }
      var dt = t - lastT;
      // Seeked backwards: re-arm checkpoints that are now ahead, so a replay asks again.
      if (dt < -0.5) {
        cps.forEach(function (c) { if (c.pauseAt > t + 0.05) c.done = false; });
        note('seek back to ' + t.toFixed(2));
      } else if (dt > SEEK_JUMP_S) {
        // Seeked forwards: skip questions that were jumped over.
        cps.forEach(function (c) { if (!c.done && c.pauseAt < t - 0.3) { c.done = true; note('skipped by seek ' + c.index); } });
      }
      if (phase === 'resuming' && dt >= 0) setPhase('playing');
      for (var i = 0; i < cps.length; i++) {
        var c = cps[i];
        if (!c.done && t >= c.pauseAt && t < segEnd) { beginQuestion(c); break; }
      }
      // If the viewer paused with the player's own controls, just remember it.
      if (phase === 'playing' && adapter.paused() && !adapter.ended()) { /* keep polling */ }
    }
    lastT = t;
    if (TEST) window.__ivState = snapshot();
  }

  function snapshot() {
    return {
      phase: phase, time: adapter ? adapter.time() : 0, kind: adapter ? adapter.kind : null,
      paused: adapter ? adapter.paused() : null,
      done: cps.map(function (c) { return c.done; }),
      cueVisible: !cue.hidden, question: $('qEn').textContent, status: statusEl.textContent,
      results: results.slice(), log: log.slice(-40)
    };
  }

  // ---------------------------------------------------------------- controls
  function start() {
    if (started) return;
    started = true;
    if (window.RetryFlow && RetryFlow.unlockAudio) RetryFlow.unlockAudio();
    startLayer.hidden = true;
    track('story_open', { story_id: EP.id, format: 'episode' });
    adapter.ready.then(function () {
      cps.forEach(function (c) { c.done = c.pauseAt <= segStart; });
      adapter.seek(segStart);
      lastT = segStart;
      setPhase('playing');
      adapter.play();
    }).catch(function (e) {
      $('startError').hidden = false;
      $('startError').textContent = 'The video could not load. ' + e.message;
      startLayer.hidden = false;
      started = false;
    });
  }

  function replay() {
    endLayer.hidden = true;
    completed = false;
    cps.forEach(function (c) { c.done = false; });
    adapter.seek(segStart);
    lastT = segStart;
    setPhase('playing');
    adapter.play();
    track('story_open', { story_id: EP.id, format: 'episode' });
  }

  $('startBtn').addEventListener('click', start);
  $('replayBtn').addEventListener('click', replay);

  // Hidden grown-up keys while a question is waiting:
  //   Space = the child answered (accept), Right arrow = skip this question.
  document.addEventListener('keydown', function (e) {
    if (phase !== 'question' || !ctrl) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); note('parent: answered'); ctrl.approve(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); note('parent: skip'); ctrl.skip(); }
  });

  // Parent corner check: double-tap to accept.
  var lastTap = 0;
  $('approve').addEventListener('click', function () {
    var now = Date.now();
    if (now - lastTap < 800 && phase === 'question' && ctrl) { lastTap = 0; ctrl.approve(); }
    else lastTap = now;
  });

  adapter = src.type === 'youtube' ? YouTubeAdapter(src, $('videoMount')) : Mp4Adapter(src, $('videoMount'));
  adapter.ready.then(function () { $('loading').hidden = true; }, function (e) {
    $('loading').textContent = 'The video could not load. ' + e.message;
  });
  setInterval(tick, POLL_MS);

  window.InteractiveVideo = {
    episode: EP,
    state: snapshot,
    adapter: function () { return adapter; },
    controller: function () { return ctrl; },
    // test helpers
    seek: function (s) { adapter.seek(s); },
    start: start
  };
})();
