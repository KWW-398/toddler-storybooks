import { openStore } from './store.js';
import { clock, describe, summary, byStory } from './usage.js';
import { sessionArchive, audioExtension } from './export.js';
import { usesFolder, saveCopy, onPC, live, selectTablet, connectTablet, cancelInvitation,
  pairedHost, invitedHost, targetId } from './folder.js';
import { startSession, cancelRequest } from './recorder.js';

const $ = id => document.getElementById(id);
const stamp = ms => new Date(ms).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'medium'});
const player = $('listen');
const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
let store, sessions = [], selected, loading = 0, busy = false, unsaved = false, folderOnly = false;
let jumps = [], highlighted;
let pending = new Set(), generation = 0;

function displayConnection() {
  const invited = invitedHost(), host = pairedHost();
  $('pairPanel').hidden = !invited;
  $('pairHost').textContent = invited || '';
  $('connectTablet').hidden = !invited || !$('gate').hidden;
  $('pairHint').hidden = $('gate').hidden;
  $('disconnectTablet').hidden = !host;
  $('howToPair').hidden = !live || !!invited || !!host;
  for (const id of ['driveNote','driveConsent','driveZh']) $(id).hidden = !usesFolder;
  if (host) {
    $('driveDestination').textContent = 'Your recordings and timelines go to Storybooks - Private Feedback via ' +
      host + '. Keep the PC awake and Tailscale connected. Unsent sessions retry when you unlock here.';
  }
  $('copyNotice').textContent = !usesFolder ? 'No automatic uploads.' :
    host ? 'A readable copy goes to your paired PC’s OneDrive folder.' :
    'A readable copy goes to your personal OneDrive.';
}

$('connectTablet').onclick = async () => {
  if (busy || !invitedHost() || !$('gate').hidden) return;
  if (pairedHost() && !confirm('Replace this connection? Any pending recordings for the old connection will stay on this tablet.')) return;
  disable(true);
  $('consent').checked = false;
  try {
    await connectTablet(store);
    pending.clear();
    progress();
    displayConnection();
    status('Tablet connected. New sessions will save to the paired OneDrive folder.');
  } catch (_) {
    status('Could not connect. Check Tailscale on both devices, keep the PC awake and scan a fresh code.', true);
  } finally { disable(false); }
};
$('skipPair').onclick = () => {
  cancelInvitation();
  displayConnection();
  disable(busy);
};
$('disconnectTablet').onclick = async () => {
  if (busy || !confirm('Stop sending recordings to this PC? Pending copies will remain here. OneDrive files will not be deleted.')) return;
  disable(true);
  try {
    await store.setTablet(null);
    selectTablet(null);
    $('consent').checked = false;
    pending.clear();
    displayConnection();
    progress();
    status('Disconnected. To revoke this tablet’s access, choose Revoke on the PC pairing page.');
  } catch (e) { storageError(e); }
  finally { disable(false); }
};

function progress(message = '', failed = false) {
  $('driveProgress').textContent = message;
  $('driveProgress').toggleAttribute('data-error', failed);
  $('retryCopies').hidden = !failed;
}

async function copySession(meta, blob, stored) {
  // A parent may have disconnected or changed the pairing in another tab.
  if (!onPC && (!pairedHost() || (await store.tablet())?.id !== targetId())) {
    throw new Error('Check tablet connection');
  }
  await saveCopy(meta, blob);
  if (stored) {
    await store.markCopied(meta.id);
    pending.delete(meta.id);
  }
}

function showPending() {
  if (pending.size) progress(pending.size + ' pending. ' + (onPC ? '' : 'Check Tailscale and the paired PC. ') +
    'Retry here or unlock again to finish copying.', true);
  else progress('Saved to the OneDrive folder on ' + (onPC ? 'this PC.' : 'your paired PC.'));
}

async function retryCopies() {
  const run = generation;
  try {
    pending = await store.pendingCopies(targetId());
    if (!pending.size) return progress();
    for (const meta of sessions) {
      if (run !== generation || !usesFolder) return;
      if (!pending.has(meta.id)) continue;
      progress('Copying to the OneDrive folder… ' + pending.size + ' remaining.');
      try { await copySession(meta, await store.audio(meta.id), true); }
      catch (_) { break; } // Avoid repeated timeouts if the PC is asleep.
    }
    if (run === generation) showPending();
  } catch (_) { progress('Could not check pending recordings. Reopen the library to retry.', true); }
}

