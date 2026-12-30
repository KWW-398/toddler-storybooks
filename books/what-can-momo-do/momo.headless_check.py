# Headless Chrome check for What Can Momo Do?. Run: python3 books/what-can-momo-do/momo.headless_check.py
# Optional: BASE_URL=https://.../toddler-storybooks/ to check a deployed site.
import asyncio, functools, http.server, json, os, sys, tempfile, threading, wave
import numpy as np
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TMP = tempfile.mkdtemp(prefix="momo-check-")
results = []

def check(name, ok, extra=None):
    results.append(bool(ok))
    print(("  ok   " if ok else "  FAIL ") + name + ((" -> " + str(extra)) if extra is not None and not ok else ""), flush=True)

def make_wav(name, bursts):
    sr = 48000
    parts = []
    rng = np.random.default_rng(1)
    def quiet(sec):
        parts.append(rng.normal(0, 0.001, int(sr * sec)))
    quiet(1.6)
    for amp, sec in bursts:
        t = np.arange(int(sr * sec)) / sr
        x = np.sin(2*np.pi*320*t) + .5*np.sin(2*np.pi*640*t) + .25*np.sin(2*np.pi*960*t)
        parts.append(np.clip(amp*x, -1, 1))
        quiet(2.2)
    quiet(30)
    data = np.concatenate(parts)
    path = os.path.join(TMP, name + ".wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((data * 32767).astype("<i2").tobytes())
    return path

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
    def handle(self):
        try: super().handle()
        except (BrokenPipeError, ConnectionResetError): pass

STUB = r"""
(() => {
 localStorage.setItem('tsb_analytics_opt_out','1');
 window.__spoken=[]; window.__recs=[]; window.__streams=[]; window.__events=[];
 Element.prototype.requestFullscreen=function(){return Promise.resolve();};
 if(window.speechSynthesis){
   speechSynthesis.speak=function(u){
     if(u.text && u.text.trim()) window.__spoken.push(u.text);
     setTimeout(function(){if(u.onend)u.onend();},30);
   };
   speechSynthesis.cancel=function(){};
 }
 class FakeSR {
   constructor(){this.active=false;window.__recs.push(this);}
   start(){this.active=true;setTimeout(()=>{if(this.active&&this.onstart)this.onstart();},10);}
   stop(){this.abort();}
   abort(){if(!this.active)return;this.active=false;setTimeout(()=>{if(this.onend)this.onend();},0);}
 }
 window.SpeechRecognition=window.webkitSpeechRecognition=FakeSR;
 window.__say=(texts,final=true)=>{
   if(typeof texts==='string')texts=[texts];
   const active=window.__recs.filter(r=>r.active);
   const r=active[active.length-1];
   if(!r||!r.onresult)return false;
   const res=texts.map(t=>({transcript:t,confidence:.9}));res.isFinal=final;
   r.onresult({resultIndex:0,results:[res]});return true;
 };
 if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia){
   const orig=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async c=>{const s=await orig(c);window.__streams.push(s);return s;};
 }
 // Shorten narration for tests only.
 const origPlay=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   try{this.defaultPlaybackRate=16;this.playbackRate=16;}catch(e){}
   return origPlay.call(this);
 };
})();
"""

async def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = os.environ.get("BASE_URL", f"http://127.0.0.1:{srv.server_address[1]}/")
    silent = make_wav("silent", [])
    async with async_playwright() as p:
        async def session(wav=silent, timeout=6500, query="", mic=True, ios=False, extra="", viewport=None):
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=[
                "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                "--use-file-for-fake-audio-capture=" + wav + "%noloop",
                "--autoplay-policy=no-user-gesture-required",
                "--disable-gpu"])
            ctx = await b.new_context(viewport=viewport or {"width":1280,"height":800})
            await ctx.add_init_script(STUB)
            await ctx.add_init_script("localStorage.setItem('tsb_retry_flow_settings_v1', %s);" % json.dumps(json.dumps({"silenceTimeoutMs":timeout})))
            if extra: await ctx.add_init_script(extra)
            await ctx.route("**/*posthog*/**", lambda route: route.abort())
            await ctx.route("**/shared/analytics-config.js*", lambda route: route.fulfill(
                status=200, content_type="application/javascript", body="window.AnalyticsConfig={POSTHOG_KEY:''};"))
            pg = await ctx.new_page()
            errs=[]
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg._errs=errs
            await pg.goto(base + "books/what-can-momo-do/" + query, wait_until="load")
            await pg.evaluate("""() => {
              const a=window.Analytics; const t=a.track.bind(a);
              a.track=(e,p)=>{window.__events.push({e,p});return t(e,p);};
            }""")
            await pg.click("#startBtn" if mic else "#startNoMic")
            return b, pg

        async def listening(pg, n=1, timeout=20000):
            await pg.wait_for_function("""n => {const m=window.__reader.momo; return m&&m.controller&&m.state.phase==='listening'&&m.state.tryNumber===n;}""", arg=n, timeout=timeout)

        async def at(pg, i, timeout=20000):
            await pg.wait_for_function("i => window.__reader.index===i", arg=i, timeout=timeout)

        async def video(pg):
            await pg.wait_for_function("""() => {const v=document.getElementById('pageVideo');return v&&!v.hidden&&!v.paused&&v.currentTime>0;}""", timeout=10000)
            return await pg.evaluate("document.getElementById('pageVideo').getAttribute('data-src')")

        async def finish(b, pg, name):
            check(name + ": no page errors", not pg._errs, pg._errs)
            await b.close()

        opened=[]
        orig_session=session
        async def tracked(**kw):
            x=await orig_session(**kw); opened.append(x[0]); return x
        session=tracked

        async def correct():
            b,pg=await session()
            await listening(pg)
            st=await pg.evaluate("__reader.momo.state")
            check("first try uses normal threshold", st["target"]=="jump" and st["threshold"]==.62, st)
            check("listening indicator visible", await pg.is_visible("#momoHear"))
            await pg.screenshot(path=os.path.join(TMP,"listening.png"))
            check("recognition active", await pg.evaluate("__say(['jumping!'])"))
            await at(pg,1)
            check("correct answer plays jump video", await video(pg)=="video/jump.mp4")
            spoken=await pg.evaluate("__spoken")
            check("warm praise before video", any("Great job" in x for x in spoken), spoken)
            ev=await pg.evaluate("__events")
            check("retry analytics emitted", any(x["e"]=="retry_attempt" and x["p"]["passed"] for x in ev) and any(x["e"]=="retry_pass" for x in ev), ev)

            await listening(pg)
            await pg.evaluate("__say(['拍拍手'])")  # contains 拍手, accepted as Chinese for clap
            await at(pg,6)
            check("Chinese answer selects matching action", await video(pg)=="video/clap.mp4")
            await listening(pg)
            await pg.evaluate("__say('next')")
            await at(pg,7)
            check("voice next", True)
            await listening(pg)
            await pg.evaluate("__say('back')")
            await at(pg,6)
            check("voice back", True)
            await listening(pg)
            await pg.evaluate("__say('again')")
            await pg.wait_for_timeout(100)
            check("voice again stays on page", await pg.evaluate("__reader.index")==6)

            await listening(pg)
            await pg.keyboard.press("ArrowLeft")
            await at(pg,5)
            check("arrow key still turns pages", True)
            await listening(pg)
            check("only one microphone stream remains", await pg.evaluate("__streams.filter(s=>s.getTracks().some(t=>t.readyState==='live')).length")==1)

            # Turn mode toggle: click Voice to switch, then click again to turn off.
            await pg.locator("#micBtn").evaluate("e=>e.click()")
            await listening(pg)
            check("turn mode listens after narration", await pg.evaluate("__reader.mode")=="turn")
            await pg.locator("#micBtn").evaluate("e=>e.click()")
            await pg.wait_for_timeout(200)
            off=await pg.evaluate("""() => ({mode:__reader.mode,ctrl:!!__reader.momo.controller,
              live:__streams.filter(s=>s.getTracks().some(t=>t.readyState==='live')).length})""")
            check("turning voice off releases microphone", off["mode"]=="off" and not off["ctrl"] and off["live"]==0, off)

            await pg.locator('[data-verb="dance"]').evaluate("e=>e.click()")
            await at(pg,10)
            check("existing verb buttons work", await video(pg)=="video/dance.mp4")
            await finish(b,pg,"correct")

        async def shout():
            wav=make_wav("shout",[(8,.8),(8,.8),(.05,.8)])
            b,pg=await session(wav=wav)
            seen={"indicator":False,"max":0}
            for _ in range(300):
                d=await pg.evaluate("""() => {const e=document.getElementById('momoHear');return {
                  index:__reader.index, visible:!!e&&!e.hidden, hearing:!!e&&e.classList.contains('hearing'),
                  level:e?parseFloat(e.style.getPropertyValue('--level')||0):0,
                  text:document.getElementById('momoStatus')?document.getElementById('momoStatus').textContent:''};}""")
                if d["hearing"]:
                    if not seen["indicator"]: await pg.screenshot(path=os.path.join(TMP,"hearing.png"))
                    seen["indicator"]=True
                seen["max"]=max(seen["max"],d["level"])
                if d["index"]==1: break
                await pg.wait_for_timeout(60)
            await at(pg,1,3000)
            res=await pg.evaluate("__reader.momo.results[0]")
            vad=await pg.evaluate("__reader.momo.vadEvents")
            hist=await pg.evaluate("__reader.momo.history")
            check("unrecognized shout passes on third try", res["reason"]=="voice-attempt-pass" and res["tries"]==3, {"res":res,"vad":vad,"hist":hist})
            attempts=[v for v in vad if v["type"]=="vad-attempt"]
            check("clipped loud audio detected", len(attempts)>=2 and attempts[0]["peakRms"]>.4, attempts)
            print("    shout peaks:", [round(v["peakRms"],3) for v in attempts])
            th=[h["threshold"] for h in hist if h["phase"]=="listening" and h["page"]==0]
            check("thresholds loosen", th==[.62,.42,0], th)
            check("indicator reacts to voice volume", seen["indicator"] and seen["max"]>.2, seen)
            check("shout plays action video", await video(pg)=="video/jump.mp4")
            await finish(b,pg,"shout")

        async def shout_recognized():
            wav=make_wav("loud",[(3,1.2)])
            b,pg=await session(wav=wav)
            await pg.wait_for_function("() => document.getElementById('momoHear') && document.getElementById('momoHear').classList.contains('hearing')", timeout=20000)
            await pg.evaluate("__say('jump')")
            await at(pg,1)
            res=await pg.evaluate("__reader.momo.results[0]")
            check("recognized shout passes on first try", res["reason"]=="match" and res["tries"]==1,res)
            await finish(b,pg,"recognized shout")

        async def silence():
            b,pg=await session(timeout=2200)
            await listening(pg,2)
            spoken=await pg.evaluate("__spoken")
            check("silence models the word", any(x.startswith("I'm listening! Jump!") for x in spoken),spoken)
            vad=await pg.evaluate("__reader.momo.vadEvents.filter(e=>e.type==='vad-attempt')")
            check("silence is not a voice attempt", not vad,vad)
            await pg.evaluate("__say('jup')")
            await at(pg,1)
            res=await pg.evaluate("__reader.momo.results[0]")
            check("later answer passes after modeling",res["passed"] and res["tries"]>=2,res)
            check("video plays after retry",await video(pg)=="video/jump.mp4")
            await finish(b,pg,"silence")

        async def override():
            b,pg=await session()
            await listening(pg)
            await pg.keyboard.press("Enter")
            await at(pg,1)
            res=await pg.evaluate("__reader.momo.results[0]")
            check("Enter override approves answer",res["reason"]=="parent-approved",res)
            check("override plays video",await video(pg)=="video/jump.mp4")
            await listening(pg)
            await pg.locator("#momoApprove").dblclick()
            await at(pg,2)
            res=await pg.evaluate("__reader.momo.results[1]")
            check("corner double-tap override",res["reason"]=="parent-approved",res)
            await pg.keyboard.press("Space")
            await pg.wait_for_timeout(100)
            check("Space still replays current page",await pg.evaluate("__reader.index")==2)
            await finish(b,pg,"override")

        async def ios():
            b,pg=await session(query="?ios=1",viewport={"width":844,"height":390})
            # iOS narration uses Web Audio; wait for it or speed things by switching via override.
            await listening(pg,1,30000)
            await pg.screenshot(path=os.path.join(TMP,"ios.png"))
            bounds=await pg.evaluate("""()=>{const r=document.getElementById('momoHear').getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:innerWidth,h:innerHeight};}""")
            check("indicator fits a landscape phone",bounds["l"]>=0 and bounds["t"]>=0 and bounds["r"]<=bounds["w"] and bounds["b"]<=bounds["h"],bounds)
            await pg.evaluate("__say('jump')")
            await at(pg,1)
            check("iOS audio path plays action video",await video(pg)=="video/jump.mp4")
            await finish(b,pg,"iOS")

            deny="""if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('denied','NotReadableError'));"""
            b,pg=await session(query="?ios=1",extra=deny)
            await pg.keyboard.press("ArrowRight")
            await pg.keyboard.press("Enter")
            await at(pg,2,30000)
            check("override works on iOS path",await video(pg)=="video/sit.mp4?v=momo-sit2")
            await finish(b,pg,"iOS mic fallback")

        async def nomice():
            b,pg=await session(mic=False)
            await pg.wait_for_timeout(1200)
            d=await pg.evaluate("({ctrl:!!__reader.momo.controller,streams:__streams.length,hidden:document.getElementById('momoHear').hidden})")
            check("No mic does not open microphone",not d["ctrl"] and d["streams"]==0 and d["hidden"],d)
            await pg.keyboard.press("ArrowRight")
            await at(pg,1)
            await finish(b,pg,"no mic")

        async def turn():
            b,pg=await session(timeout=15000,viewport={"width":1440,"height":1000})
            expected=["jump","sit","eat","sleep","run","clap","wave","drink","hug","dance","turn"]
            await listening(pg)
            buttons=await pg.locator("#verbBar [data-verb]").evaluate_all("els=>els.map(e=>e.dataset.verb)")
            check("all 11 verb buttons appear",buttons==expected and await pg.evaluate("__reader.verbs")==expected,buttons)
            btn=pg.locator('[data-verb="turn"]')
            check("turn button is visible with Chinese label",await btn.is_visible() and "轉一圈" in await btn.inner_text())
            await btn.click()
            await at(pg,11)
            check("turn button plays turn video",await video(pg)=="video/turn.mp4")
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');
              return i.complete && i.naturalWidth>0 && i.getAttribute('src').startsWith('img/page11.webp');}""")
            d=await pg.evaluate("""() => {
              const i=document.getElementById('pageImg'), v=document.getElementById('pageVideo');
              const a=i.getBoundingClientRect(), b=v.getBoundingClientRect();
              return {w:i.naturalWidth,h:i.naturalHeight,text:BOOK.pages[11].text,
                muted:v.muted,voice:__reader.voice,active:document.querySelector('[data-verb="turn"]').classList.contains('on'),
                videoBottom:b.bottom,bandTop:a.top+a.height*1080/1410,imageTop:a.top,error:v.error&&v.error.code};
            }""")
            check("page 11 shows the 1400 px picture with text band",d["w"]==1400 and d["h"]==1028 and d["text"]=="The bunny is turning around.",d)
            check("video stays above the bilingual text band",abs(d["videoBottom"]-d["bandTop"])<3,d)
            check("turn uses the Grok voice from its video",d["voice"]=="grok" and not d["muted"] and not d["error"],d)
            check("turn button is highlighted",d["active"],d)
            labels=await pg.evaluate("""async () => {
              const out={};
              for (const g of ['female','male']) {
                const r=await fetch('audio/'+g+'/page11.mp3');
                out[g]={status:r.status,size:(await r.arrayBuffer()).byteLength};
              }
              return out;
            }""")
            check("Mama and Papa page 11 audio load",all(x["status"]==200 and x["size"]>1000 for x in labels.values()),labels)
            for g in ["female","male"]:
                await pg.locator('[data-voice="'+g+'"]').evaluate("e=>e.click()")
                await pg.wait_for_function("""g => {const p=__reader.player;
                  return (p.currentSrc||p.src).includes('audio/'+g+'/page11.mp3') && p.currentTime>0;}""",arg=g,timeout=10000)
                check(g+" narration plays on page 11",await pg.evaluate("document.getElementById('pageVideo').muted"))
            await pg.locator('[data-voice="grok"]').evaluate("e=>e.click()")
            check("switching back restores Grok video voice",await video(pg)=="video/turn.mp4")

            # Restart recognition on an earlier page between spoken commands.
            utterances=[]
            for c in ["turn","turn around","turning","turning around"]:
                utterances.extend([c,"bunny "+c])
            utterances.extend(["tun","turn aroun"])
            for k,u in enumerate(utterances):
                start=10 if k%3==2 else 1
                verb="dance" if start==10 else "jump"
                await pg.locator('[data-verb="'+verb+'"]').evaluate("e=>e.click()")
                await at(pg,start)
                await listening(pg)
                await pg.wait_for_function("() => __recs.some(r=>r.active&&r.onresult)")
                check("recognizer hears "+u,await pg.evaluate("u=>__say(u)",u))
                await at(pg,11)
                check("voice '"+u+"' jumps to page 11",await video(pg)=="video/turn.mp4")

            # Last page: legacy recognition remains available for next/back.
            await pg.wait_for_function("() => !__reader.audioPlaying && __recs.some(r=>r.active&&r.onresult)",timeout=20000)
            check("last page listens",await pg.evaluate("__say('back')"))
            await at(pg,10)
            check("voice back leaves page 11",True)
            await listening(pg)
            await pg.evaluate("__say('next')")
            await at(pg,11)
            check("voice next reaches page 11",True)
            await finish(b,pg,"turn")

            # No-mic desktop screenshot of the picture and its bilingual band.
            b,pg=await session(mic=False,viewport={"width":1440,"height":1100})
            await pg.locator('[data-verb="turn"]').click()
            await at(pg,11)
            check("turn button works without microphone",await video(pg)=="video/turn.mp4")
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');return i.complete&&i.naturalWidth>0;}""")
            # Capture the still picture, then the playing video.
            await pg.evaluate("""() => {document.getElementById('pageVideo').style.visibility='hidden';}""")
            await pg.wait_for_timeout(1700)
            await pg.screenshot(path=os.environ.get("TURN_SCREENSHOT",os.path.join(TMP,"page11-desktop.png")))
            await pg.evaluate("""() => {document.getElementById('pageVideo').style.visibility='';}""")
            check("turn video still plays after showing picture",await pg.evaluate("""() => {
              const v=document.getElementById('pageVideo');return !v.paused&&!v.hidden&&v.readyState>=2;}"""))
            await finish(b,pg,"turn without microphone")

            b,pg=await session(mic=False,query="?ios=1",viewport={"width":844,"height":390})
            fits=await pg.evaluate("""() => [...document.querySelectorAll('#verbBar [data-verb]')].every(e=>{
              const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&e.scrollWidth<=e.clientWidth+1;})""")
            await pg.screenshot(path=os.path.join(TMP,"page11-phone.png"))
            check("all 11 buttons fit a landscape phone",fits)
            await finish(b,pg,"turn on phone")

        async def sit():
            ver="?v=momo-sit2"
            b,pg=await session(timeout=15000,viewport={"width":1440,"height":1100})
            await listening(pg)
            btn=pg.locator('[data-verb="sit"]')
            check("sit button is visible with Chinese label",await btn.is_visible() and "坐下來" in await btn.inner_text())
            utterances=[]
            for c in ["sit","sit down","sitting","sitting down"]:
                utterances.extend([c,"bunny "+c])
            utterances.extend(["坐","坐下來"])
            for k,u in enumerate(utterances):
                start="jump" if k%2==0 else "dance"
                await pg.locator('[data-verb="'+start+'"]').evaluate("e=>e.click()")
                await at(pg,1 if start=="jump" else 10)
                await listening(pg)
                await pg.wait_for_function("() => __recs.some(r=>r.active&&r.onresult)")
                check("recognizer hears "+u,await pg.evaluate("u=>__say(u)",u))
                await at(pg,2)
                check("voice '"+u+"' jumps to page 2",await video(pg)=="video/sit.mp4"+ver)
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');
              return i.complete && i.naturalWidth>0 && i.getAttribute('src')==='img/page02.webp?v=momo-sit2';}""")
            d=await pg.evaluate("""() => {
              const i=document.getElementById('pageImg'), v=document.getElementById('pageVideo');
              const a=i.getBoundingClientRect(), b=v.getBoundingClientRect();
              return {w:i.naturalWidth,h:i.naturalHeight,text:BOOK.pages[2].text,
                muted:v.muted,voice:__reader.voice,
                vw:v.videoWidth,vh:v.videoHeight,duration:v.duration,
                active:document.querySelector('[data-verb="sit"]').classList.contains('on'),
                videoBottom:b.bottom,bandTop:a.top+a.height*1080/1410,error:v.error&&v.error.code,
                pixels:(()=>{const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;
                  c.getContext('2d').drawImage(i,0,0);return c.toDataURL('image/png').split(',')[1];})()};
            }""")
            import base64, io
            from PIL import Image, ImageChops
            shown=Image.open(io.BytesIO(base64.b64decode(d.pop("pixels")))).convert("RGB")
            if not os.environ.get("BASE_URL"):
                expected_img=Image.open(os.path.join(ROOT,"books/what-can-momo-do/img/page02.webp")).convert("RGB")
                check("page 2 displays the rebuilt picture",shown.size==expected_img.size and ImageChops.difference(shown,expected_img).getbbox() is None)
            check("page 2 uses the new English caption",d["w"]==1400 and d["h"]==1028 and d["text"]=="The bunny is sitting down.",d)
            check("page 2 video stays above the bilingual text band",abs(d["videoBottom"]-d["bandTop"])<3,d)
            check("new sit video plays with the Grok voice",d["voice"]=="grok" and not d["muted"] and not d["error"] and d["vw"]==1280 and d["vh"]==704,d)
            check("sit button is highlighted",d["active"],d)
            for g in ["female","male"]:
                await pg.locator('[data-voice="'+g+'"]').evaluate("e=>e.click()")
                await pg.wait_for_function("""a => {const p=__reader.player;
                  return (p.currentSrc||p.src).includes('audio/'+a[0]+'/page02.mp3'+a[1]) && p.currentTime>0;}""",arg=[g,ver],timeout=10000)
                check(g+" narration plays on page 2",await pg.evaluate("document.getElementById('pageVideo').muted"))
            await pg.locator('[data-voice="grok"]').evaluate("e=>e.click()")
            check("switching back restores Grok voice for sitting",await video(pg)=="video/sit.mp4"+ver)
            await finish(b,pg,"sit")

            b,pg=await session(mic=False,viewport={"width":1440,"height":1100})
            await pg.locator('[data-verb="sit"]').click()
            await at(pg,2)
            check("sit button works without microphone",await video(pg)=="video/sit.mp4"+ver)
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');return i.complete&&i.naturalWidth>0;}""")
            await pg.wait_for_timeout(1700)
            await pg.screenshot(path=os.environ.get("SIT_SCREENSHOT",os.path.join(TMP,"page02-desktop.png")))
            check("sit video still plays for desktop screenshot",await pg.evaluate("""() => {
              const v=document.getElementById('pageVideo');return !v.paused&&!v.hidden&&v.readyState>=2;}"""))
            await finish(b,pg,"sit without microphone")

        async def run():
            ver="?v=momo-run3"
            b,pg=await session(timeout=15000,viewport={"width":1440,"height":1100})
            await listening(pg)
            btn=pg.locator('[data-verb="run"]')
            check("run button is visible with Chinese label",await btn.is_visible() and "跑步" in await btn.inner_text())
            utterances=[]
            for c in ["run","running","run run","runs"]:
                utterances.extend([c,"bunny "+c])
            utterances.extend(["跑","跑步"])
            for k,u in enumerate(utterances):
                start="jump" if k%2==0 else "dance"
                await pg.locator('[data-verb="'+start+'"]').evaluate("e=>e.click()")
                await at(pg,1 if start=="jump" else 10)
                await listening(pg)
                await pg.wait_for_function("() => __recs.some(r=>r.active&&r.onresult)")
                check("recognizer hears "+u,await pg.evaluate("u=>__say(u)",u))
                await at(pg,5)
                check("voice '"+u+"' jumps to page 5",await video(pg)=="video/run.mp4"+ver)
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');
              return i.complete && i.naturalWidth>0 && i.getAttribute('src')==='img/page05.webp?v=momo-run3';}""")
            d=await pg.evaluate("""() => {
              const i=document.getElementById('pageImg'), v=document.getElementById('pageVideo');
              const a=i.getBoundingClientRect(), b=v.getBoundingClientRect();
              return {w:i.naturalWidth,h:i.naturalHeight,text:BOOK.pages[5].text,
                muted:v.muted,voice:__reader.voice,
                vw:v.videoWidth,vh:v.videoHeight,duration:v.duration,
                active:document.querySelector('[data-verb="run"]').classList.contains('on'),
                videoBottom:b.bottom,bandTop:a.top+a.height*1080/1410,error:v.error&&v.error.code,
                pixels:(()=>{const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;
                  c.getContext('2d').drawImage(i,0,0);return c.toDataURL('image/png').split(',')[1];})()};
            }""")
            import base64, io
            from PIL import Image, ImageChops
            shown=Image.open(io.BytesIO(base64.b64decode(d.pop("pixels")))).convert("RGB")
            if not os.environ.get("BASE_URL"):
                expected_img=Image.open(os.path.join(ROOT,"books/what-can-momo-do/img/page05.webp")).convert("RGB")
                check("page 5 displays the rebuilt picture",shown.size==expected_img.size and ImageChops.difference(shown,expected_img).getbbox() is None)
            check("page 5 uses the new English caption",d["w"]==1400 and d["h"]==1028 and d["text"]=="The bunny is running.",d)
            check("page 5 video stays above the bilingual text band",abs(d["videoBottom"]-d["bandTop"])<3,d)
            check("new run video plays with the Grok voice",d["voice"]=="grok" and not d["muted"] and not d["error"] and d["vw"]==1280 and d["vh"]==720,d)
            check("run button is highlighted",d["active"],d)
            for g in ["female","male"]:
                await pg.locator('[data-voice="'+g+'"]').evaluate("e=>e.click()")
                await pg.wait_for_function("""a => {const p=__reader.player;
                  return (p.currentSrc||p.src).includes('audio/'+a[0]+'/page05.mp3'+a[1]) && p.currentTime>0;}""",arg=[g,"?v=momo-run2"],timeout=10000)
                check(g+" narration plays on page 5",await pg.evaluate("document.getElementById('pageVideo').muted"))
            await pg.locator('[data-voice="grok"]').evaluate("e=>e.click()")
            check("switching back restores Grok voice for running",await video(pg)=="video/run.mp4"+ver)
            await finish(b,pg,"run")

            b,pg=await session(mic=False,viewport={"width":1440,"height":1100})
            await pg.locator('[data-verb="run"]').click()
            await at(pg,5)
            check("run button works without microphone",await video(pg)=="video/run.mp4"+ver)
            await pg.wait_for_function("""() => {const i=document.getElementById('pageImg');return i.complete&&i.naturalWidth>0;}""")
            await pg.wait_for_timeout(1700)
            await pg.screenshot(path=os.environ.get("RUN_SCREENSHOT",os.path.join(TMP,"page05-desktop.png")))
            check("run video still plays for desktop screenshot",await pg.evaluate("""() => {
              const v=document.getElementById('pageVideo');return !v.paused&&!v.hidden&&v.readyState>=2;}"""))
            await finish(b,pg,"run without microphone")

        try:
            for name,fn in [("correct",correct),("shout",shout),("recognized",shout_recognized),("silence",silence),("override",override),("ios",ios),("nomics",nomice),("turn",turn),("sit",sit),("run",run)]:
                if os.environ.get("ONLY") and os.environ["ONLY"] not in name: continue
                try:
                    await fn()
                except Exception as e:
                    check(name+" completed",False,repr(e))
                    for b in opened:
                        try:
                            for c in b.contexts:
                                for pg in c.pages:
                                    print(await pg.evaluate("""() => ({i:window.__reader&&__reader.index,state:window.__reader&&__reader.momo&&__reader.momo.state,
                                    h:window.__reader&&__reader.momo&&__reader.momo.history,v:window.__reader&&__reader.momo&&__reader.momo.vadEvents,
                                    spoken:window.__spoken,audio:window.__reader&&__reader.audioPlaying})"""))
                            await b.close()
                        except Exception: pass
        finally:
            for b in opened:
                try: await b.close()
                except Exception: pass
            srv.shutdown()

try:
    asyncio.run(main())
finally:
    print("screenshots:",TMP)
    print(f"{sum(results)} passed, {len(results)-sum(results)} failed")
sys.exit(0 if results and all(results) else 1)
