/* My Story Maker (Labs prototype). Everything runs in the browser; nothing typed here is sent anywhere. */
(function () {
  'use strict';
  var G = window.MyStoryGen, S = window.MyStoryScenes;
  var KEY = 'tsb-my-stories-v1', ZH_KEY = 'tsb-my-story-zh';
  var $ = function (id) { return document.getElementById(id); };
  var A = window.Analytics || { open: function () {}, page: function () {}, complete: function () {} };

  var state = { story: null, id: null, page: 0, auto: false, showZh: true, speakSeq: 0, startedAt: 0 };
  try { state.showZh = localStorage.getItem(ZH_KEY) !== '0'; } catch (_) {}

  // ---------- saved stories ----------
  function loadSaved() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; }
  }
  function storeSaved(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 30))); } catch (_) {}
  }
  function saveStory(story) {
    var list = loadSaved();
    var id = state.id;
    var entry = { id: id || ('s' + Date.now().toString(36)), created: Date.now(), inputs: story.inputs, shapeIndex: story.shapeIndex, title: story.title, titleZh: story.titleZh };
    if (id) {
      var i = list.findIndex(function (e) { return e.id === id; });
      if (i >= 0) { entry.created = list[i].created; list[i] = entry; } else list.unshift(entry);
    } else list.unshift(entry);
    state.id = entry.id;
    storeSaved(list);
  }
  function renderSaved() {
    var list = loadSaved();
    var ul = $('savedList');
    ul.textContent = '';
    $('savedMini').hidden = list.length === 0;
    list.forEach(function (e) {
      var li = document.createElement('li');
      var open = document.createElement('button');
      open.type = 'button'; open.className = 'open';
      open.textContent = e.title + ' ';
      var sm = document.createElement('small');
      var inp = e.inputs || {};
      sm.textContent = (e.titleZh || '') + ' · ' + [inp.toy, inp.place, inp.word].filter(Boolean).join(' · ');
      open.appendChild(sm);
      open.addEventListener('click', function () {
        state.id = e.id;
        openStory(G.build(e.inputs || {}, e.shapeIndex));
      });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'del'; del.setAttribute('aria-label', 'Delete · 刪除'); del.textContent = '🗑️';
      del.addEventListener('click', function () {
        storeSaved(loadSaved().filter(function (x) { return x.id !== e.id; }));
        if (state.id === e.id) state.id = null;
        renderSaved();
      });
      li.appendChild(open); li.appendChild(del);
      ul.appendChild(li);
    });
  }

  // ---------- chips ----------
  var CHIPS = {
    toy: [['🧸', 'teddy bear'], ['🚗', 'car'], ['🐰', 'bunny'], ['🦖', 'dinosaur'], ['🚂', 'train'], ['🐶', 'puppy'], ['⚽', 'ball'], ['🚀', 'rocket']],
    place: [['🌳', 'park'], ['🏖️', 'beach'], ['🦁', 'zoo'], ['👵', "grandma's house"], ['🚌', 'bus'], ['🛝', 'playground'], ['📚', 'library']],
    word: [['🔴', 'red'], ['🔵', 'blue'], ['🤸', 'jump'], ['👏', 'clap'], ['😊', 'happy'], ['🐘', 'big'], ['🍎', 'apple'], ['🙏', 'thank you']]
  };
  Object.keys(CHIPS).forEach(function (k) {
    var box = document.querySelector('.chips[data-for="' + k + '"]');
    CHIPS[k].forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = c[0] + ' ' + c[1];
      b.addEventListener('click', function () { $(k).value = c[1]; $(k).focus(); });
      box.appendChild(b);
    });
  });

  // ---------- speech ----------
  var synth = window.speechSynthesis;
  if (!synth) $('speechNote').hidden = false;
  function pickVoice() {
    if (!synth) return null;
    var vs = synth.getVoices() || [];
    var en = vs.filter(function (v) { return /^en[-_]US/i.test(v.lang); });
    var pref = en.filter(function (v) { return /female|samantha|google us english|jenny|aria|zira|ava/i.test(v.name); });
    return pref[0] || en[0] || vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  function stopSpeech() {
    state.speakSeq++;
    if (synth) try { synth.cancel(); } catch (_) {}
  }
  function speak(text, done) {
    if (!synth) { if (done) setTimeout(done, 2500); return; }
    var seq = ++state.speakSeq;
    try { synth.cancel(); } catch (_) {}
    var u = new SpeechSynthesisUtterance(text.replace(/[⭐🎉]/g, ''));
    u.lang = 'en-US'; u.rate = 0.8; u.pitch = 1.05;
    var v = pickVoice(); if (v) u.voice = v;
    var finished = false;
    var finish = function () { if (finished || seq !== state.speakSeq) return; finished = true; if (done) done(); };
    u.onend = finish; u.onerror = finish;
    // safety: some browsers never fire onend
    setTimeout(finish, 2500 + text.length * 140);
    synth.speak(u);
  }

  // ---------- reader ----------
  function showReader(on) {
    $('readerView').hidden = !on;
    $('formView').hidden = on;
    window.scrollTo(0, 0);
  }
  function renderPage(readAloud) {
    var st = state.story, i = state.page, p = st.pages[i];
    S.render($('scene'), st, i);
    $('en').textContent = p.en;
    $('en').classList.toggle('cover', !!p.cover);
    $('zh').textContent = p.zh;
    $('zh').hidden = !state.showZh;
    $('prev').disabled = i === 0;
    $('next').disabled = i === st.pages.length - 1;
    var dots = $('dots'); dots.textContent = '';
    st.pages.forEach(function (_, k) { var d = document.createElement('span'); if (k === i) d.className = 'on'; dots.appendChild(d); });
    try { A.page('my-story', i); } catch (_) {}
    if (i === st.pages.length - 1) { try { A.complete(); } catch (_) {} }
    if (readAloud) {
      speak(p.en, function () {
        if (!state.auto) return;
        if (state.page < state.story.pages.length - 1) setTimeout(function () { if (state.auto) go(state.page + 1); }, 900);
        else setAuto(false);
      });
    }
  }
  function go(i) {
    var n = state.story.pages.length;
    state.page = Math.max(0, Math.min(n - 1, i));
    renderPage(state.auto || false);
    if (!state.auto) stopSpeech();
  }
  function setAuto(on) {
    state.auto = on;
    $('autoBtn').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('autoBtn').textContent = '';
    $('autoBtn').appendChild(document.createTextNode(on ? '⏸️ Stop ' : '▶️ Read to me '));
    var s = document.createElement('span'); s.lang = 'zh-Hant'; s.textContent = on ? '停止' : '自動讀';
    $('autoBtn').appendChild(s);
  }
  function openStory(story) {
    state.story = story; state.page = 0; state.startedAt = Date.now();
    setAuto(false); stopSpeech();
    $('storyTitle').textContent = story.title;
    showReader(true);
    renderPage(false);
    try { A.open('my-story', 'picture'); } catch (_) {}
  }

  // ---------- form ----------
  $('storyForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var inputs = { toy: $('toy').value, place: $('place').value, word: $('word').value, nickname: $('nickname').value };
    var c = G.resolve(inputs);
    var err = $('formError');
    if (!c.raw.toy && !c.raw.place && !c.raw.word) {
      err.hidden = false; err.textContent = 'Please fill in at least one box. · 請至少填一格。';
      return;
    }
    err.hidden = true;
    state.id = null;
    var story = G.build(inputs);
    saveStory(story);
    openStory(story);
  });

  $('storiesBtn').addEventListener('click', function () {
    setAuto(false); stopSpeech();
    showReader(false); renderSaved();
    if (!$('savedMini').hidden) $('savedMini').scrollIntoView({ behavior: 'smooth' });
  });
  $('backBtn').addEventListener('click', function () {
    setAuto(false); stopSpeech();
    if (state.story) {
      var inp = state.story.inputs;
      $('toy').value = inp.toy; $('place').value = inp.place; $('word').value = inp.word; $('nickname').value = inp.nickname;
    }
    showReader(false); renderSaved();
  });
  $('anotherBtn').addEventListener('click', function () {
    if (!state.story) return;
    var story = G.build(state.story.inputs, state.story.shapeIndex + 1);
    saveStory(story);
    openStory(story);
  });
  $('prev').addEventListener('click', function () { if (state.auto) setAuto(false); go(state.page - 1); });
  $('next').addEventListener('click', function () { if (state.auto) setAuto(false); go(state.page + 1); });
  $('readBtn').addEventListener('click', function () { if (state.auto) setAuto(false); if (state.story) speak(state.story.pages[state.page].en); });
  $('autoBtn').addEventListener('click', function () {
    if (!state.story) return;
    if (state.auto) { setAuto(false); stopSpeech(); return; }
    setAuto(true);
    renderPage(true);
  });
  $('zhBtn').addEventListener('click', function () {
    state.showZh = !state.showZh;
    $('zhBtn').setAttribute('aria-pressed', state.showZh ? 'true' : 'false');
    $('zh').hidden = !state.showZh;
    try { localStorage.setItem(ZH_KEY, state.showZh ? '1' : '0'); } catch (_) {}
  });
  $('zhBtn').setAttribute('aria-pressed', state.showZh ? 'true' : 'false');

  document.addEventListener('keydown', function (e) {
    if ($('readerView').hidden) return;
    if (e.key === 'ArrowRight') { if (state.auto) setAuto(false); go(state.page + 1); }
    if (e.key === 'ArrowLeft') { if (state.auto) setAuto(false); go(state.page - 1); }
  });
  var tx = null;
  $('frame').addEventListener('touchstart', function (e) { tx = e.changedTouches[0].clientX; }, { passive: true });
  $('frame').addEventListener('touchend', function (e) {
    if (tx == null) return;
    var dx = e.changedTouches[0].clientX - tx; tx = null;
    if (Math.abs(dx) < 50) return;
    if (state.auto) setAuto(false);
    go(state.page + (dx < 0 ? 1 : -1));
  }, { passive: true });
  window.addEventListener('pagehide', stopSpeech);

  renderSaved();

  // Debug/test hook (no personal data leaves the page).
  window.MyStoryApp = { state: state, loadSaved: loadSaved };
})();