$('retryCopies').onclick = async () => {
  if (busy || !usesFolder) return;
  disable(true);
  try { await retryCopies(); } finally { disable(false); }
};

function retryWhenVisible() {
  if (!busy && !document.hidden && usesFolder && pending.size && !unsaved && !invitedHost()) {
    $('retryCopies').click();
  }
}
window.addEventListener('online', retryWhenVisible);
document.addEventListener('visibilitychange', retryWhenVisible);

function status(message = '', error = false) {
  $('status').textContent = message;
  $('status').toggleAttribute('data-error', error);
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function disable(value) {
  busy = value;
  for (const id of ['enter','reset','secret','lock','consent','remove','clear','sessions','exportAll','retryCopies','skipPair','connectTablet','disconnectTablet']) {
    if (id === 'sessions') $(id).inert = value;
    else $(id).disabled = value;
  }
  $('start').disabled = !canRecord || value || !$('consent').checked || unsaved || !!invitedHost();
}
function forgetReview() {
  loading++;
  folderOnly = false;
  selected = null;
  jumps = [];
  highlighted = null;
  player.pause();
  player.removeAttribute('src');
  player.load();
  for (const a of [$('download'), $('json')]) {
    if (a.hasAttribute('href')) URL.revokeObjectURL(a.href);
    a.removeAttribute('href');
    a.removeAttribute('download');
  }
  $('review').hidden = true;
  $('when').textContent = $('details').textContent = '';
  $('timeline').replaceChildren();
}
function lock() {
  generation++;
  selectTablet(null);
  store?.lock();
  pending.clear();
  progress();
  forgetReview();
  sessions = [];
  unsaved = false;
  $('sessions').replaceChildren();
  $('rows').replaceChildren();
  $('exportStatus').textContent = '';
  $('totals').textContent = $('secret').value = '';
  $('consent').checked = false;
  $('lock').hidden = $('library').hidden = $('setup').hidden = true;
  $('gate').hidden = false;
  const known = store.hasPassphrase;
  $('gateTitle').textContent = known ? 'Unlock your recordings' : 'Protect your recordings';
  $('gateHint').textContent = known
    ? 'Enter your passphrase to record or review a session on this device.'
    : 'Choose a unique passphrase for this browser. You’ll need it to listen again. We can’t recover it.';
  $('secret').autocomplete = known ? 'current-password' : 'new-password';
  $('enter').textContent = known ? 'Unlock library' : 'Create library';
  $('reset').hidden = !known;
  displayConnection();
  disable(false);
  status();
}
function storageError(e) {
  status(e.code === 'store-changed'
    ? 'The library changed in another tab. Reload this page to reopen it.'
    : 'Could not access the library. Check your browser’s site storage and try again.', true);
}

$('unlock').onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  if ($('secret').value.trim().length < 8) return status('Use at least 8 characters, excluding outer spaces.', true);
  disable(true);
  try {
    await store.unlock($('secret').value);
    if (live) selectTablet(await store.tablet());
    sessions = await store.list();
    $('secret').value = '';
    $('gate').hidden = true;
    $('lock').hidden = false;
    $('setup').hidden = !canRecord;
    displayConnection();
    status();
    renderLibrary();
    if (usesFolder && sessions.length && !invitedHost()) await retryCopies();
    if (invitedHost()) $('pairPanel').scrollIntoView({block:'start'});
    else $('consent').focus({preventScroll:true});
  } catch (e) {
    lock();
    if (e.code === 'wrong-passphrase') status('That passphrase didn’t match. Try again.', true);
    else storageError(e);
  } finally { disable(false); }
};

