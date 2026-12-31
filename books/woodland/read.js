(() => {
  'use strict';
  function usage(method, ...args) {
    try { window.Analytics?.[method]?.(...args); } catch (_) {}
  }
  const byId = id => document.getElementById(id);
  const show = (id, text) => byId(id).textContent = text;
  const stories = window.WOODLAND, slugs = Object.keys(stories);
  const requested = new URLSearchParams(location.search).get('story');
  const slug = slugs.includes(requested) ? requested : slugs[0];
  const order = slugs.indexOf(slug), story = stories[slug], pages = story.pages;
  const imageAt = index => 'img/' + slug + '-' + (index + 1) + '.webp';
  const reader = byId('reader'), picker = byId('chooser'), mic = window.PicnicMic;
  const chinese = byId('chinese'), language = byId('lang'), scene = byId('scene');
  const mandarin = () => language.value === 'zh-TW';
  let reading = false, listening = false, ready = false, ended = false;
  let page = 0, answered = false, turn = 0, resumeAfterPicker = false;
  let noteTimer, micTimer, restartWithMic = false;
  const root = document.documentElement;
  let fullscreenUI;
  reader.classList.add('tools');
  import('../../assets/fullscreen.js?v=4').then(ui => {
    fullscreenUI = ui.installFullscreen(null, null, () => tools(), {
      button: byId('full'), surface: reader, picture: scene, preserveSurface: true,
      onPrev: () => byId('back').click(),
      onNext: () => byId('next').click(),
      ignoreClick: e => ended || picker.open || !!e.target.closest('#end')
    });
  });
  function saveSettings() {
    try {
      localStorage.setItem('woodland.reader', JSON.stringify({zh: chinese.checked, lang: language.value}));
    } catch (_) {}
  }
  function translate() {
    reader.classList.toggle('bilingual', chinese.checked);
    byId('zh').setAttribute('aria-pressed', String(chinese.checked));
  }
  try {
    const settings = JSON.parse(localStorage.getItem('woodland.reader') || '{}');
    if (settings.lang === 'zh-TW') language.value = settings.lang;
    chinese.checked = !!settings.zh;
  } catch (_) {}
  function guidance() {
    if (!mic?.supported) return;
    byId('guidance').innerHTML = mandarin()
      ? '請家長朗讀。說 <b>「下一頁」</b> 即可翻頁。'
      : 'You read aloud. Say <b>“next”</b> to turn the page. Use the full-screen button to enlarge the picture.';
  }
  language.onchange = () => { saveSettings(); guidance(); usage('track', 'settings_change', { key: 'language', value: language.value }); };
  guidance();
  chinese.onchange = () => { translate(); saveSettings(); usage('track', 'settings_change', { key: 'chinese', value: chinese.checked }); };
  translate();

  document.title = story.title + ' · ' + story.zh;
  root.style.setProperty('--color', story.color);
  byId('hero').src = imageAt(0);
  byId('hero').alt = pages[0].alt;
  show('title', story.title);
  show('sequence', 'Woodland Friends  ·  ' + (order + 2) + ' of ' + (slugs.length + 1));
  show('zh-title', story.zh);
  for (const id of ['focus', 'focusZh', 'tip', 'tipZh']) show(id, story[id]);
  const [keyword, meaning, cue, cueZh] = story.song;
  show('song', 'From the song · ' + keyword + '  ' + meaning);
  show('cue', cue);
  show('cueZh', cueZh);
  const following = slugs[order + 1], another = byId('another');
  if (following) {
    another.href = '?story=' + following;
    another.querySelector('strong').textContent = stories[following].title;
  } else {
    another.href = '../bunnys-picnic-rescue/';
    another.querySelector('span').textContent = 'First story · With narration';
    another.querySelector('strong').textContent = 'Bunny’s Picnic Rescue';
  }
  if (!mic?.supported) {
    byId('start').hidden = true;
    byId('mic').hidden = true;
    byId('noMic').classList.add('primary');
    language.parentElement.hidden = true;
    document.querySelector('.blurb').textContent = 'Read aloud and tap an answer.';
    show('privacy', 'Speech recognition is unavailable in this browser. You can still read every page by touch. 目前可點選操作。');
  }

  function tools() {
    reader.classList.toggle('tools', !(fullscreenUI && fullscreenUI.isActive()));
  }
  function notice(text) {
    clearTimeout(noteTimer);
    show('notice', text);
    byId('notice').hidden = !text;
    if (text) noteTimer = setTimeout(() => notice(''), 3700);
  }
  function status() {
    byId('mic').setAttribute('aria-pressed', String(listening));
    byId('mic').setAttribute('aria-label', listening ? 'Turn microphone off' : 'Turn microphone on');
    const label = ready ? (mandarin() ? '聆聽中' : 'Listening') : listening ? (mandarin() ? '連線中' : 'Starting') : 'Off';
    show('micState', label);
    show('listenText', label);
    byId('badge').hidden = !listening;
  }
  function stop() {
    clearTimeout(micTimer);
    listening = ready = false;
    mic?.stop();
    status();
  }
  function listen() {
    if (!reading || ended || picker.open || document.hidden || !mic?.supported) return;
    clearTimeout(micTimer);
    listening = true;
    status();
    const currentPage = pages[page], currentTurn = turn;
    const forgiving = window.StoryVoice && !answered && currentPage.answers.length ? {
      choices: currentPage.answers.map(a => ({label:a.answer, zh:a.zh, synonyms:(a.words||[]).concat(a.zh?[a.zh]:[])})),
      // The parent reads these stories aloud, so give the family more time between turns.
      settings: {silenceTimeoutMs: Math.max(window.RetryFlow.loadSettings().silenceTimeoutMs || 6500, 10000)},
      modelText: currentPage.answers.length === 1 ? currentPage.answers[0].answer :
        currentPage.answers.map(a => a.answer).join(' Or: '),
      reject(texts) {
        const t = String(texts[0] || '').toLowerCase();
        if (/\b(?:or|either)\b/.test(t) || t.includes('還是')) return true;
        return false;
      },
      exact(text) {
        return currentPage.answers.findIndex(a => mic.match(text,a) === 'answer');
      },
      command(texts) {
        const first = texts[0] || '';
        const action = /^(?:collection|go to collection|回系列|系列)[.!。]?$/i.test(first) ? 'collection' : mic.match(first);
        if (!action) return null;
        return () => {
          if (action === 'home' || action === 'collection') leave(action);
          else if (action === 'next') move(1, 'voice');
          else if (action === 'back') move(-1, 'voice');
          else if (action === 'again') render(page);
          else if (action === 'start') render(0, 'voice', 'restart');
          else if (action === 'off' || action === 'pause') { stop(); tools(); }
        };
      },
      choose(res) {
        if (turn !== currentTurn) return;
        listening = false;
        reply(currentPage.answers[res.choiceIndex] || currentPage.answers[0]);
        // reply() restarts listening only if it was listening; resume command listening here.
        if (!listening && reading && !ended) listen();
      }
    } : null;
    mic.start({
      lang:language.value,
      pageNavigation: {count: pages.length, go: number => render(number - 1, 'voice', 'jump')},
      forgiving,
      position:'top',
      onReady: () => { ready = true; status(); },
      onError: reason => {
        stop();
        tools();
        notice(mandarin() ? '語音暫停，請改用點選。' : reason + '. Tap to keep reading.');
      },
      onInput: phrases => {
        if (!listening || !reading || ended || picker.open) return false;
        const first = phrases[0];
        const action = /^(?:collection|go to collection|回系列|系列)[.!。]?$/i.test(first) ? 'collection' : mic.match(first);
        if (action) {
          if (action === 'home' || action === 'collection') leave(action);
          else if (action === 'next') move(1, 'voice');
          else if (action === 'back') move(-1, 'voice');
          else if (action === 'again') render(page);
          else if (action === 'start') render(0, 'voice', 'restart');
          else if (action === 'off' || action === 'pause') { stop(); tools(); }
          return true;
        }
        // A word from a longer sentence does not count as a choice.
        if (!answered) {
          for (const phrase of phrases) {
            const choice = pages[page].answers.find(a => mic.match(phrase,a) === 'answer');
            if (choice) { reply(choice); return true; }
          }
        }
        return false;
      }
    });
  }
  // Discard pending partial input before switching pictures or showing a reply.
  function freshInput() {
    if (!listening) return;
    mic.stop();
    clearTimeout(micTimer);
    micTimer = setTimeout(listen, 135);
  }
  function reply(option) {
    if (answered || ended || !pages[page].answers.includes(option)) return;
    answered = true;
    byId('answers').replaceChildren();
    show('childLine', option.answer);
    byId('childLine').hidden = false;
    show('line', option.reply);
    show('translation', option.responseZh);
    freshInput();
    tools();
  }
  function render(index, method, direction) {
    if (index >= pages.length) {
      restartWithMic = listening;
      byId('restart').querySelector('use').setAttribute('href', listening ? '#i-mic' : '#i-again');
      stop();
      ended = true;
      usage('complete');
      byId('end').hidden = false;
      byId('restart').focus({preventScroll:true});
      return;
    }
    const next = Math.max(0, index);
    if (reading && method && (next !== page || direction === 'restart')) {
      usage('track', 'page_turn', { from_page:page + 1, to_page:next + 1, method,
        direction:direction || (next < page ? 'back' : 'next') });
      if (direction === 'restart') usage('open', 'picture', 'woodland-' + slug, true);
    }
    page = next;
    ended = false;
    answered = false;
    turn++;
    const currentTurn = turn, current = pages[page];
    byId('end').hidden = true;
    scene.alt = current.alt;
    scene.src = imageAt(page);
    show('count', (page + 1) + ' / ' + pages.length);
    if (reading) usage('page', page + 1, 'picture', false, 'woodland-' + slug);
    byId('meter').firstElementChild.style.width = (page + 1) * 100 / pages.length + '%';
    byId('back').disabled = page === 0;
    byId('next').querySelector('span').textContent = page === pages.length - 1 ? 'Finish' : 'Next';
    byId('childLine').hidden = true;
    show('line', current.text);
    show('translation', current.zh);
    byId('answers').replaceChildren(...current.answers.map(option => {
      const button = document.createElement('button');
      button.textContent = option.answer;
      const hint = document.createElement('small');
      hint.textContent = option.zh;
      hint.lang = 'zh-Hant';
      hint.className = 'tw';
      button.append(hint);
      button.onclick = () => { if (turn === currentTurn) reply(option); };
      return button;
    }));
    if (page + 1 < pages.length) new Image().src = imageAt(page + 1);
    freshInput();
    if (reader.classList.contains('tools')) tools();
  }
  function move(step, method = 'tap') { render(page + step, method); }
  function begin(withMic, restart = false) {
    if (!reading) {
      reading = true;
      byId('cover').hidden = true;
      reader.hidden = false;
      document.body.classList.add('reading');
    }
    notice('');
    tools();
    if (restart) render(0, 'tap', 'restart'); else render(0);
    if (withMic) listen();
    else { stop(); tools(); }
  }
  function leave(where) {
    stop();
    if (where === 'collection') location.assign(byId('collection').href);
    else location.assign('../../');
  }
  function cover() {
    usage('close');
    resumeAfterPicker = false;
    reading = false;
    stop();
    picker.close();
    if (fullscreenUI) fullscreenUI.showControls();
    reader.hidden = true;
    byId('cover').hidden = false;
    document.body.classList.remove('reading');
    window.scrollTo(0,0);
  }
  function choosePage() {
    resumeAfterPicker = listening;
    stop();
    const list = byId('list');
    list.replaceChildren(...pages.map((item, i) => {
      const b = document.createElement('button'), n = document.createElement('span'), im = new Image();
      im.alt = item.alt;
      im.src = imageAt(i);
      n.textContent = i + 1;
      b.append(im, n);
      b.setAttribute('aria-current', String(i === page));
      b.onclick = () => { render(i, 'tap', 'jump'); picker.close(); };
      return b;
    }));
    picker.showModal();
  }
  picker.onclose = () => {
    if (!reading) return;
    if (resumeAfterPicker) listen();
    resumeAfterPicker = false;
    tools();
  };
  byId('start').onclick = () => { if (window.StoryVoice) window.StoryVoice.unlock(); begin(true); };
  byId('mic').addEventListener('click', () => { if (window.StoryVoice && !listening) window.StoryVoice.unlock(); }, true);
  byId('noMic').onclick = () => begin(false);
  byId('restart').onclick = () => begin(restartWithMic, true);
  byId('back').onclick = () => move(-1);
  byId('next').onclick = () => move(1);
  byId('again').onclick = () => render(page);
  byId('home').onclick = () => leave('home');
  byId('pages').onclick = choosePage;
  byId('close').onclick = () => picker.close();
  byId('toCover').onclick = cover;
  byId('zh').onclick = () => { chinese.checked = !chinese.checked; chinese.onchange(); tools(); };
  byId('mic').onclick = () => { notice(''); if (listening) stop(); else listen(); tools(); usage('track', 'settings_change', { key: 'listening', value: listening ? 'on' : 'off' }); };

  let origin;
  reader.addEventListener('pointerdown', e => {
    origin = null;
    if (fullscreenUI?.isActive()) return;
    if (e.target.closest('button, a, #end')) return;
    origin = { x:e.clientX, y:e.clientY };
  });
  reader.addEventListener('pointerup', e => {
    if (!origin || ended) return;
    const dx = e.clientX - origin.x, dy = e.clientY - origin.y;
    origin = null;
    if (Math.abs(dx) > Math.max(52, Math.abs(dy)*1.6)) {
      move(dx < 0 ? 1 : -1);
    }
  });
  document.addEventListener('keydown', e => {
    if (!reading || picker.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (fullscreenUI && fullscreenUI.isActive()) fullscreenUI.showControls();
      else cover();
      return;
    }
    if (ended) return;
    if (e.key === 'ArrowRight') move(1, 'key');
    if (e.key === 'ArrowLeft') move(-1, 'key');
    if (e.key === 'Tab') tools();
    if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); tools(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resumeAfterPicker = false; stop(); }
    else if (reading && !ended) tools();
  });
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', e => { if (e.persisted && reading && !ended) tools(); });
})();
