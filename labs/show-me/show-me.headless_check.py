import asyncio, sys, json, time
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8811'
FAKE = '/workspace/show-me-work/fake/'
results = []
def check(name, ok, extra=''):
    results.append(bool(ok)); print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else ' -> ' + str(extra)))

async def st(pg): return await pg.evaluate('ShowMe.state()')

async def wait_for(pg, pred, timeout=30):
    end = time.time() + timeout
    s = await st(pg)
    while time.time() < end:
        s = await st(pg)
        if pred(s): return s
        await pg.wait_for_timeout(100)
    return s

async def launch(p, video, mic=False):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + FAKE + video, '--autoplay-policy=no-user-gesture-required']
    if mic: args.append('--use-file-for-fake-audio-capture=' + FAKE + 'silence.wav')
    return await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=args)

async def main():
    async with async_playwright() as p:
        # 1. colors: red held up -> success; then Space and ArrowRight drive the rest to the end
        b = await launch(p, 'red.y4m')
        pg = await b.new_page(viewport={'width': 1000, 'height': 820})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        resp = await pg.goto(BASE + '/labs/show-me/?test=1')
        check('page loads', resp.status == 200, resp.status)
        await pg.uncheck('#sayBack')
        await pg.screenshot(path='/workspace/show-me-work/shot_start.png')
        await pg.click('#startBtn')
        s = await wait_for(pg, lambda s: s['phase'] == 'looking')
        check('colors: reaches looking on round red', s['round'] == 'red' and s['phase'] == 'looking', s)
        t_look = time.time()
        s = await wait_for(pg, lambda s: s['phase'] == 'celebrate', 6)
        dt = time.time() - t_look
        check('colors: red in the box is detected', s['phase'] == 'celebrate', s['phase'])
        check('debounce: success not before ~0.7 s of holding (%.2fs after looking began)' % dt, dt >= 0.65, dt)
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path='/workspace/show-me-work/shot_celebrate.png')
        s = await wait_for(pg, lambda s: s['phase'] == 'looking' and s['index'] == 1, 15)
        check('advances to next color round', s['index'] == 1 and s['round'] == 'blue', (s['index'], s['round']))
        # red is still held up, but the round asks for blue: must not pass
        await pg.wait_for_timeout(3000)
        s = await st(pg)
        check('red object does not pass the blue round', s['round'] == 'blue' and s['phase'] in ('looking', 'hint'), (s['round'], s['phase']))
        await pg.keyboard.press('Space')
        s = await wait_for(pg, lambda s: s['index'] == 2 and s['phase'] in ('looking', 'asking'), 15)
        check('Space counts the round as found (parent override)', s['index'] == 2 and s['found'][1] is True, (s['index'], s['found']))
        s = await wait_for(pg, lambda s: s['phase'] == 'looking', 10)
        await pg.keyboard.press('ArrowRight')
        s = await wait_for(pg, lambda s: s['index'] == 3, 15)
        check('ArrowRight skips the round (not counted)', s['index'] == 3 and s['found'][2] is False, (s['index'], s['found']))
        s = await wait_for(pg, lambda s: s['phase'] == 'looking', 10)
        await pg.keyboard.press('Space')
        s = await wait_for(pg, lambda s: s['phase'] == 'done', 20)
        check('game reaches the end screen', s['phase'] == 'done', s['phase'])
        await pg.wait_for_timeout(800)
        await pg.screenshot(path='/workspace/show-me-work/shot_done.png')
        check('no page errors (colors)', not errs, errs)
        await b.close()

        # 2. hint after ~20 s with nothing found
        b = await launch(p, 'gray.y4m')
        pg = await b.new_page(viewport={'width': 1000, 'height': 820})
        await pg.goto(BASE + '/labs/show-me/?test=1')
        await pg.uncheck('#sayBack')
        await pg.click('#startBtn')
        s = await wait_for(pg, lambda s: s['phase'] == 'looking')
        t0 = time.time()
        s = await wait_for(pg, lambda s: s['hinted'], 30)
        check('hint after ~20 s with nothing found (%.1fs)' % (time.time() - t0), s['hinted'] and 18 < time.time() - t0 < 24, time.time() - t0)
        await pg.screenshot(path='/workspace/show-me-work/shot_hint.png')
        await b.close()

        # 3. brief flash of red (0.4 s) must not count
        b = await launch(p, 'red_flash2.y4m')
        pg = await b.new_page(viewport={'width': 1000, 'height': 820})
        await pg.goto(BASE + '/labs/show-me/?test=1')
        await pg.uncheck('#sayBack')
        await pg.click('#startBtn')
        s = await wait_for(pg, lambda s: s['phase'] == 'looking')
        passed = False
        for i in range(90):
            s = await st(pg)
            if s['phase'] == 'celebrate': passed = True; break
            await pg.wait_for_timeout(100)
        check('a 0.4 s flash of red does not count (debounce)', not passed, s['phase'])
        await b.close()

        # 4. say-it-back with RetryFlow, Space skips it
        b = await launch(p, 'red.y4m', mic=True)
        pg = await b.new_page(viewport={'width': 1000, 'height': 820})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/labs/show-me/?test=1')
        await pg.check('#sayBack')
        await pg.click('#startBtn')
        s = await wait_for(pg, lambda s: s['phase'] == 'sayback', 20)
        check('after success, asks the child to say the word (RetryFlow)', s['phase'] == 'sayback', s['phase'])
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/workspace/show-me-work/shot_sayback.png')
        await pg.keyboard.press('Space')
        s = await wait_for(pg, lambda s: s['index'] == 1, 15)
        check('Space moves on from say-it-back', s['index'] == 1, (s['phase'], s['index']))
        check('no page errors (sayback)', not errs, errs)
        await b.close()

        # 5. objects
        for video, target in [('o_car.y4m', 'car'), ('o_tennis.y4m', 'ball'), ('o_cup.y4m', 'cup'), ('o_book.y4m', 'book'), ('o_teddy.y4m', 'teddy_bear')]:
            b = await launch(p, video)
            pg = await b.new_page(viewport={'width': 1000, 'height': 820})
            await pg.goto(BASE + '/labs/show-me/?test=1&mode=objects')
            await pg.uncheck('#sayBack')
            await pg.click('#startBtn')
            for i in range(300):
                s = await st(pg)
                if s['round'] == target and s['phase'] in ('looking', 'hint'): break
                if s['phase'] in ('looking', 'hint'):
                    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(400)
                await pg.wait_for_timeout(150)
            s = await wait_for(pg, lambda s: s['phase'] == 'celebrate' or s['round'] != target, 10)
            idx = ['car', 'ball', 'cup', 'book', 'teddy_bear'].index(target)
            s = await st(pg)
            check('objects: %s detected by MediaPipe (detector %s)' % (target, s['detector']), s['found'][idx] is True, (s['found'], s['objects']))
            if target == 'car': await pg.screenshot(path='/workspace/show-me-work/shot_car.png')
            await b.close()

        # 6. teddy at the edge (outside the guide) does not count; a car does not count as teddy
        for video, label in [('o_teddy_edge.y4m', 'teddy bear outside the middle box'), ('o_car.y4m', 'car during teddy bear round')]:
            b = await launch(p, video)
            pg = await b.new_page(viewport={'width': 1000, 'height': 820})
            await pg.goto(BASE + '/labs/show-me/?test=1&mode=objects')
            await pg.uncheck('#sayBack')
            await pg.click('#startBtn')
            for i in range(300):
                s = await st(pg)
                if s['round'] == 'teddy_bear' and s['phase'] in ('looking', 'hint'): break
                if s['phase'] in ('looking', 'hint'):
                    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(400)
                await pg.wait_for_timeout(150)
            await pg.wait_for_timeout(5000)
            s = await st(pg)
            check('objects: %s does not count' % label, s['found'][4] is False and s['round'] == 'teddy_bear', (s['found'], s['round']))
            await b.close()

        # 7. bookshelf link, no KO
        b = await launch(p, 'gray.y4m')
        pg = await b.new_page(viewport={'width': 420, 'height': 860})
        await pg.goto(BASE + '/')
        n = await pg.locator('a[href="labs/show-me/"]').count()
        check('bookshelf links to labs/show-me/', n == 1, n)
        html = await pg.content()
        await pg.goto(BASE + '/labs/show-me/')
        html2 = await pg.content()
        import re
        check('no "KO" in page text', not re.search(r'\bKO\b', html2 + html))
        await pg.goto(BASE + '/labs/show-me/?test=1')
        await pg.screenshot(path='/workspace/show-me-work/shot_mobile_start.png')
        await pg.click('#startBtn')
        await wait_for(pg, lambda s: s['phase'] == 'looking', 20)
        await pg.screenshot(path='/workspace/show-me-work/shot_mobile.png')
        await b.close()
    print('passed %d/%d' % (sum(results), len(results)))
asyncio.run(main())
