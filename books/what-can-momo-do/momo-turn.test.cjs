// Run: node books/what-can-momo-do/momo-turn.test.cjs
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

test('page 11 introduces turning around with bunny wording and existing media', () => {
  const b = w.BOOK;
  assert.equal(b.pages.length, 12);
  const expected = ['jump','sit','eat','sleep','run','clap','wave','drink','hug','dance','turn'];
  assert.deepEqual(Array.from(w.VERBS, v => v.verb), expected);
  const p = b.pages[11];
  assert.equal(p.verb, 'turn');
  assert.equal(p.text, 'The bunny is turning around.');
  assert.equal(p.image, 'img/page11.webp');
  assert.equal(p.video, 'video/turn.mp4');
  assert.equal(p.audio.female, 'audio/female/page11.mp3');
  assert.equal(p.audio.male, 'audio/male/page11.mp3');
  for (const f of [p.image, p.video, p.audio.female, p.audio.male]) assert(fs.statSync(path.join(__dirname, f)).size > 0, f);
  assert.deepEqual({...b.verbs[10]}, {verb:'turn', page:11, zh:'轉一圈'});
  assert.equal(w.VERBS[10].page, 11);
  assert.doesNotMatch(p.text, /momo|\bKO\b/i);
  w.idx = 11;
  assert.equal(w.pageEchoes('verb:turn'), true);
  w.idx = 0;
});

for (const command of ['turn','turn around','turning','turning around']) {
  for (const utterance of [command, 'bunny ' + command, 'please ' + command + ' please', command.toUpperCase() + '!']) {
    test('turn command: ' + utterance, () => {
      const c = w.classifyOne(utterance);
      assert(c, utterance);
      assert.equal(c.cmd, 'verb:turn');
      assert.equal(c.page, 11);
    });
  }
}

test('Mandarin-L1 and toddler variants of turn are accepted', () => {
  for (const t of ['tun','turn aroun','tun aroun','tunning','tuning','tunning aroun','turning aroun',
    'tern','torn','tuhn','tur','turns','turned','turnaround','turn-around','dun around','bunny turning around']) {
    assert.equal(classify(t), 'verb:turn', t);
  }
  assert.equal(w.classifyAlts(['bunny is happy','turn around']).cmd, 'verb:turn');
});

test('existing verbs keep their own pages', () => {
  const cases = {
    jump:['jump','jumping','jamp'], sit:['sit','sit down','sitting','seat'],
    eat:['eat','eating','ate'], sleep:['sleep','sleeping','sleepy'],
    run:['run','running','ran'], clap:['clap','clapping','klap'],
    wave:['wave','waving','bye bye wave'], drink:['drink','drinking water'],
    hug:['hug','hugging','hog'], dance:['dance','dancing','dense']
  };
  Object.entries(cases).forEach(([verb, words], i) => {
    for (const word of words) {
      const c = w.classifyOne(word);
      assert(c, word);
      assert.equal(c.cmd, 'verb:' + verb, word);
      assert.equal(c.page, i + 1, word);
    }
  });
  // Every previously registered form remains independent of the new word.
  for (const v of w.VERBS) {
    if (v.verb === 'turn') continue;
    assert(!v.re.test(' turn '), v.verb);
  }
});

test('next and back remain navigation commands', () => {
  for (const t of ['next','next page','Next!','please next','nex','forward']) assert.equal(classify(t),'next',t);
  for (const t of ['back','go back','Back!','previous page','previous']) assert.equal(classify(t),'prev',t);
  for (const t of ['turn back','turn to the previous page']) assert.equal(classify(t),'prev',t);
  for (const t of ['turn to the next page','turn next']) assert.equal(classify(t),'next',t);
  assert.equal(classify('again'),'again');
  assert.equal(classify('home'),'home');
});

test('unrelated words and other books do not trigger turn', () => {
  for (const t of ['around','bunny','return','turtle','ten','two','sun','saturn','turnip','dun']) {
    assert.notEqual(classify(t),'verb:turn',t);
  }
  for (const book of ['please-and-thank-you','animal-friends-words','rescue-team-words']) {
    const other = load(book);
    const c = other.classifyOne('turn around');
    assert.notEqual(c && c.cmd,'verb:turn',book);
  }
});
