#!/usr/bin/env python3
"""Headless Chrome checks. Run: python3 labs/songs/songs.headless_check.py"""
import asyncio, os, sys, subprocess, time, tempfile, wave, json, math, struct
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
with __import__("socket").socket() as sock:
    sock.bind(("127.0.0.1",0))
    PORT=sock.getsockname()[1]
BASE = os.environ.get("SONGS_URL", f"http://127.0.0.1:{PORT}/labs/songs/")
results = []

def check(name, ok, extra=""):
    results.append(bool(ok))
    print(("ok   " if ok else "FAIL ") + name + (f" -> {extra}" if extra != "" else ""), flush=True)

MOCK = """
window.SpeechRecognition = class {
 start(){ window.__rec=this; }
 stop(){} abort(){ if(window.__rec===this) window.__rec=null; }
};
window.webkitSpeechRecognition=window.SpeechRecognition;
window.__say=(text)=>{
 const r=window.__rec; if(!r || !r.onresult) return false;
 const result=[{transcript:text}]; result.isFinal=true;
 r.onresult({resultIndex:0,results:[result]}); return true;
};
"""

def wav(path, voiced=False):
    sr=16000
    frames=bytearray()
    for i in range(sr*4):
        t=i/sr
        v=.22*math.sin(2*math.pi*230*t) if voiced and 1 <= t < 2 else 0
        frames += struct.pack("<h",int(v*32767))
    with wave.open(path,"wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr); f.writeframes(frames)

async def launch(p, path):
    return await p.chromium.launch(executable_path=os.environ.get("CHROME","/usr/bin/google-chrome"),
        args=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",
              "--use-file-for-fake-audio-capture="+path,"--autoplay-policy=no-user-gesture-required"])

async def state(pg):
    return await pg.evaluate("SongLab.state")

async def wait(pg, s="listening", timeout=15000):
    await pg.wait_for_function("(s)=>SongLab.state===s",arg=s,timeout=timeout)