function renderLibrary() {
  $('library').hidden = false;
  $('sessions').replaceChildren();
  $('exportAll').hidden = !sessions.length || unsaved;
  $('exportStatus').textContent = '';
  const patterns = byStory(sessions);
  $('patterns').hidden = !patterns.length;
  $('rows').replaceChildren();
  for (const r of patterns) {
    const row = document.createElement('tr');
    for (const value of [r.title, clock(r.ms), r.back, r.replays, r.ideas]) row.append(element('td', value));
    $('rows').append(row);
  }
  $('totals').textContent = sessions.length
    ? sessions.length + (sessions.length === 1 ? ' session' : ' sessions') + ' · ' + summary(sessions.flatMap(s => s.events))
    : 'No saved sessions yet. Your recordings and timelines will appear here.';
  for (const meta of sessions) {
    const button = element('button', stamp(meta.startedAt));
    const ideas = meta.events.filter(e => e.type === 'idea').length;
    button.append(element('small', clock(meta.durationMs) + '  ·  ★ ' + ideas + '  ·  Review →'));
    if (selected === meta) button.setAttribute('aria-current', 'true');
    button.disabled = unsaved;
    button.onclick = async () => {
      const ticket = ++loading;
      try {
        const blob = await store.audio(meta.id);
        if (ticket === loading) {
          status();
          review(meta, blob);
        }
      } catch (e) { if (ticket === loading) storageError(e); }
    };
    $('sessions').append(button);
  }
}

$('exportAll').onclick = async () => {
  if (busy || unsaved || !sessions.length) return;
  if (!confirm('Download an unencrypted ZIP of every saved recording and timeline? Keep it private.')) return;
  disable(true);
  loading++;
  const output = $('exportStatus');
  output.textContent = 'Preparing recordings…';
  try {
    const zip = await sessionArchive(sessions, id => store.audio(id));
    const link = document.createElement('a');
    link.download = 'reading-feedback-' + new Date().toISOString().slice(0,10) + '.zip';
    link.href = URL.createObjectURL(zip);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    output.textContent = 'ZIP prepared. Check your downloads.';
  } catch (_) {
    output.textContent = 'Could not prepare the ZIP. Download each session separately.';
  } finally { disable(false); }
};

function timeline() {
  jumps = [];
  highlighted = null;
  $('timeline').replaceChildren();
  const list = document.createDocumentFragment();
  for (const e of selected.events) {
    if ($('onlyMarks').checked && e.type !== 'idea') continue;
    const row = document.createElement('li');
    const jump = document.createElement('button');
    jumps.push({ms:e.ms, jump});
    if (e.type === 'idea') jump.className = 'idea';
    jump.append(element('time', '▶ ' + clock(e.ms)), element('span', describe(e) + ' · ' + e.screen));
    jump.onclick = () => {
      player.currentTime = Math.max(0, e.ms / 1000 - 4);
      player.play().catch(() => status('Use the audio player to start playback.', true));
    };
    row.append(jump);
    list.append(row);
  }
  if (!list.childNodes.length) list.append(element('li', 'No matching actions in this session.'));
  $('timeline').append(list);
  $('timeline').scrollTop = 0;
}

player.ontimeupdate = () => {
  const now = player.currentTime * 1000;
  const current = jumps.findLast(entry => entry.ms <= now)?.jump;
  if (current === highlighted) return;
  highlighted?.removeAttribute('aria-current');
  highlighted = current;
  current?.setAttribute('aria-current', 'true');
};

function review(meta, blob, onlyInFolder = false) {
  forgetReview();
  folderOnly = onlyInFolder;
  selected = meta;
  $('when').textContent = stamp(meta.startedAt) + ' · ' + clock(meta.durationMs);
  $('details').textContent = summary(meta.events) + (meta.audioSource === 'microphone' ? ' · Microphone only' : '');
  const base = 'reading-' + new Date(meta.startedAt).toISOString().replace(/[:.]/g, '-');
  const ext = audioExtension(blob);
  $('download').download = base + '.' + ext;
  player.src = $('download').href = URL.createObjectURL(blob);
  $('json').download = base + '.json';
  $('json').href = URL.createObjectURL(new Blob([JSON.stringify(meta, null, 2)], {type:'application/json'}));
  $('onlyMarks').checked = false;
  $('remove').textContent = folderOnly ? 'Close preview' : unsaved ? 'Discard unsaved session' : 'Delete · 刪除';
  timeline();
  renderLibrary();
  $('setup').before($('review'));
  $('review').hidden = false;
  $('when').focus({preventScroll:true});
  ($('status').textContent ? $('status') : $('review')).scrollIntoView({block:'start'});
}

