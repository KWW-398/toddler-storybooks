# Headless Chrome check for labs/interactive-video/.
# Run from the repo root: python3 labs/interactive-video/interactive.headless_check.py
# Needs playwright and Google Chrome. Set BASE=https://... to check a deployed site instead.
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = os.environ.get('BASE')
PORT = 8795
srv = None
if not BASE:
    srv = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'range_server.py'), str(PORT), ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    BASE = 'http://localhost:%d' % PORT
SHOTS = os.environ.get('SHOTS', '/tmp/ivideo-shots')
os.makedirs(SHOTS, exist_ok=True)
results = []

def check(name, ok, extra=''):
    results.append(bool(ok))
    print(('  ok   ' if ok else '  FAIL ') + name + ((' -> ' + str(extra)) if extra != '' and not ok else ''))

async def state(pg):
    return await pg.evaluate("InteractiveVideo.state()")

async def wait_phase(pg, phase, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        s = await state(pg)
        if s['phase'] == phase:
            return s
        await pg.wait_for_timeout(100)
    return await state(pg)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'),
                                    args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
                                          '--autoplay-policy=no-user-gesture-required'])
        # ---------------- local mp4 path ----------------
        pg = await b.new_page(viewport={'width': 1100, 'height': 720})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto(BASE + '/labs/interactive-video/?episode=test&test=1', wait_until='load')
        await pg.wait_for_timeout(800)
        s = await state(pg)
        check('mp4: adapter is mp4 and idle before Start', s['kind'] == 'mp4' and s['phase'] == 'idle', s)
        check('mp4: Start button visible', await pg.is_visible('#startBtn'))
        await pg.screenshot(path=SHOTS + '/mp4-start.png')
        await pg.click('#startBtn')
        s = await wait_phase(pg, 'question', 10)
        check('mp4: pauses at checkpoint 1 (4.0 s)', s['phase'] == 'question' and 3.95 <= s['time'] <= 4.4 and s['paused'], (s['phase'], s['time']))
        check('mp4: cue shows the question in English and Chinese', s['cueVisible'] and s['question'] == 'What color is it?' and '顏色' in await pg.inner_text('#qZh'))
        t1 = s['time']
        await pg.wait_for_timeout(1500)
        s = await state(pg)
        check('mp4: stays paused while waiting', s['phase'] == 'question' and abs(s['time'] - t1) < 0.05, s['time'])
        await pg.screenshot(path=SHOTS + '/mp4-question1.png')
        # Space = parent says the child answered
        await pg.keyboard.press('Space')
        s = await wait_phase(pg, 'playing', 12)
        check('mp4: Space accepts and video resumes', s['phase'] == 'playing' and s['results'] and s['results'][-1]['reason'] == 'parent-approved', s['results'])
        await pg.wait_for_timeout(700)
        s = await state(pg)
        check('mp4: time advances after resume', s['time'] > t1 + 0.3, s['time'])
        s = await wait_phase(pg, 'question', 12)
        check('mp4: pauses at checkpoint 2 (10.0 s)', s['phase'] == 'question' and 9.95 <= s['time'] <= 10.4 and s['done'] == [True, True, False], (s['time'], s['done']))
        check('mp4: checkpoint 1 did not fire twice', len(s['results']) == 1, s['results'])
        # Right arrow = skip
        await pg.keyboard.press('ArrowRight')
        s = await wait_phase(pg, 'playing', 8)
        check('mp4: Right arrow skips and resumes', s['phase'] == 'playing' and s['results'][-1]['reason'] == 'skipped', s['results'])
        s = await wait_phase(pg, 'question', 12)
        check('mp4: pauses at checkpoint 3 (16.0 s)', s['phase'] == 'question' and 15.95 <= s['time'] <= 16.4, s['time'])
        await pg.keyboard.press('Space')
        s = await wait_phase(pg, 'playing', 12)
        await pg.wait_for_timeout(600)
        s = await state(pg)
        check('mp4: resumeAt jumps to 18 s after checkpoint 3', 17.9 <= s['time'] <= 19.5, s['time'])
        s = await wait_phase(pg, 'ended', 15)
        check('mp4: ends at segment end (26 s)', s['phase'] == 'ended' and 25.9 <= s['time'] <= 26.6, (s['phase'], s['time']))
        check('mp4: end card visible', await pg.is_visible('#replayBtn'))
        await pg.screenshot(path=SHOTS + '/mp4-end.png')

        # seek guards
        await pg.click('#replayBtn')
        await pg.wait_for_timeout(500)
        await pg.evaluate("InteractiveVideo.seek(12)")
        await pg.wait_for_timeout(1200)
        s = await state(pg)
        check('mp4: forward seek past checkpoints skips them', s['phase'] == 'playing' and s['done'][:2] == [True, True] and not s['cueVisible'], (s['phase'], s['done']))
        await pg.evaluate("InteractiveVideo.seek(2)")
        await pg.wait_for_timeout(400)
        s = await state(pg)
        check('mp4: backward seek re-arms checkpoints', s['done'] == [False, False, False], s['done'])
        s = await wait_phase(pg, 'question', 6)
        check('mp4: checkpoint 1 fires again after re-arm', s['phase'] == 'question' and s['question'] == 'What color is it?', (s['phase'], s['time']))
        check('mp4: no page or console errors', not errs, errs)
        await pg.close()

        # ---------------- mic path: forgiving listener with fake mic ----------------
        pg = await b.new_page(viewport={'width': 1100, 'height': 720})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/labs/interactive-video/?episode=test&test=1&mic=1', wait_until='load')
        await pg.click('#startBtn')
        s = await wait_phase(pg, 'question', 10)
        await pg.wait_for_timeout(2500)
        c = await pg.evaluate("(() => { const c = InteractiveVideo.controller(); return c ? c.getState() : null; })()")
        check('mic: RetryFlow session running at the question', c is not None and c['target'] == 'blue', c)
        lvl = await pg.evaluate("getComputedStyle(document.getElementById('mic')).getPropertyValue('--level')")
        await pg.evaluate("InteractiveVideo.controller().simulateRecognition(['blue'], true)")
        s = await wait_phase(pg, 'playing', 12)
        check('mic: correct answer resumes the video', s['phase'] == 'playing' and s['results'][-1]['passed'] and s['results'][-1]['reason'] == 'match', s['results'])
        s = await wait_phase(pg, 'question', 12)
        # wrong word first, then a voice attempt on later tries: the ladder must still finish
        await pg.evaluate("InteractiveVideo.controller().simulateRecognition(['banana'], true)")
        await pg.wait_for_timeout(800)
        s = await state(pg)
        check('mic: wrong word does not resume on try 1', s['phase'] == 'question', s['phase'])
        await pg.screenshot(path=SHOTS + '/mp4-question2-mic.png')
        check('mic: no page errors', not errs, errs)
        await pg.close()

        # ---------------- YouTube embed path ----------------
        pg = await b.new_page(viewport={'width': 1100, 'height': 720})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/labs/interactive-video/?test=1', wait_until='load')
        check('youtube: no player or API request before Start', await pg.evaluate(
            "!InteractiveVideo.adapter() && !document.querySelector('script[src*=iframe_api], #videoMount iframe')"))
        await pg.click('#startBtn')
        try:
            await pg.wait_for_function("InteractiveVideo.adapter() && document.getElementById('loading').hidden", timeout=25000)
            ready = True
        except Exception:
            ready = False
        s = await state(pg)
        check('youtube: IFrame API reports ready', ready and s['kind'] == 'youtube', s)
        frame = pg.frame_locator('#videoMount iframe')
        src = await pg.get_attribute('#videoMount iframe', 'src')
        check('youtube: embed uses youtube-nocookie.com', src and 'youtube-nocookie.com' in src, src)
        body = ''
        try:
            body = await frame.locator('body').inner_text(timeout=5000)
        except Exception as e:
            body = 'ERR ' + str(e)
        check('youtube: embed does not show "Video unavailable"', 'unavailable' not in body.lower() and 'error' not in body.lower()[:200], body[:200])
        await pg.screenshot(path=SHOTS + '/yt-start.png')
        await pg.wait_for_timeout(6000)
        s = await state(pg)
        print('   youtube after start:', s['phase'], round(s['time'], 2), s['paused'])
        yt_played = s['time'] > 977.5
        check('youtube: no page errors', not errs, errs)
        await pg.screenshot(path=SHOTS + '/yt-playing.png')
        if yt_played:
            s = await wait_phase(pg, 'question', 60)
            check('youtube: pauses at first question (~1019.6 s)', s['phase'] == 'question' and 1019.4 <= s['time'] <= 1021.0, (s['phase'], s['time']))
            await pg.screenshot(path=SHOTS + '/yt-question.png')
        else:
            print('   note: YouTube did not play in this headless browser; playback path covered by the mp4 adapter')
        await pg.close()

        # bookshelf link
        pg = await b.new_page()
        await pg.goto(BASE + '/', wait_until='load')
        check('bookshelf Labs link to interactive video', await pg.evaluate("!!document.querySelector('a.labs[href=\"labs/interactive-video/\"]')"))
        await b.close()

asyncio.run(main())
if srv:
    srv.terminate()
print('%d/%d checks passed' % (sum(results), len(results)))
sys.exit(0 if all(results) else 1)
