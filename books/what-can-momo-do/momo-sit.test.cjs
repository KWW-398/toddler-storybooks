// Run: node books/what-can-momo-do/momo-sit.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function load(book = 'what-can-momo-do') {
  const w = {idx:0, BRANCH:false};
  w.window = w;
  vm.createContext(w);
  const dir = fs.existsSync(path.join(root, 'books', book, 'book.js')) ? 'books/' + book : book;
  vm.runInContext(read(dir + '/book.js'), w);
  const src = read('assets/reader.js');
  const start = src.indexOf('  // ---------- verb commands');
  const end = src.indexOf('  // ---------- speech recognition ----------');
  assert(start >= 0 && end > start);
  vm.runInContext('var pages = BOOK.pages;\n' + src.slice(start, end), w);
  return w;
}
const w = load();
const classify = text => { const c = w.classifyOne(text); return c ? c.cmd : null; };

test('page 2 shows the bunny sitting down with refreshed media', () => {
  const b = w.BOOK, p = b.pages[2];
  assert.equal(p.verb, 'sit');
  assert.equal(p.text, 'The bunny is sitting down.');
  assert.equal(p.image, 'img/page02.webp?v=momo-sit2');
  assert.equal(p.video, 'video/sit.mp4?v=momo-sit2');
  assert.equal(p.audio.female, 'audio/female/page02.mp3?v=momo-sit2');
  assert.equal(p.audio.male, 'audio/male/page02.mp3?v=momo-sit2');
  for (const f of [p.image, p.video, p.audio.female, p.audio.male]) {
    assert(fs.statSync(path.join(__dirname, f.split('?')[0])).size > 0, f);
  }
  assert.deepEqual({...b.verbs[1]}, {verb:'sit', page:2, zh:'坐下來'});
  assert.equal(w.VERBS[1].page, 2);
  assert.doesNotMatch(p.text, /momo|\bKO\b/i);
  w.idx = 2;
  assert.equal(w.pageEchoes('verb:sit'), true);
  w.idx = 0;
});

for (const command of ['sit', 'sit down', 'sitting', 'sitting down']) {
  for (const utterance of [command, 'bunny ' + command, 'please ' + command + ' please', command.toUpperCase() + '!']) {
    test('sit command: ' + utterance, () => {
      const c = w.classifyOne(utterance);
      assert(c, utterance);
      assert.equal(c.cmd, 'verb:sit');
      assert.equal(c.page, 2);
      assert.equal(c.word, command);
    });
  }
}

test('alternative and toddler forms of sit remain accepted', () => {
  for (const t of ['seat', 'set down', 'sitdown', 'sid down', 'siting', 'the bunny is sitting down']) {
    assert.equal(classify(t), 'verb:sit', t);
  }
  assert.equal(w.classifyAlts(['bunny is happy', 'sit down']).cmd, 'verb:sit');
});

test('unrelated words and other books do not trigger sit', () => {
  for (const t of ['down', 'bunny', 'site', 'visit', 'situation', 'city', 'six']) {
    assert.notEqual(classify(t), 'verb:sit', t);
  }
  for (const book of ['please-and-thank-you', 'animal-friends-words', 'rescue-team-words']) {
    const other = load(book);
    const c = other.classifyOne('sit down');
    assert.notEqual(c && c.cmd, 'verb:sit', book);
  }
});

test('Chinese sitting answers keep the former and new labels', () => {
  const src = read('assets/reader.js');
  const a = src.indexOf('      function formsFor(v)');
  const b = src.indexOf('      function cap(w)');
  const c = src.indexOf('      function route(texts, isFinal, target)');
  const d = src.indexOf('      function start()', c);
  assert(a >= 0 && b > a && c > b && d > c);
  w.RetryFlow = {normalizeText: t => String(t || '').trim()};
  vm.runInContext(src.slice(a, b) + src.slice(c, d), w);
  for (const t of ['坐', '坐下來', '小兔子坐下來']) {
    const r = w.route([t], true, w.VERBS[1]);
    assert.equal(r && r.accept, 'sit', t);
  }
  const syn = w.synonymsFor(w.VERBS[1]);
  assert(syn.includes('坐') && syn.includes('坐下來'));
});