$('onlyMarks').onchange = timeline;
$('consent').onchange = () => disable(busy);
$('lock').onclick = () => {
  if (!unsaved || confirm('Locking will discard the unsaved session. Continue?')) lock();
};
$('clear').onclick = $('reset').onclick = async () => {
  if (!confirm('Erase ALL feedback recordings, timelines and the passphrase in this browser? This cannot be undone. Downloaded and OneDrive copies remain.')) return;
  disable(true);
  try {
    await store.clear();
    lock();
    status('Library erased.');
  } catch (e) { lock(); storageError(e); }
};
$('remove').onclick = async () => {
  if (folderOnly) {
    forgetReview();
    status('The recording and timeline remain in your OneDrive folder.');
    return;
  }
  if (!confirm('Delete this recording and its timeline from this browser? Downloaded and OneDrive copies will remain.')) return;
  loading++;
  const id = selected.id;
  disable(true);
  try {
    if (!unsaved) await store.remove(id);
    if (pending.delete(id)) pending.size ? showPending() : progress();
    sessions = sessions.filter(s => s.id !== id);
    forgetReview();
    unsaved = false;
    renderLibrary();
    status('Session deleted.');
  } catch (e) { storageError(e); }
  finally { disable(false); }
};

function ready() {
  $('consent').checked = false;
  disable(false);
}
$('cancel').onclick = () => {
  cancelRequest();
  ready();
  status('Recording cancelled. No session saved.');
};
async function finished(meta, blob) {
  const run = generation;
  if (!blob.size) {
    if (usesFolder && meta.events.length) {
      try {
        await copySession(meta, new Blob(), false);
        status('No audio was captured. The action timeline was saved in your OneDrive folder.', true);
        ready();
        return;
      } catch (_) { /* Report the failed session below. */ }
    }
    ready();
    status('The microphone returned no audio. No session was saved.', true);
    return;
  }
  let stored = false, copied = false;
  try {
    await store.save(meta, blob, targetId());
    if (run !== generation) return;
    stored = true;
    sessions.unshift(meta);
  } catch (_) { /* A folder copy can still succeed if browser storage is full. */ }
  if (run !== generation) return;
  if (usesFolder) {
    if (stored) pending.add(meta.id);
    progress('Saving audio and timeline to the OneDrive folder…');
    if (stored && !onPC) status('Saved on this tablet. Copying to your paired PC…');
    try {
      await copySession(meta, blob, stored);
      copied = true;
    } catch (_) { /* Keep browser recovery independent from the folder. */ }
    if (run !== generation) return;
    if (pending.size || copied) showPending();
    else progress();
  }
  const note = meta.stoppedBy === 'parent' ? '' :
    meta.stoppedBy === 'hidden' ? 'Recording stopped when the page was hidden. ' :
    'Recording was interrupted. Check the saved audio. ';
  const message = stored
    ? copied ? 'Saved in this browser and your OneDrive folder on ' + (onPC ? 'this PC.' : 'the paired PC.')
      : usesFolder ? 'Saved in this browser. The OneDrive copy is pending. Retry above or unlock again.'
      : 'Saved in this browser.'
    : copied ? 'Saved to the OneDrive folder only. The browser library could not save this session.'
    : 'This session could not be saved. Download the audio and timeline before leaving or locking.';
  status(note + message, !!note || !stored || (usesFolder && !copied));
  unsaved = !stored && !copied;
  ready();
  review(meta, blob, copied && !stored);
}
$('start').onclick = async () => {
  if (!canRecord || busy || unsaved || invitedHost() || !$('consent').checked || document.hidden) return;
  disable(true);
  forgetReview();
  status('Allow microphone access to start. You can cancel while waiting.');
  try {
    await startSession(() => status('Saving… Keep this page open.'), finished);
  } catch (e) {
    ready();
    status(e.name === 'NotAllowedError' ? 'Microphone access was denied. Allow it in site settings to record.' :
      'Could not start recording. Check your microphone and try again.', true);
  }
};

async function init() {
  if (window.top !== window) return status('Open Parent feedback directly in its own tab.', true);
  try {
    store = await openStore();
    lock();
    if (!canRecord) {
      status('Recording is unavailable in this browser. You can still review saved sessions.', true);
    }
  } catch (_) {
    status('Recording requires HTTPS and local browser storage. Open this site directly and allow site data.', true);
  }
}
window.addEventListener('beforeunload', e => {
  if (unsaved || (busy && $('cancel').hidden && !$('setup').hidden)) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener('pageshow', e => { if (e.persisted && store && !unsaved) lock(); });
init();
