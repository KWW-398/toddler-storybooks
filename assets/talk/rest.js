
function rainhat(red){
let c=red?'#db5346':'#457eae',edge=red?'#9c433e':'#364f78',rim=red?'#e76b57':'#5f9ec7';
return path('M-65 1 Q-53 -34 -47 -52 Q-42 -66 0 -66 Q42 -66 47 -52 L65 1Z',c,edge,2.5)+path('M-54 -23 Q0 -16 54 -23 L60 -9 Q0 0 -60 -9Z','#ffd76b')+path('M-61 -9 C-104 9 -99 21 -67 16 Q0 6 67 16 C99 20 104 9 61 -9 Q0 0 -61 -9Z',rim,edge,2.5)+line('M-43 -36 L-38 -50 Q-35 -55 -22 -55','#fff1cd',4)
}
function boot(){
return path('M-31 -86 H25 L24 -43 Q26 -35 42 -31 C73 -27 72 -1 53 0 H-28 Q-36 -7 -30 -32Z','#f5ad3e','#965836',2.5)+box(-35,-92,65,14,4,'#d98943')+box(-33,-8,99,11,4,'#754436')+line('M-22 -72 V-51 M33 -25 l11 4','#ffdf7b',5)+star(0,-43,1.5,'#fff1ac')
}
function dressing(s){
const d=s.node,head=['start','joke','foot'].includes(d), on=d==='fit'||d==='offer', belly=d==='belly',show=d==='choose'||head;
return box(0,0,900,430,0,'#f9e6cb')+many(12,i=>box(4+i*80,0,5,345,2,'#f0d5b6'))+
box(0,326,900,104,0,'#dbab83')+line('M0 379H900 M120 333L90 430 M430 333V430 M740 333L781 430','#c88e6e',2)+box(0,312,900,23,2,'#b98265')+box(0,308,900,7,2,'#dda87a')+
box(37,25,222,221,13,'#b67854')+box(46,34,204,202,10,'#aacca9')+box(46,34,204,156,8,'#a4c7d4')+path('M46 192Q128 121 250 184V234H46Z','#75a78a')+
many(23,i=>line(`M${61+(i*83)%187} ${49+(i*23)%155}l-6 11`,'#ecf8f4',3.1))+
line('M149 34V236M47 135H249','#fffbdf',10)+box(25,231,243,19,6,'#cb926b')+
path('M12 0H110 Q95 100 52 148 Q76 185 61 243H12Z','#689990')+line('M15 144L55 142','#f5bb6b',14)+line('M27 17Q38 112 28 130 M51 15Q56 73 41 107','#478579',6)+
oval(410,375,331,44,'#a45845')+oval(410,370,331,44,'#e58868')+oval(410,369,297,34,'#ffcc95')+oval(410,369,280,30,'#f0ab82')+
box(618,58,242,310,9,'#935c48')+box(630,70,218,268,7,'#bd8056')+box(629,176,220,13,4,'#8c543d')+box(629,286,220,13,4,'#8c543d')+box(606,45,266,21,6,'#d79761')+box(611,328,256,22,4,'#ce885d')+box(687,309,101,9,4,'#794430')+
(show||s.color!=='red'?group(737,158,1.03,rainhat(true)):'')+(show||s.color!=='blue'?group(737,268,1.03,rainhat(false)):'')+
oval(421,368,118,13,'#d98972')+at('bear',420,369,1.22,head?'ask':belly?'wow':on?'happy':d==='ready'?'ask':'happy',head?'wave':on||belly?'up':'rest')+
(head?group(405,126,1.1,boot(),-10):s.boot==='foot'?group(462,371,.79,boot()):group(749,380,.89,boot()))+
at('bunny',169,373,.76,d==='fit'?'happy':'wow',d==='fit'?'up':'wave',-6)+
(d==='ready'?group(549,268,.84,rainhat(s.color==='red'),13):belly?group(420,324,.84,rainhat(s.color==='red')):on?group(420,136,1.25,rainhat(s.color==='red')):d==='share'?group(438,357,1.68,rainhat(s.color==='red'),-6):'')+
(on||d==='share'?star(285,136,1.34,'#fffbda')+star(553,126,1.8,'#fffbda')+star(490,40,.95,'#fffdea'):line('M272 188l-21 -8 M287 164l-9 -22','#b56344',6))
}
function night(s){
const d=s.node, door=['enter','duck','duckHi','bear','bearHi','come','end'].includes(d), nowBear=['second','clue2','bear','bearHi'].includes(d), groupEnd=['swap','you','come','end'].includes(d), visitor=nowBear?'bear':'duck';
return box(0,0,900,430,0,'url(#midnight)')+oval(735,76,47,47,'#ffe8a8')+oval(754,61,44,44,'#384871')+
many(26,i=>star(29+(i*113)%857,16+i*31%137,.32+(i*17%10)/14))+
path('M0 215Q154 131 363 225Q580 175 900 182V430H0Z','#415f75')+
path('M0 248Q311 164 602 262Q702 199 900 235V430H0Z','#466d68')+tree(15,318,1.3,'#314d5d')+tree(860,300,.9,'#345f69')+
path('M-55 341Q238 -228 666 305L661 355H0Z','#8c5952')+
path('M6 324C25 160 128 44 309 50Q478 56 555 321V341H6Z','#eeb571')+
path('M-4 253Q16 41 287 10Q506 6 610 259Q485 56 299 63Q111 67 -4 253Z','#b74d41')+
oval(144,199,65,67,'#935044')+oval(144,199,53,54,'#ffe49d')+line('M89 199H198M144 143V252','#a15d44',10)+
box(272,86,227,257,91,'#76463d')+box(272,212,227,131,2,'#76463d')+box(285,99,201,241,86,'#ffdc88')+box(285,197,201,142,2,'#ffdc88')+
(door?line('M314 291L321 173M453 202L460 300','#e8a958',5):
box(285,99,201,241,86,'#378283')+box(285,198,201,142,2,'#378283')+
many(5,i=>line(`M${311+37*i} ${i===0||i===4?143:118}V331`,'#2c696d',3))+
oval(385,175,34,34,'#985843')+oval(385,175,26,26,'#ffdf86')+line('M357 175H413M385 147V203','#b77753',6)+oval(456,258,13,13,'#ffbd58')+oval(454,254,5,4,'#fff5cf'))+
box(0,337,900,93,0,'#497973')+path('M292 333 H487 Q472 366 596 430H128 Q304 375 292 333Z','#c09d80')+
box(258,329,257,18,7,'#875545')+box(250,345,270,16,7,'#b57d5c')+
(door&& !groupEnd?at(visitor,383,333,.94,'happy',d.endsWith('Hi')?'up':'wave'):!door?line('M510 168l38 -23 M521 191l44 -5m-39 24l38 13','#ffdc8e',7):'')+
(nowBear||groupEnd?at('duck',groupEnd?252:189,375,.8,d==='end'?'sleep':'happy','wave'):'')+
(groupEnd?at('bear',groupEnd&&door?422:122,groupEnd&&door?354:369,.92,d==='end'?'sleep':'happy','wave'):'')+
at('bunny',643,380,1,d==='end'?'sleep':door?'happy':'ask',door?'up':'wave',5)+
many(8,i=>grass(55+i*119,415-i*37%29,.82,'#335968')+flower(27+i*122,398-i*13%21,.65,'#db9e84'))+
(d==='end'?star(545,115,2)+star(236,94,1.3)+star(506,64,.9):'')
}
function paint(s){
return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 430" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round"><defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#94d1df"/><stop offset=".6" stop-color="#f1eed0"/></linearGradient>
<linearGradient id="midnight" x2="0" y2="1"><stop stop-color="#303e67"/><stop offset=".65" stop-color="#6475a3"/></linearGradient>
</defs>${[train,dressing,night][s.book](s)}</svg>`
}

