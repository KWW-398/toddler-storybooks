// Run with Playwright on NODE_PATH. No real microphone or external network.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname, '..');
const path = require('node:path');
const fs = require('node:fs');
const base = 'https://reading.test/toddler-storybooks/';
const phrase = 'Synthetic playback only';

async function run(browser) {
  const page = await browser.newPage({viewport:{width:930,height:520}, permissions:['microphone']});
  page.setDefaultTimeout(6500);
  const errors = [], external = [], realRequests = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', m => { if (m.type() === 'error' && process.env.VERBOSE) console.log(m.text()); });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.href.startsWith(base) || request.method() !== 'GET') {
      external.push([url.host, request.method()]);
      return route.abort();
    }
    realRequests.push(url.pathname);
    const name = decodeURIComponent(url.pathname.slice(new URL(base).pathname.length));
    let file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) && file !== root) return route.abort();
    if (name.endsWith('/') || name === '') file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({status:404, body:''});
    return route.fulfill({path:file});
  });
  await page.addInitScript(() => {
    if (window !== top) return;
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.inputs = [];
    navigator.mediaDevices.getUserMedia = async opts => {
      if (window.deny) throw new DOMException('Test denial', 'NotAllowedError');
      const stream = await get(opts);
      window.inputs.push(stream);
      if (window.hold) await new Promise(resolve => window.release = resolve);
      return stream;
    };
  });
  async function shot(name) {
    if (!process.env.EVIDENCE) return;
    await page.screenshot({path:path.join(process.env.EVIDENCE, name + '.png'), fullPage:true});
  }
  const goto = () => page.goto(base + 'feedback/');
  const unlock = async () => {
    await page.fill('#secret', phrase);
    await page.click('#enter');
    await page.waitForSelector('#setup');
  };
  const start = async () => {
    await page.check('#consent');
    await page.click('#start');
  };
  const allEnded = () => page.evaluate(() => inputs.every(stream => !stream.active));
  await goto();
  await page.waitForSelector('#gate');
  await shot('welcome');
  await unlock();
  assert(await page.isDisabled('#start'));
  assert.equal(await page.evaluate(() => inputs.length), 0);
  await shot('setup');
  await page.evaluate(() => window.deny = true);
  await start();
  await page.getByText(/access was denied/).waitFor();
  assert(await page.isDisabled('#start'));
  await page.evaluate(() => { window.deny = false; window.hold = true; });
  await start();
  await page.waitForFunction(() => !!window.release);
  await page.click('#cancel');
  await page.evaluate(() => { window.hold = false; release(); });
  await page.waitForFunction(() => !inputs[0].active);
  assert(await page.isHidden('#live'));
  await start();
  const reader = page.frameLocator('#readerHost iframe');
  await reader.locator('#categories a').first().waitFor();
  assert.equal(await reader.locator('#feedbackLink').count(), 0);
  await reader.locator('.all').click();
  await reader.locator('[href="books/brush-brush-sparkle/"]').click();
  await reader.locator('#startNoMic').click();
  await reader.locator('#next').click();
  await page.click('#mark');
  await shot('recording');
  await page.waitForTimeout(3700);
  await reader.locator('#home').click();
  await reader.locator('.all').click();
  await reader.locator('[href="books/woodland/?story=picnic"]').click();
  await reader.locator('#noMic').click();
  await page.click('#mark');
  await page.waitForTimeout(1200);
  await page.click('#stop');
  await page.waitForSelector('#review');
  assert(await allEnded());
  assert.match(await page.textContent('#status'), /Saved/);
  assert.equal(await page.locator('#timeline .idea').count(), 2);
  const readTimeline = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#json')]);
    return JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  };
  const data = await readTimeline();
  if (process.env.VERBOSE) console.log(data);
  assert(data.events.some(e => e.type === 'page_turn'));
  assert(data.events.some(e => e.type === 'tap' && e.control === 'Next'));
  assert(data.events.some(e => e.type === 'idea' && e.screen.includes('Picnic')));
  assert(!JSON.stringify(data).includes(phrase));
  assert(data.events.every((e,i) => !i || e.ms >= data.events[i-1].ms));
  await page.check('#onlyMarks');
  assert.equal(await page.locator('#timeline button').count(), 2);
  await page.locator('#timeline .idea').last().click();
  await page.waitForFunction(() => !document.querySelector('#listen').paused);
  await page.waitForFunction(() => document.querySelector('#listen').currentTime > 1);
  await shot('review');
  const [sound] = await Promise.all([page.waitForEvent('download'),page.click('#download')]);
  assert(fs.statSync(await sound.path()).size > 1000);
  await page.click('#lock');
  assert(await page.isHidden('#review'));
  assert.equal(await page.getAttribute('#listen','src'), null);
  await page.reload();
  await page.setViewportSize({width:360, height:760});
  await page.waitForSelector('#gate');
  await shot('mobile');
  await unlock();
  await page.click('#sessions button');
  await page.waitForSelector('#review');
  assert.deepEqual(await readTimeline(), data);
  await shot('mobile-review');
  await page.locator('#patterns summary').click();
  assert.equal(await page.locator('#rows tr').count(), 2);
  await shot('mobile-patterns');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  page.once('dialog', d => d.accept());
  const [zip] = await Promise.all([page.waitForEvent('download'), page.click('#exportAll')]);
  assert(fs.statSync(await zip.path()).size > fs.statSync(await sound.path()).size);
  page.once('dialog', d => d.accept());
  await page.click('#remove');
  await page.getByText('Session deleted.').waitFor();
  assert.equal(await page.locator('#sessions button').count(), 0);

  // One continuous recording can load every shelf title without PostHog.
  await start();
  await reader.locator('.all').waitFor();
  await shot('mobile-live');
  await page.setViewportSize({width:820,height:410});
  const titles = await page.evaluate(() => BOOKSHELF.map(book => book.href));
  for (const href of titles) {
    await page.frames()[1].goto(base + href);
    await page.waitForFunction(() => !!document.querySelector('iframe')?.contentWindow.Analytics);
    assert(await page.isVisible('#live'), href);
    assert(await page.frames()[1].evaluate(() => !window.posthog && !Analytics.fullEnabled()), href);
  }
  for (const href of ['privacy/','labs/my-story/','labs/songs/','labs/word-garden/','labs/my-voice/','retry-demo/']) {
    await page.frames()[1].goto(base + href);
    assert(await page.isVisible('#live'), href);
    assert(await page.frames()[1].evaluate(() => !window.posthog && !Analytics.fullEnabled()), href);
  }
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {configurable:true, value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForSelector('#review');
  assert(await allEnded());
  assert.match(await page.textContent('#status'), /hidden/);
  await page.evaluate(() => delete document.hidden);
  await start();
  await reader.locator('.all').waitFor();
  await page.waitForTimeout(600);
  await page.evaluate(() => inputs.at(-1).getAudioTracks()[0].dispatchEvent(new Event('ended')));
  await page.waitForSelector('#review');
  assert(await allEnded());
  assert.match(await page.textContent('#status'), /interrupted/);
  // If the encrypted write fails, let a parent download the unsaved result.
  await start();
  await reader.locator('.all').waitFor();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'audio') throw new DOMException('Test quota', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.waitForTimeout(600);
  await page.click('#stop');
  await page.waitForSelector('#review');
  assert(await allEnded());
  assert.match(await page.textContent('#status'), /could not be saved/);
  assert(await page.getAttribute('#download', 'href'));
  assert(await page.isDisabled('#start'));
  page.once('dialog', d => d.accept());
  await page.click('#remove');
  await page.getByText('Session deleted.').waitFor();
  assert.equal(await page.locator('#sessions button').count(), 2);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log('Passed recording, denial, cancellation, playback, export, lock, reload, delete, visibility,',
    titles.length, 'books and network isolation across', realRequests.length, 'local requests.');
}

(async () => {
  const browser = await chromium.launch({ channel:process.env.PLAYWRIGHT_CHANNEL,
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'] });
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
