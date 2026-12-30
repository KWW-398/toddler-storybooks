# Run: python3 shared/analytics.headless_check.py
# Needs playwright and Google Chrome. All PostHog requests are intercepted; no real events are sent.
import asyncio, functools, http.server, json, os, threading
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = '/toddler-storybooks'
results = []

class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = urlsplit(path).path
        if p.startswith(PREFIX + '/'):
            path = path[len(PREFIX):]
        return super().translate_path(path)
    def log_message(self, *args):
        pass
    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            pass

STUB = r"""
(function(){
 const old=window.posthog;
 let options={};
 const ph={
   __loaded:false,
   init:function(key,o){options=o;ph.__loaded=true;window.__record({type:'init',key:key,api_host:o.api_host,person_profiles:o.person_profiles,disable_session_recording:o.disable_session_recording,autocapture:o.autocapture});return ph;},
   capture:function(event,props,o){
     const e=options.before_send({event:event,properties:Object.assign({},props)});
     if(e)window.__record({type:'event',event:e.event,props:e.properties,transport:o&&o.transport||null});
   },
   identify:function(){window.__record({type:'identify'});},
   opt_out_capturing:function(){ph.out=true;},
   opt_in_capturing:function(){ph.out=false;},
   has_opted_out_capturing:function(){return !!ph.out;}
 };
 window.posthog=ph;
 (old&&old._i||[]).forEach(function(a){ph.init(a[0],a[1]);});
})();
"""

def check(name, ok, extra=None):
    results.append(bool(ok))
    print(('  ok   ' if ok else '  FAIL ') + name + ((' -> ' + str(extra)) if extra is not None and not ok else ''))

