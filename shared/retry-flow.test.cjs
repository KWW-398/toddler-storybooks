// Run: node shared/retry-flow.test.cjs
'use strict';
const assert = require('node:assert/strict');
const R = require('./retry-flow.js');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' -> ' + e.message); }
}
const strict = R.THRESHOLD_PROFILES.strict.try1;
const normal = R.THRESHOLD_PROFILES.normal.try1;
const score = (heard, target, syn) => R.scoreAttempt([heard], target, syn).score;

console.log('Toddler variants (must pass Normal try-1 threshold ' + normal + '):');
[
  ['nana', 'banana'], ['bana', 'banana'], ['ba-na', 'banana'], ['ba na', 'banana'], ['ba', 'banana'],
  ['cah', 'car'], ['ca', 'car'], ['cars', 'car'],
  ['baw', 'ball'], ['ba', 'ball'],
  ['hewwo', 'hello'], ['hallo', 'hello'], ['ello', 'hello'],
  ['mesy', 'messy'], ['messi', 'messy'], ['meh-see', 'messy'],
  ['kween', 'clean'], ['keen', 'clean'], ['cwean', 'clean']
].forEach(([h, t]) => check(h + ' ~ ' + t, () => assert.ok(score(h, t) >= normal, 'score ' + score(h, t))));

console.log('Mandarin-L1 English patterns (must pass Normal try-1):');
[
  ['ca', 'cat'], ['boo', 'book'],                       // dropped / weak final consonant
  ['sree', 'three'], ['free', 'three'], ['dis', 'this'], ['sank', 'thank'], // th -> s/f/d
  ['wery', 'very'], ['wan', 'van'],                     // v -> w
  ['lice', 'rice'], ['right', 'light'], ['led', 'red'], // l/r swaps
  ['bookuh', 'book'], ['cleanuh', 'clean'], ['cata', 'cat'], ['balluh', 'ball'] // epenthetic vowel
].forEach(([h, t]) => check(h + ' ~ ' + t, () => assert.ok(score(h, t) >= normal, 'score ' + score(h, t))));

console.log('Unrelated words (must FAIL Strict ' + strict + ' and Normal try-1):');
[
  ['ball', 'car'], ['car', 'ball'], ['apple', 'banana'], ['car', 'hello'], ['clean', 'messy'],
  ['messy', 'clean'], ['dog', 'car'], ['fish', 'ball'], ['hello', 'banana'], ['banana', 'hello'],
  ['dog', 'cat'], ['car', 'book'], ['happy', 'messy'], ['green', 'clean'], ['yes', 'banana'], ['mama', 'ball']
].forEach(([h, t]) => check(h + ' !~ ' + t, () => {
  const s = score(h, t);
  assert.ok(s < strict, 'strict score ' + s);
  assert.ok(s < normal, 'normal score ' + s);
}));

console.log('Alternatives, sentences, synonyms:');
check('best of several alternatives wins', () => {
  const r = R.scoreAttempt(['bandana', 'nana', 'hello'], 'banana');
  assert.ok(r.score >= normal);
});
check('target inside a short phrase', () => assert.ok(score('a car', 'car') >= strict));
check('optional synonym hook', () => assert.equal(score('香蕉', 'banana', ['香蕉']), 1));
check('empty / non-string input scores 0', () => {
  assert.equal(R.scoreAttempt([], 'car').score, 0);
  assert.equal(R.scoreAttempt([''], 'car').score, 0);
  assert.equal(R.scoreAttempt([{ transcript: 'car', confidence: 0.4 }], 'car').score, 1);
});

console.log('Ladder thresholds:');
check('try 1 = profile threshold, final try = 0 (any voice passes)', () => {
  for (const k of ['strict', 'normal', 'loose']) {
    assert.equal(R.getThresholdForTry(1, { strictness: k, maxTries: 3 }), R.THRESHOLD_PROFILES[k].try1);
    assert.equal(R.getThresholdForTry(3, { strictness: k, maxTries: 3 }), 0);
    assert.ok(R.getThresholdForTry(2, { strictness: k, maxTries: 3 }) < R.THRESHOLD_PROFILES[k].try1);
  }
});
check('thresholds decrease monotonically for 5 tries', () => {
  const v = [1, 2, 3, 4, 5].map(n => R.getThresholdForTry(n, { strictness: 'normal', maxTries: 5 }));
  for (let i = 1; i < v.length; i++) assert.ok(v[i] < v[i - 1], v.join(','));
});
check('enrollment hook validates provider', () => {
  assert.throws(() => R.setEnrollmentProvider({}));
  R.setEnrollmentProvider({ hasTemplates: () => false, scoreAudioFeatures: async () => null });
  R.setEnrollmentProvider(null);
});

// Async ladder flow (no mic/TTS; uses the simulate hooks)
async function ladder() {
  console.log('Ladder flow (simulated):');
  const base = { useMic: false, useTts: false, settings: { maxTries: 3, strictness: 'normal', silenceTimeoutMs: 60 } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function run(name, fn) {
    try { await fn(); passed++; console.log('  ok   ' + name); }
    catch (e) { failed++; console.log('  FAIL ' + name + ' -> ' + e.message); }
  }
  await run('match on try 1', async () => {
    const c = R.ask(Object.assign({ target: 'banana' }, base, { settings: { maxTries: 3, silenceTimeoutMs: 5000 } }));
    await wait(5); c.simulateRecognition(['nana'], true);
    const r = await c.promise; assert.equal(r.reason, 'match'); assert.equal(r.tries, 1);
  });
  await run('miss then match on try 2 with looser threshold', async () => {
    const c = R.ask(Object.assign({ target: 'car' }, base, { settings: { maxTries: 3, silenceTimeoutMs: 5000 } }));
    await wait(5); c.simulateRecognition(['dog'], true);
    await wait(420); assert.equal(c.getState().tryNumber, 2);
    c.simulateRecognition(['cah'], true);
    const r = await c.promise; assert.equal(r.reason, 'match'); assert.equal(r.tries, 2);
  });
  await run('unrecognized voice (VAD only) passes on final try', async () => {
    const c = R.ask(Object.assign({ target: 'clean' }, base, { settings: { maxTries: 3, silenceTimeoutMs: 5000 } }));
    await wait(5); await c.simulateVad(); await wait(80);
    assert.equal(c.getState().tryNumber, 2);
    await c.simulateVad(); await wait(80);
    assert.equal(c.getState().tryNumber, 3);
    await c.simulateVad();
    const r = await c.promise; assert.equal(r.reason, 'voice-attempt-pass'); assert.equal(r.tries, 3);
  });
  await run('total silence never gets stuck (final model-and-continue)', async () => {
    const c = R.ask(Object.assign({ target: 'hello' }, base));
    const r = await c.promise; assert.equal(r.reason, 'final-model'); assert.equal(r.passed, true); assert.equal(r.tries, 3);
  });
}

ladder().then(() => {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
});
