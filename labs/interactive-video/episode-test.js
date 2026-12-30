// Local mp4 test episode (ffmpeg-generated clip) used by the headless check.
// Open with ?episode=test
window.IV_EPISODES = window.IV_EPISODES || {};
window.IV_EPISODES.test = {
  id: 'interactive-video-test',
  title: 'Local video test',
  titleZh: '本機影片測試',
  pocNote: 'Test clip for the local mp4 path.',
  source: { type: 'mp4', src: 'media/test.mp4', start: 0, end: 26 },
  checkpoints: [
    { pauseAt: 4, question: 'What color is it?', prompt: { en: 'What color is it?', zh: '這是什麼顏色？' }, target: 'blue', synonyms: ['藍色'], modelText: 'Blue! Blue!' },
    { pauseAt: 10, question: 'Can you say ball?', prompt: { en: 'Can you say ball?', zh: '可以說 ball 嗎？' }, target: 'ball', synonyms: ['球'], modelText: 'Ball! Ball!' },
    { pauseAt: 16, question: 'What does the cow say?', prompt: { en: 'What does the cow say?', zh: '牛怎麼叫？' }, target: 'moo', synonyms: ['哞'], modelText: 'Moo! Moo!', resumeAt: 18 }
  ]
};
