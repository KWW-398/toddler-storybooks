// Run: node books/what-can-momo-do/momo-run.test.cjs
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

test('page 5 shows the bunny running outside and back home with refreshed media', () => {
  const b = w.BOOK, p = b.pages[5];
  assert.equal(p.verb, 'run');
  assert.equal(p.text, 'The bunny is running.');
  assert.equal(p.image, 'img/page05.webp?v=momo-run3');
  assert.equal(p.video, 'video/run.mp4?v=momo-run3');
  assert.equal(p.audio.female, 'audio/female/page05.mp3?v=momo-run2');
  assert.equal(p.audio.male, 'audio/male/page05.mp3?v=momo-run2');
  for (const f of [p.image, p.video, p.audio.female, p.audio.male]) {
    assert(fs.statSync(path.join(__dirname, f.split('?')[0])).size > 0, f);
  }
  assert.deepEqual({...b.verbs[4]}, {verb:'run', page:5, zh:'跑步'});
  assert.equal(w.VERBS[4].page, 5);
  assert.doesNotMatch(p.text, /momo|\bKO\b/i);
  w.idx = 5;
  assert.equal(w.pageEchoes('verb:run'), true);
  w.idx = 0;
});

for (const command of ['run', 'running', 'run run', 'runs']) {
  for (const utterance of [command, 'bunny ' + command, 'please ' + command + ' please', command.toUpperCase() + '!']) {
    test('run command: ' + utterance, () => {
      const c = w.classifyOne(utterance);
      assert(c, utterance);
      assert.equal(c.cmd, 'verb:run');
      assert.equal(c.page, 5);
      assert.equal(c.word, command);
    });
  }
}

test('alternative and past forms of run remain accepted', () => {
  for (const t of ['ran', 'the bunny is running', 'Run, run!', 'bunny is running fast']) {
    assert.equal(classify(t), 'verb:run', t);
  }
  assert.equal(w.classifyAlts(['bunny is happy', 'running']).cmd, 'verb:run');
});

test('run does not collide with other verbs', () => {
  const others = {
    jump:['jump','jumps','jumping','jump up'],
    sit:['sit','sit down','sitting','sitting down'],
    eat:['eat','eats','eating'],
    sleep:['sleep','sleeping','go to sleep'],
    clap:['clap','clapping','clap hands'],
    wave:['wave','waving','wave bye'],
    drink:['drink','drinking','drink water'],
    hug:['hug','hugging','give a hug'],
    dance:['dance','dancing'],
    turn:['turn','turn around','turning','turning around','tun around','tuning']
  };
  const run = w.VERBS.find(v => v.verb === 'run');
  for (const [verb, words] of Object.entries(others)) {
    for (const word of words) {
      for (const t of [word, 'bunny ' + word]) assert.equal(classify(t), 'verb:' + verb, t);
      assert.equal(run.re.test(w.norm(word)), false, word);
      run.re.lastIndex = 0;
      assert.equal(classify('run ' + word), 'verb:' + verb, 'run ' + word);
      assert.equal(classify(word + ' run'), 'verb:run', word + ' run');
    }
  }
  for (const other of w.VERBS.filter(v => v.verb !== 'run')) {
    for (const t of ['run','running','run run','runs']) {
      other.re.lastIndex = 0;
      assert.equal(other.re.test(w.norm(t)), false, other.verb + ': ' + t);
    }
  }
  w.BOOK.pages.forEach((p, i) => {
    assert.equal(w.textHasVerb(p.text, run), i === 5, p.text);
  });
});

test('unrelated words and other books do not trigger run', () => {
  for (const t of ['bunny', 'fun', 'sun', 'rain', 'runner', 'runway', 'brunch', 'outside', 'one', 'learn']) {
    assert.notEqual(classify(t), 'verb:run', t);
  }
  assert.equal(classify('run back'), 'prev');
  for (const book of ['please-and-thank-you', 'animal-friends-words', 'rescue-team-words']) {
    const other = load(book);
    const c = other.classifyOne('running');
    assert.notEqual(c && c.cmd, 'verb:run', book);
  }
});

test('Chinese running answers keep the former and new labels', () => {
  const x = load();
  const src = read('assets/reader.js');
  const a = src.indexOf('      function formsFor(v)');
  const b = src.indexOf('      function cap(w)');
  const c = src.indexOf('      function route(texts, isFinal, target)');
  const d = src.indexOf('      function start()', c);
  assert(a >= 0 && b > a && c > b && d > c);
  x.RetryFlow = {normalizeText: t => String(t || '').trim()};
  vm.runInContext(src.slice(a, b) + src.slice(c, d), x);
  for (const t of ['跑', '跑步', '小兔子在跑步', 'running']) {
    const r = x.route([t], true, x.VERBS[4]);
    assert.equal(r && r.accept, 'run', t);
  }
  for (const [t, verb] of [['坐','sit'],['坐下來','sit'],['跳','jump'],['轉一圈','turn'],['跳舞','dance']]) {
    const r = x.route([t], true, x.VERBS[4]);
    assert.equal(r && r.accept, verb, t);
  }
  const syn = x.synonymsFor(x.VERBS[4]);
  for (const t of ['跑', '跑步', 'running', 'run run', 'runs']) assert(syn.includes(t), t);
});
