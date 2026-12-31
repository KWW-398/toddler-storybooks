'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('./analytics.js');

function frame() {
  const events = [], accesses = [];
  const parent = { __storyFeedback: (name, details) => events.push([name, details]) };
  const win = { parent };
  for (const key of ['document', 'localStorage', 'sessionStorage', 'navigator', 'posthog', 'fetch']) {
    Object.defineProperty(win, key, { get() { accesses.push(key); } });
  }
  const api = create(win, { level: 'full', POSTHOG_KEY: 'phc_test' }, true);
  return { api, parent, events, accesses };
}

test('recorder gets page and navigation signals without starting ordinary analytics', () => {
  const { api, events, accesses } = frame();
  api.track('shelf_view', { shelf: 'private' });
  api.open('picture', 'private');
  api.page(1, 'picture', false, 'private');
  api.page(1);
  api.track('page_turn', { from_page: 1, to_page: 4, direction: 'jump', method: 'voice', story_id: 'private' });
  api.page(4, 'picture', true);
  api.complete();
  api.close();
  api.page(1);
  assert.deepEqual(events, [
    ['shelf_view', {}],
    ['page_view', { page: 1 }],
    ['page_turn', { from_page: 1, to_page: 4, direction: 'jump', method: 'voice' }],
    ['page_view', { page: 4 }],
    ['story_complete', { page: 4 }],
    ['story_exit', { page: 4 }],
    ['page_view', { page: 1 }]
  ]);
  assert.deepEqual(accesses, []);
});

test('only selected fields with fixed choices or validated numbers cross the frame boundary', () => {
  const { api, events } = frame();
  api.track('narration_choice', { voice: 'Original' });
  api.track('settings_change', { key: 'listening', value: 'off' });
  api.track('retry_attempt', { try: 2, passed: false, word: 'private', score: 0.1 });
  api.track('parent_override', { try: 2, action: 'approve', target: 'private', method: 'tap' });
  api.track('episode_step', { step: 2, action: 'matched', method: 'voice', kind: 'checkpoint' });
  api.micError('no-speech');
  assert.deepEqual(events, [
    ['narration_choice', { voice: 'Original' }],
    ['settings_change', { key: 'listening', value: 'off' }],
    ['retry_attempt', { try: 2, passed: false }],
    ['parent_override', { try: 2, action: 'approve', method: 'tap' }],
    ['episode_step', { step: 2, action: 'matched', method: 'voice', kind: 'checkpoint' }],
    ['mic_error', { error: 'no-speech' }]
  ]);
});

test('speech, typed text, invalid fields and unknown events stay out of the timeline', () => {
  const { api, events } = frame();
  assert.equal(api.fullEnabled(), false);
  api.recognition({ results: [[{ transcript: 'private' }]] });
  api.micError('private');
  api.video({ src: 'private' });
  api.page('private');
  api.page(NaN);
  for (const type of ['voice_result', 'speech_result', 'my_story', '__proto__', 'constructor', 'private']) {
    api.track(type, { transcript: 'private' });
  }
  api.track('narration_choice', { voice: 'private' });
  api.track('page_turn', { from_page: 1, to_page: 2, direction: 'next', method: 'private' });
  api.track('settings_change', { key: 'listening', value: 'private' });
  api.track('settings_change', { key: 'constructor', value: 'private' });
  api.track('retry_attempt', { try: 4, passed: 'private' });
  assert.deepEqual(events, []);
});

test('a stopped or failing recorder cannot cause SDK fallback', () => {
  const { api, parent, accesses } = frame();
  parent.__storyFeedback = () => { throw new Error('gone'); };
  api.page(2);
  delete parent.__storyFeedback;
  api.page(3);
  api.close();
  assert.deepEqual(accesses, []);
});

test('top-level pages and unrelated embeds use the ordinary API', () => {
  const top = { __storyFeedback() { assert.fail('top level'); } };
  top.parent = top;
  const foreign = { get __storyFeedback() { throw new Error('cross-origin'); } };
  for (const win of [top, { parent: {} }, { parent: foreign }]) {
    const api = create(win, { level: 'off' }, true);
    assert.equal(api.status().provider, 'posthog');
    assert.equal(api.status().configured, false);
  }
});
