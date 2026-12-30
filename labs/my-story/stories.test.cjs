'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const gen = require('./stories.js');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');

test('All templates preserve the outing, grandparent, and learning-word grammar', () => {
  const examples = [['鞋子', 'shoes'], ['水', 'water'], ['milk', 'milk'], ['apples', 'apples'],
    ['books', 'books'], ['蘋果', 'an apple'], ['香蕉', 'a banana'], ['溜滑梯', 'a slide'], ['太陽', 'the sun']];
  for (let i = 0; i < gen.shapeCount; i++) {
    for (const [place, en] of [['夜市', 'the night market'], ['阿公家', "Grandpa's house"], ['阿嬤家', "Grandma's house"]]) {
      for (const [word, phrase] of examples) {
        const story = gen.build({ toy: '水豚', place, word }, i);
        assert.equal(story.pages.length, 7);
        assert.ok(story.pages.some(p => p.en.includes(en) && p.zh.includes(place)));
        assert.ok(story.pages.some(p => /capybara/i.test(p.en) && p.zh.includes('水豚')));
        assert.ok(story.pages.some(p => p.en.includes('sees ' + phrase + '.')), word);
        assert.ok(!story.pages.some(p => /teddy|park|[\u3400-\u9fff]/i.test(p.en)));
      }
    }
  }
});

test('Untranslated terms block generation. Custom English persists across versions', () => {
  const input = { toy: '水獺', place: '水族館', word: '糯米飯' };
  assert.deepEqual(gen.resolve(input).missing, ['toy', 'place', 'word']);
  assert.deepEqual(gen.build({ ...input, toyEn: '水獺', placeEn: '123', wordEn: 'rice飯' }).pages, []);
  let saved = { ...input, toyEn: 'otter', placeEn: 'aquarium', wordEn: 'sticky rice' };
  for (let i = 0; i < gen.shapeCount; i++) {
    const story = gen.build(saved, i);
    for (const k of ['toy', 'place', 'word']) {
      assert.equal(story.terms[k].en, saved[k + 'En']);
      assert.equal(story.terms[k].zh, input[k]);
    }
    assert.ok(story.pages.some(p => p.en.includes('sticky rice') && p.zh.includes('糯米飯')));
    assert.ok(!story.pages.some(p => /an? sticky rice/i.test(p.en)));
    saved = JSON.parse(JSON.stringify(story.inputs));
  }
});

test('The form requests missing English, handles old stories and clears stale translations', () => {
  const nodes = new Map(), stored = new Map();
  const element = () => Object.assign(new EventTarget(), {
    children: [], value: '', classList: { toggle() {} }, setAttribute() {}, focus() { this.focused = true; },
    appendChild(node) { this.children.push(node); }
  });
  for (const [, id] of read('index.html').matchAll(/\bid="([^"]+)"/g)) nodes.set(id, element());
  const get = id => nodes.get(id);
  const document = Object.assign(element(), { getElementById: get, createElement: element, createElementNS: element,
    createTextNode: s => s, querySelector: element });
  const key = 'tsb-my-stories-v1';
  stored.set(key, JSON.stringify([{ id: 'old', shapeIndex: 2, inputs: { toy: '水獺', place: '夜市', word: '水' } }]));
  const env = { document, MyStoryGen: gen, addEventListener() {}, scrollTo() {},
    localStorage: { getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v) } };
  env.window = env;
  for (const name of ['scenes.js', 'app.js']) vm.runInNewContext(read(name), env);
  const submit = () => get('storyForm').dispatchEvent(new Event('submit', { cancelable: true }));
  get('savedList').children[0].children[0].dispatchEvent(new Event('click'));
  assert.equal(get('toyPrompt').hidden, false);
  assert.equal(get('toyEn').focused, true);
  submit();
  assert.equal(env.MyStoryApp.state.story, null);
  get('toyEn').value = 'otter';
  submit();
  assert.equal(env.MyStoryApp.state.story.shapeIndex, 2);
  assert.equal(env.MyStoryApp.loadSaved().length, 1);
  assert.equal(env.MyStoryApp.loadSaved()[0].inputs.toyEn, 'otter');
  get('backBtn').dispatchEvent(new Event('click'));
  get('toy').value = '海獅';
  get('toy').dispatchEvent(new Event('input'));
  assert.equal(get('toyEn').value, '');
  submit();
  assert.equal(get('formError').hidden, false);
  assert.equal(get('readerView').hidden, true);
  assert.equal(env.MyStoryApp.loadSaved().length, 1);
  get('toy').value = '水豚';
  get('toy').dispatchEvent(new Event('input'));
  assert.equal(get('toyPrompt').hidden, true);
  submit();
  assert.equal(env.MyStoryApp.state.story.terms.toy.en, 'capybara');
});
