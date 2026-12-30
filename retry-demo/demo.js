/* Retry-flow demo. Test hook: add ?test=1 to run without mic or TTS and drive
   it through window.__retryDemo (simulateRecognition / simulateVad). */
(function () {
  'use strict';
  var RF = window.RetryFlow;
  var TEST = /[?&]test=1\b/.test(location.search);
  var $ = function (id) { return document.getElementById(id); };

  // modelText is what the voice says (slow, syllable by syllable); modelDisplay is shown on the card.
  var WORDS = [
    { target: 'banana', emoji: '🍌', modelDisplay: 'ba-NA-na', modelText: 'ba... naa... na. Banana!' },
    { target: 'car', emoji: '🚗', modelDisplay: 'CAR', modelText: 'Car. Caaar! Car!' },
    { target: 'ball', emoji: '⚽', modelDisplay: 'BALL', modelText: 'Ball. Baaall! Ball!' },
    { target: 'hello', emoji: '👋', modelDisplay: 'hel-LO', modelText: 'hel... lo. Hello!' },
    { target: 'messy', emoji: '🧦', modelDisplay: 'MES-sy', modelText: 'mess... ee. Messy!' },
    { target: 'clean', emoji: '✨', modelDisplay: 'CLEAN', modelText: 'Clean. Cleeean! Clean!' }
  ];
  var idx = 0;
  var ctrl = null;
  var advanceTimer = null;

  function stopCard() {
    clearTimeout(advanceTimer);
    if (ctrl) ctrl.cancel();
    ctrl = null;
  }
  window.addEventListener('pagehide', stopCard);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopCard(); });
  var settings = RF.loadSettings();

  var card = $('card'), msg = $('message'), ladder = $('ladder');

  function showWord() {
    var w = WORDS[idx];
    $('emoji').textContent = w.emoji;
    $('word').textContent = w.target;
    $('model').textContent = w.modelDisplay;
    card.className = 'card';
    Array.prototype.forEach.call($('picker').children, function (b, i) {
      b.setAttribute('aria-current', i === idx ? 'true' : 'false');
    });
    drawLadder(0);
  }

  function drawLadder(tryNumber) {
    ladder.innerHTML = '';
    for (var i = 1; i <= settings.maxTries; i++) {
      var s = document.createElement('span');
      s.className = 'rf-step' + (i === tryNumber ? ' active' : (i < tryNumber ? ' done' : ''));
      s.innerHTML = '<span class="rf-dot"></span>' + (i === settings.maxTries ? 'Any voice' : 'Try ' + i);
      ladder.appendChild(s);
    }
  }

  WORDS.forEach(function (w, i) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = w.emoji; b.setAttribute('aria-label', w.target);
    b.onclick = function () { stopCard(); idx = i; showWord(); msg.textContent = 'Tap Start, then say the word!'; };
    $('picker').appendChild(b);
  });

  function log(line) {
    var box = $('dbgLog');
    var d = document.createElement('div');
    d.textContent = new Date().toLocaleTimeString() + '  ' + line;
    box.insertBefore(d, box.firstChild);
    while (box.children.length > 60) box.removeChild(box.lastChild);
  }

  function start() {
    stopCard();
    var w = WORDS[idx];
    settings = RF.loadSettings();
    ctrl = RF.ask({
      target: w.target,
      synonyms: w.synonyms || [],
      modelText: w.modelText,
      promptText: 'What is this? Can you say ' + w.target + '?',
      useMic: !TEST,
      useTts: !TEST,
      onState: function (st) {
        card.className = 'card ' + st.phase;
        if (st.message) msg.textContent = st.message;
        drawLadder(st.phase === 'success' || st.phase === 'final-model' ? st.maxTries + 1 : st.tryNumber);
        $('dbgState').textContent = 'phase=' + st.phase + '  try ' + st.tryNumber + '/' + st.maxTries + '  threshold=' + st.threshold;
      },
      onDebug: function (e) {
        if (e.type === 'asr-result') {
          log('heard ' + e.details.map(function (d) { return '"' + d.transcript + '" ' + d.score + ' (' + d.via + ')'; }).join(' | ') +
            (e.isFinal ? ' [final]' : ' [interim]') + '  best=' + e.score + ' need=' + e.threshold);
        } else if (e.type === 'vad-attempt') {
          log('voice attempt ' + Math.round(e.durationMs) + ' ms, peak ' + e.peakRms.toFixed(3) + (e.synthetic ? ' (simulated)' : ''));
        } else {
          log(e.type + ' ' + JSON.stringify(e, function (k, v) { return k === 'at' || k === 'type' ? undefined : v; }));
        }
      },
      onVadLevel: function (l) {
        if ($('debugBox').hidden) return;
        var scale = function (v) { return Math.min(100, Math.sqrt(v / 0.25) * 100); };
        $('lvlFill').style.width = scale(l.rms) + '%';
        $('lvlThresh').style.left = scale(l.threshold) + '%';
        $('lvlText').textContent = 'rms ' + l.rms.toFixed(3) + ' / floor ' + l.noiseFloor.toFixed(3) + (l.gated ? ' (app speaking, ignored)' : (l.speaking ? ' (voice!)' : ''));
      },
      onResult: function (r) {
        log('result ' + JSON.stringify(r));
        window.__retryDemo.lastResult = r;
        if (r.reason === 'cancelled') return;
        advanceTimer = setTimeout(function () {
          if (ctrl && ctrl.getState().settled) { idx = (idx + 1) % WORDS.length; showWord(); msg.textContent = 'Next word! Tap Start.'; }
        }, TEST ? 0 : 1600);
      }
    });
    window.__retryDemo.ctrl = ctrl;
  }

  $('startBtn').onclick = start;
  $('nextBtn').onclick = function () { stopCard(); idx = (idx + 1) % WORDS.length; showWord(); };

  // ---- Grown-up settings: gear icon or long-press (0.8 s) on the title ----
  function openSettings() { fillSettings(); $('settings').hidden = false; }
  function closeSettings() { $('settings').hidden = true; settings = RF.loadSettings(); drawLadder(0); }
  $('gear').onclick = openSettings;
  $('closeSettings').onclick = closeSettings;
  $('settings').addEventListener('click', function (e) { if (e.target === $('settings')) closeSettings(); });
  var pressTimer = null;
  $('title').addEventListener('pointerdown', function () { pressTimer = setTimeout(openSettings, 800); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
    $('title').addEventListener(ev, function () { clearTimeout(pressTimer); });
  });

  function seg(id, key) {
    Array.prototype.forEach.call($(id).querySelectorAll('button'), function (b) {
      b.setAttribute('aria-pressed', String(settings[key] === b.dataset.v));
      b.onclick = function () { settings = RF.saveSettings(obj(key, b.dataset.v)); fillSettings(); };
    });
  }
  function obj(k, v) { var o = {}; o[k] = v; return o; }
  function range(id, key, fmt, num) {
    var el = $(id);
    el.value = settings[key];
    $(id + 'Val') && ($(id + 'Val').textContent = fmt(settings[key]));
    el.oninput = function () { settings = RF.saveSettings(obj(key, num ? Number(el.value) : el.value)); fillSettings(); };
  }
  function fillSettings() {
    settings = RF.loadSettings();
    seg('strictness', 'strictness');
    seg('vadSensitivity', 'vadSensitivity');
    var p = RF.THRESHOLD_PROFILES[settings.strictness];
    $('strictNote').textContent = 'try 1 needs ' + Math.round(p.try1 * 100) + '% match';
    range('maxTries', 'maxTries', function (v) { return v + (v === 1 ? ' (any voice passes)' : ''); }, true);
    $('vadMinMs').value = settings.vadMinMs; $('vadMinVal').textContent = settings.vadMinMs + ' ms';
    $('vadMinMs').oninput = function () { settings = RF.saveSettings({ vadMinMs: Number($('vadMinMs').value) }); fillSettings(); };
    $('silence').value = settings.silenceTimeoutMs; $('silenceVal').textContent = (settings.silenceTimeoutMs / 1000) + ' s';
    $('silence').oninput = function () { settings = RF.saveSettings({ silenceTimeoutMs: Number($('silence').value) }); fillSettings(); };
    $('rate').value = settings.ttsRate; $('rateVal').textContent = settings.ttsRate.toFixed(2) + 'x';
    $('rate').oninput = function () { settings = RF.saveSettings({ ttsRate: Number($('rate').value) }); fillSettings(); };
    $('debug').checked = !!settings.debug;
    $('debug').onchange = function () { settings = RF.saveSettings({ debug: $('debug').checked }); $('debugBox').hidden = !settings.debug; };
    $('debugBox').hidden = !settings.debug;
    fillVoices();
  }
  function fillVoices() {
    if (!window.speechSynthesis) return;
    var sel = $('voice');
    var voices = window.speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); });
    sel.innerHTML = '<option value="">Automatic (en-US)</option>';
    voices.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v.voiceURI; o.textContent = v.name + ' (' + v.lang + ')';
      sel.appendChild(o);
    });
    sel.value = settings.ttsVoiceURI || '';
    sel.onchange = function () { settings = RF.saveSettings({ ttsVoiceURI: sel.value }); };
  }
  if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = fillVoices;
  $('testVoice').onclick = function () { RF.speakText(WORDS[idx].modelText, RF.loadSettings()); };

  // ---- Capability note ----
  var caps = RF.getCapabilities();
  var notes = [];
  if (!caps.speechRecognition) notes.push('This browser has no speech recognition, so any real voice attempt is accepted after the retries (voice detection still works).');
  if (!caps.vad) notes.push('Microphone access is unavailable here.');
  if (caps.isIOS && caps.isStandalone) notes.push('On iPhone/iPad, open this page in Safari (not from the Home Screen icon) for speech recognition.');
  if (!notes.length) notes.push('Best in Chrome (desktop or Android) or Safari on iPhone/iPad. Speak close to the device.');
  $('caps').textContent = notes.join(' ');

  window.__retryDemo = { words: WORDS, start: start, ctrl: null, lastResult: null, select: function (i) { stopCard(); idx = i; showWord(); } };
  settings = RF.loadSettings();
  $('debugBox').hidden = !settings.debug;
  showWord();
})();
