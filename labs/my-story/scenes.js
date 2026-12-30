/* Cheerful SVG scene compositions for personal mini-stories. No images, no network. */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function emoji(parent, ch, x, y, size, extra) {
    var t = el('text', { x: x, y: y, 'font-size': size, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-family': '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif' }, parent);
    if (extra) for (var k in extra) t.setAttribute(k, extra[k]);
    t.textContent = ch;
    return t;
  }
  function cloud(p, x, y, s) {
    var g = el('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + s + ')', fill: '#ffffff', opacity: 0.9 }, p);
    el('ellipse', { cx: 0, cy: 0, rx: 34, ry: 18 }, g);
    el('ellipse', { cx: 24, cy: -10, rx: 24, ry: 18 }, g);
    el('ellipse', { cx: -24, cy: -4, rx: 20, ry: 14 }, g);
  }
  function sun(p, x, y) {
    var g = el('g', { stroke: '#f2a51a', 'stroke-width': 5, 'stroke-linecap': 'round' }, p);
    for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; el('line', { x1: x + Math.cos(a) * 40, y1: y + Math.sin(a) * 40, x2: x + Math.cos(a) * 54, y2: y + Math.sin(a) * 54 }, g); }
    el('circle', { cx: x, cy: y, r: 30, fill: '#ffd24a', stroke: 'none' }, g);
  }
  function tree(p, x, y, s) {
    var g = el('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + s + ')' }, p);
    el('rect', { x: -8, y: -40, width: 16, height: 60, rx: 5, fill: '#9a6234' }, g);
    el('circle', { cx: 0, cy: -70, r: 40, fill: '#5cb85c' }, g);
    el('circle', { cx: -28, cy: -48, r: 28, fill: '#6cc46c' }, g);
    el('circle', { cx: 28, cy: -48, r: 28, fill: '#4fae55' }, g);
  }
  function sky(p, top, bottom) {
    var id = 'sky' + Math.random().toString(36).slice(2, 8);
    var lg = el('linearGradient', { id: id, x1: 0, y1: 0, x2: 0, y2: 1 }, el('defs', {}, p));
    el('stop', { offset: 0, 'stop-color': top }, lg);
    el('stop', { offset: 1, 'stop-color': bottom }, lg);
    el('rect', { x: 0, y: 0, width: 800, height: 500, fill: 'url(#' + id + ')' }, p);
  }

  var BG = {
    park: function (p) {
      sky(p, '#9fdcff', '#e3f6ff'); sun(p, 700, 80); cloud(p, 180, 80, 1); cloud(p, 450, 60, 0.7);
      el('ellipse', { cx: 200, cy: 380, rx: 420, ry: 120, fill: '#8fd36b' }, p);
      el('ellipse', { cx: 650, cy: 370, rx: 380, ry: 110, fill: '#7cc85e' }, p);
      el('rect', { x: 0, y: 380, width: 800, height: 120, fill: '#74c157' }, p);
      tree(p, 90, 380, 1.1); tree(p, 720, 370, 0.9);
      el('path', { d: 'M330 500 Q380 420 420 380 L470 380 Q470 440 520 500Z', fill: '#e8d3a2' }, p);
      emoji(p, '🌼', 640, 440, 34); emoji(p, '🌷', 170, 450, 34);
    },
    playground: function (p) {
      BG.park(p);
      el('path', { d: 'M560 380 L600 250 L640 380', stroke: '#e0554f', 'stroke-width': 8, fill: 'none' }, p);
      el('path', { d: 'M600 250 L720 370', stroke: '#f2c14e', 'stroke-width': 14, 'stroke-linecap': 'round' }, p);
    },
    beach: function (p) {
      sky(p, '#8fd3ff', '#dff4ff'); sun(p, 110, 80); cloud(p, 520, 70, 0.9);
      el('rect', { x: 0, y: 230, width: 800, height: 150, fill: '#3aa7e0' }, p);
      el('path', { d: 'M0 250 q40 -12 80 0 t80 0 t80 0 t80 0 t80 0 t80 0 t80 0 t80 0 t80 0 t80 0', stroke: '#bfe9ff', 'stroke-width': 5, fill: 'none' }, p);
      el('path', { d: 'M0 360 Q400 320 800 360 L800 500 L0 500Z', fill: '#f6e1a6' }, p);
      emoji(p, '⛱️', 690, 330, 80); emoji(p, '🐚', 120, 450, 36);
    },
    zoo: function (p) {
      sky(p, '#a6e0ff', '#e8f8ff'); sun(p, 700, 80); cloud(p, 220, 70, 0.9);
      el('rect', { x: 0, y: 360, width: 800, height: 140, fill: '#86cc63' }, p);
      tree(p, 720, 370, 1);
      for (var x = 20; x < 800; x += 60) el('rect', { x: x, y: 250, width: 10, height: 120, rx: 4, fill: '#c58b52' }, p);
      el('rect', { x: 0, y: 275, width: 800, height: 10, fill: '#b57a44' }, p);
      el('rect', { x: 0, y: 330, width: 800, height: 10, fill: '#b57a44' }, p);
      emoji(p, '🦒', 640, 215, 90);
    },
    grandma: function (p) {
      el('rect', { x: 0, y: 0, width: 800, height: 500, fill: '#ffe9c9' }, p);
      el('rect', { x: 0, y: 390, width: 800, height: 110, fill: '#d9a066' }, p);
      el('rect', { x: 520, y: 60, width: 200, height: 160, rx: 10, fill: '#bfe6ff', stroke: '#ffffff', 'stroke-width': 10 }, p);
      el('line', { x1: 620, y1: 60, x2: 620, y2: 220, stroke: '#fff', 'stroke-width': 8 }, p);
      el('line', { x1: 520, y1: 140, x2: 720, y2: 140, stroke: '#fff', 'stroke-width': 8 }, p);
      el('rect', { x: 60, y: 300, width: 260, height: 100, rx: 24, fill: '#e98b8b' }, p);
      el('rect', { x: 80, y: 270, width: 220, height: 60, rx: 20, fill: '#f2a3a3' }, p);
      emoji(p, '🖼️', 380, 130, 70);
    },
    bus: function (p) {
      el('rect', { x: 0, y: 0, width: 800, height: 500, fill: '#fff1cf' }, p);
      el('rect', { x: 0, y: 400, width: 800, height: 100, fill: '#8d99ae' }, p);
      [[60, 300], [420, 300]].forEach(function (w) {
        el('rect', { x: w[0], y: 50, width: w[1], height: 190, rx: 18, fill: '#a9ddff', stroke: '#5b6b7c', 'stroke-width': 10 }, p);
      });
      emoji(p, '🌳', 200, 150, 70); emoji(p, '🏠', 560, 150, 70);
      el('rect', { x: 40, y: 330, width: 720, height: 26, rx: 10, fill: '#f2b33d' }, p);
    },
    train: function (p) { BG.bus(p); },
    library: function (p) {
      el('rect', { x: 0, y: 0, width: 800, height: 500, fill: '#f3ead7' }, p);
      el('rect', { x: 0, y: 410, width: 800, height: 90, fill: '#c89b6a' }, p);
      [60, 230].forEach(function (y) {
        el('rect', { x: 40, y: y + 110, width: 720, height: 14, fill: '#9c6b3f' }, p);
        var colors = ['#e76f51', '#2a9d8f', '#e9c46a', '#6a8fd8', '#b56576', '#8ab17d'];
        for (var x = 60, i = 0; x < 740; x += 34, i++) el('rect', { x: x, y: y + 20 + (i % 3) * 6, width: 26, height: 90 - (i % 3) * 6, rx: 3, fill: colors[i % colors.length] }, p);
      });
    },
    supermarket: function (p) {
      el('rect', { x: 0, y: 0, width: 800, height: 500, fill: '#eaf7ff' }, p);
      el('rect', { x: 0, y: 410, width: 800, height: 90, fill: '#d6dbe0' }, p);
      el('rect', { x: 40, y: 120, width: 720, height: 14, fill: '#b0b8c1' }, p);
      el('rect', { x: 40, y: 270, width: 720, height: 14, fill: '#b0b8c1' }, p);
      ['🍎', '🥕', '🍞', '🧃', '🍌', '🧀'].forEach(function (e, i) { emoji(p, e, 100 + i * 120, 85, 56); });
      ['🥛', '🍪', '🍇', '🥚', '🍊', '🥦'].forEach(function (e, i) { emoji(p, e, 100 + i * 120, 235, 56); });
    },
    pool: function (p) {
      sky(p, '#9fdcff', '#e3f6ff'); sun(p, 700, 80);
      el('rect', { x: 0, y: 300, width: 800, height: 200, fill: '#f3e3b8' }, p);
      el('rect', { x: 80, y: 330, width: 640, height: 140, rx: 40, fill: '#3fb6e8', stroke: '#ffffff', 'stroke-width': 10 }, p);
      el('path', { d: 'M120 380 q30 -12 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0', stroke: '#bfeeff', 'stroke-width': 5, fill: 'none' }, p);
      emoji(p, '🛟', 90, 300, 60);
    },
    farm: function (p) {
      sky(p, '#a6e0ff', '#e8f8ff'); sun(p, 700, 80); cloud(p, 200, 70, 0.9);
      el('rect', { x: 0, y: 360, width: 800, height: 140, fill: '#8dcc5f' }, p);
      el('rect', { x: 60, y: 230, width: 170, height: 140, fill: '#d9534f' }, p);
      el('path', { d: 'M40 235 L145 160 L250 235Z', fill: '#a33a36' }, p);
      el('rect', { x: 120, y: 290, width: 50, height: 80, fill: '#7a3b2e' }, p);
      emoji(p, '🌾', 680, 350, 60);
    },
    mountain: function (p) {
      sky(p, '#9fdcff', '#e6f7ff'); sun(p, 690, 80);
      el('path', { d: 'M0 400 L220 120 L420 400Z', fill: '#7f9bb3' }, p);
      el('path', { d: 'M170 185 L220 120 L270 185 L240 175 L220 195 L200 172Z', fill: '#fff' }, p);
      el('path', { d: 'M300 400 L560 90 L800 400Z', fill: '#6b8aa3' }, p);
      el('path', { d: 'M505 160 L560 90 L612 160 L585 150 L560 172 L535 148Z', fill: '#fff' }, p);
      el('rect', { x: 0, y: 390, width: 800, height: 110, fill: '#7cc25b' }, p);
    },
    home: function (p) { BG.grandma(p); emoji(p, '🪴', 720, 360, 70); },
    restaurant: function (p) {
      el('rect', { x: 0, y: 0, width: 800, height: 500, fill: '#fff0e0' }, p);
      el('rect', { x: 0, y: 400, width: 800, height: 100, fill: '#c98b5a' }, p);
      emoji(p, '🏮', 120, 80, 70); emoji(p, '🏮', 680, 80, 70);
      el('rect', { x: 230, y: 350, width: 340, height: 22, rx: 8, fill: '#a86b3c' }, p);
      el('rect', { x: 260, y: 372, width: 18, height: 90, fill: '#8a5530' }, p);
      el('rect', { x: 522, y: 372, width: 18, height: 90, fill: '#8a5530' }, p);
    },
    school: function (p) {
      sky(p, '#a6e0ff', '#e8f8ff'); sun(p, 100, 80);
      el('rect', { x: 0, y: 380, width: 800, height: 120, fill: '#86cc63' }, p);
      el('rect', { x: 480, y: 200, width: 260, height: 190, fill: '#f4c95d' }, p);
      el('path', { d: 'M460 205 L610 120 L760 205Z', fill: '#d9694f' }, p);
      el('rect', { x: 585, y: 300, width: 50, height: 90, fill: '#8a5530' }, p);
      el('rect', { x: 510, y: 240, width: 50, height: 40, fill: '#bfe6ff' }, p);
      el('rect', { x: 660, y: 240, width: 50, height: 40, fill: '#bfe6ff' }, p);
    },
    nightMarket: function (p) {
      BG.night(p);
      [0, 640].forEach(function (x) {
        el('rect', { x: x, y: 230, width: 160, height: 180, fill: '#fff1bb' }, p);
        el('rect', { x: x, y: 330, width: 160, height: 80, fill: '#ab643a' }, p);
        el('rect', { x: x, y: 185, width: 160, height: 60, rx: 12, fill: '#ed695b' }, p);
        emoji(p, x ? '🍢' : '🧋', x + 80, 290, 65);
      });
      for (var x = 55; x < 800; x += 136) emoji(p, '🏮', x, 85, 58);
    },
    night: function (p) {
      sky(p, '#1f2a5a', '#4a5a9a');
      el('circle', { cx: 680, cy: 90, r: 40, fill: '#fff4c2' }, p);
      el('circle', { cx: 696, cy: 80, r: 34, fill: '#2c3870' }, p);
      [[80, 60], [200, 120], [330, 50], [470, 110], [560, 40], [120, 200], [740, 200]].forEach(function (s) { emoji(p, '✨', s[0], s[1], 26); });
      el('rect', { x: 0, y: 410, width: 800, height: 90, fill: '#3a4478' }, p);
    },
    generic: function (p) {
      sky(p, '#a6e0ff', '#e8f8ff'); sun(p, 700, 80); cloud(p, 200, 80, 1);
      el('path', { d: 'M0 380 Q200 320 420 370 T800 350 L800 500 L0 500Z', fill: '#86cc63' }, p);
      tree(p, 100, 390, 0.9);
    }
  };

  function wordCard(p, story, x, y, big) {
    var W = story.terms.word;
    var w = big ? 250 : 210, h = big ? 150 : 120;
    var g = el('g', { transform: 'translate(' + x + ' ' + y + ')' }, p);
    el('rect', { x: -w / 2 + 6, y: -h / 2 + 8, width: w, height: h, rx: 22, fill: '#000', opacity: 0.12 }, g);
    el('rect', { x: -w / 2, y: -h / 2, width: w, height: h, rx: 22, fill: '#fffdf5', stroke: '#f2b33d', 'stroke-width': 7 }, g);
    var label = W.en;
    if (W.type === 'color' && W.hex) {
      el('circle', { cx: -w / 2 + 48, cy: 0, r: 30, fill: W.hex, stroke: '#c9c2ad', 'stroke-width': 3 }, g);
      var t = el('text', { x: 34, y: 4, 'font-size': label.length > 6 ? 34 : 46, 'font-weight': 800, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#2d3a4a', 'font-family': 'system-ui, sans-serif' }, g);
      t.textContent = label;
    } else {
      if (W.emoji) emoji(g, W.emoji, 0, -22, 48);
      var fontSize = label.length > 8 ? Math.min(32, (w - 20) / (label.length * .6)) : (label.length > 5 ? 40 : 52);
      var t2 = el('text', { x: 0, y: W.emoji ? 34 : 4, 'font-size': fontSize, 'font-weight': 800, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#2d3a4a', 'font-family': 'system-ui, sans-serif' }, g);
      t2.textContent = label;
    }
    return g;
  }

  // hero: a friendly generic toddler character (never a real child's name or photo)
  function hero(p, x, y, s, mood) {
    var g = el('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + s + ')' }, p);
    el('ellipse', { cx: 0, cy: 118, rx: 60, ry: 12, fill: '#000', opacity: 0.12 }, g);
    el('rect', { x: -30, y: 70, width: 22, height: 44, rx: 10, fill: '#3b5b92' }, g);
    el('rect', { x: 8, y: 70, width: 22, height: 44, rx: 10, fill: '#3b5b92' }, g);
    el('ellipse', { cx: -20, cy: 114, rx: 17, ry: 9, fill: '#e0554f' }, g);
    el('ellipse', { cx: 20, cy: 114, rx: 17, ry: 9, fill: '#e0554f' }, g);
    var armsUp = mood === 'cheer';
    if (armsUp) {
      el('path', { d: 'M-40 10 Q-75 -20 -70 -55', stroke: '#ffd23f', 'stroke-width': 20, 'stroke-linecap': 'round', fill: 'none' }, g);
      el('path', { d: 'M40 10 Q75 -20 70 -55', stroke: '#ffd23f', 'stroke-width': 20, 'stroke-linecap': 'round', fill: 'none' }, g);
      el('circle', { cx: -70, cy: -58, r: 12, fill: '#f7c9a3' }, g); el('circle', { cx: 70, cy: -58, r: 12, fill: '#f7c9a3' }, g);
    } else {
      el('path', { d: 'M-40 8 Q-66 30 -60 58', stroke: '#ffd23f', 'stroke-width': 20, 'stroke-linecap': 'round', fill: 'none' }, g);
      el('path', { d: 'M40 8 Q66 30 60 58', stroke: '#ffd23f', 'stroke-width': 20, 'stroke-linecap': 'round', fill: 'none' }, g);
      el('circle', { cx: -60, cy: 62, r: 12, fill: '#f7c9a3' }, g); el('circle', { cx: 60, cy: 62, r: 12, fill: '#f7c9a3' }, g);
    }
    el('rect', { x: -44, y: -8, width: 88, height: 86, rx: 26, fill: '#ffd23f' }, g);
    el('circle', { cx: 0, cy: -58, r: 50, fill: '#f7c9a3' }, g);
    el('path', { d: 'M-50 -66 Q-46 -112 0 -110 Q48 -112 50 -66 Q30 -86 10 -80 Q-6 -96 -30 -80 Q-42 -78 -50 -66Z', fill: '#3b2a20' }, g);
    if (mood === 'sleep') {
      el('path', { d: 'M-26 -56 q9 8 18 0', stroke: '#3b2a20', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
      el('path', { d: 'M8 -56 q9 8 18 0', stroke: '#3b2a20', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
    } else {
      el('circle', { cx: -17, cy: -56, r: 6, fill: '#2b2118' }, g);
      el('circle', { cx: 17, cy: -56, r: 6, fill: '#2b2118' }, g);
    }
    el('circle', { cx: -30, cy: -40, r: 8, fill: '#f5a3a3', opacity: 0.7 }, g);
    el('circle', { cx: 30, cy: -40, r: 8, fill: '#f5a3a3', opacity: 0.7 }, g);
    if (mood === 'search') el('circle', { cx: 0, cy: -32, r: 6, fill: '#b5544a' }, g);
    else el('path', { d: 'M-16 -36 Q0 -20 16 -36', stroke: '#b5544a', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
    return g;
  }

  function toy(p, story, x, y, size) {
    var T = story.terms.toy;
    el('ellipse', { cx: x, cy: y + size * 0.48, rx: size * 0.45, ry: size * 0.1, fill: '#000', opacity: 0.12 }, p);
    if (T.id === 'capybara') {
      var g = el('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + size / 100 + ')' }, p);
      [-14, 32].forEach(function (x) {
        el('rect', { x: x, y: 25, width: 12, height: 22, rx: 5, fill: '#814729' }, g);
      });
      el('ellipse', { cx: 9, cy: 10, rx: 42, ry: 31, fill: '#bc753d' }, g);
      el('circle', { cx: -7, cy: -32, r: 8, fill: '#814729' }, g);
      el('rect', { x: -51, y: -32, width: 61, height: 49, rx: 20, fill: '#d39858' }, g);
      el('ellipse', { cx: -39, cy: 1, rx: 16, ry: 14, fill: '#9c6038' }, g);
      el('ellipse', { cx: -49, cy: -6, rx: 6, ry: 4, fill: '#48281a' }, g);
      el('path', { d: 'M-27 -15 Q-22 -10 -17 -15 M-48 5 Q-42 10 -36 5', fill: 'none', stroke: '#48281a', 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
    } else if (T.id === 'custom') {
      // unknown toy: a wrapped present with a star, so any toy fits
      emoji(p, '🎁', x, y, size);
    } else emoji(p, T.emoji, x, y, size);
  }

  function render(svg, story, index) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('viewBox', '0 0 800 500');
    var page = story.pages[index];
    var art = page.art;
    var scene = story.terms.place.scene || 'generic';
    if (art === 'sleep' || (story.shape === 'bedtime' && art !== 'go' && index > 1)) scene = 'night';
    (BG[scene] || BG.generic)(svg);
    var mood = art === 'search' ? 'search' : (art === 'sleep' ? 'sleep' : ((art === 'bye' || art === 'end' || art === 'party' || art === 'hug') ? 'cheer' : 'smile'));
    var W = story.terms.word;

    if (art === 'cover') {
      hero(svg, 270, 270, 1.25, 'cheer');
      toy(svg, story, 520, 300, 170);
      emoji(svg, '💛', 400, 150, 50);
      return;
    }
    if (art === 'end') {
      hero(svg, 300, 280, 1.2, 'cheer');
      toy(svg, story, 520, 310, 150);
      ['⭐', '🎉', '⭐'].forEach(function (e, i) { emoji(svg, e, 250 + i * 150, 110, 60); });
      return;
    }
    if (art === 'search') {
      hero(svg, 300, 290, 1.15, 'search');
      emoji(svg, '❓', 420, 130, 80);
      var g = toy(svg, story, 690, 420, 90);
      return;
    }
    if (art === 'say') {
      hero(svg, 230, 290, 1.1, 'cheer');
      toy(svg, story, 400, 350, 100);
      wordCard(svg, story, 590, 220, true);
      emoji(svg, '🗣️', 590, 380, 50);
      return;
    }
    if (art === 'color' || art === 'size' || art === 'action' || art === 'feeling' || art === 'social' || art === 'thing') {
      hero(svg, 220, 300, 1.05, 'smile');
      toy(svg, story, 430, 330, 140);
      if (art === 'thing' && W.emoji) emoji(svg, W.emoji, 560, 400, 70);
      wordCard(svg, story, 630, 170, false);
      return;
    }
    // go, hello, bye, hug, picnic, sleep, party
    hero(svg, 280, 295, 1.15, mood);
    toy(svg, story, 510, 330, 150);
    if (art === 'hello') emoji(svg, '💬', 400, 150, 60);
    if (art === 'hug') emoji(svg, '🤗', 395, 200, 60);
    if (art === 'picnic') { emoji(svg, '🧺', 660, 410, 90); emoji(svg, '🥪', 150, 430, 50); }
    if (art === 'party') { emoji(svg, '🎈', 140, 150, 80); emoji(svg, '🎈', 680, 140, 80); emoji(svg, '🎂', 660, 410, 80); }
    if (art === 'sleep') { emoji(svg, '💤', 380, 150, 60); }
    if (art === 'bye') emoji(svg, '👋', 660, 200, 80);
    if (art === 'go') emoji(svg, '🎵', 660, 160, 50);
  }

  root.MyStoryScenes = { render: render };
})(typeof globalThis !== 'undefined' ? globalThis : this);
