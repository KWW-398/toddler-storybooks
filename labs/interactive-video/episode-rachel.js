// Proof-of-concept episode: an existing YouTube video played through the official
// YouTube embed, paused right after each question so the child can answer.
// Times are seconds from the start of the YouTube video.
window.IV_EPISODES = window.IV_EPISODES || {};
window.IV_EPISODES.rachel = {
  id: 'interactive-video-rachel',
  title: 'Ms Rachel: Breathe Slow and Steady, Teddy!',
  titleZh: '深呼吸，慢慢來',
  pocNote: 'Proof of concept: a third-party video played through the official YouTube embed. Not part of the storybook collection.',
  source: { type: 'youtube', id: 'ozsgl_sLnHQ', start: 977, end: 1096.5 },
  checkpoints: [
    {
      pauseAt: 1019.6,
      question: 'Take a belly breath, now what do you say?',
      prompt: { en: 'Now what do you say?', zh: '現在要說什麼呢？' },
      target: 'better',
      synonyms: ['I feel better', 'feel better', 'bedda', 'bettah', '好多了', '好一點'],
      modelText: 'I feel better! Better!'
    },
    {
      pauseAt: 1044.1,
      question: 'Take a belly breath, now what do you say?',
      prompt: { en: 'Now what do you say?', zh: '現在要說什麼呢？' },
      target: 'better',
      synonyms: ['I feel better', 'feel better', 'bedda', 'bettah', '好多了', '好一點'],
      modelText: 'I feel better! Better!'
    },
    {
      pauseAt: 1069.2,
      question: 'Take a belly breath, now what do you say?',
      prompt: { en: 'Now what do you say?', zh: '現在要說什麼呢？' },
      target: 'better',
      synonyms: ['I feel better', 'feel better', 'bedda', 'bettah', '好多了', '好一點'],
      modelText: 'I feel better! Better!'
    }
  ]
};
