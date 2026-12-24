function animal(kind, mood='happy', pose='rest') {
  const bear=kind==='bear', duck=kind==='duck', bunny=!duck&&!bear;
  const fur=bear?'#c18051':duck?'#ffda66':'#fffae9',
    shade=bear?'#a36244':duck?'#efb344':'#ead9bf',
    light=bear?'#db9963':duck?'#ffed9a':'#fffef7',
    edge=bear?'#784333':duck?'#bf732e':'#aa795a',
    blush=bear?'#ed8f74':duck?'#ff9872':'#f7ad98',
    ink='#472d2a', denim='#558aa8', deep='#375f81';
  const p=(d,c='none',s='none',w=2.25)=>'<path d="'+d+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'"/>',
    e=(x,y,rx,ry,c,s='none',w=2.25)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'"/>',
    twin=f=>[1,-1].map(i=>'<g transform="scale('+i+' 1)">'+f(i)+'</g>').join('');
  let a='<g stroke-linecap="round" stroke-linejoin="round">';
  const foot=duck?'#ef8f40':fur;
  a+=twin(i=>p('M9 -22 Q14 -37 36 -34 C53 -32 65 -9 49 -4 Q39 0 22 -2 Q4 -3 9 -22Z',foot,edge)
    +p('M16 -8 Q21 -5 29 -6 M36 -6 Q46 -6 49 -10','none',duck?'#dc6f36':shade,3));
  const raised=i=>pose==='up'||pose==='wave'&&i===1;
  a+=twin(i=>raised(i)?p('M39 -85 Q63 -87 73 -111 C86 -133 108 -109 95 -84 Q83 -54 42 -44Z',fur,edge)
    +p('M55 -57 Q81 -65 94 -92 Q88 -65 52 -50Z',shade)
    +(duck?'':e(85,-96,7,8,blush)+e(84,-108,2.5,3,blush)+e(92,-104,2.5,3,blush)):'');
  a+=p('M-40 -104 C-56 -80 -64 -44 -48 -24 C-30 -5 31 -5 48 -24 Q66 -50 41 -104Z',fur,edge)
    +p('M-52 -45 C-47 -21 19 -8 53 -43 Q49 -10 0 -12 Q-49 -13 -52 -45Z',shade);
  if(bear){
    a+=p('M-52 -53 L-36 -54 L-40 -94 L-25 -95 L-21 -71 L21 -71 L24 -95 L40 -94 L36 -54 L52 -53 Q59 -33 46 -20 C31 -9 -30 -9 -46 -20 Q-58 -28 -52 -53Z',denim,deep)
      +p('M-48 -28 Q-17 -13 21 -20 Q41 -24 51 -38 C51 -8 -33 -7 -48 -28Z','#427493')
      +p('M-17 -47 H17 Q17 -24 0 -25 Q-17 -24 -17 -47Z','#74a8bb',deep,1.8)
      +twin(i=>e(26,-58,5,5,'#f9c663',deep,1.5)+e(25,-59,1.7,1.7,'#ffefb5'))
      +p('M-10 -41 L-6 -41 M-1 -41 L3 -41 M8 -41 L10 -41','none','#daece2',1.7);
  } else {
    a+=e(0,-44,32,24,duck?'#ffeeab':'#fffefb')+p('M-49 -73 Q-6 -54 46 -71 L39 -87 H-44Z',shade);
  }
  a+=twin(i=>raised(i)?'':p('M40 -88 Q64 -81 65 -51 C66 -25 39 -26 35 -47 L32 -63',fur,edge)
    +p('M41 -41 Q55 -32 62 -51 Q65 -23 41 -41Z',shade)
    +p('M54 -60 Q57 -55 56 -51','none',light,3));
  if(!bear) {
    const knot=duck?'#5d9ab6':'#f7bd36', seam=duck?'#396e8a':'#c57b27';
    a+=p('M15 -75 Q41 -60 45 -34 L32 -38 L23 -29 Q25 -50 7 -62Z',knot,seam)
      +p('M25 -49 Q31 -54 39 -52','none',duck?'#bde7ed':'#ffea92',4)
      +p('M-47 -88 Q-56 -74 -40 -69 Q-1 -55 41 -69 Q56 -74 47 -88Z',knot,seam)
      +p('M-34 -76 Q-4 -66 21 -74','none',duck?'#a2d1dd':'#ffe57a',4);
  }
  if(bunny) a+=twin(i=>p('M15 -189 C7 -219 14 -299 43 -293 C71 -287 55 -211 45 -179Z',fur,edge)
    +p('M24 -189 C17 -222 26 -282 41 -279 C56 -274 45 -218 35 -187Z','#f8b7a4')
    +p('M31 -240 Q32 -263 40 -269','none','#ffd7c6',4));
  if(bear) a+=twin(i=>e(53,-180,25,24,fur,edge)+e(53,-180,14,14,'#945039')+p('M49 -196 Q57 -200 64 -194','none',light,3));
  a+=p('M0 -204 C43 -204 66 -181 72 -151 C83 -121 77 -98 52 -88 C26 -76 -28 -76 -53 -88 C-78 -99 -83 -121 -72 -151 C-65 -182 -42 -204 0 -204Z',fur,edge)
    +p('M-74 -116 Q-56 -86 -5 -88 Q54 -85 75 -119 Q72 -81 0 -81 Q-65 -80 -74 -116Z',shade)
    +p('M-58 -165 Q-40 -204 -1 -198 Q-31 -193 -58 -165Z',light)
    +p('M-54 -162 L-52 -165 M-46 -168 Q-42 -174 -37 -175','none',light,3.5);
  if(duck) a+=p('M-13 -194 Q-17 -207 -26 -211 Q-11 -215 -3 -204 Q1 -213 13 -214 Q7 -205 9 -196',fur,edge);
  a+=twin(i=>e(49,-119,13,8,blush)+p('M44 -120 l2 -2 M51 -120 l2 -2','none','#ffd0b2',2));
  if(bear) a+=e(0,-117,30,23,'#f1c98d');
  a+=twin(i=>mood==='sleep'?p('M23 -138 Q32 -128 41 -138','none',ink,4):
    e(32,-140,mood==='wow'?8:6.5,mood==='wow'?10:8.5,ink)+e(32-2*i,-143,2.3,2.6,'#fffbed')
    +(mood==='ask'&&i===1||mood==='wow'?p('M24 -159 Q30 -165 39 -161','none',edge,3):''));
  if(duck){
    a+=p('M-20 -126 Q0 -138 20 -126 Q17 -102 0 -104 Q-16 -103 -20 -126Z',mood==='wow'||mood==='ask'?'#984434':'#ef8d3e',edge)
      +p('M-25 -124 Q-19 -125 -11 -133 Q1 -141 11 -133 Q17 -127 25 -124 C17 -113 -18 -113 -25 -124Z','#fa9c41',edge)
      +p('M-9 -129 Q-4 -133 1 -132','none','#ffd290',3);
  }else{
    a+=p('M-8 -130 Q-9 -135 0 -135 Q10 -135 8 -130 Q0 -118 -8 -130Z',bear?ink:'#a3574b')
      +e(-3,-132,2,1.3,bear?'#95685b':'#f8ae99');
    if(mood==='ask'||mood==='wow') a+=e(0,-111,mood==='ask'?5:8,mood==='ask'?6:9,ink)+e(0,mood==='ask'?-108:-106,mood==='ask'?3:5,2,'#ed967c');
    else a+=p('M0 -125 V-118 Q-6 -108 -14 -117 M0 -118 Q6 -108 14 -117','none',ink,2.9);
  }
  return a+'</g>';
}
