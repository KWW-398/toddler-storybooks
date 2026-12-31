// Only catalog titles and fixed control labels enter the timeline. Never
// record a raw URL, arbitrary DOM text, coordinates, inputs or speech results.
const site = new URL('../', import.meta.url);
const books = new Map(window.BOOKSHELF.map(book => [book.href, book.title]));
const shelves = new Map(window.STORY_COLLECTIONS.map(item => ['#' + item.id, item.title]));
shelves.set('#all-books', 'All books');
const other = new Map([
  ['retry-demo/', 'Say it!'], ['labs/word-garden/', 'My garden'],
  ['labs/my-voice/', 'My Voice'], ['labs/my-story/', 'My Story Maker'],
  ['labs/songs/', 'Songs'], ['privacy/', 'Privacy']
]);
const buttons = {
  startBtn:'Start', start:'Start', talk:'Talk', tap:'Read & tap', startNoMic:'Read & tap',
  silentMic:'Read & tap', noMic:'Read & tap', prev:'Previous', next:'Next', back:'Back',
  replay:'Replay', again:'Replay', againBtn:'Replay', repeat:'Replay', pause:'Pause',
  restart:'Restart', home:'Bookshelf', homeBtn:'Bookshelf', shelfEnd:'Bookshelf',
  mic:'Voice', micBtn:'Voice', alwaysBtn:'Always listening', sound:'Sound', tips:'Tips',
  hint:'Hint', full:'Full screen', fullscreenBtn:'Full screen', settings:'Settings',
  menu:'Menu', pages:'Pages', zh:'Chinese', translate:'Translate', close:'Close'
};

export function locationName(url) {
  url = new URL(url.href); // Location objects have no searchParams.
  if (!url.href.startsWith(site.href)) return null;
  const path = url.pathname.slice(site.pathname.length).replace(/index\.html$/, '').replace(/([^/])$/, '$1/');
  if (!path) return shelves.get(url.hash) || 'Bookshelf';
  const variant = path === 'books/woodland/' ? '?story=' + url.searchParams.get('story') : '';
  return books.get(path + variant) || other.get(path) || null;
}

function action(target) {
  const el = target.closest?.('button, a, [role=button], #actions button, #dots > *');
  if (!el) return;
  if (Object.hasOwn(buttons, el.id)) return buttons[el.id];
  if (el.matches('a[href]')) return locationName(new URL(el.getAttribute('href'), el.baseURI)) || 'Link';
  if (el.matches('.vbtn, [data-narration]')) return 'Narrator';
  if (el.closest('#actions, #choiceBar')) return 'Choice';
  if (el.closest('#dots')) return 'Page selector';
  return 'Button';
}

export function preparePage(frame, log) {
  const doc = frame.document;
  // The recorder bar must be the only way to start another session. Leave
  // third-party players/vision scripts outside the private same-origin frame.
  doc.querySelector('#feedbackLink')?.remove();
  doc.querySelectorAll('a[href="../feedback/"]').forEach(a => a.replaceWith(a.textContent));
  doc.querySelectorAll('.labs-row a').forEach(link => {
    if (!locationName(new URL(link.href))) link.closest('.labs-row').remove();
  });
  // Voice controls affect recognition only, not the parent's recording.
  const noMic = doc.querySelector('#startNoMic, #silentMic, #noMic');
  if (noMic) {
    noMic.replaceChildren('Read & tap ', Object.assign(doc.createElement('small'), {textContent:'點選閱讀'}));
  }
  const privacy = doc.querySelector('#micPrivacy, #note.privacy, #cover #privacy');
  if (privacy) privacy.textContent = 'Voice commands may use online services. Parent recording stays on. 家長錄音持續中。';
  if (doc.querySelector('#optOut')) {
    doc.querySelector('.choice')?.replaceChildren('PostHog is off in this session. Change your regular analytics settings outside the recorder. 本次錄音期間已停用 PostHog。');
  }
  doc.addEventListener('click', e => {
    const control = action(e.target);
    if (control) log('tap', { control });
  }, true);
}

export function clock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
}

export function summary(events) {
  let turns = 0, back = 0, replays = 0, ideas = 0;
  for (const e of events) {
    if (e.type === 'page_turn') {
      turns++;
      if (e.to_page < e.from_page) back++;
    }
    if (e.type === 'tap' && e.control === 'Replay') replays++;
    if (e.type === 'idea') ideas++;
  }
  return [turns + (turns === 1 ? ' page turn' : ' page turns'), back + ' back', replays + (replays === 1 ? ' replay tap' : ' replay taps'),
    ideas + (ideas === 1 ? ' idea' : ' ideas')].join('  ·  ');
}

// Attribute the interval until the next event to the last observed screen.
// Include the quiet time between the final action and Stop.
export function byStory(sessions) {
  const names = new Set(books.values());
  const rows = new Map();
  for (const {events, durationMs} of sessions) {
    for (const [i, e] of events.entries()) {
      if (!names.has(e.screen)) continue;
      const row = rows.get(e.screen) || { title:e.screen, ms:0, back:0, replays:0, ideas:0 };
      row.ms += Math.max(0, (events[i+1]?.ms ?? durationMs) - e.ms);
      if (e.type === 'page_turn' && e.to_page < e.from_page) row.back++;
      if (e.type === 'tap' && e.control === 'Replay') row.replays++;
      if (e.type === 'idea') row.ideas++;
      rows.set(e.screen, row);
    }
  }
  return Array.from(rows.values()).sort((a,b) => b.ms - a.ms);
}

export function describe(e) {
  switch (e.type) {
    case 'idea': return '★ Idea';
    case 'tap': return 'Tap · ' + e.control;
    case 'page_turn': return 'Page ' + e.from_page + ' → ' + e.to_page + ' · ' + e.method;
    case 'page_view': return 'Page ' + e.page;
    case 'story_complete': return 'Reached the end';
    case 'story_exit': return 'Left on page ' + e.page;
    case 'narration_choice': return 'Narrator · ' + e.voice;
    case 'settings_change': return e.key + ' · ' + e.value;
    case 'retry_attempt': return 'Try ' + e.try + (e.passed ? ' · passed' : ' · retry');
    case 'parent_override': return 'Parent help · ' + e.action;
    case 'episode_step': return 'Step ' + e.step + ' · ' + e.action;
    case 'mic_error': return 'Voice error · ' + e.error;
    case 'shelf_view': case 'open': return 'Opened';
    default: return e.type;
  }
}
