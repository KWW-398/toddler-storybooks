import { createMix } from './mix.js';
import { locationName, preparePage, clock } from './usage.js';

const $ = id => document.getElementById(id);
const release = stream => stream?.getTracks().forEach(track => track.stop());
const title = document.title;
let pending, active;

// Keep the local-only branch selected for the entire lifetime of a frame,
// including reader cleanup while the iframe is being removed.
window.__storyFeedback = (type, fields) => active?.log(type, fields);
window.__storyFeedbackReady = child => active?.attach(child);

export function cancelRequest() {
  pending = null;
  $('cancel').hidden = true;
  $('tip').hidden = false;
}

export async function startSession(saving, finished) {
  const request = pending = {};
  $('cancel').hidden = false;
  $('tip').hidden = true;
  let mic, mix;
  try {
    mic = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
    if (pending !== request || document.hidden) {
      release(mic);
      return;
    }
    cancelRequest();
    mix = createMix(mic);
    begin(mic, mix, saving, finished);
  } catch (e) {
    release(mic);
    mix?.close();
    if (pending && request !== pending) return;
    if (!pending && !mic) return; // The parent cancelled during the prompt.
    cancelRequest();
    throw e;
  }
}

function begin(mic, mix, saving, finished) {
  const chunks = [];
  const track = mic.getAudioTracks()[0];
  if (!track || track.readyState !== 'live' || track.muted) throw new Error('Mic unavailable');
  // Prefer the native encoder. Safari and Chromium can produce different types.
  const recorder = new MediaRecorder(mix.stream, { audioBitsPerSecond: 96000 });
  const frame = document.createElement('iframe');
  frame.title = 'Storybooks · 故事書';
  frame.allow = "microphone 'self'; autoplay 'self'; fullscreen 'none'; camera 'none'";
  frame.src = '../?reading-feedback=1';
  const meta = {
    version: 1, id: crypto.randomUUID(), startedAt: Date.now(),
    audioSource: mix.stream === mic ? 'microphone' : 'microphone-and-supported-narration',
    events: []
  };
  let started, interval, lastDoc, ideas = 0, stopping = false;
  const elapsed = () => Math.round(performance.now() - started);
  function log(type, details) {
    if (stopping) return;
    let screen;
    try { screen = locationName(frame.contentWindow.location); } catch (_) { return; }
    if (!screen && type === 'idea') screen = 'Loading';
    if (!screen) return;
    meta.events.push({ ms:elapsed(), screen, type, ...details });
  }
  function mark() {
    log('idea');
    $('count').textContent = ' · ' + (++ideas);
  }
  function tick() {
    $('timer').textContent = clock(elapsed());
    document.title = '● ' + $('timer').textContent + ' · Recording';
  }
  function stop(reason) {
    if (stopping) return;
    stopping = true;
    meta.durationMs = elapsed();
    meta.stoppedBy = reason;
    active = null;
    clearInterval(interval);
    if (recorder.state !== 'inactive') {
      try { recorder.stop(); } catch (_) { /* An ended track also stops the recorder. */ }
    }
    release(mic);
    mix.close();
    frame.remove();
    $('mark').onclick = $('stop').onclick = null;
    $('live').hidden = true;
    $('desk').hidden = false;
    document.title = title;
    saving();
  }
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onerror = () => stop('recorder-error');
  recorder.onstop = () => {
    stop('interrupted');
    const blob = new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType });
    finished(meta, blob);
  };
  track.onended = () => stop('microphone-ended');
  track.onmute = () => stop('microphone-muted');
  function attach(child) {
    if (stopping || child !== frame.contentWindow) return;
    try {
      if (!locationName(child.location)) return stop('left-storybooks');
      if (lastDoc === child.document) return;
      lastDoc = child.document;
      preparePage(child, log);
      mix.attach(child);
      if (child.document.querySelector('#categories')) return;
      log('open');
    } catch (_) { stop('reader-error'); }
  }
  frame.onload = () => attach(frame.contentWindow);
  started = performance.now();
  recorder.start(5000);
  active = {log, stop, attach};
  $('mark').onclick = mark;
  $('stop').onclick = () => stop('parent');
  $('count').textContent = '';
  $('desk').hidden = true;
  $('live').hidden = false;
  tick();
  interval = setInterval(tick, 500);
  $('readerHost').replaceChildren(frame);
}

function leave() {
  if (pending) $('cancel').click();
  active?.stop('hidden');
}
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
