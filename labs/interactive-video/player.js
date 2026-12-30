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
  function logMetric(method, ...args) {
    try {
      const a = window.Analytics;
      const sent = a && a[method](...args);
      if (sent && sent.catch) sent.catch(() => {});
    } catch (_) {}
  }

  function checkpoint(cp, action, outcome, tries) {
    logMetric('track', 'video_checkpoint', {
      story_id: EP.id, checkpoint: cp.index + 1, target: cp.target,
      action: action, outcome: outcome, tries: tries,
      position_ms: Math.round(cp.pauseAt * 1000)
    });
  }

  // ---------------------------------------------------------------- adapters
  // Both adapters expose: ready (Promise), play(), pause(), seek(s), time() -> seconds,
  // paused() -> bool, playing() -> bool, ended() -> bool, destroy().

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
    v.addEventListener('play', function () {
      endedFlag = false;
      if (adapter && adapter.el === v) nativePlay();
    });
    v.addEventListener('error', function () {
      if (adapter && adapter.el === v && started) loadFailed(new Error('Could not load the video.'));
    });
    return {
      kind: 'mp4',
      el: v,
      ready: new Promise(function (res, rej) {
        if (v.readyState >= 1) return res();
        v.addEventListener('loadedmetadata', function () { res(); }, { once: true });
        v.addEventListener('error', function () { rej(new Error('Could not load ' + src.src)); }, { once: true });
      }),
      play: function () { return v.play(); },
      pause: function () { v.pause(); },
      seek: function (s) { try { v.currentTime = s; } catch (_) {} },
      time: function () { return v.currentTime || 0; },
      paused: function () { return v.paused; },
      playing: function () { return !v.paused && !v.ended; },
      ended: function () { return endedFlag || v.ended; },
      destroy: function () { v.pause(); v.removeAttribute('src'); }
    };
  }

  // One outstanding API request at most. Release its global hook on error,
  // timeout or page hide, so another Start creates a fresh request.
  var cancelApiLoad = null;
  function loadYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    return new Promise(function (resolve, reject) {
      var prev = window.onYouTubeIframeAPIReady;
      var script = document.createElement('script');
      function finish(error) {
        if (cancelApiLoad !== finish) return;
        cancelApiLoad = null;
        if (window.onYouTubeIframeAPIReady === ready) window.onYouTubeIframeAPIReady = prev;
        script.onerror = null;
        if (script.remove) script.remove();
        if (error) reject(error);
        else resolve(window.YT);
      }
      function ready() {
        finish();
        if (typeof prev === 'function') prev();
      }
      cancelApiLoad = finish;
      window.onYouTubeIframeAPIReady = ready;
      script.onerror = function () { finish(new Error('YouTube is unavailable.')); };
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(script);
    });
  }

  function YouTubeAdapter(src, mount) {
    var holder = document.createElement('div');
    holder.id = 'yt';
    mount.appendChild(holder);
    var player = null, readyFlag = false, disposed = false, lastState = -1;
    var ready = loadYouTubeApi().then(function (YT) {
      if (disposed) return;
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
            onReady: function () { if (!disposed) { readyFlag = true; note('youtube ready'); resolve(); } },
            onStateChange: function (e) {
              if (disposed) return;
              lastState = e.data;
              note('youtube state ' + e.data);
              if (e.data === 1) nativePlay();
            },
            onAutoplayBlocked: function () { if (!disposed) playbackBlocked(); },
            onError: function (e) {
              if (disposed) return;
              var err = new Error('YouTube error ' + e.data);
              if (readyFlag) loadFailed(err);
              else reject(err);
            }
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
      paused: function () { return st() === 2; },
      playing: function () { return st() === 1; },
      ended: function () { return st() === 0; },
      destroy: function () {
        disposed = true;
        if (cancelApiLoad) cancelApiLoad(new Error('Load cancelled.'));
        try { player.destroy(); } catch (_) {}
      }
    };
  }

  // ---------------------------------------------------------------- state
  var src = EP.source;
  var segStart = src.start || 0;
  var segEnd = src.end || Infinity;
  var cps = (EP.checkpoints || []).slice().sort(function (a, b) { return a.pauseAt - b.pauseAt; });
  cps.forEach(function (c, i) { c.index = i; c.done = false; });

  var adapter = null;
  var phase = 'idle'; // idle | loading | resuming | playing | pausing | question | paused | ended
  var poll = null, loadTimer = null, playbackAttempt = 0, deadline = 0;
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
    cue.hidden = $('skipQuestion').hidden = false;
    setLevel(0);
  }
  function hideCue() { cue.hidden = $('skipQuestion').hidden = true; micEl.classList.remove('hearing'); }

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
    setPhase('pausing');
    deadline = performance.now() + 3000;
    adapter.pause();
    if (adapter.paused()) listen(cp);
  }

  // A YouTube pause command is asynchronous. Never capture until it took effect.
  function listen(cp) {
    if (document.hidden || phase !== 'pausing') return;
    setPhase('question');
    cp.listenPhase = 'prompting';
    showCue(cp);
    statusEl.textContent = 'Your turn! 換你說！';
    logMetric('page', cp.index + 1, 'episode', false, EP.id);
    checkpoint(cp, 'open');
    note('checkpoint ' + cp.index + ' at ' + adapter.time().toFixed(2) + ' target ' + cp.target);

    if (!window.RetryFlow) { statusEl.textContent = 'Listener unavailable. Tap Skip. · 請按跳過。'; return; }
    var mine = window.RetryFlow.ask({
      hasSkipButton: true,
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
        results.push({ checkpoint: cp.index, target: cp.target, passed: r.passed, reason: r.reason, outcome: r.outcome, tries: r.tries });
        checkpoint(cp, 'result', r.outcome, r.tries);
        note('result ' + cp.index + ' ' + r.reason);
        ctrl = null;
        resumeAfter(cp);
      }
    });
    ctrl = mine;
  }

  function cancelQuestion() {
    var active = ctrl;
    ctrl = null;
    if (active) active.cancel();
    if (current) {
      checkpoint(current, 'interrupted', 'skipped');
      results.push({ checkpoint: current.index, target: current.target, passed: false, reason: 'skipped', outcome: 'skipped' });
      current = null;
    }
    hideCue();
  }

  function stopPolling() {
    playbackAttempt++;
    clearInterval(poll);
    poll = null;
    clearTimeout(loadTimer);
  }

  function playbackBlocked() {
    if (phase === 'resuming' || phase === 'pausing') suspend('Tap Continue to play. · 請按「繼續」播放。');
  }

  function requestPlayback(seekTo) {
    if (document.hidden) return suspend();
    var attempt = ++playbackAttempt;
    setPhase('resuming');
    deadline = performance.now() + 5000;
    if (poll === null) poll = setInterval(tick, POLL_MS);
    try {
      if (typeof seekTo === 'number') adapter.seek(seekTo);
      lastT = typeof seekTo === 'number' ? seekTo : adapter.time();
      var p = adapter.play();
      if (p && p.catch) p.catch(function () { if (attempt === playbackAttempt) playbackBlocked(); });
    } catch (_) { playbackBlocked(); }
  }

  function nativePlay() {
    if (!adapter) return;
    if (phase === 'paused' || document.hidden) { adapter.pause(); return; }
    if (phase !== 'question') return;
    // The viewer used the player's own Play button. Do not call play() again.
    cancelQuestion();
    setPhase('resuming');
    deadline = performance.now() + 5000;
  }

  function resumeAfter(cp) {
    if (phase !== 'question') return;
    hideCue();
    current = null;
    requestPlayback(cp.resumeAt);
  }

  function finishSegment() {
    if (phase === 'ended') return;
    stopPolling();
    cancelQuestion();
    setPhase('ended');
    adapter.pause();
    endLayer.hidden = false;
    if (!completed) {
      completed = true;
      logMetric('complete');
    }
  }

  function rearmAfterSeek(t) {
    cps.forEach(function (c) { if (c.pauseAt > t + 0.05) c.done = false; });
    note('seek back to ' + t.toFixed(2));
  }

  function tick() {
    if (!adapter || !started) return;
    if (document.hidden) return suspend();
    var t = adapter.time();
    if (phase === 'question') {
      // Poll too in case an embedded player drops the state-change notification.
      if (!adapter.paused() || Math.abs(t - lastT) > 0.5) nativePlay();
      else return;
    }
    if (phase === 'pausing') {
      if (adapter.paused()) { lastT = t; listen(current); }
      else if (performance.now() >= deadline) playbackBlocked();
      return;
    }
    if (phase === 'resuming') {
      // The viewer may have scrubbed backwards while the question was paused.
      if (t >= segStart && t < lastT - 0.5) {
        rearmAfterSeek(t);
        lastT = t;
      }
      if (!adapter.playing() || t <= lastT) {
        if (performance.now() >= deadline) playbackBlocked();
        return;
      }
      setPhase('playing');
    }
    if (phase === 'playing') {
      if (adapter.ended() || t >= segEnd) { finishSegment(); lastT = t; return; }
      var dt = t - lastT;
      // Seeked backwards: re-arm checkpoints that are now ahead, so a replay asks again.
      if (dt < -0.5) {
        rearmAfterSeek(t);
      } else if (dt > SEEK_JUMP_S) {
        // Seeked forwards: skip questions that were jumped over.
        cps.forEach(function (c) { if (!c.done && c.pauseAt < t - 0.3) { c.done = true; checkpoint(c, 'seek', 'skipped'); note('skipped by seek ' + c.index); } });
      }
      for (var i = 0; i < cps.length; i++) {
        var c = cps[i];
        if (!c.done && t >= c.pauseAt && t < segEnd) { beginQuestion(c); break; }
      }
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
  function showStart(message, resume) {
    $('loading').hidden = true;
    $('startError').hidden = !message;
    $('startError').textContent = message || '';
    $('startBtn').textContent = resume ? '▶ Continue 繼續' : '▶ Start 開始';
    startLayer.hidden = false;
  }

  function loadFailed(error) {
    logMetric('close');
    stopPolling();
    cancelQuestion();
    started = false;
    setPhase('idle');
    if (adapter) adapter.destroy();
    adapter = null;
    $('videoMount').replaceChildren();
    endLayer.hidden = true;
    showStart('Video unavailable. Please try again. · 無法載入影片，請再試一次。', false);
    note('load failed: ' + error.message);
  }

  function suspend(message) {
    if (!started || phase === 'ended' || phase === 'paused') return;
    if (phase === 'loading') {
      loadFailed(new Error('Load interrupted.'));
      showStart('', false);
      return;
    }
    stopPolling();
    cancelQuestion();
    setPhase('paused');
    adapter.pause();
    showStart(message, true);
  }

  function start() {
    if (document.hidden || (started && phase !== 'paused')) return;
    if (window.RetryFlow && RetryFlow.unlockAudio) RetryFlow.unlockAudio();
    startLayer.hidden = true;
    if (phase === 'paused') return requestPlayback();
    started = true;
    setPhase('loading');
    $('loading').hidden = false;
    logMetric('open', 'episode', EP.id, true);
    if (!adapter) adapter = src.type === 'youtube' ? YouTubeAdapter(src, $('videoMount')) : Mp4Adapter(src, $('videoMount'));
    var pending = adapter;
    loadTimer = setTimeout(function () { loadFailed(new Error('Load timed out.')); }, 15000);
    pending.ready.then(function () {
      if (adapter !== pending || phase !== 'loading') return;
      clearTimeout(loadTimer);
      $('loading').hidden = true;
      cps.forEach(function (c) { c.done = c.pauseAt <= segStart; });
      requestPlayback(segStart);
    }).catch(function (e) { if (adapter === pending) loadFailed(e); });
  }

  function replay() {
    if (document.hidden || phase !== 'ended') return;
    endLayer.hidden = true;
    completed = false;
    cps.forEach(function (c) { c.done = c.pauseAt <= segStart; });
    requestPlayback(segStart);
    logMetric('open', 'episode', EP.id, true);
  }

  $('startBtn').addEventListener('click', start);
  $('replayBtn').addEventListener('click', replay);
  $('skipQuestion').addEventListener('click', function () {
    if (phase !== 'question') return;
    if (ctrl) ctrl.skip('tap');
    else { var cp = current; cancelQuestion(); resumeAfter(cp); }
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden) suspend(); });
  window.addEventListener('pagehide', function () { suspend(); });

  // Hidden grown-up keys while a question is waiting:
  //   Space = the child answered (accept), Right arrow = skip this question.
  document.addEventListener('keydown', function (e) {
    if (phase !== 'question' || !ctrl) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); note('parent: answered'); ctrl.approve('key'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); note('parent: skip'); ctrl.skip('key'); }
  });

  // Parent corner check: double-tap to accept.
  var lastTap = 0;
  $('approve').addEventListener('click', function () {
    var now = Date.now();
    if (now - lastTap < 800 && phase === 'question' && ctrl) { lastTap = 0; ctrl.approve('tap'); }
    else lastTap = now;
  });

  // Preload only the local clip. YouTube is contacted after the parent's Start.
  if (src.type === 'mp4') {
    adapter = Mp4Adapter(src, $('videoMount'));
    adapter.ready.catch(function () { /* start() surfaces the load error */ });
  }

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