async def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = 'http://127.0.0.1:%d%s/' % (srv.server_address[1], PREFIX)
    try:
      async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),
            args=['--autoplay-policy=no-user-gesture-required'])

        async def context(mode='fake'):
            ctx = await browser.new_context(viewport={'width':1280,'height':900})
            data = {'records':[], 'requests':[], 'errors':[], 'pageerrors':[]}
            await ctx.expose_binding('__record', lambda source, item: data['records'].append(item))
            if mode in ('dnt','gpc'):
                prop = "doNotTrack:'1'" if mode=='dnt' else "globalPrivacyControl:true"
                await ctx.add_init_script("Object.defineProperty(navigator, %s, {value:%s});" %
                    (json.dumps('doNotTrack' if mode=='dnt' else 'globalPrivacyControl'), json.dumps('1') if mode=='dnt' else 'true'))
            if mode=='optout':
                await ctx.add_init_script("localStorage.setItem('tsb_analytics_opt_out','1');")
            await ctx.add_init_script("""
              // Keep tests independent of installed speech voices.
              if(window.speechSynthesis){speechSynthesis.speak=function(u){setTimeout(function(){if(u.onend)u.onend();},0);};}
              Element.prototype.requestFullscreen=function(){return Promise.resolve();};
            """)
            async def config(route):
                key = '' if mode=='none' else 'phc_fake'
                await route.fulfill(status=200,content_type='application/javascript',
                    body="window.AnalyticsConfig={POSTHOG_KEY:%s,POSTHOG_HOST:'https://us.i.posthog.com'};" % json.dumps(key))
            await ctx.route('**/shared/analytics-config.js*',config)
            async def external(route):
                url=route.request.url
                if "shared/analytics-config.js" in url:                    await config(route); return
                if url.startswith('http://127.0.0.1:'):
                    await route.continue_(); return
                if 'posthog' in url:
                    data['requests'].append(url)
                    if mode=='blocked': await route.abort(); return
                    if url.endswith('/static/array.js'):
                        await route.fulfill(status=200,content_type='application/javascript',body=STUB);return
                    await route.fulfill(status=200,content_type='application/json',body='{}');return
                await route.abort()
            await ctx.route('**/*',external)
            pg=await ctx.new_page()
            pg.on('pageerror',lambda e:data['pageerrors'].append(str(e)))
            pg.on('console',lambda m:data['errors'].append(m.text) if m.type=='error' else None)
            return ctx,pg,data

        def events(d): return [r for r in d['records'] if r['type']=='event']
        def named(d,n): return [e for e in events(d) if e['event']==n]
        async def settle(pg): await pg.wait_for_timeout(180)
        async def click(pg,sel): await pg.locator(sel).first.evaluate('(e)=>e.click()'); await settle(pg)
        async def hide(pg):
            await pg.evaluate("""() => {
              Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
              Object.defineProperty(document,'hidden',{configurable:true,value:true});
              document.dispatchEvent(new Event('visibilitychange'));
              window.dispatchEvent(new Event('pagehide'));
            }""")
            await settle(pg)

        ctx,pg,d=await context()
        await pg.goto(base); await settle(pg)
        check('shelf sends app_open and shelf_view',[e['event'] for e in events(d)]==['app_open','shelf_view'],events(d))
        await pg.locator('a[data-shelf="explore"]').click(); await settle(pg)
        check('opening a collection sends shelf_view',any(e['props'].get('shelf')=='explore' for e in named(d,'shelf_view')))
        await pg.locator('#grid a[href="books/why-does-the-moon-change/"]').click()
        await pg.wait_for_url('**/why-does-the-moon-change/'); await settle(pg)
        check('app_open occurs once per tab session',len(named(d,'app_open'))==1,events(d))
        await click(pg,'#startNoMic')
        check('picture story opens',any(e['props'].get('format')=='picture' and e['props'].get('story_id')=='why-does-the-moon-change' for e in named(d,'story_open')),events(d))
        await click(pg,'#next')
        await click(pg,'.vbtn[data-voice="male"]')
        check('Mama/Papa voice switch',any(e['props'].get('voice')=='Papa' for e in named(d,'voice_switch')),events(d))
        await pg.evaluate("""() => {
          if(!document.querySelector('[data-narration="elevenlabs"]')){
            const b=document.createElement('button');b.setAttribute('data-narration','elevenlabs');
            document.getElementById('voices').appendChild(b);
          }
          document.querySelector('[data-narration="elevenlabs"]').click();
        }""")
        await settle(pg)
        check('ElevenLabs voice switch',any(e['props'].get('voice')=='ElevenLabs' for e in named(d,'voice_switch')))
        await click(pg,'#alwaysBtn')
        check('listening settings change',len(named(d,'settings_change'))==1,events(d))
        count=await pg.evaluate('window.BOOK.pages.length')
        for _ in range(count-2): await pg.locator('#next').evaluate('(e)=>e.click()')
        await settle(pg)
        check('page views and completion',len(named(d,'page_view'))==count and len(named(d,'story_complete'))==1,events(d))
        await hide(pg)
        ex=named(d,'story_exit')
        check('one exit with beacon transport',len(ex)==1 and ex[0]['props'].get('last_page')==count and ex[0]['transport']=='sendBeacon' and isinstance(ex[0]['props'].get('seconds'),(int,float)),ex)
        ids=set(e['props']['distinct_id'] for e in events(d))
        check('same anonymous ID across pages',len(ids)==1)
        check('never identifies a person',not any(r['type']=='identify' for r in d['records']))

        await pg.goto(base+'books/animal-friends-words/'); await settle(pg)
        await click(pg,'#startNoMic')
        await click(pg,'#next')
        for frac in [.26,.3,.51,.76,1,1]:
            await pg.evaluate("""f => {const v=document.getElementById('pageVideo');
              v.pause();
              Object.defineProperty(v,'duration',{configurable:true,value:10});
              Object.defineProperty(v,'currentTime',{configurable:true,writable:true,value:10*f});
              v.dispatchEvent(new Event(f===1?'ended':'timeupdate'));
            }""",frac)
        await settle(pg)
        vp=named(d,'video_progress')
        check('video format and each quartile once',any(e['props'].get('story_id')=='animal-friends-words' and e['props'].get('format')=='video' for e in named(d,'story_open')) and [e['props']['pct'] for e in vp]==[25,50,75,100],vp)

        await pg.goto(base+'episodes/miss-sunny-messy-clean/?listen=1&missing=.2'); await settle(pg)
        await pg.evaluate("""() => {
          window.SpeechRecognition=undefined; window.webkitSpeechRecognition=undefined;
        }""")
        await click(pg,'#startBtn')
        # Skip the opening clip to reach the first checkpoint.
        await pg.evaluate('window.__skip()')
        await pg.wait_for_function("document.getElementById('listen') && !document.getElementById('listen').hidden",timeout=10000)
        await pg.evaluate("window.__simulateHeard('this is a private sentence')")
        await pg.wait_for_function("window.__episodeState().attempt===2 && !document.getElementById('listen').hidden",timeout=15000)
        await pg.evaluate("window.__simulateHeard('messy')")
        await settle(pg)
        ep=named(d,'retry_attempt')
        check('episode retry and pass',len(ep)==2 and ep[0]['props']['passed'] is False and ep[1]['props']['passed'] is True and len(named(d,'retry_pass'))==1,ep)
        for _ in range(15):
            if await pg.evaluate("window.__episodeState().phase==='end'"): break
            await pg.evaluate("window.__skip()")
            await settle(pg)
        check('episode open and complete',any(e['props'].get('format')=='episode' for e in named(d,'story_open')) and any(e['props'].get('story_id')=='miss-sunny-messy-clean' for e in named(d,'story_complete')),events(d))

        await pg.goto(base+'retry-demo/');await settle(pg)
        await pg.evaluate("""async () => {
          RetryFlow.saveSettings({maxTries:4,ttsVoiceURI:'private voice uri'});
          const c=RetryFlow.ask({target:'banana',useMic:false,useTts:false,settings:{silenceTimeoutMs:100}});
          await new Promise(r=>setTimeout(r,250));
          await c.cancel();
          const c2=RetryFlow.ask({target:'car',useMic:false,useTts:false,settings:{silenceTimeoutMs:5000}});
          await new Promise(r=>setTimeout(r,30));
          c2.simulateRecognition(['car'],true);
          await c2.promise;
        }""")
        await settle(pg)
        check('RetryFlow attempts, pass, and settings',
          any(e['props'].get('word')=='banana' and not e['props']['passed'] for e in named(d,'retry_attempt')) and
          any(e['props'].get('word')=='car' for e in named(d,'retry_pass')) and
          any(e['props'].get('key')=='maxTries' and e['props'].get('value')==4 for e in named(d,'settings_change')),events(d)[-15:])
        raw=json.dumps(d['records'])
        check('no transcripts or voice URIs in events','private sentence' not in raw and 'private voice uri' not in raw)

        # The other reader types.
        for path,selector,sid in [
          ('books/wait-for-duck/','#tap','wait-for-duck'),
          ('books/woodland/?story=care','#noMic','woodland-care')]:
            await pg.goto(base+path);await settle(pg);await click(pg,selector)
            check('alternative reader '+sid,any(e['props'].get('story_id')==sid for e in named(d,'page_view')),events(d)[-5:])
        await pg.goto(base+'books/bunnys-picnic-rescue/');await settle(pg)
        await pg.evaluate("""() => {
          const bs=[...document.querySelectorAll('#welcome button')];
          const b=bs.find(x=>/no mic|without|不開/i.test(x.id+' '+x.textContent));
          (b||document.getElementById('start')).click();
        }""")
        await settle(pg)
        check('alternative reader bunnys-picnic-rescue',any(e['props'].get('story_id')=='bunnys-picnic-rescue' for e in named(d,'page_view')),events(d)[-5:])

        await pg.goto(base);await settle(pg)
        await pg.locator('footer a[href="privacy/"]').first.click()
        await pg.wait_for_url('**/privacy/');await settle(pg)
        before=len(events(d))
        await pg.check('#optOut');await settle(pg)
        check('privacy page opt-out persists',await pg.evaluate("localStorage.getItem('tsb_analytics_opt_out')==='1' && localStorage.getItem('tsb_analytics_id')===null"))
        req=len(d['requests'])
        await pg.goto(base);await settle(pg)
        check('opted-out browser sends nothing and loads no SDK',len(events(d))==before and len(d['requests'])==req)
        await pg.goto(base+'privacy/');await pg.uncheck('#optOut');await settle(pg)
        await pg.goto(base);await settle(pg)
        check('opting back in resumes analytics',len(events(d))>before)
        check('no page errors in enabled flow',not d['pageerrors'],d['pageerrors'])
        await ctx.close()

        for mode in ['none','dnt','gpc','optout','blocked']:
            ctx,pg,d=await context(mode)
            await pg.goto(base);await settle(pg)
            await pg.goto(base+'books/why-does-the-moon-change/');await settle(pg)
            await click(pg,'#startNoMic');await click(pg,'#next');await hide(pg)
            if mode=='blocked':
                check('blocked SDK does not break reading',not d['pageerrors'] and await pg.evaluate('window.__reader.index')==1,d['pageerrors'])
            else:
                check(mode+': no PostHog requests, events, or errors',not d['requests'] and not d['records'] and not d['errors'] and not d['pageerrors'],d)
            await ctx.close()
        await browser.close()
    finally:
        srv.shutdown()
    print('\n%d passed, %d failed' % (sum(results),len(results)-sum(results)))
    if not all(results): raise SystemExit(1)

asyncio.run(main())
