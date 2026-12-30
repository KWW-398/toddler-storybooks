(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const data = window.SONG_DATA;
  const KEY = 'tsb_labs_songs_mode_v1';
  let selected = data.songs[0];
  let mode = 'last';
  try { if (localStorage.getItem(KEY) === 'more') mode = 'more'; } catch (_) {}

  let ctx = null, master = null, musicBus = null, voiceBus = null;
  const buffers = new Map();
  const pendingLoads = new Map();
  let generation = 0;
  let position = { line: 0, word: 0 };
  let answered = new Set();
  let state = 'home';
  let ctrl = null;
  let activeSounds = new Set();
  let activeWaits = new Set();
  let log = [];
  let wakeLock = null;
  let runMode = mode;
  let micBlocked = false;

  function logMetric(method, ...args) {
    try {
      const a = window.Analytics;
      const sent = a && a[method](...args);
      if (sent && sent.catch) sent.catch(() => {});
    } catch (_) {}
  }

  function sessionEvent(action) {
    logMetric('track', 'song_session', {
      song: selected.id, mode: runMode, action,
      line: Math.min(position.line + 1, selected.lines.length),
      word_index: position.word + 1, answered: answered.size
    });
  }

  function lockChoices(locked) {
    for (const b of $('choices').children) b.disabled = locked;
    document.querySelectorAll('input[name=mode]').forEach(i => { i.disabled = locked; });
    $('start').disabled = $('again').disabled = locked;
  }

  function setState(s) {
    state = s;
    $('parents').hidden = !['prompting', 'listening', 'modeling'].includes(s);
    $('stage').dataset.state = s;
    log.push({ state: s, line: position.line, word: position.word, at: performance.now() });
    if (log.length > 300) log.shift();
  }

  function isPause(w, m = runMode) {
    return !!w.pause && (w.pause === 'basic' || m === 'more');
  }

  function renderChoices() {
    $('choices').replaceChildren();
    data.songs.forEach(song => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice ' + song.id;
      b.dataset.song = song.id;
      b.setAttribute('aria-pressed', String(song === selected));
      const count = song.lines.reduce((n, l) => n + l.words.filter(w => isPause(w, mode)).length, 0);
      const emoji = document.createElement('span'); emoji.className = 'emoji'; emoji.textContent = song.emoji; emoji.setAttribute('aria-hidden', 'true');
      const title = document.createElement('strong'); title.textContent = song.title;
      const zh = document.createElement('small'); zh.lang = 'zh-Hant'; zh.textContent = song.zh;
      const c = document.createElement('small'); c.className = 'count'; c.textContent = count + ' singing turns';
      b.append(emoji, title, zh, c);
      b.addEventListener('click', () => { if (state === 'home') { selected = song; renderChoices(); } });
      $('choices').append(b);
    });
    document.querySelectorAll('input[name=mode]').forEach(i => { i.checked = i.value === mode; });
  }

  document.querySelectorAll('input[name=mode]').forEach(i => i.addEventListener('change', () => {
    if (state !== 'home') return;
    mode = i.value === 'more' ? 'more' : 'last';
    try { localStorage.setItem(KEY, mode); } catch (_) {}
    renderChoices();
  }));

  function ensureAudio() {
    if (!ctx || ctx.state === 'closed') {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = .85;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
      musicBus = ctx.createGain(); musicBus.gain.value = .32; musicBus.connect(master);
      voiceBus = ctx.createGain(); voiceBus.gain.value = .95; voiceBus.connect(master);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    // Unlock this context during the starting tap (important on iOS).
    const unlock = ctx.createBufferSource();
    unlock.buffer = ctx.createBuffer(1, 1, 22050);
    unlock.connect(ctx.destination); unlock.start();
    if (window.RetryFlow && RetryFlow.unlockAudio) RetryFlow.unlockAudio();
  }

  function load(path) {
    if (buffers.has(path)) return Promise.resolve(buffers.get(path));
    if (!pendingLoads.has(path)) {
      const p = fetch(path).then(r => {
        if (!r.ok) throw new Error('Could not load ' + path);
        return r.arrayBuffer();
      }).then(ab => new Promise((resolve, reject) => ctx.decodeAudioData(ab, resolve, reject)))
        .then(buf => { buffers.set(path, buf); pendingLoads.delete(path); return buf; })
        .catch(err => { pendingLoads.delete(path); throw err; });
      pendingLoads.set(path, p);
    }
    return pendingLoads.get(path);
  }

  function stopAudio() {
    for (const s of activeSounds) {
      try {
        if (s.gain && ctx) {
          const t = ctx.currentTime;
          s.gain.gain.cancelScheduledValues(t);
          s.gain.gain.setValueAtTime(0, t);
        }
        s.node.stop(ctx.currentTime);
      } catch (_) {}
      try { s.node.disconnect(); } catch (_) {}
    }
    activeSounds.clear();
    for (const done of Array.from(activeWaits)) done();
    activeWaits.clear();
  }

  function interrupt() {
    generation++;
    const old = ctrl; ctrl = null;
    if (old) old.cancel();
    stopAudio();
    resetLevel();
  }

  function waitUntil(deadline, onTick) {
    return new Promise(resolve => {
      let raf = 0, timer = 0, finished = false;
      function done() {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(raf); clearInterval(timer);
        activeWaits.delete(done); resolve();
      }
      let lastAudioTime = ctx.currentTime, lastProgress = performance.now();
      function tick() {
        if (finished) return;
        if (ctx.currentTime !== lastAudioTime) {
          lastAudioTime = ctx.currentTime;
          lastProgress = performance.now();
        } else if (performance.now() - lastProgress > 1200) {
          if (state === 'done') stopAudio();
          else if (state !== 'paused') togglePause();
          return done();
        }
        if (onTick) onTick();
        if (ctx.currentTime >= deadline) { done(); return; }
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(tick);
      }
      activeWaits.add(done);
      timer = setInterval(tick, 100);
      tick();
    });
  }

  function delay(seconds) { return waitUntil(ctx.currentTime + seconds); }

  function trackSound(node, gain) {
    const entry = { node, gain };
    activeSounds.add(entry);
    node.onended = () => {
      activeSounds.delete(entry);
      try { node.disconnect(); gain.disconnect(); } catch (_) {}
    };
  }

  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function note(m, when, duration, volume = .5, boundary = Infinity) {
    const end = Math.min(when + Math.max(.25, duration + .65), boundary);
    if (end <= when) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(.0001, when);
    g.gain.exponentialRampToValueAtTime(volume, when + .008);
    const decayEnd = Math.max(when + .02, end - .025);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002, volume * .12), decayEnd);
    g.gain.linearRampToValueAtTime(0, end);
    g.connect(musicBus);

    // A music-box fundamental and soft bell overtones.
    [[1, 1], [2, .28], [3, .12], [4.02, .06]].forEach(([ratio, amp]) => {
      const o = ctx.createOscillator();
      const partial = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(hz(m) * ratio, when);
      partial.gain.value = amp;
      o.connect(partial); partial.connect(g);
      o.start(when); o.stop(end + .01);
      const entry = { node: o, gain: g };
      activeSounds.add(entry);
      o.onended = () => {
        activeSounds.delete(entry);
        try { o.disconnect(); partial.disconnect(); } catch (_) {}
      };
    });
    log.push({ state: 'note', midi: m, at: performance.now(), time: when, end });
  }

  function chordFor(notes) {
    const farm = selected.id === 'farm';
    const chords = farm
      ? [[43, 47, 50, 55], [48, 52, 55, 60], [38, 50, 54, 57]]
      : [[48, 52, 55, 60], [41, 53, 57, 60], [43, 50, 55, 59]];
    let best = chords[0], bestScore = -1;
    chords.forEach(ch => {
      const pcs = new Set(ch.map(n => n % 12));
      const score = notes.reduce((sum, n) => sum + (pcs.has(n.midi % 12) ? n.duration : 0), 0);
      if (score > bestScore) { best = ch; bestScore = score; }
    });
    return best;
  }

  function cue(en, zh, icon) {
    $('cueText').textContent = en;
    $('cueZh').textContent = zh;
    $('mic').textContent = icon;
  }
  function resetLevel() {
    $('mic').style.setProperty('--level', '1');
    $('mic').style.setProperty('--ring', '0');
  }

  function renderLine() {
    const ln = selected.lines[position.line];
    $('lyrics').replaceChildren();
    ln.words.forEach((w, i) => {
      const span = document.createElement('span');
      span.className = 'word';
      span.dataset.index = String(i);
      if (isPause(w) && !answered.has(position.line + ':' + i)) {
        span.textContent = '?';
        span.classList.add('hidden-word');
        span.setAttribute('aria-label', 'missing word');
      } else span.textContent = w.text;
      $('lyrics').append(span);
    });
    const next = selected.lines[position.line + 1];
    $('nextLine').textContent = next ? 'Next: ' + next.words.map(w => isPause(w) ? '…' : w.text).join(' ') : '';
    const scenes = { farm: '🏡', cow: '🐄', pig: '🐷', duck: '🦆' };
    $('character').textContent = selected.id === 'farm' ? (scenes[ln.scene] || '🐄') : selected.emoji;
    $('progressBar').style.width = (position.line / selected.lines.length * 100) + '%';
  }

  function wordEl(i) { return $('lyrics').children[i]; }

  function highlight(i) {
    Array.from($('lyrics').children).forEach((el, j) => el.classList.toggle('active', j === i));
  }

  function celebrate(big) {
    const box = $('confetti'); box.replaceChildren();
    const symbols = ['⭐', '✨', '🌟', '🎵', '💛'];
    for (let i = 0; i < (big ? 24 : 12); i++) {
      const el = document.createElement('i');
      el.textContent = symbols[i % symbols.length];
      el.style.setProperty('--x', (15 + Math.random() * 70) + '%');
      el.style.setProperty('--dx', ((Math.random() - .5) * 240) + 'px');
      el.style.setProperty('--dy', ((Math.random() - .6) * 300) + 'px');
      box.append(el);
    }
    const t = ctx.currentTime + .02;
    [72, 76, 79, 84].forEach((m, i) => note(m, t + i * .09, .2, .25, t + .65));
  }

  async function playClip(path, token) {
    if (token !== generation) return;
    const buf = buffers.get(path);
    if (!buf) return;
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buf; src.connect(g); g.connect(voiceBus);
    const t = ctx.currentTime + .03;
    src.start(t);
    trackSound(src, g);
    await waitUntil(t + buf.duration + .05);
  }

  async function playSegment(from, to, token) {
    const ln = selected.lines[position.line];
    const start = ln.words[from].start;
    const end = to < ln.words.length ? ln.words[to].start : ln.duration;
    const duration = end - start;
    const t0 = ctx.currentTime + .06;
    const boundary = t0 + duration;

    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buffers.get(ln.audio);
    src.connect(g); g.connect(voiceBus);
    g.gain.setValueAtTime(1, t0);
    g.gain.setValueAtTime(1, Math.max(t0, boundary - .015));
    g.gain.linearRampToValueAtTime(0, boundary);
    src.start(t0, start, Math.min(duration, Math.max(.01, src.buffer.duration - start)));
    src.stop(boundary + .01);
    trackSound(src, g);

    const notes = [];
    for (let i = from; i < to; i++) notes.push(...ln.words[i].notes);
    notes.forEach(n => note(n.midi + 12, t0 + n.start - start, n.duration, .48, boundary));

    const bar = selected.id === 'row' ? 3 : 4;
    const barLen = bar * 60 / selected.bpm;
    for (let b = 0; b < duration - .05; b += barLen) {
      const group = notes.filter(n => n.start >= start + b - .01 && n.start < start + b + barLen - .01);
      const ch = chordFor(group.length ? group : notes);
      note(ch[0], t0 + b, Math.min(1.2, barLen), .24, boundary);
      note(ch[1] + 12, t0 + b + Math.min(.08, duration - b), .7, .10, boundary);
      note(ch[2] + 12, t0 + b + Math.min(.16, duration - b), .7, .09, boundary);
    }

    await waitUntil(boundary, () => {
      if (token !== generation) return;
      const elapsed = ctx.currentTime - t0 + start;
      let idx = from;
      for (let i = from; i < to; i++) if (elapsed >= ln.words[i].start) idx = i;
      if (ctx.currentTime >= t0) {
        position.word = idx;
        highlight(idx);
      }
    });
    if (token === generation) stopAudio();
  }

  async function ask(w, token) {
    const i = position.word;
    const el = wordEl(i);
    highlight(-1);
    setState('preparing');
    el.classList.remove('hidden-word', 'active');
    el.classList.add('missing');
    el.textContent = '?';
    $('character').textContent = w.emoji || selected.emoji;
    cue('Your turn!', '輪到你了', '🎤');

    const blank = { song: selected.id, mode: runMode, line: position.line + 1,
      word_index: i + 1, target: w.target };
    const started = performance.now();
    logMetric('track', 'song_blank', { ...blank, action: 'open' });
    let result;
    ctrl = RetryFlow.ask({
      target: w.target,
      synonyms: w.synonyms || [],
      modelText: w.hintText,
      promptText: 'What comes next?',
      skipPrompt: true,
      storyMode: true,
      lang: 'en-US',
      useMic: !micBlocked,
      hasSkipButton: true,
      // Includes permission, recognition grace periods and any hint audio.
      turnTimeoutMs: micBlocked ? 2000 : 7900,
      settings: { maxTries: 3, silenceTimeoutMs: 1950 },
      onRecognitionError(error, info) {
        if (token === generation && !info.vadActive &&
            ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(error)) micBlocked = true;
      },
      onVadInit(ok, error) {
        if (error === 'timeout' && token === generation) micBlocked = true;
        if (token !== generation) return;
        if (!ok) cue('Your turn! A grown-up can help.', '請大人按算完成或跳過。', '🎤');
      },
      onState(s) {
        if (token !== generation) return;
        setState(s.phase);
        if (s.phase === 'prompting') {
          cue('Your turn!', '輪到你了', '🎤');
        } else if (s.phase === 'listening') {
          if (micBlocked) {
            cue('Your turn! A grown-up can help.', '請大人按算完成或跳過。', '🎤');
          } else {
            cue(s.tryNumber === 3 ? 'Any try counts! Sing it!' : "I'm listening…", s.tryNumber === 3 ? '試試看，出聲就可以！' : '我在聽，說出缺少的單字', '🎤');
          }
        } else if (s.phase === 'modeling' || s.phase === 'final-model') {
          resetLevel();
          el.classList.remove('missing'); el.classList.add('revealed');
          el.textContent = w.text;
          el.removeAttribute('aria-label');
          cue('Listen: ' + w.target + '!', '聽我說：' + w.target, '🔊');
        } else if (s.phase === 'success') {
          resetLevel();
        }
      },
      onVadLevel(l) {
        if (token !== generation || state !== 'listening') return;
        const level = l.gated ? 0 : Math.min(1, (l.rms || 0) * 9);
        $('mic').style.setProperty('--level', String(1 + level * .35));
        $('mic').style.setProperty('--ring', String(Math.round(level * 12)));
      },
      feedback: async phase => {
        if (token !== generation) return true;
        if (phase === 'modeling') {
          // One short example. Long spoken hints can consume the whole turn.
          if (ctrl && ctrl.getState().tryNumber === 1) {
            const hint = buffers.get(w.hint);
            if (hint && hint.duration <= 1.6) await playClip(w.hint, token);
            else await playSegment(i, i + 1, token);
          }
          return true;
        }
        if (phase === 'success' || phase === 'final-model') {
          stopAudio();
          return true; // The next sung segment starts with the answer.
        }
        return false;
      }
    });
    const mine = ctrl;
    result = await mine.promise;
    logMetric('track', 'song_blank', { ...blank,
      action: result.reason === 'cancelled' ? 'cancel' : 'result',
      outcome: result.outcome, tries: result.tries,
      elapsed_ms: Math.round(performance.now() - started)
    });
    if (token !== generation) return null;
    ctrl = null;
    answered.add(position.line + ':' + i);
    el.classList.remove('missing', 'revealed', 'hidden-word');
    el.textContent = w.text;
    el.removeAttribute('aria-label');
    log.push({ state: 'result', target: w.target, reason: result.reason, outcome: result.outcome, tries: result.tries, line: position.line, word: i });
    return result;
  }

  async function run() {
    const token = ++generation;
    try {
      while (token === generation && position.line < selected.lines.length) {
        const ln = selected.lines[position.line];
        let from = position.word;
        if (from >= ln.words.length) {
          position = { line: position.line + 1, word: 0 };
          if (position.line < selected.lines.length) renderLine();
          continue;
        }

        const w = ln.words[from];
        if (isPause(w) && !answered.has(position.line + ':' + from)) {
          stopAudio();
          const result = await ask(w, token);
          if (!result || token !== generation) return;
          if (result.reason === 'skipped') {
            // Skip only this word and continue with the rest of the song.
            position.word = from + 1;
            highlight(-1);
            continue;
          }
          wordEl(from).classList.add('filled');
          if (result.outcome !== 'modeled') {
            setState('celebrating');
            cue('Yay! You did it!', '太棒了！', '🌟');
            celebrate(false);
            await delay(.7);
            if (token !== generation) return;
            $('confetti').replaceChildren();
          }
        }

        let to = from + 1;
        while (to < ln.words.length && !(isPause(ln.words[to]) && !answered.has(position.line + ':' + to))) to++;
        setState('playing');
        cue('Listen and sing along', '跟著音樂一起唱', '🎵');
        // Position stays at the segment start if a parent pauses and resumes.
        await playSegment(from, to, token);
        if (token !== generation) return;
        Array.from($('lyrics').children).forEach(el => el.classList.remove('filled'));
        position.word = to;
      }
      if (token === generation) await finishSong(token);
    } catch (err) {
      if (token !== generation) return;
      console.error(err);
      sessionEvent('error');
      interrupt();
      setState('paused');
      $('pause').textContent = 'Resume';
      cue('The music stopped. Please resume.', '音樂停止了，請按繼續。', '🎵');
    }
  }

  function nextLine() {
    position = { line: position.line + 1, word: 0 };
  }

  async function finishSong(token) {
    stopAudio();
    setState('done');
    sessionEvent('complete');
    position = { line: selected.lines.length - 1, word: 0 };
    $('lyrics').textContent = 'You did it, friend!';
    $('nextLine').textContent = '小朋友唱完了！';
    $('character').textContent = '🎉';
    $('progressBar').style.width = '100%';
    $('pause').hidden = true;
    $('ending').hidden = false;
    cue('Great singing together!', '一起唱歌真開心！', '🌟');
    celebrate(true);
    releaseWake();
    await delay(.7);
    if (token !== generation) return;
    $('confetti').replaceChildren();
    await playClip(data.extras.done, token);
  }

  async function keepAwake() {
    try {
      if (navigator.wakeLock && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
        if (state === 'home' || state === 'done') releaseWake();
      }
    } catch (_) {}
  }
  function releaseWake() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  async function startSong() {
    if (state === 'loading') return;
    interrupt();
    const token = generation;
    const previous = state;
    setState('loading');
    lockChoices(true);
    micBlocked = false;
    runMode = mode;
    $('loadStatus').textContent = 'Getting the music ready… 準備音樂中…';
    try {
      ensureAudio();
      const paths = new Set(Object.values(data.extras));
      selected.lines.forEach(l => {
        paths.add(l.audio);
        l.words.forEach(w => { if (isPause(w)) paths.add(w.hint); });
      });
      await Promise.all(Array.from(paths, load));
      if (token !== generation) return;
      if (ctx.state !== 'running') await ctx.resume();
      if (token !== generation) return;
      position = { line: 0, word: 0 };
      answered = new Set();
      sessionEvent('start');
      $('chooser').hidden = true;
      $('player').hidden = false;
      $('ending').hidden = true;
      $('pause').hidden = false;
      $('pause').textContent = 'Pause';
      $('songTitle').textContent = selected.title;
      $('confetti').replaceChildren();
      document.body.dataset.song = selected.id;
      $('loadStatus').textContent = '';
      renderLine();
      keepAwake();
      window.scrollTo({ top: 0, behavior: 'auto' });
      // Remove focus from controls so parent keyboard shortcuts stay unobtrusive.
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      run();
    } catch (err) {
      console.error(err);
      if (token !== generation) return;
      sessionEvent('error');
      setState(previous);
      $('loadStatus').textContent = 'Could not start the song. Please try again. 無法開始播放，請再試一次。';
    } finally {
      if (state !== 'loading') lockChoices(false);
    }
  }

  function goHome() {
    if (!['home', 'loading', 'done'].includes(state)) sessionEvent('exit');
    interrupt();
    releaseWake();
    setState('home');
    $('player').hidden = true;
    $('chooser').hidden = false;
    $('confetti').replaceChildren();
    $('loadStatus').textContent = '';
    lockChoices(false);
    renderChoices();
  }

  function resumePoint() {
    // Replay the current word when resuming, unless this is a completed word.
    // Replaying a completed answer should continue naturally without asking again.
    const ln = selected.lines[position.line];
    if (!ln) return;
    if (position.word >= ln.words.length) position.word = ln.words.length - 1;
  }

  function togglePause() {
    if ($('player').hidden || ['done', 'home', 'loading'].includes(state)) return;
    if (state === 'paused') {
      ensureAudio();
      sessionEvent('resume');
      $('pause').textContent = 'Pause';
      run();
      keepAwake();
    } else {
      sessionEvent('pause');
      interrupt();
      resumePoint();
      setState('paused');
      $('confetti').replaceChildren();
      $('pause').textContent = 'Resume';
      cue('Paused', '暫停中', '⏸️');
    }
  }

  function restartFromPosition() {
    $('confetti').replaceChildren();
    if (position.line < selected.lines.length) renderLine();
    if (state === 'paused') {
      if (position.line >= selected.lines.length) {
        // Let the normal loop finish the song on resume.
      }
      return;
    }
    run();
  }

  function skip(method) {
    if ($('player').hidden || state === 'done' || state === 'home' || state === 'loading') return;
    sessionEvent('skip');
    const wasPaused = state === 'paused';
    const ln = selected.lines[position.line];
    const current = position.word;
    if (ctrl) {
      stopAudio();
      ctrl.skip(method);
      return;
    }
    interrupt();
    let next = -1;
    for (let i = current; i < ln.words.length; i++) {
      if (isPause(ln.words[i]) && !answered.has(position.line + ':' + i)) { next = i; break; }
    }
    if (next >= 0) position.word = next;
    else nextLine();
    if (wasPaused) {
      restartFromPosition();
      if (position.line >= selected.lines.length) {
        $('pause').hidden = false;
      }
      return;
    }
    restartFromPosition();
  }

  function approve(method) {
    if (ctrl && state !== 'success' && !ctrl.getState().settled) {
      stopAudio();
      ctrl.approve(method);
    }
  }

  document.addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'BUTTON' && e.key !== 'ArrowRight') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if ($('player').hidden) return;
    if (e.code !== 'Space' && e.key !== ' ' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'ArrowRight') {
      skip('key');
    } else approve('key');
  }, true);

  document.addEventListener('keyup', e => {
    if (e.target && e.target.tagName === 'BUTTON') return;
    if (!$('player').hidden && (e.code === 'Space' || e.key === ' ')) e.preventDefault();
  }, true);

  $('approve').addEventListener('click', () => approve('tap'));
  $('skip').addEventListener('click', () => skip('tap'));
  $('start').addEventListener('click', startSong);
  $('again').addEventListener('click', startSong);
  $('back').addEventListener('click', goHome);
  $('endSongs').addEventListener('click', goHome);
  $('pause').addEventListener('click', togglePause);

  window.addEventListener('pagehide', () => {
    if (state === 'loading') return goHome();
    if (!['home', 'done'].includes(state)) sessionEvent('exit');
    interrupt(); releaseWake();
    if (!$('player').hidden && state !== 'done') {
      setState('paused');
      $('pause').textContent = 'Resume';
      cue('Paused', '暫停中', '⏸️');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'loading') return goHome();
    if (document.hidden && !$('player').hidden && !['done', 'home', 'paused'].includes(state)) togglePause();
  });

  renderChoices();
  window.SongLab = {
    get state() { return state; },
    get position() { return Object.assign({}, position); },
    get controller() { return ctrl; },
    get activeSounds() { return activeSounds.size; },
    get log() { return log; },
    get song() { return selected.id; },
    get mode() { return runMode; }
  };
})();
