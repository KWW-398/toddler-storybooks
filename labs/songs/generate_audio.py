#!/usr/bin/env python3
"""Generate timed lyric MP3s for the Labs songs prototype.
Requires edge-tts, ffmpeg, numpy and scipy. Melody itself plays in Web Audio.
"""
import asyncio, hashlib, json, os, re, subprocess, math
import numpy as np
from scipy import signal
import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = "/tmp/songs-work/cache"
os.makedirs(CACHE, exist_ok=True)
os.makedirs(os.path.join(HERE, "audio"), exist_ok=True)
SR = 24000
VOICE = "en-US-AvaMultilingualNeural"

N = {"C":0,"D":2,"E":4,"F":5,"G":7,"A":9,"B":11}
def midi(s):
    return 12 * (int(s[-1]) + 1) + N[s[0]]

SYL = {
 "twinkle":2,"little":2,"wonder":2,"above":2,"diamond":2,"gently":2,"merrily":3,
 "macdonald":3,"e-i-e-i-o!":5,"everywhere":3
}

def clean(w):
    return re.sub(r"[^a-z]", "", w.lower())

def L(text, notes, basic=None, more=(), scene=None):
    words = text.split()
    ns = []
    for tok in notes.split():
        p, d = tok.split(":")
        ns.append((midi(p), float(d)))
    out=[]; k=0; t=0.0
    for w in words:
        count=SYL.get(w.lower().rstrip(",."), 1)
        part=ns[k:k+count]; k += count
        assert len(part)==count, (text,w)
        item={"text":w,"start":t,"notes":[]}
        for p,d in part:
            item["notes"].append({"midi":p,"start":t,"beats":d}); t += d
        item["end"]=t
        out.append(item)
    assert k==len(ns), (text,k,len(ns))
    if basic == "last": basic=len(words)-1
    for i in ([basic] if basic is not None else [])+list(more):
        out[i]["pause"]="basic" if i==basic else "more"
    return {"words":out,"beats":t,"scene":scene}

def tune(s, minor=False):
    return s

A="C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2"
B="F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2"
M="G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2"

twinkle=[
 L("Twinkle, twinkle, little star,",A,basic="last"),
 L("How I wonder what you are.",B,basic="last",more=[2]),
 L("Up above the world so high,",M,more=[3,5]),
 L("Like a diamond in the sky.",M,basic="last",more=[2]),
 L("Twinkle, twinkle, little star,",A,more=[3]),
 L("How I wonder what you are.",B,basic="last"),
]

# Row: quarter-note beats; compound 6/8 meter.
row=[
 L("Row, row, row your boat,", "C4:1.5 C4:1.5 C4:1 D4:.5 E4:1.5",basic="last"),
 L("Gently down the stream.","E4:1 D4:.5 E4:1 F4:.5 G4:3",basic="last",more=[1]),
 L("Merrily, merrily, merrily, merrily,","C5:.5 C5:.5 C5:.5 G4:.5 G4:.5 G4:.5 E4:.5 E4:.5 E4:.5 C4:.5 C4:.5 C4:.5",more=[3]),
 L("Life is but a dream.","G4:1 F4:.5 E4:1 D4:.5 C4:3",basic="last"),
]

def farm():
    out=[]
    def opening(scene):
        return [
          L("Old MacDonald had a farm,","G4:1 G4:1 G4:1 D4:1 E4:1 E4:1 D4:2",scene=scene, more=[4] if not out else []),
          L("E-I-E-I-O!","B4:1 B4:1 A4:1 A4:1 G4:3",scene=scene)
        ]
    out += opening("farm")
    for animal, sound, art in [("cow","moo","a"),("pig","oink","an"),("duck","quack","a")]:
        out += [
          L(f"And on his farm he had a {animal},","D4:1 G4:1 G4:1 G4:1 D4:1 E4:1 E4:1 D4:2",scene=animal,more=[7]),
          L("E-I-E-I-O!","B4:1 B4:1 A4:1 A4:1 G4:3",scene=animal),
          L(f"With {art} {sound}, {sound} here, and {art} {sound}, {sound} there,","D4:.5 D4:.5 G4:1 G4:1 G4:1 D4:.5 D4:.5 G4:1 G4:1 G4:2",scene=animal),
          L(f"Here {art} {sound},","G4:.5 G4:.5 G4:1",scene=animal,basic="last"),
          L(f"there {art} {sound},","G4:.5 G4:.5 G4:1",scene=animal,more=[2]),
          L(f"Everywhere {art} {sound}, {sound}.","G4:.5 G4:.5 G4:.5 G4:.5 G4:1 G4:1",scene=animal,basic="last" if animal=="duck" else None),
        ]
    # Basic mode: one animal sound per animal, plus the final refrain animal sound.
    # Cow and pig each end their "Here a ..." line pause on the first animal sound.
    out += opening("farm")
    return out

