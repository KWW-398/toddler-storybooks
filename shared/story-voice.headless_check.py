# Headless check for the forgiving listener in every story type. Run: python3 shared/story-voice.headless_check.py
# Optional: BASE_URL=https://.../toddler-storybooks/ to check a deployed site.
import asyncio, functools, http.server, json, os, sys, tempfile, threading, wave
import numpy as np
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
    srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=ROOT))
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    base=os.environ.get("BASE_URL",f"http://127.0.0.1:{srv.server_address[1]}/")
    silent=make_wav("silent",[])
    shout=make_wav("shout",[(8,.8),(8,.8),(8,.8),(8,.8),(8,.8)])
    opened=[]
    async with async_playwright() as p:
      async def open_story(kind,wav=silent):
        b=await p.chromium.launch(executable_path=os.environ.get("CHROME","/usr/bin/google-chrome"),args=[
          "--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",
          "--use-file-for-fake-audio-capture="+wav+"%noloop","--autoplay-policy=no-user-gesture-required"])
        opened.append(b)
        ctx=await b.new_context(viewport={"width":1280,"height":800})
        await ctx.add_init_script(STUB)
        await ctx.add_init_script(r"""
          localStorage.setItem('tsb_retry_flow_settings_v1',JSON.stringify({silenceTimeoutMs:12000}));
          localStorage.setItem('woodlandPicnic.automatic','no');
          // End video clips quickly in tests, after giving each clip a moment to play.
          setInterval(()=>{
            if(!location.pathname.includes('/episodes/'))return;
            for(const v of document.querySelectorAll('video#v0,video#v1')){
              if(!v.paused && v.onended){
                if(!v.__testStart || v.__testHandler!==v.onended){
                  v.__testStart=Date.now();v.__testHandler=v.onended;
                }else if(Date.now()-v.__testStart>450){
                  const h=v.onended;v.__testHandler=null;
                  v.pause();
                  h(new Event('ended'));
                }
              }
            }
          },150);
        """)
        await ctx.route("**/*posthog*/**",lambda route:route.abort())
        await ctx.route("**/shared/analytics-config.js*",lambda route:route.fulfill(status=200,content_type="application/javascript",body="window.AnalyticsConfig={POSTHOG_KEY:''};"))
        pg=await ctx.new_page();errs=[]
        pg.on("pageerror",lambda e:errs.append(str(e)))
        pg._errs=errs
        paths={
          "rescue":"books/rescue-team-words/",
          "animal":"books/animal-friends-words/",
          "vehicle":"books/the-vehicle-trip/",
          "moon":"books/why-does-the-moon-change/",
          "chat":"books/is-this-my-hat/",
          "duck":"books/wait-for-duck/",
          "knock":"books/knock-knock-good-night/",
          "picnic":"books/bunnys-picnic-rescue/?mode=talk",
          "woodland":"books/woodland/?story=picnic",
          "sunny":"episodes/miss-sunny-messy-clean/?listen=12"
        }
        await pg.goto(base+paths[kind],wait_until="load")
        click=lambda sel:pg.locator(sel).first.evaluate("e=>e.click()")
        if kind in ("rescue","animal","moon","vehicle"):
          await click("#startBtn")
          if kind=="vehicle":
            await pg.wait_for_timeout(300)
            await pg.keyboard.press("ArrowRight")
        elif kind in ("chat","duck","knock"):
          await click("#talk")
        elif kind=="picnic":
          await click("#start")
        elif kind=="woodland":
          await click("#start")
        elif kind=="sunny":
          await click("#startBtn")
        return b,pg

      async def wait(pg,n=1,timeout=25000):
        await pg.wait_for_function(r"""n=>{
          const r=window.__reader;
          if(r&&r.momo){return r.momo.controller&&r.momo.state.phase==='listening'&&r.momo.state.tryNumber===n;}
          const s=window.__storyVoice;
          return s&&s.controller&&s.state.phase==='listening'&&s.state.tryNumber===n;
        }""",arg=n,timeout=timeout)

      async def state(pg):
        return await pg.evaluate("""()=>{
          const r=window.__reader;
          const s=r&&r.momo?{state:r.momo.state,results:r.momo.results,vad:r.momo.vadEvents}:window.__storyVoice;
          return JSON.parse(JSON.stringify({state:s&&s.state,results:s&&s.results,vad:s&&s.vad,
            index:r?r.index:null,spoken:window.__spoken}));
        }""")

      async def close(b,pg,name):
        check(name+": no page errors",not pg._errs,pg._errs)
        await b.close();opened.remove(b)

      correct={
        "rescue":"flying high",
        "animal":"meet",
        "vehicle":"train",
        "chat":"a boot",
        "duck":"toot toot",
        "knock":"come in",
        "picnic":"help",
        "woodland":"ready",
        "sunny":"messy"
      }

      async def run_correct(kind):
        b,pg=await open_story(kind)
        await wait(pg)
        check(kind+": listening indicator",await pg.is_visible("#momoHear" if kind in ("rescue","animal") else "#storyVoice"))
        st=await state(pg)
        check(kind+": normal first threshold",st["state"]["threshold"]==.62,st["state"])
        if kind=="sunny":
          for wrong in ["clean","messy or clean","Is the table messy or clean?"]:
            await pg.evaluate("t=>__simulateHeard(t)",wrong)
            st=await state(pg)
            check("sunny rejects "+wrong,st["state"]["phase"]!="success" and not st["results"],st["state"])
            # A rejected answer ends that try. Keep checking until the last try without accepting.
            break
          await wait(pg,2)
          await pg.evaluate("__say('messy or clean')")
          await wait(pg,3)
          st=await state(pg)
          check("sunny rejected both early wrong answers",not any(x.get("reason")=="match" for x in st["results"]),st["results"])
        elif kind!="sunny":
          pass

        await pg.evaluate("t=>__say(t)",correct[kind])
        await pg.wait_for_function("""()=>{
          const r=window.__reader;
          const a=r&&r.momo?r.momo.results:window.__storyVoice.results;
          return a&&a.length>0;
        }""",timeout=10000)
        st=await state(pg)
        res=st["results"][0]
        check(kind+": correct answer matched",res["reason"]=="match",res)
        await pg.screenshot(path=os.path.join(TMP,kind+"-after.png"))
        if kind in ("rescue","animal","vehicle"):
          await pg.wait_for_timeout(300)
          print("   ",kind,"page",await pg.evaluate("__reader.index"))
        await close(b,pg,kind+" correct")

      async def run_shout(kind):
        b,pg=await open_story(kind,shout)
        heard=False
        for _ in range(500):
          d=await pg.evaluate("""()=>{
            const e=document.getElementById('storyVoice')||document.getElementById('momoHear');
            const r=window.__reader;
            const a=r&&r.momo?r.momo.results:window.__storyVoice&&window.__storyVoice.results;
            return {hearing:!!e&&!e.hidden&&e.classList.contains('hearing'),n:a?a.length:0};
          }""")
          heard=heard or d["hearing"]
          if d["n"]:break
          await pg.wait_for_timeout(80)
        st=await state(pg)
        res=(st["results"] or [{}])[0]
        check(kind+": clipped shout passes on try 3",res.get("reason")=="voice-attempt-pass" and res.get("tries")==3,st)
        check(kind+": indicator follows shout",heard,st)
        await close(b,pg,kind+" shout")

      async def run_override(kind):
        b,pg=await open_story(kind)
        await wait(pg)
        if kind=="sunny":await pg.keyboard.press("Space")
        else:await pg.keyboard.press("Enter")
        await pg.wait_for_function("""()=>{
          const r=window.__reader;
          const a=r&&r.momo?r.momo.results:window.__storyVoice.results;
          return a&&a.length>0;
        }""",timeout=10000)
        st=await state(pg)
        check(kind+": parent override",st["results"][0]["reason"]=="parent-approved",st)
        await close(b,pg,kind+" override")

      async def run_commands():
        b,pg=await open_story("moon",shout)
        await pg.wait_for_function("()=>window.__reader.questionDone() && __recs.some(r=>r.active)",timeout=20000)
        await pg.wait_for_selector("#storyVoice",state="visible")
        # Loud or random speech must never turn a page by itself.
        await pg.evaluate("__say('banana')")
        await pg.wait_for_timeout(3500)
        check("moon: unrelated voice does not turn page",await pg.evaluate("__reader.index")==0)
        await pg.evaluate("__say('next')")
        await pg.wait_for_function("__reader.index===1")
        check("moon: voice next",True)
        await pg.wait_for_function("()=>window.__reader.questionDone() && __recs.some(r=>r.active)",timeout=20000)
        await pg.wait_for_timeout(1200)
        await pg.evaluate("__say('back')")
        await pg.wait_for_function("__reader.index===0")
        check("moon: voice back",True)
        await close(b,pg,"moon")

        for kind in ["picnic","woodland"]:
          b,pg=await open_story(kind)
          await wait(pg)
          await pg.evaluate("__say('next')")
          await pg.wait_for_timeout(500)
          if kind=="woodland":
            txt=await pg.locator("#count").text_content()
            check("woodland: voice next",txt.strip().split("/")[0].strip()=="2" or "2" in txt.split("/")[0],txt)
            await pg.keyboard.press("ArrowLeft")
          else:
            loc=await pg.locator("#location").text_content()
            check("picnic: voice next", "2 /" in loc,loc)
          st=await state(pg)
          check(kind+": navigation did not count as an answer",not st["results"],st["results"])
          await close(b,pg,kind+" navigation")

        b,pg=await open_story("chat")
        await wait(pg)
        await pg.evaluate("__say('I choose red hat')")
        st=await state(pg)
        check("talk: unrelated answer is not accepted",not st["results"],st["results"])
        await close(b,pg,"talk wrong")

      selected=[s for s in os.environ.get("ONLY","").split(",") if s]
      jobs=[]
      quick=bool(os.environ.get("QUICK"))
      for kind in correct:
        jobs.append((kind+" correct",run_correct,kind))
      for kind in (["sunny"] if quick else ["rescue","vehicle","chat","picnic","woodland","sunny"]):
        jobs.append((kind+" shout",run_shout,kind))
      for kind in (["picnic"] if quick else ["animal","duck","knock","picnic","woodland","sunny","vehicle"]):
        jobs.append((kind+" override",run_override,kind))
      jobs.append(("commands",lambda *_:run_commands(),None))
      if selected:jobs=[j for j in jobs if any(s in j[0] for s in selected)]

      # Run a few browsers at a time to keep the suite reasonably short.
      sem=asyncio.Semaphore(3)
      async def worker(j):
        name,fn,arg=j
        async with sem:
          try:await fn(arg)
          except Exception as e:
            check(name+" completed",False,repr(e))
            for b in list(opened):
              try:
                for c in b.contexts:
                  for pg in c.pages:
                    print("   debug",pg.url,await state(pg),flush=True)
                    if name.startswith(pg.url.split("/")[-2]): pass
              except Exception:pass
      try:
        await asyncio.gather(*(worker(j) for j in jobs))
      finally:
        for b in list(opened):
          try:await b.close()
          except Exception:pass
        srv.shutdown()

try:
 asyncio.run(main())
finally:
 print("screenshots:",TMP)
 print(f"{sum(results)} passed, {len(results)-sum(results)} failed")
sys.exit(0 if results and all(results) else 1)
