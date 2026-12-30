# Headless Chrome check for /retry-demo/. Run: python3 shared/retry-flow.headless_check.py
# Needs: pip install playwright, and Google Chrome (set CHROME=/path to override).
import asyncio, json, subprocess, sys, time
from playwright.async_api import async_playwright
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8779
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
results = []
def check(name, ok, extra=''):
    results.append(ok)
    print(('  ok   ' if ok else '  FAIL ') + name + (' -> ' + str(extra) if extra and not ok else ''))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        for path in ['/retry-demo/', '/retry-demo/?test=1', '/']:
            pg = await b.new_page()
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto('http://localhost:%d%s' % (PORT, path), wait_until='load')
            check('no console errors on ' + path, not errs, errs)
            if path == '/':
                has = await pg.evaluate("!!document.querySelector('a.labs[href*=retry-demo]')")
                check('bookshelf has Labs link', has)
            if path == '/retry-demo/':
                # real mode with fake mic: Start, ensure prompting -> listening, VAD init
                await pg.evaluate("document.getElementById('startBtn').click()")
                await pg.wait_for_timeout(2500)
                st = await pg.evaluate('window.__retryDemo.ctrl && window.__retryDemo.ctrl.getState()')
                check('real mode starts a listening session', st and st['tryNumber'] == 1, st)
                errs2 = [e for e in errs]
                check('no console errors after Start (fake mic)', not errs2, errs2)
                await pg.evaluate("document.getElementById('gear').click()")
                vis = await pg.evaluate("!document.getElementById('settings').hidden")
                check('gear opens settings panel', vis)
                await pg.click('#strictness button[data-v=strict]')
                s = await pg.evaluate("JSON.parse(localStorage.getItem('tsb_retry_flow_settings_v1')).strictness")
                check('strictness saved to localStorage', s == 'strict', s)
                await pg.evaluate("localStorage.clear()")
            if path == '/retry-demo/?test=1':
                async def run(js):
                    return await pg.evaluate(js)
                # Case 1: match on try 1
                r = await run("""async () => { const d = window.__retryDemo; d.select(0); d.start();
                  await new Promise(r=>setTimeout(r,20)); d.ctrl.simulateRecognition(['nana'], true);
                  return await d.ctrl.promise; }""")
                check('banana: "nana" passes on try 1', r['reason']=='match' and r['tries']==1, r)
                # Case 2: miss, model, then match on try 2
                r = await run("""async () => { const d = window.__retryDemo; d.select(1); d.start();
                  await new Promise(r=>setTimeout(r,20)); d.ctrl.simulateRecognition(['dog'], true);
                  await new Promise(r=>setTimeout(r,500)); const t = d.ctrl.getState().tryNumber;
                  d.ctrl.simulateRecognition(['cah'], true); const res = await d.ctrl.promise; res.midTry = t; return res; }""")
                check('car: "dog" misses -> try 2, "cah" passes', r['reason']=='match' and r['tries']==2 and r['midTry']==2, r)
                # Case 3: VAD-only attempts pass on final try
                r = await run("""async () => { const d = window.__retryDemo; d.select(5); d.start();
                  const w = ms=>new Promise(r=>setTimeout(r,ms)); await w(20);
                  await d.ctrl.simulateVad(); await w(100); await d.ctrl.simulateVad(); await w(100);
                  await d.ctrl.simulateVad(); return await d.ctrl.promise; }""")
                check('clean: unrecognized voice x3 passes on try 3', r['reason']=='voice-attempt-pass' and r['tries']==3, r)
                # Case 4: L1 epenthesis
                r = await run("""async () => { const d = window.__retryDemo; d.select(5); d.start();
                  await new Promise(r=>setTimeout(r,20)); d.ctrl.simulateRecognition(['cleanuh','clean a'], true);
                  return await d.ctrl.promise; }""")
                check('clean: "cleanuh" passes on try 1', r['reason']=='match' and r['tries']==1, r)
                # Case 5: silence -> final model-and-continue
                r = await run("""async () => { localStorage.setItem('tsb_retry_flow_settings_v1', JSON.stringify({silenceTimeoutMs: 150}));
                  const d = window.__retryDemo; d.select(3); d.start(); return await d.ctrl.promise; }""")
                check('hello: silence ends with final model-and-continue', r['reason']=='final-model' and r['passed'], r)
                await pg.wait_for_timeout(50)
                ui = await run("document.getElementById('word').textContent")
                check('auto-advances to the next word (messy)', ui == 'messy', ui)
                check('no console errors after ladder runs', not errs, errs)
                await pg.set_viewport_size({'width': 390, 'height': 844})
                await pg.evaluate("localStorage.clear()")
                await pg.goto('http://localhost:%d/retry-demo/' % PORT)
                await pg.screenshot(path='/tmp/retry-demo-phone.png')
                await pg.set_viewport_size({'width': 1280, 'height': 800})
                await pg.click('#gear')
                await pg.click('#debug')
                await pg.screenshot(path='/tmp/retry-demo-settings.png')
            await pg.close()
        await b.close()
try:
    asyncio.run(main())
finally:
    srv.terminate()
print('%d passed, %d failed' % (sum(results), len(results) - sum(results)))
sys.exit(0 if all(results) else 1)
