// Run node feedback/store.check.cjs with Playwright on NODE_PATH.
// Set PLAYWRIGHT_CHANNEL=chrome to use an installed Chrome.
'use strict';
const path = require('node:path');
const { chromium } = require('playwright');

async function checkStore() {
  const { openStore } = await import('/store.js');
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  async function rejects(promise, code) {
    try { await promise; }
    catch (error) { if (error.code === code) return; throw error; }
    throw new Error('Expected rejection with ' + code);
  }
  function rawRecords() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('toddler-storybooks-feedback');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const names = ['settings', 'sessions', 'audio'];
        const tx = db.transaction(names);
        const reads = names.map(name => tx.objectStore(name).getAll());
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(reads.map(read => read.result));
        db.close();
      };
    });
  }

  const a = await openStore(), competing = await openStore();
  const passphrase = 'synthetic test 通行密語';
  check(!a.hasPassphrase, 'fresh library');
  await rejects(a.list(), 'locked');
  await a.unlock(passphrase);
  check(a.hasPassphrase, 'passphrase created');
  await rejects(competing.unlock('another passphrase'), 'store-changed');

  const now = Date.now();
  const session = days => ({
    id: crypto.randomUUID(), startedAt: now - days * 86400000, durationMs: 250,
    events: [{ label: 'test-private-event' }]
  });
  const recent = session(0), older = session(29), expired = session(31);
  const audio = new Blob(['test-private-audio'], { type: 'audio/webm;codecs=opus' });
  for (const meta of [recent, expired, older]) await a.save(meta, audio);
  const rows = await rawRecords();
  check(rows[1].length === 3 && rows[2].length === 3, 'sessions persisted');
  const raw = JSON.stringify(rows, (_, v) =>
    v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? new TextDecoder().decode(v) : v);
  check(!raw.includes('test-private') && !raw.includes(passphrase) && !raw.includes(audio.type),
    'found plaintext in IndexedDB');

  const b = await openStore();
  check(b.hasPassphrase && (await rawRecords())[2].length === 2, 'prune audio while locked');
  await rejects(b.unlock('incorrect'), 'wrong-passphrase');
  await rejects(b.list(), 'locked');
  await b.unlock(passphrase);
  check(JSON.stringify(await b.list()) === JSON.stringify([recent, older]), 'prune and sort sessions');
  check((await b.pendingCopies()).size === 2, 'older sessions initially pending');
  await b.markCopied(recent.id);
  check((await a.pendingCopies()).size === 1 && (await a.pendingCopies()).has(older.id), 'receipt persisted');
  const playback = await b.audio(recent.id);
  check(playback.type === audio.type && await playback.text() === await audio.text(), 'audio round trip');
  const device = {id:crypto.randomUUID(),token:'test-private-receiver',host:'test-private-host'};
  const onTablet = session(0);
  await b.setTablet(device);
  await b.save(onTablet, audio, device.id);
  check((await a.tablet()).token === device.token, 'pairing survives reopening');
  check((await b.pendingCopies(device.id)).has(onTablet.id), 'paired recording is queued');
  check(!(await b.pendingCopies()).has(onTablet.id) && !(await b.pendingCopies(device.id)).has(older.id),
    'never mix unpaired and paired sessions');
  check(!(await b.pendingCopies(crypto.randomUUID())).size, 'no redirection on pairing change');
  await b.remove(onTablet.id);
  await b.remove(recent.id);
  await b.markCopied(recent.id);
  check(!(await b.pendingCopies()).has(recent.id), 'deleted sessions stay deleted');
  await rejects(b.audio(recent.id), 'not-found');
  check((await b.list()).length === 1 && (await rawRecords())[2].length === 1, 'delete both records');
  b.lock();
  await rejects(b.tablet(), 'locked');
  await rejects(b.audio(older.id), 'locked');
  await rejects(b.remove(older.id), 'locked');
  await b.clear();
  check(!b.hasPassphrase && (await rawRecords())[2].length === 0, 'reset while locked');
  await b.unlock(passphrase);
  check(await b.tablet() === null, 'reset removes pairing');
  await b.save(older, audio);
  await rejects(a.save(recent, audio), 'store-changed');
  await rejects(a.clear(), 'store-changed');
  check((await b.list()).length === 1, 'stale tab must not affect recreated library');
  const c = await openStore();
  await c.clear();
  await c.unlock('replacement passphrase');
  await rejects(b.unlock('replacement passphrase'), 'store-changed');
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    // Use a fresh secure origin with every request answered locally.
    await page.route('**/*', route => {
      if (route.request().url() === 'https://localhost/store.js') {
        return route.fulfill({ path: path.join(__dirname, 'store.js'), contentType: 'text/javascript' });
      }
      return route.fulfill({ body: '<!doctype html>', contentType: 'text/html' });
    });
    await page.goto('https://localhost/');
    await page.evaluate(checkStore);
    console.log('Feedback storage checks passed.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
