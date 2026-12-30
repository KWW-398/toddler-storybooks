
'use strict';
(()=>{
 function usage(method, ...args) {
   try { window.Analytics?.[method]?.(...args); } catch (_) {}
 }
 const $=id=>document.getElementById(id);
 const book=Number(document.body.dataset.book);
 const speaker=$('speaker'),line=$('line'),actions=$('actions'),status=$('status'),mic=$('mic');
 const nav=document.querySelector('nav');
 import('../fullscreen.js?v=4').then(ui=>{
   ui.installFullscreen(nav,null,undefined,{
     // Each scene replaces the SVG inside the full-width container.
     get picture() { return $('picture').firstElementChild || $('picture'); },
     // Only a spoken or tapped reply can advance the conversation.
     onPrev:()=>$('back').click()
   });
 });
 let state={book,node:'start'},history=[],started=false,sound=true,now='',resumeMic=false;
 const ended=()=>!page(state).choices.length;
 const clean=t=>t.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
 const speech=storySpeech({report,reply,voiceChanged,question:storyQuestion});

 const icons={
  'Stop!':'✋','Toot toot!':'🚂','Hop in!':'🚃','A hug first!':'🫂','Pond':'💧','Bear’s house':'🏠',
  'Go!':'🟢','Wait!':'✋','Another ride!':'🚂','Bye!':'👋','A boot!':'🥾','Nice hat!':'👒',
  'On your foot!':'🦶','On the floor!':'👇','Red hat':'🔴','Blue hat':'🔵','No, head!':'🙅','Yes!':'👍',
  'Up!':'⬆️','On your head!':'👒','My turn!':'🙋','You keep it!':'🐻','Who’s there?':'👂','Come in!':'🚪',
  'Duck!':'🐥','Hi, Duck!':'👋','Night, Duck!':'🌙','Listen!':'👂','Bear!':'🐻','A hug!':'🫂',
  'A wave!':'👋','Knock, knock!':'✊','It’s me!':'🙋','Someone else!':'🎭','Good night!':'⭐'
 };
 function voiceChanged(on) {
   mic.hidden=!speech.supported||(ended()&&!on);
   mic.setAttribute('aria-pressed',String(on));
   mic.dataset.live='false';
   $('micLabel').textContent=on?'Mic on':'Mic off';
 }
 function report(text,mode) {
   status.textContent=text;
   status.disabled=mode!=='retry';
   mic.dataset.live=status.dataset.live=String(mode==='live');
   $('micLabel').textContent=mode==='live'?'Listening':speech.on?'Mic on':'Mic off';
 }
 function reply(phrases,final) {
   if (!started||!speech.on||$('guide').open) return false;
   const first=clean(phrases[0]);
   if (!first || first===clean(now) || first===clean(page(state).words)) return false;
   if (final) {
     // Only the top, complete phrase can take the reader away from the story.
     if (first==='home') {speech.pause();location.assign($('home').href);return true;}
     if (/^(?:again|replay|repeat|say (?:it |that )?again|read again|once again)$/.test(first)) {narrate();return true;}
     if (/^(?:please )?(?:turn (?:the )?(?:mic|microphone|voice) off|(?:voice|mic|microphone) off|stop listening)$/.test(first)) {speech.mic(false);return true;}
     if (/^(?:go back|back|previous|previous page|go back please)$/.test(first)&&history.length) {back('voice');return true;}
     if (/^(?:start over|restart|from the beginning)$/.test(first)) {restart('voice');return true;}
   } else if (state.node==='you'||!page(state).choices.some(c=>clean(c[0])===first)) return false;
   if (ended()) return false;
   // Only consider alternatives for short, unambiguous answers.
   let pick=matchReply(state,phrases[0]);
   if (pick<0 && final && !first.includes(' ') && !/^(?:no|not|dont|yes|stop|either|or|which)$/.test(first)) {
     const other=new Set(phrases.slice(1).map(x=>matchReply(state,x)).filter(i=>i>=0));
     if (other.size===1) pick=other.values().next().value;
   }
   if (pick<0) return false;
   select(pick, 'voice'); return true;
 }
 function storyQuestion() {
   const p=page(state);
   if (!started || !p || !p.choices.length || $('guide').open) return null;
   const snapshot=state;
   const choices=p.choices.map(c=>({label:c[0],synonyms:[]}));
   const currentWords=clean(p.words);
   return {
     choices,
     position:'top',
     useTts:sound,
     reject(texts) {
       const t=clean(texts[0]||'');
       if (!t) return false;
       if (t===clean(now)||t===currentWords) return true;
       return /\b(?:or|either|which|shall|should)\b/.test(t);
     },
     noFuzzy(texts) {
       const t=clean(texts[0]||'');
       return /\b(?:not|never|dont|no)\b/.test(t);
     },
     exact(text,i,final) {
       const t=clean(text);
       if (!t) return -1;
       if (i>0 && (!final || t.includes(' ') || /^(?:no|not|dont|yes|stop|either|or|which)$/.test(t))) return -1;
       if (/^(?:again|replay|repeat|home|back|previous|restart|start over)$/.test(t) && i===0) return -1;
       return matchReply(snapshot,text);
     },
     command(texts,final) {
       const first=clean(texts[0]||'');
       const isControl=first==='home' ||
         /^(?:again|replay|repeat|say (?:it |that )?again|read again|once again)$/.test(first) ||
         /^(?:please )?(?:turn (?:the )?(?:mic|microphone|voice) off|(?:voice|mic|microphone|voice) off|stop listening)$/.test(first) ||
         /^(?:turn (?:the )?(?:mic|microphone|voice) off|(?:voice|mic|microphone) off|stop listening)$/.test(first) ||
         (/^(?:go back|back|previous|previous page|go back please)$/.test(first)&&history.length) ||
         /^(?:start over|restart|from the beginning)$/.test(first);
       if (!isControl) return null;
       if (!final) return 'wait';
       return ()=>{ reply(texts,true); };
     },
     choose(i, result) {
       const method = result.outcome === 'parent' ? result.parentMethod || 'key' :
         result.outcome === 'modeled' ? 'auto' : result.outcome === 'skipped' ? 'tap' : 'voice';
       if (state===snapshot) select(i, method);
     }
   };
 }
 function caption(who,words) {
   now=words; speaker.textContent=who; line.textContent='“'+words+'”';
 }
 function spoken(s) {
   const p=page(s);
   const key=p.words+(s.node==='second'?'#bear':'');
   const scenes=[
     {start:1,stop:2,hoot:3,hug:4,ride:5,arrive:s.place==='pond'?6:7,bye:8},
     {start:9},
     {start:11,clue:12,duck:13,duckHi:14,clue2:15}
   ];
   const number=scenes[book][s.node], recorded=voices[key];
   const lines=[];
   if (book===0 && s.node==='hoot') lines.push({file:'toot.mp3',display:()=>caption('Whistle','Toot toot!')});
   if (book===0 && s.node==='arrive' && s.place==='pond') lines.push({file:'splash.mp3',display:()=>caption('At the pond','Splash!')});
   if (number) lines.push(narrator(number));
   if (book===2 && s.node==='start') lines.push({file:'knock.mp3',display:()=>caption('At the door','Knock, knock!')});
   if (recorded) lines.push({file:recorded,display:()=>caption(p.speaker,p.words)});
   return lines;
 }
 function narrator(n) {
   const file='n'+String(n).padStart(2,'0')+'.mp3';
   return {file,display:()=>caption('Storyteller',narration[file])};
 }
 function cue(s) {
   if (book===1 && s.node==='start') return {file:voices['Is that a boot, or a nice hat?'],display:()=>caption('Bear','Is that a boot, or a nice hat?')};
   if (book===1 && s.node==='choose') return narrator(10);
   if (book===2 && ['start','second'].includes(s.node)) return {file:voices['You can ask, who’s there? Or say, come in!'],display:()=>caption('Little Rabbit','You can ask, who’s there? Or say, come in!')};
   if (book===2 && s.node==='you') return narrator(16);
   if (!page(s).choices.length) return narrator(17);
 }
 function showPart() {
   const p=page(state);
   const adult=!voices[p.words+(state.node==='second'?'#bear':'')];
   caption(adult?'Read as Duck · 家長配音':p.speaker,p.words);
   return adult && $('duckPause').checked;
 }
 function narrate(prime=false,hint=false) {
   const p=page(state);
   const lines=hint?[cue(state)]:spoken(state);
   speech.turn(sound?lines:[],p.choices.length>0,prime,showPart);
   // Warm only the possible next narration clips.
   if (sound) for (const [,node,data] of p.choices)
     speech.preload(...spoken({...state,...data,node}).map(x=>x.file));
 }
 // Keyboard shortcuts below use click() and have no pointer click count.
 function clickMethod(e) { return e?.detail===0?'key':'tap'; }
 function button(label,fn) {
   const b=document.createElement('button'); b.type='button';
   if (icons[label]) {const e=document.createElement('span');e.setAttribute('aria-hidden','true');e.textContent=icons[label];b.append(e);}
   b.append(document.createTextNode(label));
   b.onclick=e=>{speech.unlock();fn(clickMethod(e));};actions.append(b);
 }
 function describe(s){
const n=s.node;
if(s.book===0)return (['arrive','bye'].includes(n)?(s.place==='house'?'Bear waves by his house as the train arrives.':'Duck splashes in the pond as the train arrives.'):['start','stop','hoot','hug'].includes(n)?'Duck waves beside Little Rabbit’s train.':'Duck rides in the green car behind Little Rabbit.');
if(s.book===1)return ['start','joke','foot'].includes(n)?'A yellow boot sits on Bear’s head. A red hat and a blue hat are on the shelf.':n==='choose'?`Bear has moved the boot to ${s.boot==='foot'?'one foot':'the floor'}. Two hats are on the shelf.`:`Bear has the ${s.color} hat ${n==='belly'?'on his tummy':n==='ready'?'in his paw':n==='share'?'held out for you':'on his head'}.`;
return ['duck','duckHi','bear','bearHi','come','end'].includes(n)?(n==='end'?'Duck, Bear and Little Rabbit close their eyes.':'The door opens. Little Rabbit greets a friend.'):'A visitor knocks on the little green door in the moonlight.'
}
 function show(prime=false) {
   const p=page(state);
   $('picture').innerHTML=paint(state);
   $('picture').setAttribute('aria-label',describe(state));
   $('parentTip').textContent=p.tip;
   if (!started) return;
   $('intro').hidden=true;$('scene').hidden=false;nav.hidden=false;
    usage('page', history.length+1,'picture',ended());
   $('back').disabled=!history.length;
   $('hint').hidden=!cue(state)||!sound;
   $('again').disabled=!sound;
   mic.hidden=!speech.supported||(ended()&&!speech.on);
   actions.replaceChildren();
   if (ended()) {
     button('Read again',restart);
     button('More stories',()=>location.assign('../../'));
   } else p.choices.forEach(([label],i)=>button(label,method=>select(i,method)));
   showPart();
   narrate(prime);
 }
 function turn(to, method, direction) {
   usage('track', 'page_turn', { from_page:history.length+1, to_page:to, method, direction });
 }
 function select(i, method) {
   const choice=page(state).choices[i];if (!choice) return;
   turn(history.length+2, method, 'next');
   history.push(state);
   const [,node,change]=choice;
   state={...state,...change,node};show();
 }
 function back(method) {
   if (!history.length) return;
   turn(history.length, method, 'back');
   state=history.pop();show();
 }
 function restart(method) {
   turn(1, method, 'restart');
   usage('open','picture',null,true);
   state={book,node:'start'};history=[];show();
 }
 function begin(voice) {
   speech.unlock();started=true;show(voice);
 }
 $('talk').onclick=()=>begin(true);$('tap').onclick=()=>begin(false);
 $('back').onclick=e=>{speech.unlock();back(clickMethod(e));};
 $('again').onclick=()=>{speech.unlock();narrate();};
 $('hint').onclick=()=>{speech.unlock();narrate(false,true);};
 $('restart').onclick=e=>{speech.unlock();restart(clickMethod(e));};
 mic.onclick=()=>{speech.mic(!speech.on);usage('track', 'settings_change',{key:'listening',value:speech.on?'on':'off'});};
 status.onclick=()=>speech.mic(true);
 $('sound').onclick=()=>{
   sound=!sound; usage('track', 'settings_change',{key:'sound',value:sound}); $('sound').setAttribute('aria-pressed',String(sound));
   $('tap').firstChild.nodeValue=sound?'Read & tap ':'Tap to play ';
   if (started) {
     if (sound) speech.unlock();
     $('again').disabled=!sound; $('hint').hidden=!sound||!cue(state);
     narrate();
   }
 };
 $('tips').onclick=()=>{
   resumeMic=speech.on;speech.pause();$('guide').showModal();
 };
 $('close').onclick=()=>$('guide').close();
 $('guide').onclose=()=>{
   if (started) {
     const pauseHere=showPart();
     speech.turn([],!ended());
     if (resumeMic && !document.hidden) {
       if (pauseHere && !ended()) report('Tap to listen after reading Duck’s line · 點一下開始聽','retry');
       else speech.mic(true);
     }
   }
   resumeMic=false;
 };
 function leave() {
   resumeMic=false; speech.pause();
   if (started) showPart();
 }
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden) leave();
   else if(started&&!$('guide').open){speech.turn([],!ended());showPart();}
 });
 window.addEventListener('pagehide',leave);
 window.addEventListener('pageshow',e=>{if(e.persisted&&started&&!$('guide').open) speech.turn([],!ended());});
 document.addEventListener('keydown',e=>{
   if (!started||$('guide').open||e.altKey||e.ctrlKey||e.metaKey||e.repeat) return;
   if (e.key==='ArrowLeft') $('back').click();
   else if (e.key==='1'||e.key==='2') actions.children[Number(e.key)-1]?.click();
   else if (e.key.toLowerCase()==='r') $('again').click();
 });
 $('duckOption').hidden=book===1;
 if (book!==1) $('how').textContent='Listen and reply in English or tap. A grown-up can play Duck.';
 if (!speech.supported) {
   $('talk').hidden=true;$('how').textContent='Listen to the story and tap a reply.';
   $('privacy').textContent='Voice recognition is unavailable here. Try Safari or Chrome on the live site, or play together with the buttons.';
 }
 show();speech.preload(...spoken(state).map(x=>x.file));
})();