async def main():
  srv=subprocess.Popen([sys.executable,"-m","http.server",str(PORT),"--bind","127.0.0.1","-d",ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  tmp=tempfile.TemporaryDirectory()
  silent=os.path.join(tmp.name,"silent.wav"); voice=os.path.join(tmp.name,"voice.wav")
  wav(silent); wav(voice,True)
  time.sleep(.5)
  try:
   async with async_playwright() as p:
    b=await launch(p,silent)
    ctx=await b.new_context(viewport={"width":1280,"height":850},permissions=["microphone"])
    await ctx.add_init_script(MOCK)
    pg=await ctx.new_page()
    errors=[]
    pg.on("pageerror",lambda e:errors.append(str(e)))
    pg.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
    await pg.goto(BASE)
    await pg.screenshot(path="/tmp/songs-work/chooser.png",full_page=True)

    await pg.click('button[data-song="twinkle"]')
    await pg.click("#start")
    await wait(pg,"playing")
    await pg.wait_for_timeout(300)
    first=await pg.locator(".word.active").all_text_contents()
    await pg.wait_for_timeout(1100)
    second=await pg.locator(".word.active").all_text_contents()
    check("karaoke highlight advances",first and second and first!=second,[first,second])
    check("music and voice are active",await pg.evaluate("SongLab.activeSounds>0"))
    await pg.click("#pause")
    await pg.wait_for_timeout(100)
    check("parent pause stops audio",await state(pg)=="paused" and await pg.evaluate("SongLab.activeSounds===0"))
    await pg.click("#pause")
    await wait(pg,"playing")
    await wait(pg)
    check("stops before first missing word",await pg.evaluate("SongLab.controller.getState().target")=="star")
    await pg.wait_for_timeout(100)
    check("all song audio silent while listening",await pg.evaluate("SongLab.activeSounds===0"),await pg.evaluate("SongLab.activeSounds"))
    check("missing word pulses",await pg.locator(".word.missing").count()==1)
    await pg.screenshot(path="/tmp/songs-work/listening.png")
    before=await pg.evaluate("SongLab.position")
    await pg.wait_for_timeout(700)
    check("waits for child",before==await pg.evaluate("SongLab.position") and await state(pg)=="listening")

    await pg.evaluate("__say('banana')")
    await wait(pg,"modeling")
    check("miss reveals modeled word","star" in (await pg.locator("#lyrics").inner_text()).lower())
    await pg.wait_for_timeout(150)
    check("pre-rendered hint plays",await pg.evaluate("SongLab.activeSounds>0"))
    await wait(pg)
    check("second try starts after hint",await pg.evaluate("SongLab.controller.getState().tryNumber")==2)
    await pg.evaluate("__say('banana')")
    await wait(pg,"modeling")
    await wait(pg)
    check("third try starts",await pg.evaluate("SongLab.controller.getState().tryNumber")==3)
    await pg.evaluate("SongLab.controller.simulateVad({durationMs:400})")
    await wait(pg,"celebrating")
    res=await pg.evaluate("SongLab.log.filter(x=>x.state==='result').slice(-1)[0]")
    check("third-try voice attempt passes",res["reason"]=="voice-attempt-pass" and res["tries"]==3,res)
    check("completed line reveals word",(await pg.locator("#lyrics").inner_text()).replace("\n"," ").find("star")>=0)
    await wait(pg,"playing")
    check("continuation starts at completed word",await pg.evaluate("SongLab.position.word")==3,await pg.evaluate("SongLab.position"))

    # Finish remaining turns with keyboard and recognized speech.
    for timeout_action in ["speech","key"]:
      await wait(pg)
      target=await pg.evaluate("SongLab.controller.getState().target")
      if timeout_action=="speech": await pg.evaluate("(w)=>__say(w)",target)
      else: await pg.keyboard.press("Space")
      await wait(pg,"celebrating")
    await wait(pg)
    await pg.keyboard.press("ArrowRight")
    # The last Twinkle line is the fourth basic turn; skipping it ends the song.
    try:
      await wait(pg,"done",5000)
      check("Right arrow skips and song finishes",True)
    except Exception:
      check("Right arrow skips and song finishes",False,await pg.evaluate("[SongLab.state,SongLab.position]"))

    # Test other songs in more-word mode.
    for song in ["row","farm","twinkle"]:
      await pg.click("#back")
      await pg.click(f'button[data-song="{song}"]')
      await pg.check('input[value="more"]')
      expected=await pg.evaluate("""(id)=>SONG_DATA.songs.find(s=>s.id===id).lines.flatMap(l=>l.words.filter(w=>w.pause).map(w=>w.target))""",song)
      await pg.evaluate("SongLab.log.splice(0)")
      await pg.click("#start")
      await pg.wait_for_selector("#player",state="visible")
      seen=[]
      end_time=time.time()+40
      while time.time()<end_time:
        st=await state(pg)
        if st=="done": break
        if st=="listening":
          target=await pg.evaluate("SongLab.controller.getState().target")
          seen.append(target)
          if song=="farm" and target=="moo":
            await pg.screenshot(path="/tmp/songs-work/farm.png")
          if len(seen)==1:
            await pg.evaluate("(w)=>__say(w)",target)
            await wait(pg,"celebrating")
            await wait(pg,"playing")
          else:
            await pg.keyboard.press("ArrowRight")
        elif st=="playing":
          await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(120)
      await wait(pg,"done",5000)
      check(song+" more-word mode visits every pause",seen==expected,{"seen":seen,"expected":expected})

    await pg.click("#back")
    await pg.reload()
    check("parent setting persists",await pg.is_checked('input[value="more"]'))

    # Basic mode should visit only final words of selected lines.
    await pg.check('input[value="last"]')
    await pg.click('button[data-song="row"]')
    await pg.set_viewport_size({"width":390,"height":844})
    await pg.screenshot(path="/tmp/songs-work/mobile-chooser.png",full_page=True)
    check("mobile chooser fits",await pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    await pg.click("#start")
    await wait(pg,"playing")
    await pg.keyboard.press("ArrowRight")
    await wait(pg)
    await pg.screenshot(path="/tmp/songs-work/mobile-listening.png",full_page=True)
    check("mobile player fits",await pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    await pg.click("#pause")
    check("pausing a question cancels listening",await state(pg)=="paused" and await pg.evaluate("!SongLab.controller"))
    await pg.click("#pause")
    await wait(pg)
    await pg.click("#back")
    check("leaving releases listening and audio",await state(pg)=="home" and await pg.evaluate("!SongLab.controller && SongLab.activeSounds===0"))

    # Silence fallback with shortened timeouts.
    await pg.evaluate("localStorage.setItem('tsb_retry_flow_settings_v1',JSON.stringify({silenceTimeoutMs:250}))")
    await pg.click("#start")
    await wait(pg,"playing")
    await pg.keyboard.press("ArrowRight")
    await wait(pg,"final-model",20000)
    await wait(pg,"celebrating",15000)
    res=await pg.evaluate("SongLab.log.filter(x=>x.state==='result').slice(-1)[0]")
    check("silence models word and continues",res["reason"]=="final-model",res)
    await pg.click("#back")

    check("no browser errors",not errors,errors)
    check("no private name in page content",not await pg.evaluate(r"/\bKO\b/.test(document.body.innerText)"))
    await b.close()

    # Actual VAD with a voiced fake microphone, no simulated recognition.
    b=await launch(p,voice)
    ctx=await b.new_context(permissions=["microphone"])
    await ctx.add_init_script(MOCK)
    pg=await ctx.new_page()
    await pg.goto(BASE)
    await pg.click('button[data-song="row"]')
    await pg.click("#start")
    await wait(pg,"playing")
    await pg.keyboard.press("ArrowRight")
    await pg.wait_for_function("SongLab.log.some(x=>x.state==='result')",timeout=40000)
    res=await pg.evaluate("SongLab.log.filter(x=>x.state==='result').slice(-1)[0]")
    check("fake microphone detects real audio attempts",res["reason"]=="voice-attempt-pass" and res["tries"]==3,res)
    await b.close()
  finally:
    srv.terminate()
    tmp.cleanup()
  print(f"{sum(results)} passed, {len(results)-sum(results)} failed")

if __name__=="__main__":
  asyncio.run(main())
  sys.exit(0 if results and all(results) else 1)
