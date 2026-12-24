
const many=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const group=(x,y,s,inside,angle=0,cl='')=>`<g class="${cl}" transform="translate(${x} ${y}) scale(${s}) rotate(${angle})">${inside}</g>`;
const oval=(x,y,rx,ry,c)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}"/>`;
const box=(x,y,w,h,r,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const path=(d,c,s='none',w=1)=>`<path d="${d}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
const line=(d,c,w)=>path(d,'none',c,w);
const at=(k,x,y,s,m,p,a=0)=>group(x,y,s,animal(k,m,p),a);
function star(x,y,s,c='#ffe5a5'){return group(x,y,s,path('M0 -11 Q1 -2 10 0 Q1 1 0 11 Q-1 1 -10 0 Q-1 -2 0 -11',c))}
function tree(x,y,s,leaf='#679b7e'){return group(x,y,s,
path('M-7 0 L-3 -145 L7 -145 L8 0Z','#886342')+
oval(-8,-132,52,68,leaf)+oval(19,-115,47,48,leaf)+oval(0,-175,38,48,leaf)+
line('M1 -35 V-167 M-1 -92 l-29 -27 M1 -117 l25 -26','#70583d',6)+
path('M-24 -163 q-17 -2 -15 -21 q17 3 15 21 M26 -109 q2 -17 18 -14 q-4 16 -18 14 M-3 -172 q-9 -12 0 -26 q13 12 0 26','#b0ca80'))}
function clouds(){return [0,1,2].map((v)=>group(86+v*336,54+v%2*41,1+v%2*.45,oval(0,0,60,12,'#fff9e9')+oval(-17,-10,25,17,'#fff9e9')+oval(9,-13,20,22,'#fff9e9'))).join('')}
function grass(x,y,s,c){return group(x,y,s,path('M0 0 Q-14 -10 -14 -19 Q-3 -14 0 -5 Q-3 -22 5 -25 Q8 -17 5 -6 Q13 -18 21 -16 Q19 -9 9 -1Z',c))}
function flower(x,y,s,c){return group(x,y,s,line('M1 21 Q5 3 0 0','#54825b',3)+many(5,i=>group(0,0,1,oval(0,-7,5,7,c),i*72))+oval(0,0,4,4,'#f0ad3c'))}
function house(x,y,s){return group(x,y,s,box(-93,-142,186,142,5,'#ffdfa5')+box(48,-207,27,90,2,'#b96548')+path('M-114 -139 L-3 -233 Q0 -236 7 -232 L118 -139Z','#c9624c','#ab533c',5)+box(-67,-97,65,97,26,'#578783')+box(-67,-51,65,51,0,'#578783')+oval(-16,-46,5,5,'#fff4a1')+box(20,-98,50,54,6,'#fff8e5')+box(25,-93,40,44,2,'#91baba')+line('M25 -71 H65 M45 -93 V-49','#fff8e5',5)+oval(0,-166,19,19,'#ffe6ac')+oval(0,-166,14,14,'#638e8d'))}
function meadows(place){
return box(0,0,900,430,0,'url(#sky)')+oval(628,78,45,45,'#ffdb81')+clouds()+
path('M0 184 Q129 74 301 184 Q453 75 627 188 Q779 105 900 154 V430H0Z','#aacdb1')+
path('M0 188 Q253 133 442 222 Q729 118 900 195 V430H0Z','#83ae86')+
path('M0 207 Q251 162 538 225 Q730 181 900 215 V430H0Z','#c8d48a')+
tree(42,251,1.09)+tree(117,221,.55,'#77975b')+tree(867,252,.84)+
(place==='house'?house(709,239,.84):place==='pond'?oval(702,265,186,75,'#6cb4bf')+line('M591 239h65m14 43h125m-151 -20h54m92 -17h46','#c7e7d6',5)+oval(780,273,32,10,'#608e66')+flower(783,255,.85,'#ffd3c4'):tree(790,236,.61,'#769760')+house(716,207,.4))+
many(23,i=>grass(i*41+4,240+(i*73)%98,.32+(i%3)*.12,'#9daf63'))+
path('M0 303 Q224 280 462 308 Q744 334 900 296 V430H0Z','#e3d19c')+
many(16,i=>oval((i*113)%900,321+i*37%69,7,2.8,'#c4af7d'))}
function train(s){
const boarded=!['start','stop','hoot','hug'].includes(s.node), arrival=['arrive','bye'].includes(s.node);
let dest=arrival?s.place:'', x=arrival?34:boarded?153:295, d=s.node;
let t=meadows(dest)+box(0,348,900,12,3,'#72635a')+many(21,i=>box(i*46,359,27,10,3,'#9d7d59'))+line('M0 366H900','#7c6950',4);
if(dest==='house')t+=at('bear',744,342,.88,'happy','wave');
if(!boarded)t+=oval(169,343,79,10,'#c4b47f')+at('duck',167,344,.97,d==='start'?'wow':'happy',d==='hug'?'up':'wave',d==='start'?9:0);
if(d==='start')t+=line('M65 205l-33 -4m40 25H52m169 -120l15 -22m7 37l26 -14','#b95936',6);
if(dest==='pond')t+=oval(705,286,66,12,'#c5e6dc')+at('duck',705,286,.89,'happy','up')+oval(704,285,62,6,'#7cbdc3')+line('M630 220l-14 -8m13 28l-15 -4m171 -23l17 -14m-14 35h25','#f9ffed',6);
const wheel=(xx,r)=>group(xx,347-r,1,oval(0,0,r,r,'#354b54')+oval(0,0,r-7,r-7,'#f5cc83')+oval(0,0,r-12,r-12,'#c5664b')+many(6,i=>group(0,0,1,line(`M0 0 V-${r-10}`,'#f6ca76',4),60*i))+oval(0,0,10,10,'#354b54')+oval(0,0,5,5,'#ffe4a5'));
t+=group(x,0,1,box(38,280,430,20,7,'#42565a')+
(boarded&&!arrival?at('duck',109,245,.9,'happy','wave'):'')+
box(0,195,227,92,13,'#247b79')+box(-5,189,237,16,7,'#f3ae48')+
many(6,i=>box(10+36*i,213,27,64,6,'#469b8a'))+oval(113,247,27,27,'#1f7474')+star(113,247,2.05)+wheel(45,32)+wheel(178,32)+
box(257,58,172,231,12,'#b34334')+box(278,66,130,169,18,'#87433a')+at('bunny',343,242,.59,'happy',d==='wait'?'up':'wave')+
box(251,218,179,67,8,'#d9573f')+box(244,210,194,17,5,'#f6af49')+
box(244,39,199,24,10,'#225765')+path('M251 43Q339 -2 436 43Z','#37888b')+
box(472,143,46,87,8,'#294956')+box(465,135,60,20,6,'#496776')+
box(417,179,133,106,26,'#267e7d')+box(516,179,33,106,13,'#2a646e')+box(440,180,13,103,4,'#ffc360')+
oval(546,211,17,23,'#b96b37')+oval(549,208,11,16,'#ffdf81')+
box(248,276,319,16,6,'#af4938')+path('M536 292H565L588 331H541Z','#c75a40')+wheel(342,52)+wheel(476,32)+wheel(536,26)+
group(493,112,1,`<g class="puff">${oval(0,0,16,12,'#fff9ef')+oval(-18,-19,23,16,'#fff9ef')+oval(-47,-35,30,20,'#fff9ef')}</g>`)+
(d==='hoot'?line('M531 115l24 -19m-18 39l37 -3m-51 -38l11 -27','#ce5c3f',6):''));
if(d==='ready'||d==='wait') t+=oval(106,97,79,70,'#fffdee')+oval(162,155,12,10,'#fffdee')+oval(182,172,6,5,'#fffdee')+(s.place==='house'?house(106,138,.39):oval(106,107,60,25,'#67b8cf')+oval(113,100,24,12,'#79a762')+flower(113,80,1.1,'#e57c72'));
if(d==='wait'||d==='stop')t+=group(d==='wait'?0:-760,0,1,box(807,206,10,136,3,'#806651')+oval(812,193,39,39,'#fffdee')+oval(812,193,34,34,'#cf4c3e')+box(787,186,50,13,5,'#fffdee'));
return t+path('M0 384Q218 346 447 387Q698 404 900 370V430H0Z','#84ac70')+many(11,i=>grass(i*94,414-(i*19)%24,.75,'#568966')+flower(i*94+44,396+(i*23)%16,.74,i%2?'#fffce5':'#f2a581'))
}

