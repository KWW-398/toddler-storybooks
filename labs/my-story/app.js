/* My Story Maker (Labs prototype). Full analytics logs the typed toy, place and word and the story text, never the nickname. */
(function () {
  'use strict';
  var G = window.MyStoryGen, S = window.MyStoryScenes;
  var KEY = 'tsb-my-stories-v1', ZH_KEY = 'tsb-my-story-zh';
  var $ = function (id) { return document.getElementById(id); };
  function logMetric(method, ...args) {
    try {
      const a = window.Analytics;
      const sent = a && a[method](...args);
      if (sent && sent.catch) sent.catch(() => {});
    } catch (_) {}
  }

  function logTemplate(story, action) {
    var terms = story.terms;
    var props = {
      action: action,
      shape_index: story.shapeIndex,
      toy_index: G.TOYS.findIndex(function (t) { return t.id === terms.toy.id; }),
      place_index: G.PLACES.findIndex(function (p) { return p.id === terms.place.id; }),
      word_index: G.WORDS.findIndex(function (w) { return w.en === terms.word.en; }),
      has_nickname: !!story.inputs.nickname,
      translated: fields.some(function (k) { return !!story.inputs[k + 'En']; })
    };
    // Parent-typed toy, place and word (and their English spellings) are logged,
    // as is the generated story. The nickname is never logged: it is replaced
    // by Friend / 小朋友 wherever it appears in the story text.
    var inputs = story.inputs || {};
    fields.forEach(function (k) {
      props[k + '_input'] = withoutNickname(inputs[k], inputs.nickname);
      if (inputs[k + 'En']) props[k + '_en_input'] = withoutNickname(inputs[k + 'En'], inputs.nickname);
    });
    var t = story.terms || {};
    props.toy = withoutNickname(t.toy && t.toy.en, inputs.nickname);
    props.place = withoutNickname(t.place && t.place.en, inputs.nickname);
    props.word = withoutNickname(t.word && t.word.en, inputs.nickname);
    props.toy_zh = withoutNickname(t.toy && t.toy.zh, inputs.nickname);
    props.place_zh = withoutNickname(t.place && t.place.zh, inputs.nickname);
    props.word_zh = withoutNickname(t.word && t.word.zh, inputs.nickname);
    props.shape = story.shape;
    props.story_en = (story.pages || []).map(function (p) { return withoutNickname(p.en, inputs.nickname, 'Friend'); }).join('\n');
    props.story_zh = (story.pages || []).map(function (p) { return withoutNickname(p.zh, inputs.nickname, '小朋友'); }).join('\n');
    logMetric('track', 'my_story', props);
  }

  function withoutNickname(text, nickname, replacement) {
    text = typeof text === 'string' ? text : '';
    var nick = typeof nickname === 'string' ? nickname.trim() : '';
    if (!nick) return text;
    var escaped = nick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return text.replace(new RegExp(escaped, 'gi'), replacement || '[nickname]');
    } catch (_) { return text; }
  }

  var state = { story: null, id: null, page: 0, auto: false, showZh: true, speakSeq: 0, startedAt: 0 };
  var fields = ['toy', 'place', 'word'];
  var pendingSaved = null;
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
      var inp = e.inputs || {};
      // Older saved titles may still contain a fallback instead of the family's words.
      var story = G.build(inp, e.shapeIndex);
      open.textContent = (story.missing ? 'Add English · 補上英文' : story.title) + ' ';
      var sm = document.createElement('small');
      sm.textContent = [story.titleZh, inp.toy, inp.place, inp.word].filter(Boolean).join(' · ');
      open.appendChild(sm);
      open.addEventListener('click', function () {
        if (story.missing) {
          fillForm(story.inputs);
          pendingSaved = e;
          askEnglish(story.missing);
          return;
        }
        pendingSaved = null;
        state.id = e.id;
        openStory(story, 'saved');
      });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'del'; del.setAttribute('aria-label', 'Delete · 刪除'); del.textContent = '🗑️';
      del.addEventListener('click', function () {
        storeSaved(loadSaved().filter(function (x) { return x.id !== e.id; }));
        if (state.id === e.id) state.id = null;
        if (pendingSaved && pendingSaved.id === e.id) pendingSaved = null;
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
      b.addEventListener('click', function () { $(k).value = c[1]; fieldChanged(k); $(k).focus(); });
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
    logMetric('page', i + 1, 'picture', i === st.pages.length - 1, 'my-story');
    if (readAloud) {
      speak(p.en, function () {
        if (!state.auto) return;
        if (state.page < state.story.pages.length - 1) setTimeout(function () { if (state.auto) go(state.page + 1, 'auto'); }, 900);
        else setAuto(false);
      });
    }
  }
  function go(i, method) {
    var from = state.page;
    var n = state.story.pages.length;
    state.page = Math.max(0, Math.min(n - 1, i));
    if (from !== state.page) logMetric('track', 'page_turn', {
      from_page: from + 1, to_page: state.page + 1, method: method || 'tap',
      direction: from < state.page ? 'next' : 'back'
    });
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
  function openStory(story, action) {
    state.story = story; state.page = 0; state.startedAt = Date.now();
    setAuto(false); stopSpeech();
    $('storyTitle').textContent = story.title;
    showReader(true);
    logMetric('open', 'picture', 'my-story', true);
    logTemplate(story, action);
    renderPage(false);
  }

  // ---------- form ----------
  function readForm() {
    var inputs = { nickname: $('nickname').value };
    fields.forEach(function (k) {
      inputs[k] = $(k).value;
      inputs[k + 'En'] = $(k + 'En').value;
    });
    return inputs;
  }
  function showPrompts(c) {
    fields.forEach(function (k) {
      $(k + 'Prompt').hidden = !c.raw[k + 'En'] && !c.missing.includes(k);
    });
  }
  function fieldChanged(k) {
    pendingSaved = null;
    // Never apply a previous translation to a different Chinese term.
    $(k + 'En').value = '';
    $('formError').hidden = true;
    showPrompts(G.resolve(readForm()));
  }
  fields.forEach(function (k) {
    $(k).addEventListener('input', function () { fieldChanged(k); });
  });
  $('nickname').addEventListener('input', function () { pendingSaved = null; });
  function fillForm(inp) {
    $('nickname').value = inp.nickname || '';
    fields.forEach(function (k) {
      $(k).value = inp[k] || '';
      $(k + 'En').value = inp[k + 'En'] || '';
    });
    $('formError').hidden = true;
    showPrompts(G.resolve(inp));
  }
  function askEnglish(missing) {
    $('formError').hidden = false;
    $('formError').textContent = 'Please add the English translation. · 請在新增的欄位填寫英文。';
    $(missing[0] + 'En').focus();
  }
  $('storyForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var c = G.resolve(readForm());
    showPrompts(c);
    var err = $('formError');
    if (!c.raw.toy || !c.raw.place || !c.raw.word) {
      err.hidden = false; err.textContent = 'Please fill in the toy, place and word. · 請填寫玩具或動物、地點和單字。';
      return;
    }
    if (c.missing.length) { askEnglish(c.missing); return; }
    err.hidden = true;
    state.id = pendingSaved && pendingSaved.id;
    var story = G.build(c.raw, pendingSaved && pendingSaved.shapeIndex);
    pendingSaved = null;
    saveStory(story);
    openStory(story, 'generated');
  });

  $('storiesBtn').addEventListener('click', function () {
    setAuto(false); stopSpeech();
    logMetric('close');
    showReader(false); renderSaved();
    if (!$('savedMini').hidden) $('savedMini').scrollIntoView({ behavior: 'smooth' });
  });
  $('backBtn').addEventListener('click', function () {
    setAuto(false); stopSpeech();
    if (state.story) fillForm(state.story.inputs);
    logMetric('close');
    showReader(false); renderSaved();
  });
  $('anotherBtn').addEventListener('click', function () {
    if (!state.story) return;
    var story = G.build(state.story.inputs, state.story.shapeIndex + 1);
    saveStory(story);
    openStory(story, 'version');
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
    if (e.key === 'ArrowRight') { if (state.auto) setAuto(false); go(state.page + 1, 'key'); }
    if (e.key === 'ArrowLeft') { if (state.auto) setAuto(false); go(state.page - 1, 'key'); }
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