songs=[
 {"id":"twinkle","title":"Twinkle, Twinkle, Little Star","zh":"小星星","emoji":"⭐","bpm":100,"lines":twinkle},
 {"id":"row","title":"Row, Row, Row Your Boat","zh":"划船歌","emoji":"⛵","bpm":110,"lines":row},
 {"id":"farm","title":"Old MacDonald Had a Farm","zh":"老麥當勞有個農場","emoji":"🐄","bpm":126,"lines":farm()},
]

SYN={
 "star":["星星","stah","stars"],
 "are":["ar","ah"],
 "wonder":["wonde","wondering"],
 "world":["世界","wor"],
 "high":["hi","高","hih"],
 "diamond":["鑽石","diamons","diamon"],
 "sky":["天空","kai","skee"],
 "boat":["船","小船","bo","boats","bowt"],
 "down":["下面","向下"],
 "stream":["河流","小溪","esteem","steam"],
 "merrily":["merry","merily"],
 "life":["laif"],
 "dream":["夢","dreams","deam"],
 "farm":["農場","faam"],
 "cow":["牛","母牛","kau"],
 "pig":["豬","小豬","pi"],
 "duck":["鴨","鴨子","鴨鴨"],
 "moo":["哞","哞哞","mu","muu","moomoo","moo moo"],
 "oink":["嗝","豬叫聲","oink oink","oinks","oik","oi"],
 "quack":["呱呱","呱","kwak","quack quack","quacks","kwa"],
}
EMO={
 "star":"⭐","are":"✨","wonder":"🤔","world":"🌍","high":"⬆️","diamond":"💎","sky":"☁️",
 "boat":"⛵","down":"⬇️","stream":"🌊","merrily":"🎶","life":"🌈","dream":"💭",
 "farm":"🏡","cow":"🐄","pig":"🐷","duck":"🦆","moo":"🐄","oink":"🐷","quack":"🦆"
}

def decode(path, filters=None):
    cmd=["ffmpeg","-v","error","-i",path]
    if filters: cmd += ["-af",filters]
    cmd += ["-f","f32le","-ac","1","-ar",str(SR),"-"]
    return np.frombuffer(subprocess.check_output(cmd),dtype=np.float32).copy()

def stretch(x, factor):
    """factor > 1 makes audio faster/shorter."""
    if len(x)<100 or abs(factor-1)<.025: return x
    import tempfile
    p=subprocess.run(["ffmpeg","-v","error","-f","f32le","-ar",str(SR),"-ac","1","-i","-",
                      "-af",f"atempo={factor:.5f}","-f","f32le","-ac","1","-ar",str(SR),"-"],
                     input=x.astype(np.float32).tobytes(),capture_output=True,check=True)
    return np.frombuffer(p.stdout,dtype=np.float32).copy()

sem=asyncio.Semaphore(4)
async def tts(text):
    key=hashlib.sha1((VOICE+"|"+text).encode()).hexdigest()[:16]
    path=os.path.join(CACHE,key+".mp3"); meta=os.path.join(CACHE,key+".json")
    if os.path.exists(path) and os.path.exists(meta):
        return path,json.load(open(meta))
    async with sem:
        for attempt in range(4):
            try:
                c=edge_tts.Communicate(text,VOICE,rate="-8%",pitch="+6Hz",boundary="WordBoundary")
                audio=bytearray(); bounds=[]
                async for ch in c.stream():
                    if ch["type"]=="audio": audio.extend(ch["data"])
                    elif ch["type"]=="WordBoundary":
                        bounds.append({"start":ch["offset"]/1e7,"duration":ch["duration"]/1e7,"text":ch["text"]})
                if not audio: raise RuntimeError("empty audio")
                open(path,"wb").write(audio); json.dump(bounds,open(meta,"w"))
                return path,bounds
            except Exception as e:
                if attempt==3: raise
                await asyncio.sleep(1+attempt)

