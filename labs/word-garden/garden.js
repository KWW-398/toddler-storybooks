(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'wordGarden.v1', OFF = 'wordGarden.off';
  var demo = new URLSearchParams(location.search).get('demo') === '1';
  var PAGE_SIZE = 16, pageIndex = 0;
  var NS = 'http://www.w3.org/2000/svg';
  var colors = [
    ['#f58da5', '#ffd1dc'], ['#ffc94d', '#fff0ad'], ['#b49ae5', '#e2d6fa'],
    ['#ff9f68', '#ffd8b8'], ['#72bce5', '#c9eafa'], ['#f7f4e8', '#ffffff']
  ];
  function makeDemo() {
    var now = Date.now(), old = now - 3 * 86400000;
    var data = [
      ['apple', 5, 1, false], ['car', 3, 2, false], ['duck', 1, 1, true], ['clap', 4, 1, false],
      ['banana', 2, 3, false], ['jump', 6, 1, false], ['hello', 2, 2, true], ['water', 3, 1, false]
    ];
    var list = [];
    data.forEach(function (d) {
      for (var i = 0; i < d[1]; i++) list.push({word:d[0], pass_try:d[2], outcome:'matched', t:d[3] ? now : old});
    });
    return list;
  }
  var demoData = demo ? makeDemo() : [];

  function disabled() {
    try {
      var v = localStorage.getItem(OFF);
      return v !== null && v !== '' && v !== '0' && v !== 'false';
    } catch (_) { return false; }
  }
  function read() {
    if (demo) return demoData;
    try {
      var data = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (_) { return []; }
  }
  function normalize(w) {
    return w.trim().toLowerCase().replace(/[’]/g, "'").replace(/^[\s.,!?;:]+|[\s.,!?;:]+$/g, '').replace(/\s+/g, ' ');
  }
  function isToday(t) {
    var d = new Date(t), n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }
  function group(list) {
    var map = new Map();
    list.forEach(function (e) {
      if (!e || typeof e.word !== 'string') return;
      // Older rows have no outcome. Keep their practice history without
      // attributing a first-try speech match to them.
      if (e.outcome && e.outcome !== 'matched' && e.outcome !== 'sound-attempt') return;
      var key = normalize(e.word);
      if (!key) return;
      var t = Number(e.t) || 0;
      var w = map.get(key);
      if (!w) {
        w = {key:key, word:e.word.trim(), count:0, initial:t};
        map.set(key, w);
      }
      w.count++;
      if (!w.ordered || t < w.initial) { w.firstMatch = e.outcome === 'matched' && Number(e.pass_try) === 1; w.ordered = true; }
      if (t < w.initial) w.initial = t;
    });
    return Array.from(map.values());
  }
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function sparkle(parent, x, y, size, fill, cls) {
    var outer = el('g', {transform:'translate(' + x + ' ' + y + ')'}, parent);
    var g = el('g', cls ? {'class':cls} : {}, outer);
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var r = i % 2 ? size * .45 : size;
      var a = -Math.PI / 2 + i * Math.PI / 5;
      pts.push((Math.cos(a) * r).toFixed(2) + ',' + (Math.sin(a) * r).toFixed(2));
    }
    el('polygon', {points:pts.join(' '), fill:fill, stroke:'#fff9dc', 'stroke-width':2, 'stroke-linejoin':'round'}, g);
  }
  function bloom(parent, x, y, size, kind, color, face) {
    var g = el('g', {transform:'translate(' + x + ' ' + y + ') scale(' + size + ')'}, parent);
    if (kind === 1) {
      el('path', {d:'M-30 -25Q-30 30 0 31Q30 30 30 -25L15 -12L0 -34L-15 -12Z', fill:color[0], stroke:color[0], 'stroke-width':5, 'stroke-linejoin':'round'}, g);
      el('path', {d:'M-12 -12Q-10 22 8 28', fill:'none', stroke:color[1], 'stroke-width':5, 'stroke-linecap':'round'}, g);
    } else {
      var n = kind === 3 ? 10 : 6;
      for (var i = 0; i < n; i++) {
        var p = el('g', {transform:'rotate(' + (i * 360 / n) + ')'}, g);
        el('ellipse', {cx:0, cy:-23, rx:kind === 3 ? 10 : 16, ry:kind === 3 ? 22 : 23, fill:color[0]}, p);
        el('ellipse', {cx:-3, cy:-28, rx:4, ry:10, fill:color[1], opacity:.75}, p);
      }
      el('circle', {cx:0, cy:0, r:face ? 23 : 17, fill:kind === 0 ? '#ffe58b' : '#ffe38a', stroke:'#edbd55', 'stroke-width':2}, g);
    }
    if (face) {
      el('circle', {cx:-7, cy:-3, r:2.8, fill:'#533824'}, g);
      el('circle', {cx:7, cy:-3, r:2.8, fill:'#533824'}, g);
      el('path', {d:'M-7 4Q0 12 7 4', fill:'none', stroke:'#533824', 'stroke-width':2.8, 'stroke-linecap':'round'}, g);
    }
  }
  function plantSvg(w) {
    var h = hash(w.key), color = colors[h % colors.length], kind = (h >>> 3) % 4;
    // Avoid very pale flowers: use a warm pink instead.
    if ((h % colors.length) === 5) color = ['#f3a0d0', '#ffe0f1'];
    var level = Math.min(w.count, 5);
    var scale = [.0, .63, .78, .9, 1, 1.08][level];
    var svg = el('svg', {viewBox:'0 0 200 200', 'class':'art', 'aria-hidden':'true', focusable:'false'});
    el('ellipse', {cx:100, cy:190, rx:39 + level * 4, ry:8, fill:'#78ad54', opacity:.65}, svg);
    el('path', {d:'M61 190q-5-13-12-16m55 16q8-15 17-17m-5 17q15-5 19-10', stroke:'#4d9144', fill:'none', 'stroke-width':4, 'stroke-linecap':'round'}, svg);
    var sway = el('g', {'class':'sway'}, svg);
    sway.style.animationDelay = '-' + (h % 30) / 10 + 's';
    var top = 112 - level * 10;
    if (level >= 3) {
      el('path', {d:'M100 181Q139 145 151 111', fill:'none', stroke:'#3e853d', 'stroke-width':6, 'stroke-linecap':'round'}, sway);
      bloom(sway, 151, 108, .43, 0, color, false);
    }
    if (level >= 5) {
      el('path', {d:'M100 185Q57 151 46 119', fill:'none', stroke:'#3e853d', 'stroke-width':6, 'stroke-linecap':'round'}, sway);
      bloom(sway, 46, 115, .43, 0, color, false);
    }
    el('path', {d:'M100 190Q94 ' + ((190 + top) / 2) + ' 100 ' + (kind === 2 ? 150 : top), fill:'none', stroke:'#387e3b', 'stroke-width':8, 'stroke-linecap':'round'}, sway);
    el('path', {d:'M98 168Q66 169 62 139Q91 137 98 168Z', fill:'#438f40'}, sway);
    el('path', {d:'M99 151Q129 150 137 130Q108 124 99 151Z', fill:'#55a347'}, sway);
    if (kind === 2) {
      // A little leafy berry bush for variety.
      var bush = el('g', {transform:'translate(100 190) scale(' + scale + ') translate(-100 -190)'}, sway);
      el('path', {d:'M100 112C44 93 40 181 75 181C83 193 121 193 130 180C164 175 151 100 100 112Z', fill:'#45964b'}, bush);
      el('path', {d:'M100 113C77 72 124 62 120 100C143 83 151 113 130 124Z', fill:'#65ac50'}, bush);
      [[66,139],[132,137],[83,173],[121,173]].forEach(function (p) {
        el('circle', {cx:p[0], cy:p[1], r:8, fill:'#ef786f'}, bush);
        el('circle', {cx:p[0]-2, cy:p[1]-2, r:2, fill:'#ffd6bc'}, bush);
      });
      bloom(bush, 100, 112, .72, 0, color, true);
    } else {
      bloom(sway, 100, top, scale, kind, color, true);
    }
    if (w.firstMatch) sparkle(svg, 39, 43, 17, '#ffd23f');
    if (isToday(w.initial)) {
      sparkle(svg, 169, 43, 16, '#fff4a3', 'today');
      sparkle(svg, 181, 73, 8, '#ffffff', 'today');
      sparkle(svg, 145, 20, 8, '#ffffff', 'today');
    }
    return svg;
  }

  var active = null;
  function speak(w, button) {
    var status = $('speech-status');
    if (active) active.classList.remove('speaking');
    active = button;
    void button.offsetWidth;
    button.classList.add('speaking');
    setTimeout(function () { button.classList.remove('speaking'); }, 1400);
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      status.textContent = w.word + ' · Speech is unavailable in this browser. 這個瀏覽器無法播放語音。';
      return;
    }
    try {
      var synth = window.speechSynthesis;
      synth.cancel();
      var u = new SpeechSynthesisUtterance(w.word);
      u.lang = 'en-US';
      u.rate = .85;
      u.pitch = 1.1;
      var voices = synth.getVoices();
      var voice = voices.find(function (v) { return v.lang.toLowerCase() === 'en-us'; }) ||
        voices.find(function (v) { return v.lang.toLowerCase().indexOf('en') === 0; });
      if (voice) u.voice = voice;
      u.onerror = function (e) {
        if (e.error === 'canceled' || e.error === 'interrupted') return;
        status.textContent = w.word + ' · Could not play speech. 無法播放語音。';
      };
      status.textContent = '🔊 ' + w.word;
      synth.speak(u);
    } catch (_) {
      status.textContent = w.word + ' · Could not play speech. 無法播放語音。';
    }
  }

  function render() {
    var words = group(read());
    var pages = Math.max(1, Math.ceil(words.length / PAGE_SIZE));
    pageIndex = Math.min(pageIndex, pages - 1);
    var plants = $('plants');
    plants.replaceChildren();
    active = null;
    if (!words.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML = '<svg viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="91" rx="37" ry="7" fill="#a77b50"/><path d="M60 90V49" stroke="#438f40" stroke-width="7" stroke-linecap="round"/><path d="M60 63C29 65 24 36 27 34C52 32 62 46 60 63Z" fill="#65ac50"/><path d="M60 51C62 25 87 20 94 23C94 45 80 55 60 51Z" fill="#438f40"/></svg><h2>Your garden is waiting!</h2><p>Say a word in a story to grow your first flower.<br><span lang="zh-Hant">在故事裡說出單字，種下你的第一朵花吧！</span></p><a href="../../">Choose a story · <span lang="zh-Hant">選一個故事</span></a>';
      plants.appendChild(empty);
    }
    words.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE).forEach(function (w, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'plant';
      b.dataset.word = w.key;
      b.dataset.count = String(w.count);
      b.style.animationDelay = Math.min(i * 45, 500) + 'ms';
      var today = isToday(w.initial);
      b.setAttribute('aria-label', 'Say ' + w.word + '. ' + w.count + (w.count === 1 ? ' practice turn' : ' practice turns') +
        (w.firstMatch ? '. First-try star' : '') + (today ? '. New today' : ''));
      b.appendChild(plantSvg(w));
      var label = document.createElement('span');
      label.className = 'label';
      label.textContent = w.word;
      if (today) {
        var tag = document.createElement('span');
        tag.className = 'today-tag';
        tag.textContent = '✨ New today';
        label.appendChild(tag);
      }
      b.appendChild(label);
      b.addEventListener('click', function () { speak(w, b); });
      plants.appendChild(b);
    });
    $('pager').hidden = pages <= 1;
    $('prev').disabled = pageIndex === 0;
    $('next').disabled = pageIndex >= pages - 1;
    $('page-label').textContent = (pageIndex + 1) + ' / ' + pages;

    $('stat-words').textContent = String(words.length);
    $('stat-first').textContent = String(words.filter(function (w) { return w.firstMatch; }).length);
    var most = null;
    words.forEach(function (w) { if (!most || w.count > most.count) most = w; });
    $('stat-most').textContent = most ? most.word : '—';
    $('stat-most-count').textContent = most ? most.count + (most.count === 1 ? ' time · ' : ' times · ') + most.count + ' 次' : '';
    $('reset').disabled = !words.length;
    try {
      if (!demo && localStorage.getItem('wordGarden.turns.v1')) $('reset').disabled = false;
    } catch (_) {}

    var ul = $('word-list');
    ul.replaceChildren();
    words.slice().sort(function (a, b) { return b.count - a.count; }).forEach(function (w) {
      var li = document.createElement('li'), title = document.createElement('strong'), info = document.createElement('small');
      title.textContent = w.word + (w.firstMatch ? ' ★' : '');
      info.textContent = w.count + (w.count === 1 ? ' time' : ' times') + ' · ' + w.count + ' 次';
      li.append(title, info);
      ul.appendChild(li);
    });
    $('word-details').hidden = !words.length;
    $('collect').checked = !disabled();
    $('collect').disabled = demo;
  }

  $('demo').hidden = !demo;
  $('demo-link-wrap').hidden = demo;
  $('prev').addEventListener('click', function () { pageIndex = Math.max(0, pageIndex - 1); render(); });
  $('next').addEventListener('click', function () { pageIndex++; render(); $('garden').scrollIntoView({block:'start'}); });
  $('reset').addEventListener('click', function () {
    var message = demo
      ? 'Clear this demo garden? Your saved words will stay.\n要清除示範花園嗎？你儲存的單字不會受到影響。'
      : 'Reset your garden and remove all saved words on this device?\n要重設花園並刪除這個裝置上所有儲存的單字嗎？';
    if (!window.confirm(message)) return;
    try {
      if (demo) demoData = [];
      else {
        localStorage.removeItem(KEY);
        localStorage.removeItem('wordGarden.turns.v1');
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      pageIndex = 0;
      $('speech-status').textContent = '';
      $('notice').textContent = 'Garden reset. 花園已重設。';
      render();
    } catch (_) {
      $('notice').textContent = 'Could not reset the garden. 無法重設花園。';
    }
  });
  $('collect').addEventListener('change', function () {
    if (demo) return;
    try {
      if (this.checked) localStorage.removeItem(OFF);
      else localStorage.setItem(OFF, '1');
      $('notice').textContent = this.checked ? 'New words will grow here. 新單字會記錄在這裡。' :
        'The garden is paused. Saved words are kept. 花園已暫停記錄，已儲存的單字仍會保留。';
    } catch (_) {
      $('notice').textContent = 'Could not save this setting. 無法儲存設定。';
    }
    this.checked = !disabled();
  });
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === KEY || e.key === OFF) render();
  });
  window.addEventListener('wordgardenchange', render);
  window.addEventListener('pageshow', function (e) { if (e.persisted) render(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
  render();
})();