// node --test assets/fullscreen.test.cjs
// Exercise the readers' actual buttons, page data and fullscreen module in a
// small DOM. No media, speech service, network or browser dependencies.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const flush = () => new Promise(resolve => setImmediate(resolve));
const left = 50, middle = 150, right = 250;
const momo = { scripts: ['../books/what-can-momo-do/book.js', 'reader.js'], picture: 'pageImg' };

async function openReader({ scripts, picture, start = 'startBtn', full = 'fullscreenBtn',
                            search = '', native = 'none', pointers = true }) {
  let now = 1000;
  const ids = new Map(), timers = new Set();
  class Element {
    constructor(tag = 'div') {
      this.tag = tag;
      this.style = { setProperty() {} };
      this.dataset = {};
      this.children = [];
      this.handlers = {};
      const classes = new Set();
      this.classList = {
        add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k),
        toggle: (k, on) => on ? classes.add(k) : classes.delete(k)
      };
    }
    set id(value) { this.key = value; ids.set(value, this); }
    get id() { return this.key; }
    get firstElementChild() { return this.children[0]; }
    setAttribute(k, v) { this[k] = String(v); }
    getAttribute(k) { return this[k]; }
    removeAttribute(k) { delete this[k]; }
    append(...nodes) {
      for (const n of nodes) { this.children.push(n); n.parentElement = this; }
    }
    prepend(node) { this.children.unshift(node); node.parentElement = this; }
    appendChild(node) { this.append(node); }
    insertBefore(node) { this.append(node); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() { this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
    contains(node) { return !!node && (node === this || this.contains(node.parentElement)); }
    closest(selectors) {
      const list = selectors.split(/,\s*/);
      if (list.includes(this.tag) || list.includes('#' + this.id)) return this;
      if (this.controls && list.includes(this.tag + '[controls]')) return this;
      if (this.role && list.includes('[role="' + this.role + '"]')) return this;
      return this.parentElement?.closest(selectors) || null;
    }
    getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200 }; }
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
    click() { if (!this.disabled) emit(this, 'click', { detail: 0 }); }
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
    focus() {}
    load() {}
    play() {}
    pause() {}
  }
  class HTMLImageElement extends Element {}
  function $(id, tag) {
    if (!ids.has(id)) (tag === 'img' ? new HTMLImageElement(tag) : new Element(tag)).id = id;
    return ids.get(id);
  }
  const body = $('body'), main = $('main');
  body.dataset.book = '0';
  body.append(main, $('reader'));
  main.append($('frame'), $('picture'), $('actions'));
  $('frame').append($('pageImg', 'img'));
  $('reader').append($('stage'), $('answers'), $('lang'));
  $('stage').append($('scene', 'img'), $('art', 'img'), $('v1', 'video'), $('listen'), $('target', 'button'));
  $('meter').append(new Element());
  for (const id of ['next', 'prev', 'back', start, full]) $(id, 'button');
  const document = Object.assign(new Element(), {
    documentElement: $('html'), body, getElementById: $,
    createElement: tag => new Element(tag), createTextNode: textContent => ({ textContent }),
    querySelector: s => s === 'main' ? main : s === 'dialog[open]' ? null : $(s)
  });
  if (native === 'denied') {
    document.documentElement.requestFullscreen = () => Promise.reject(new Error('Fullscreen denied'));
  } else if (native !== 'none') {
    const prefix = native === 'webkit' ? 'webkit' : '';
    const change = element => {
      document[prefix ? 'webkitFullscreenElement' : 'fullscreenElement'] = element;
      emit(document.documentElement, prefix + 'fullscreenchange');
    };
    document.documentElement[prefix ? 'webkitRequestFullscreen' : 'requestFullscreen'] = () => change(document.documentElement);
    document[prefix ? 'webkitExitFullscreen' : 'exitFullscreen'] = () => change(null);
  }
  // Document capture runs before target and ancestor handlers, including
  // when a choice stops propagation or navigation dispatches a nested click.
  function emit(target, type, props) {
    const e = { type, target, timeStamp: now, preventDefault() {}, stopPropagation() { this.cancelBubble = true; }, ...props };
    const path = [document];
    for (let el = target; el; el = el.parentElement) path.push(el);
    for (const el of path) {
      for (const fn of el.handlers[type] || []) fn.call(el, e);
      el['on' + type]?.(e);
      if (e.cancelBubble) break;
    }
  }
  function tap(x, target = $(picture), from = x) {
    now += 400;
    const point = clientX => ({ target, clientX, clientY: 100, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    if (pointers) emit(target, 'pointerdown', point(from));
    emit(target, 'touchstart', { touches: [point(from)] });
    if (pointers) emit(target, 'pointerup', point(x));
    emit(target, 'touchend', { touches: [], changedTouches: [point(x)] });
    emit(target, 'click', { ...point(x), detail: 1 });
  }
  const win = vm.createContext({
    document, Element, HTMLImageElement, Image: Element, PointerEvent: pointers ? class {} : undefined,
    getComputedStyle: el => el.style,
    Date: class extends Date { static now() { return now; } },
    location: { search }, navigator: {}, URLSearchParams, addEventListener() {},
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    fetch: async () => ({ ok: true, json: async () => Object.keys(win.EPISODE.clips) }),
    isSecureContext: true,
    RetryFlow: { getCapabilities: () => ({ vad: true }), unlockAudio() {}, loadSettings: () => ({ maxTries: 3 }) },
    PicnicMic: { stop() {} }, storySpeech: options => {
      win.reportSpeech = options.report;
      return { turn() {}, unlock() {}, preload() {} };
    },
    paint: state => state.node
  });
  win.window = win;
  // Resolve the actual dynamic import in the same realm without experimental VM flags.
  for (const file of scripts) {
    const filename = path.resolve(__dirname, file);
    const code = fs.readFileSync(filename, 'utf8').replace(/import\(['"]([^'"]+fullscreen\.js)[^'"]*['"]\)/, (_, relative) => {
      const modulePath = path.resolve(path.dirname(filename), relative);
      vm.runInContext(fs.readFileSync(modulePath, 'utf8').replace('export function', 'function'), win, { filename: modulePath });
      return 'Promise.resolve({ installFullscreen })';
    });
    vm.runInContext(code, win, { filename });
  }
  await flush();
  $(start).click();
  await flush();
  const active = () => body.classList.contains('picture-mode');
  assert.equal(active(), false);
  $(full).click();
  await flush();
  assert.equal(active(), true);
  // Run only the pending callbacks needed to reach a reader's reply state.
  function untilVisible(id) {
    for (let i = 0; $(id).hidden && timers.size && i < 20; i++) {
      const [fn] = timers;
      timers.delete(fn);
      fn();
    }
    assert.equal($(id).hidden, false, id + ' should be visible');
  }
  function pointer(type, x, props = {}, target = $(picture)) {
    emit(target, type, { clientX: x, clientY: 100, pointerId: 1, pointerType: 'mouse',
      isPrimary: true, button: 0, detail: type === 'click' ? 1 : 0, ...props });
  }
  return { $, win, tap, active, untilVisible, pointer, emit, tick: ms => { now += ms; } };
}

test('standard reader: Momo turns one page, respects disabled endpoints and ignores swipes', async () => {
  const { $, tap, win, active } = await openReader(momo);
  tap(left);
  $('next').disabled = true;
  tap(right);
  $('next').disabled = false;
  tap(left, $('pageImg'), right);
  assert.equal(win.__reader.index, 0);
  tap(right);
  assert.equal(win.__reader.index, 1);
  tap(left);
  assert.equal(win.__reader.index, 0);
  for (let i = 1; i < win.BOOK.pages.length; i++) tap(right);
  assert.equal($('next').disabled, true);
  const message = $('flash').textContent;
  tap(right);
  assert.equal($('flash').textContent, message);
  assert.equal(win.__reader.index, win.BOOK.pages.length - 1);
  assert.equal(active(), true);
  tap(middle);
  assert.equal(active(), false);
  tap(left);
  assert.equal(win.__reader.index, win.BOOK.pages.length - 1);
  tap(right, $('pageImg'), left); // Existing swipes still work outside fullscreen.
  assert.equal(win.__reader.index, win.BOOK.pages.length - 2);
});

test('Momo: the parent override still receives both taps without a page turn', async () => {
  const { $, tap, win } = await openReader(momo);
  let approvals = 0;
  win.RetryFlow.ask = () => ({ approve() { approvals++; } });
  const override = $('momoApprove');
  assert.equal(override.hidden, false);
  tap(right, override);
  assert.equal(approvals, 0);
  tap(right, override);
  assert.equal(approvals, 1);
  assert.equal(win.__reader.index, 0);
});

test('standard branching reader: Next prompts for a choice, then Back retraces the chosen branch', async () => {
  const { $, tap, win } = await openReader({
    scripts: ['../books/the-vehicle-trip/book.js', 'reader.js'], picture: 'pageImg'
  });
  tap(right);
  tap(right);
  assert.equal(win.__reader.pageId(), '01_station');
  assert.equal($('choiceBar').classList.contains('nudge'), true);
  tap(right, $('choiceBar').children[1]);
  assert.equal(win.__reader.pageId(), '02b_train');
  tap(left);
  assert.equal(win.__reader.pageId(), '01_station');
});

test('Talk: retry stays fullscreen, Back retraces history and right never submits even a single reply', async () => {
  const { $, tap, win, active } = await openReader({
    scripts: ['talk/stories.js', 'talk/recordings.js', 'talk/reader.js'], picture: 'picture', start: 'tap'
  });
  win.reportSpeech('Retry', 'retry');
  assert.equal(active(), true);
  tap(left);
  tap(right);
  assert.equal($('picture').innerHTML, 'start');
  tap(right, $('actions').children[0]);
  tap(right, $('actions').children[1]);
  tap(right);
  assert.equal($('picture').innerHTML, 'hug');
  const svg = win.document.createElement('svg');
  svg.getBoundingClientRect = () => ({ left: 90, width: 120, top: 0, height: 200 });
  $('picture').append(svg);
  tap(120, svg);
  assert.equal($('picture').innerHTML, 'stop');
});

test('Woodland: first-page Back preserves an answer, swipes are ignored and last Next finishes', async () => {
  const { $, tap, win, active } = await openReader({
    scripts: ['../books/woodland/stories.js', '../books/woodland/read.js'], picture: 'scene', start: 'noMic', full: 'full'
  });
  const pages = win.WOODLAND.picnic.pages;
  tap(right, $('answers').children[0]);
  tap(left);
  tap(left, $('scene'), right);
  assert.equal($('line').textContent, pages[0].answers[0].reply);
  tap(right, $('stage')); // The image has pointer-events disabled.
  assert.equal($('line').textContent, pages[1].text);
  tap(left);
  assert.equal($('line').textContent, pages[0].text);
  for (let i = 1; i < pages.length; i++) tap(right);
  assert.equal($('end').hidden, true);
  tap(right);
  assert.equal($('end').hidden, false);
  assert.equal(active(), true);
});

test('Bunny: swipes are ignored and turns respect chapter boundaries and Finish', async () => {
  const { $, tap, active } = await openReader({
    scripts: ['../books/bunnys-picnic-rescue/pages.js', '../books/bunnys-picnic-rescue/reader.js'],
    picture: 'art', start: 'silentMic', full: 'full', search: '?chapter=2&only=1'
  });
  $('pause').click();
  tap(left);
  assert.equal($('pause').getAttribute('aria-label'), 'Resume');
  tap(left, $('art'), right);
  assert.match($('location').textContent, /1 \/ 3/);
  tap(right);
  assert.match($('location').textContent, /2 \/ 3/);
  tap(left);
  assert.match($('location').textContent, /1 \/ 3/);
  tap(right);
  tap(right);
  assert.equal($('finish').hidden, true);
  tap(right);
  assert.equal($('finish').hidden, false);
  tap(right);
  assert.equal(active(), true);
});

test('Bunny: a pictured animal answers the prompt instead of turning the page', async () => {
  const { $, tap, untilVisible } = await openReader({
    scripts: ['../books/bunnys-picnic-rescue/pages.js', '../books/bunnys-picnic-rescue/reader.js'],
    picture: 'art', start: 'silentMic', full: 'full', search: '?mode=talk&chapter=2&only=1'
  });
  untilVisible('target');
  tap(right); // Mouse is on the right, below Bird.
  assert.match($('english').textContent, /Mouse/);
  assert.match($('location').textContent, /1 \/ 3/);
});

test('Miss Sunny: sides never skip playback or a checkpoint, middle keeps its exit behavior', async () => {
  const { $, tap, win, active, untilVisible } = await openReader({
    scripts: ['../episodes/miss-sunny-messy-clean/episode.js', '../episodes/miss-sunny-messy-clean/player.js'],
    picture: 'stage'
  });
  tap(left);
  tap(right);
  assert.equal(win.__episodeState().phase, 'clip');
  $('v1').onended();
  untilVisible('listen');
  tap(left);
  tap(right);
  tap(middle, $('listen'));
  assert.equal(win.__episodeState().phase, 'listen');
  assert.equal(win.__episodeState().checkpoint, 'cp1');
  assert.equal(active(), true);
  tap(middle, $('v1')); // The video has no native controls.
  assert.equal(active(), false);
});

for (const native of ['standard', 'webkit', 'none', 'denied']) {
  test('picture thirds with ' + native + ' fullscreen API', async () => {
    const { win, active, tap } = await openReader({ ...momo, native });
    const doc = win.document;
    const nativeActive = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
    assert.equal(nativeActive(), native === 'standard' || native === 'webkit');
    tap(200); // Inclusive start of right third in a 300px picture.
    assert.equal(win.__reader.index, 1);
    tap(99);
    assert.equal(win.__reader.index, 0);
    assert.equal(active(), true);
    tap(100);
    assert.equal(active(), false);
    assert.equal(nativeActive(), false);
  });
}

test('mouse release plus click turns once, and side taps share a 300 ms debounce', async () => {
  const { pointer, tick, win, active } = await openReader(momo);
  pointer('pointerdown', right);
  pointer('pointerup', right);
  tick(350); // A delayed compatibility click must still produce just one turn.
  pointer('click', right);
  assert.equal(win.__reader.index, 1);
  pointer('click', right);
  tick(299);
  pointer('click', left);
  assert.equal(win.__reader.index, 1);
  tick(1);
  pointer('click', left);
  assert.equal(win.__reader.index, 0);
  assert.equal(active(), true);
});

test('movement is measured over the entire press, including a return to the origin', async () => {
  const { pointer, win, active, tick } = await openReader(momo);
  for (const x of [right, middle]) {
    pointer('pointerdown', x);
    pointer('pointermove', x + 12, { clientY: 112 });
    pointer('pointerup', x);
    pointer('click', x);
    tick(400);
    pointer('pointerdown', x);
    pointer('pointerup', x + 17);
    pointer('click', x + 17);
    tick(400);
    assert.equal(win.__reader.index, 0);
    assert.equal(active(), true);
  }
  pointer('pointerdown', right);
  pointer('pointerup', right + 16);
  pointer('click', right + 16);
  assert.equal(win.__reader.index, 1);
});

test('two fingers, pointer cancellation and right-click do not activate zones', async () => {
  const { pointer, win, tap, active } = await openReader(momo);
  const first = { pointerType: 'touch' };
  const second = { ...first, pointerId: 2, isPrimary: false };
  pointer('pointerdown', right, first);
  pointer('pointerdown', middle, second);
  pointer('pointerup', middle, second);
  pointer('pointerup', right, first);
  pointer('click', right, first);
  pointer('pointerdown', middle, first);
  pointer('pointercancel', middle, first);
  pointer('click', middle, first);
  pointer('pointerdown', right, { button: 2 });
  pointer('pointerup', right, { button: 2 });
  pointer('click', right, { button: 2 });
  assert.equal(active(), true);
  assert.equal(win.__reader.index, 0);
  tap(right);
  assert.equal(win.__reader.index, 1);
});

test('touch without Pointer Events rejects pinches and swipes, then allows a tap', async () => {
  const { $, emit, tap, win } = await openReader({ ...momo, pointers: false });
  const target = $('pageImg');
  const point = { clientX: right, clientY: 100, target };
  emit(target, 'touchstart', { touches: [point] });
  emit(target, 'touchstart', { touches: [point, { ...point, clientX: left }] });
  emit(target, 'touchend', { touches: [], changedTouches: [point] });
  emit(target, 'click', point);
  tap(right, target, left);
  assert.equal(win.__reader.index, 0);
  tap(right);
  assert.equal(win.__reader.index, 1);
});

test('nested controls, media controls and presses starting on a control keep their own clicks', async () => {
  const { $, tap, pointer, win, active } = await openReader(momo);
  let clicks = 0;
  const controls = [$('choice', 'button'), $('link', 'a'), $('custom'), $('video', 'video'), $('audio', 'audio')];
  $('custom').role = 'button';
  $('video').controls = $('audio').controls = true;
  for (const control of controls) {
    $('frame').append(control);
    control.onclick = () => { clicks++; };
    const child = win.document.createElement('span');
    control.append(child);
    tap(right, child);
    tap(middle, control);
  }
  pointer('pointerdown', right, {}, $('choice'));
  pointer('pointerup', right);
  pointer('click', right);
  assert.equal(clicks, controls.length * 2);
  assert.equal(active(), true);
  assert.equal(win.__reader.index, 0);
});

test('zones follow the contained picture and exclude letterboxing on either axis', async () => {
  const { $, tap, win, pointer, active, tick } = await openReader(momo);
  const image = $('pageImg');
  image.style.objectFit = 'contain';
  image.naturalWidth = 3;
  image.naturalHeight = 5; // Width 120, centered from x=90 to 210.
  tap(230);
  assert.equal(win.__reader.index, 0);
  tap(180);
  assert.equal(win.__reader.index, 1);
  tap(120);
  assert.equal(win.__reader.index, 0);
  image.naturalWidth = 15;
  image.style.objectPosition = '50% 68%'; // Portrait Woodland has an offset picture.
  tick(400);
  pointer('click', right, { clientY: 30 });
  assert.equal(win.__reader.index, 0);
  tap(right);
  assert.equal(win.__reader.index, 1);
  assert.equal(active(), true);
});