def fade(x,ms=8):
    x=x.copy(); n=min(len(x)//2,int(SR*ms/1000))
    if n:
        x[:n]*=np.linspace(0,1,n); x[-n:]*=np.linspace(1,0,n)
    return x

def trim(x, threshold=.012):
    if not len(x): return 0,0
    peak=float(np.max(np.abs(x))) or 1
    hop=120
    energy=np.array([np.sqrt(np.mean(x[i:i+hop]**2)) for i in range(0,len(x),hop)])
    active=np.where(energy>max(.002,float(energy.max())*.035))[0]
    if not len(active): return 0,len(x)
    return max(0,active[0]*hop-120),min(len(x),(active[-1]+1)*hop+240)

def normalize(x):
    if not len(x): return x
    rms=np.sqrt(np.mean(x*x))
    if rms<1e-6:return x
    y=x*(.13/rms)
    peak=np.max(np.abs(y))
    if peak>.92:y*=.92/peak
    return y

def save(name,x):
    path=os.path.join(HERE,"audio",name+".mp3")
    subprocess.run(["ffmpeg","-y","-v","error","-f","f32le","-ar",str(SR),"-ac","1","-i","-",
                    "-codec:a","libmp3lame","-b:a","64k",path],input=np.asarray(x,dtype=np.float32).tobytes(),check=True)
    return "audio/"+name+".mp3"

async def main():
    # Download each unique line and word. Individual recordings are used for targets
    # so that the answer is never leaked by cutting a previous sentence incorrectly.
    jobs={}
    for s in songs:
      for ln in s["lines"]:
        text=" ".join(w["text"] for w in ln["words"])
        jobs[text]=None
        for i,w in enumerate(ln["words"]):
          if w.get("pause"):
            target=clean(w["text"])
            prefix=" ".join(v["text"] for v in ln["words"][:i]).rstrip(",.!")
            hint=f"{target.capitalize()}! {prefix}... {target}!" if prefix else f"{target.capitalize()}! {target.capitalize()}!"
            jobs[hint]=None
            w["_hint"]=hint
            w["target"]=target
    for extra in ["Yay!","You did it, friend! Let's sing again sometime."]:
        jobs[extra]=None
    keys=list(jobs)
    res=await asyncio.gather(*(tts(k) for k in keys))
    audio=dict(zip(keys,res))

    rendered={}
    hints={}
    for s in songs:
      beat=60/s["bpm"]
      for li,ln in enumerate(s["lines"]):
        text=" ".join(w["text"] for w in ln["words"])
        cachekey=(s["id"],text)
        ln["duration"]=round(ln["beats"]*beat,4)
        for w in ln["words"]:
            w["start"]=round(w["start"]*beat,4); w["end"]=round(w["end"]*beat,4)
            for n in w["notes"]:
                n["start"]=round(n["start"]*beat,4)
                n["duration"]=round(n.pop("beats")*beat,4)
        if cachekey not in rendered:
            path,bounds=audio[text]
            x=decode(path)
            # Edge may return hyphenated E-I-E-I-O as several boundaries.
            if len(ln["words"])==1:
                bounds=[{"start":0,"duration":len(x)/SR,"text":text}]
            if len(bounds)!=len(ln["words"]):
                raise RuntimeError(f"Boundary mismatch: {text}: {bounds}")
            y=np.zeros(int(round((ln["duration"]+.15)*SR)),dtype=np.float32)
            for i,w in enumerate(ln["words"]):
                a=max(0,bounds[i]["start"]-.025)
                end=bounds[i+1]["start"]-.015 if i+1<len(bounds) else len(x)/SR
                # Avoid taking a long silent gap into the word.
                end=min(end,max(bounds[i]["start"]+bounds[i]["duration"]+.18,
                                bounds[i]["start"]+.25)) if i+1<len(bounds) else end
                seg=x[int(a*SR):int(end*SR)]
                ta,tb=trim(seg); seg=seg[ta:tb]
                slot=w["end"]-w["start"]
                room=max(.12,slot-.035)
                natural=len(seg)/SR
                desired=min(room,max(natural,min(room,.95))*1.0)
                # Gently slow very short words toward the musical beat.
                if natural < slot*.72:
                    desired=min(room,natural*1.22)
                factor=natural/desired if desired else 1
                factor=max(.5,min(2.0,factor))
                # Separate animal sounds should remain intelligible.
                seg=stretch(seg,factor)
                seg=seg[:int(room*SR)]
                seg=fade(normalize(seg))
                st=int(round(w["start"]*SR))
                y[st:st+len(seg)] += seg
            name=f'{s["id"]}-{li:02d}'
            rendered[cachekey]=save(name,y)
        ln["audio"]=rendered[cachekey]
        for i,w in enumerate(ln["words"]):
            hint=w.pop("_hint",None)
            if hint:
                if hint not in hints:
                    path,_=audio[hint]; x=decode(path); a,b=trim(x)
                    hints[hint]=save(f'hint-{len(hints):02d}',fade(normalize(x[a:b])))
                w["hint"]=hints[hint]
                w["hintText"]=hint
                w["synonyms"]=SYN.get(w["target"],[])
                w["emoji"]=EMO.get(w["target"],"🎵")

    extras={}
    for name,text in [("yay","Yay!"),("done","You did it, friend! Let's sing again sometime.")]:
        path,_=audio[text]; x=decode(path); a,b=trim(x)
        extras[name]=save(name,fade(normalize(x[a:b])))
    data={"songs":songs,"extras":extras}
    with open(os.path.join(HERE,"song-data.js"),"w") as f:
        f.write("window.SONG_DATA = "+json.dumps(data,ensure_ascii=False,separators=(",",":"))+";\n")
    for s in songs:
      print(s["id"],round(sum(l["duration"] for l in s["lines"]),1),"seconds")
      for l in s["lines"]:
        print(" ", " ".join(("["+w["text"]+":"+w["pause"]+"]") if w.get("pause") else w["text"] for w in l["words"]))

if __name__=="__main__":
    asyncio.run(main())
