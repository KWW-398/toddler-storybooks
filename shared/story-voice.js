/* Shared listening indicator, parent override and answer matching for voice stories. */
(function () {
  'use strict';
  var RF = window.RetryFlow;
  if (!RF || typeof document === 'undefined') return;
  var script = document.currentScript;
  var base = script && script.src ? script.src.replace(/[^/]*$/, '') : '../../shared/';
  var link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = base + 'story-voice.css?v=all1';
  document.head.appendChild(link);
  var landscape = document.createElement('link');
  landscape.rel = 'stylesheet'; landscape.href = base + 'voice-landscape.css';
  document.head.appendChild(landscape);

  var box = null, corner = null, owner = null, activeCtrl = null;
  var state = { phase: 'idle' }, smooth = 0, heardUntil = 0, lastTap = 0;
  var monitor = null;
  window.__storyVoice = { get controller() { return activeCtrl; }, get state() { return state; }, history: [], results: [], vad: [] };
  var debug = window.__storyVoice;

  function build() {
    if (box) return;
    box = document.createElement('div');
    box.id = 'storyVoice'; box.hidden = true;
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
        '<div class="mh-copy"><div class="mh-word" id="svWord"></div>' +
        '<div class="mh-status" id="svStatus"></div>' +
        '<div class="mh-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="mh-tries" id="svTries"></div></div>';
    corner = document.createElement('button');
    corner.type = 'button'; corner.id = 'storyVoiceApprove'; corner.hidden = true;
    corner.setAttribute('aria-label', 'Parent: accept as correct');
    corner.title = 'Parent: double-tap here (or press Enter) if the child said it';
    corner.textContent = '✓';
    document.body.appendChild(box); document.body.appendChild(corner);
    corner.addEventListener('click', function (e) {
      e.stopPropagation();
      var now = Date.now();
      if (now - lastTap < 800) { lastTap = 0; approve('tap'); } else lastTap = now;
    });
    ['pointerdown','pointerup','touchstart','touchend','click'].forEach(function (name) {
      corner.addEventListener(name, function (e) { e.stopPropagation(); }, { passive: name.indexOf('touch') === 0 || name.indexOf('pointer') === 0 });
    });
  }

  function cap(w) {
    w = String(w || '').trim();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  function cleanLabel(w) { return String(w || '').replace(/[.!?。！？]+$/g, '').trim(); }

  function render() {
    if (!box || !owner) return;
    var o = owner;
    box.hidden = false; corner.hidden = false;
    box.className = o.position ? 'sv-' + o.position : '';
    box.setAttribute('data-phase', state.phase);
    var word = box.querySelector('#svWord');
    word.textContent = '';
    var labels = o.labels && o.labels.length ? o.labels : [{ label: o.target, zh: o.zh || '' }];
    if (state.phase === 'success' && state.shown) labels = [labels.find(function (l) { return l.label === state.shown; }) || { label: state.shown }];
    labels.forEach(function (l, i) {
      if (i) { var or = document.createElement('span'); or.textContent = ' / '; word.appendChild(or); }
      var en = document.createElement('strong'); en.textContent = cap(l.label); word.appendChild(en);
      if (l.zh && labels.length === 1) { var zh = document.createElement('span'); zh.lang = 'zh-Hant'; zh.textContent = ' ' + l.zh; word.appendChild(zh); }
    });
    word.style.fontSize = labels.length > 1 ? 'clamp(17px, 2.6vw, 25px)' : '';
    var st = box.querySelector('#svStatus');
    if (state.phase === 'prompting') st.textContent = 'Get ready… 準備';
    else if (state.phase === 'listening') st.textContent = 'Listening… 請說';
    else if (state.phase === 'modeling' || state.phase === 'final-model') st.textContent = 'Listen to me! 聽我說！';
    else if (state.phase === 'success') st.textContent = state.reason === 'voice-attempt-pass' ? 'Great trying! 你做到了！' : 'Yes! Great job! 好棒！';
    box.querySelector('#svTries').textContent = 'Try ' + state.tryNumber + ' of ' + state.maxTries;
  }

  function level(l) {
    if (!box || box.hidden) return;
    var listening = state.phase === 'listening';
    var rms = Math.max(0, l.rms || 0), n = 0;
    if (listening && !l.gated && rms > Math.max(0.008, l.noiseFloor * 1.35)) {
      n = Math.max(0, Math.min(1, (20 * Math.log10(rms / 0.008)) / 36));
    }
    smooth = Math.max(n, smooth * .55);
    box.style.setProperty('--level', smooth.toFixed(3));
    var bars = box.querySelectorAll('.mh-meter i');
    for (var i = 0; i < bars.length; i++) bars[i].classList.toggle('on', smooth >= ((i + .5) / bars.length) * .85);
    if (n > .12 && listening) heardUntil = Date.now() + 500;
    var hearing = listening && Date.now() < heardUntil;
    box.classList.toggle('hearing', hearing);
    if (listening) box.querySelector('#svStatus').textContent = hearing ? 'I hear you! 我聽到了！' : 'Listening… 請說';
  }
  function hide() {
    if (box) { box.hidden = true; box.classList.remove('hearing'); corner.hidden = true; }
    smooth = 0; heardUntil = 0;
    if (box) box.style.setProperty('--level', '0');
  }

  function normalize(t) { return RF.normalizeText(String(t || '')); }
  function hasCJK(t) { return /[\u3400-\u9fff]/.test(t); }

  // Multiple valid choices: pick the best one, and don't let a vague answer fit two choices.
  function evaluateChoices(o, texts, isFinal, tryNumber, threshold) {
    var choices = o.choices;
    var first = normalize(texts[0] || '');
    if (!first && !texts.some(Boolean)) return { ignore: true };
    if (o.reject && o.reject(texts)) {
      var finalIndex = null;
      return { reject: true, score: 0, finalChoice: finalIndex };
    }
    if (o.exact) {
      for (var i = 0; i < texts.length; i++) {
        var ex = o.exact(texts[i], i, isFinal);
        if (ex === -2) return { wait: true };
        if (typeof ex === 'number' && ex >= 0) {
          return { accept: choices[ex].label, index: ex, transcript: texts[i], score: 1, matchType: 'exact' };
        }
      }
    }
    var best = { score: 0, index: -1, transcript: '' }, second = 0;
    choices.forEach(function (c, ci) {
      var label = cleanLabel(c.label);
      var syn = (c.synonyms || []).filter(Boolean);
      var target = hasCJK(label) ? '' : label;
      var sc = 0, tr = '', via = 'none';
      if (target) {
        var r = RF.scoreAttempt(texts, target, syn);
        sc = r.score; tr = r.bestTranscript; via = r.matchedVia;
      }
      texts.forEach(function (t) {
        var nt = normalize(t);
        if (!nt) return;
        [label].concat(syn).forEach(function (w, wi) {
          var nw = normalize(cleanLabel(w));
          if (!nw) return;
          if (nt === nw) { sc = 1; tr = t; via = wi ? 'synonym' : 'exact'; return; }
          if (hasCJK(nw) && (nw.length > 1 ? nt.indexOf(nw) >= 0 : nt === nw)) { sc = 1; tr = t; via = wi ? 'synonym' : 'exact'; }
        });
      });
      if (sc > best.score) {
        second = best.score;
        best = { score: sc, index: ci, transcript: tr, matchType: via };
      } else if (sc > second) second = sc;
    });

    // A clearly different answer from this story must not pass on the early tries.
    if (o.others && o.others.length) {
      for (var k = 0; k < texts.length; k++) {
        var heard = normalize(texts[k]);
        if (!heard) continue;
        for (var j = 0; j < o.others.length; j++) {
          var other = normalize(cleanLabel(o.others[j]));
          if (other && heard === other) {
            if (k === 0 || best.score < 1) return { reject: true, score: 0 };
          }
        }
      }
    }
    if (o.noFuzzy && o.noFuzzy(texts)) return { reject: true, score: 0 };

    // Ambiguous between two offered choices: don't guess.
    var ambiguous = choices.length > 1 && best.score < 1 && second >= threshold && threshold > 0 && best.score - second < .12;
    if (best.index >= 0 && threshold > 0 && best.score >= threshold && !ambiguous) {
      if (!isFinal && o.finalOnly) return { wait: true };
      return { accept: choices[best.index].label, index: best.index, transcript: best.transcript, score: best.score, matchType: best.matchType };
    }
    return {
      score: best.score, matchType: best.matchType,
      finalChoice: best.index >= 0 && best.score >= .42 ? best.index : null
    };
  }

  function approve(method) {
    if (activeCtrl && !activeCtrl.getState().settled) {
      activeCtrl.approve(method);
      return true;
    }
    return false;
  }

  function ask(o) {
    build();
    stopMonitor();
    stop();
    var choices = (o.choices || [{ label: o.target, zh: o.zh, synonyms: o.synonyms }]).map(function (c) {
      return Object.assign({}, c, { label: String(c.label) });
    });
    o = Object.assign({}, o, { choices: choices });
    var target = cleanLabel(choices[0].label);
    // Keep returned labels identical to the choice labels.
    target = choices[0].label;
    var labels = choices.map(function (c) { return { label: c.label, zh: c.zh || '' }; });
    o.labels = labels; o.target = target;
    owner = o;

    var model = o.modelText;
    if (!model) {
      if (choices.length === 1) model = cleanLabel(choices[0].label) + '! ' + cleanLabel(choices[0].label) + '!';
      else model = choices.map(function (c) { return cleanLabel(c.label); }).join(', or ') + '!';
    }
    var ctrl = null, finished = false;
    function release() {
      if (activeCtrl !== ctrl && ctrl) return;
      activeCtrl = null; owner = null;
      hide();
    }
    var params = {
      target: target,
      synonyms: choices[0].synonyms || [],
      analyticsChoices: choices,
      pageNavigation: o.pageNavigation,
      modelText: model,
      promptText: o.promptText || ('Can you say ' + cleanLabel(target) + '?'),
      skipPrompt: o.skipPrompt !== false,
      storyMode: true,
      lang: o.lang,
      langs: o.langs,
      settings: o.settings,
      useTts: o.useTts !== false,
      feedback: o.feedback,
      routeRecognition: function (texts, final) {
        if (!o.command) return null;
        var cmd = o.command(texts, final);
        if (cmd === 'wait') return { wait: true };
        if (typeof cmd === 'function') return {
          run: function () {
            finished = true;
            activeCtrl = null; owner = null; hide();
            cmd();
          }
        };
        return null;
      },
      evaluate: function (texts, final, n, threshold) {
        if (o.evaluate) {
          var custom = o.evaluate(texts, final, n, threshold);
          return custom;
        }
        return evaluateChoices(o, texts, final, n, threshold);
      },
      onState: function (st) {
        if (finished) return;
        var shown = null;
        if (st.phase === 'success') shown = st.message;
        state = Object.assign({}, st);
        if (st.phase === 'success' && lastAccepted) state.shown = lastAccepted;
        debug.history.push({ phase: st.phase, tryNumber: st.tryNumber, threshold: st.threshold, target: target });
        if (debug.history.length > 100) debug.history.shift();
        if (owner === o) render();
        if (o.onState) o.onState(st);
      },
      onVadLevel: level,
      onVadInit: function (ok) { if (owner === o && o.onReady) o.onReady(ok); },
      onDebug: function (e) {
        if (e.type === 'vad-attempt' || e.type === 'vad-init') {
          debug.vad.push(e);
          if (debug.vad.length > 100) debug.vad.shift();
        }
        if (o.onDebug) o.onDebug(e);
      },
      onRecognitionError: function (err, info) {
        if (o.onRecognitionError) o.onRecognitionError(err, info);
      },
      onResult: function (res) {
        if (finished) return;
        finished = true;
        if (res.chosen && choices.length) {
          var idx = choices.findIndex(function (c) { return c.label === res.chosen; });
          if (res.choiceIndex == null && idx >= 0 && res.chosen !== target) res.choiceIndex = idx;
        }
        if (res.choiceIndex == null) res.choiceIndex = 0;
        res.choice = choices[res.choiceIndex] || choices[0];
        debug.results.push({ reason: res.reason, tries: res.tries, target: res.target, chosen: res.choice.label });
        if (debug.results.length > 50) debug.results.shift();
        release();
        if (o.onResult) o.onResult(res);
      }
    };
    var lastAccepted = null;
    var innerEval = params.evaluate;
    params.evaluate = function () {
      var r = innerEval.apply(null, arguments);
      if (r && r.accept) lastAccepted = r.accept;
      return r;
    };
    state = { phase: 'prompting', tryNumber: 1, maxTries: (o.settings && o.settings.maxTries) || RF.loadSettings().maxTries };
    ctrl = RF.ask(params);
    activeCtrl = ctrl;
    render();

    var wrapped = {
      prompt: undefined,
      promise: ctrl.promise,
      approve: function (method) { ctrl.approve(method); },
      cancel: function () {
        if (finished) return;
        finished = true;
        if (activeCtrl === ctrl) { activeCtrl = null; owner = null; hide(); }
        ctrl.cancel();
      },
      simulateRecognition: ctrl.simulateRecognition,
      getState: ctrl.getState
    };
    delete wrapped.prompt;
    // approve() uses activeCtrl; the underlying controller has the same methods.
    return wrapped;
  }

  function stop() {
    if (activeCtrl) {
      var c = activeCtrl;
      // wrapper cancellation is stored below
      if (wrapperOf && wrapperOf.c === c) wrapperOf.w.cancel();
      else c.cancel();
      activeCtrl = null; owner = null; hide();
    }
  }
  var wrapperOf = null;
  var originalAsk = ask;
  // Track the wrapper for page-level stopping.
  function start(o) {
    var w = originalAsk(o);
    if (activeCtrl) wrapperOf = { c: activeCtrl, w: w };
    return w;
  }

  // For pages that only listen for page-turn commands: show the volume indicator,
  // but never apply the retry ladder or change which commands are accepted.
  function showCommands(o) {
    o = o || {};
    build();
    if (activeCtrl || monitor) return;
    var mine = monitor = RF.createVadMonitor({
      useUnlockedAudio: true,
      tolerateShouting: true,
      onLevel: function (l) {
        if (monitor !== mine) return;
        level(l);
      }
    });
    owner = { target: o.label || 'Next / Back', labels: [{ label: o.label || 'Next / Back' }], position: o.position };
    box.hidden = false;
    box.className = (o.position ? 'sv-' + o.position + ' ' : '') + 'sv-command';
    state = { phase: 'listening', tryNumber: 1, maxTries: 1 };
    box.setAttribute('data-phase', 'listening');
    box.querySelector('#svWord').textContent = o.label || 'Next / Back';
    box.querySelector('#svStatus').textContent = 'Listening… 請說';
    corner.hidden = !o.onApprove;
    monitorApprove = o.onApprove || null;
    mine.start();
  }
  function stopMonitor() {
    if (!monitor) return;
    var m = monitor; monitor = null;
    monitorApprove = null;
    m.stop();
    if (!activeCtrl) { owner = null; hide(); }
  }
  var monitorApprove = null;

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (document.querySelector('dialog[open]')) return;
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
    if (activeCtrl || (monitor && monitorApprove)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) approve('key');
    }
  }, true);

  // Corner approval for command-only pages.
  var baseApprove = approve;
  approve = function (method) {
    if (baseApprove(method)) return true;
    if (monitor && monitorApprove) {
      try {
        var sent = window.Analytics && window.Analytics.track('parent_override', {
          target: 'next / back', try: 1, action: 'approve', method: method === 'tap' ? 'tap' : 'key'
        });
        if (sent && typeof sent.catch === 'function') sent.catch(function () {});
      } catch (_) {}
      monitorApprove(method);
      return true;
    }
    return false;
  };

  function unlock() { try { RF.unlockAudio(); } catch (_) {} }
  document.addEventListener('pointerdown', function unlockOnce() {
    if (document.documentElement.dataset.storyVoiceUnlocked) return;
  }, true);

  window.addEventListener('pagehide', function () { stop(); stopMonitor(); });

  window.StoryVoice = {
    ask: start,
    stop: stop,
    stopAll: function () { stop(); stopMonitor(); },
    approve: function (method) { return approve(method); },
    showCommands: showCommands,
    stopMonitor: stopMonitor,
    unlock: unlock,
    evaluateChoices: evaluateChoices,
    get active() { return !!activeCtrl; },
    get monitoring() { return !!monitor; }
  };
})();
