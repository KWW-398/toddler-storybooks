(() => {
  'use strict';
  const alt=[
    'Bear, Bunny, Fox and Mouse smile together under the trees. Bird flies above them.',
    'Bunny pulls a little red wagon with Teddy and a picnic basket inside.',
    'Bunny tugs at the wagon. Its wheels are stuck in wet mud.',
    'Bunny cups both paws around an open mouth and calls for help.',
    'Bear, Fox, Mouse and Bird listen under the old tree.',
    'Fox runs along the path beside a sparkling stream.',
    'Bird flies high over green hills. Fox is tiny on the path far below.',
    'Bird flies low beside a daisy and a butterfly.',
    'Fox waves a paw and wears a teal scarf.',
    'Bear leans forward to push a heavy log out of the way.',
    'Mouse comforts Bunny by the wagon.',
    'Bird spreads two blue wings in the sky.',
    'Bunny looks closely at a black wheel stuck in the mud.',
    'Bunny watches Fox running towards the wagon from far down the path.',
    'Fox reaches the wagon and stands beside Bunny.',
    'Fox pulls the wagon onto the dry path and Bunny cheers.',
    'Bunny reaches for the water bottle on the picnic blanket.',
    'Bunny tries to twist the tight cap off the bottle.',
    'Bunny takes a sip of water beside Fox. The cap is off.',
    'All five friends gather for the picnic as the sun goes down.'
  ];
  const go=['go','go go','lets go','go now','gogo','goal','goh','go bunny','走','走吧','出發','出发','出發囉','跑','衝'];
  const help=['help','hep','hewp','halp','help me','help us','help me please','help please','need help','i need help','i need some help','i need your help','can you help','can you help me','please help me','fox help','fox help me','fox i need help','help i need help','i need help with this','幫忙','帮忙','幫幫我','帮帮我','幫我','請幫我','我需要幫忙','我需要帮忙','可以幫我嗎','需要幫忙','救我','小狐狸幫幫我','幫我一下','打不開','幫我打開','請幫忙'];
  const water=['water','wawa','wah wah','wa wa','wa ter','wader','wata','water please','some water','want water','i want water','i want some water','i need water','i want wawa','i want to drink water','want to drink water','i wanna drink water','drink water','i want drink water','can i have water','水','水水','喝水','我要喝水','我想喝水','要水','要喝水','我想要水','我想喝水水','我要水','我要喝水水','我要一點水','給我水','我想喝一點水'];
  const fox=['fox','a fox','the fox','little fox','orange fox','foxy','box','folks','狐狸','小狐狸','小狐','狐狸來了','橘色的'];
  const bear=['bear','the bear','a bear','big bear','brown bear','big brown bear','bear can','bear is','bare','beah','熊','小熊','大熊','棕熊','熊熊','大熊熊'];
  const mouse=['mouse','the mouse','a mouse','little mouse','mousy','mice','maus','小老鼠','老鼠','小鼠','鼠鼠','灰色的'];
  const bird=['bird','a bird','the bird','little bird','blue bird','bluebird','birdie','birdy','birds','bert','bird can','鳥','小鳥','鸟','小鸟','鳥鳥','小藍鳥','藍色的'];
  const high=['high','hi','up','so high','up high','way up high','up in the sky','fly high','flying high','in the sky','高','好高','高高','飛高','飛高高','在上面','在天上','天上'];
  const push=['push','push it','push push','pushing','poosh','puh','bear push','推','推推','推它','一起推','用力推','加油'];
  const three=['three','tree','free','3','one two three','1 2 3','123','三','一二三','一二三拉','三拉','three pull'];
  const thanks=['thanks','thank you','thank u','thank you fox','thanks fox','tank you','tanks','thank you little fox','謝謝','謝謝你','谢谢','謝謝狐狸','謝謝小狐狸'];
  const bye=['bye','by','buy','bye bye','byebye','goodbye','good bye','bye fox','bye bunny','bye bye fox','see you','see you soon','掰掰','拜拜','再見','再见','下次見','大家掰掰'];
  const n=(en,zh)=>['Narrator',en,zh], b=(en,zh)=>['Bunny',en,zh], f=(en,zh)=>['Fox',en,zh];
  const r=(en,zh)=>['Bear',en,zh], m=(en,zh)=>['Mouse',en,zh], d=(en,zh)=>['Bird',en,zh];
  const turn=(answer,zh,words,reply,extra={})=>({answer,zh,words,reply,hint:answer,...extra});
  const page=(pic,chapter,lines,turn)=>({pic,chapter,lines,turn});
  const askHelp=()=>turn('I need help!','我需要幫忙！',help,f("I'm coming!",'我來了！'),{hint:'Help!',hintZh:'幫幫我！'});
  const capHelp=()=>turn('I need help.','我需要幫忙。',help,f("I can help. Pop! It's open!",'我來幫忙。啵！打開了！'),{replyPic:18});
  const askWater=()=>turn('I want water.','我想喝水。',water,f('Water! Here you go.','水來了！給你。'),{hint:'Water!',hintZh:'水！'});
  const wave=()=>turn('Bye-bye!','掰掰！',bye,d('Bye-bye! See you soon!','掰掰！下次見！'));
  const [a,c,e,g,h,k,l]=['Ready, Set, Go!','I Need Help','High and Low','Four Little Helpers','Here Comes Fox','Picnic Time','Bye-bye, Friends'];
  const story=[
    page(1,a,[b('Come on, Teddy!','小熊，走吧！'),b("It's picnic time. Ready, set…",'我們去野餐囉。預備……')],turn('Go!','出發！',go,b("Go! Let's go!",'出發！走囉！'))),
    page(2,a,[n('Bump! Splash!','咚！啪嘰！'),b("Oh no! My wagon is stuck!",'糟糕！我的小拉車卡住了！')]),
    page(12,c,[b('Look at that wheel.','你看那個輪子。'),b("It's stuck in the mud. I need help!",'輪子卡在泥巴裡了。我需要幫忙！')]),
    page(3,c,[b("Let's call my friends.",'我們一起叫我的朋友來。'),b('Help! I need help!','幫幫我！我需要幫忙！')],askHelp()),
    page(4,c,[r('Did you hear that?','你們聽到了嗎？'),m("It's Bunny!",'是小兔子！'),f("Let's go!",'我們走！')]),
    page(5,e,[n('Fox runs fast. So fast!','小狐狸跑得好快！'),f('Bird, can you see Bunny?','小鳥，你看到小兔子了嗎？')]),
    page(7,e,[d("I'm flying low.",'我飛得好低。'),d('I see a butterfly!','我看到一隻蝴蝶！')]),
    page(6,e,[d('Up, up, up!','往上飛，往上飛！'),d("Now I'm flying…",'現在我飛得……')],turn('High!','好高！',high,d('High! I see Bunny!','好高！我看到小兔子了！'))),
    page(8,g,[f('Hi, Bird! Which way?','嗨，小鳥！要往哪裡走？'),d('Follow me, Fox!','小狐狸，跟我來！')]),
    page(9,g,[n('A big log blocks the path.','一根大木頭擋住了路。'),r("I'm strong. Push with me!",'我力氣很大。跟我一起推！')],turn('Push!','推！',push,r('Push! We did it!','推！成功了！'))),
    page(10,g,[m("It's okay, Bunny. I'm here.",'小兔子，沒事了。我在這裡。'),m("You push. Fox can pull!",'你來推，小狐狸來拉！')]),
    page(11,g,[d('I can see Fox!','我看到小狐狸了！'),d('Look down the path!','往小路那邊看！')]),
    page(13,h,[b("I see my friend! Who's coming?",'我看到我的朋友了！誰來了呢？')],turn('Fox!','小狐狸！',fox,b('Fox is on the way!','小狐狸正往這裡來！'))),
    page(14,h,[f("I'm here, Bunny!",'小兔子，我到了！'),f('What do you need?','你需要什麼呢？')],turn('I need help!','我需要幫忙！',help,f("I'll pull. You push. One, two…",'我拉，你推。一、二……'))),
    page(15,h,[b('Three! Pop!','三！啵！'),b('My wagon is free!','我的小拉車出來了！'),f("Let's have our picnic!",'我們去野餐吧！')]),
    page(16,k,[b("I'm thirsty.",'我口渴了。'),f('What do you want to drink?','你想喝什麼？')],askWater()),
    page(17,k,[b("Twist, twist. I can't open it!",'轉呀轉。我打不開！'),b('What can I say to Fox?','我可以怎麼跟小狐狸說呢？')],capHelp()),
    page(18,k,[b('Sip, sip. Mmm!','喝一口，再喝一口。嗯！'),b('Thank you, Fox!','謝謝你，小狐狸！'),f("You're welcome!",'不客氣！')]),
    page(19,l,[b('Bye-bye, friends!','好朋友們，掰掰！'),m('Can you wave goodbye?','你可以揮揮手，說掰掰嗎？')],wave())
  ];
  const [t1,t2,t3,t4]=['Ask for Help','Which Friend?','A Drink of Water','Your Turn at Home'];
  const talk=[
    page(2,t1,[b("My wagon is stuck!",'我的小拉車卡住了！'),b('Say “Help!” with me!','跟我一起喊「幫幫我！」')],turn('Help!','幫幫我！',help,f('I hear you!','我聽到了！'))),
    page(3,t1,[b('I need help!','我需要幫忙！'),b('Can you say it with me?','你可以跟我一起說嗎？')],askHelp()),
    page(14,t1,[f("I'm here. What do you need?",'我到了。你需要什麼呢？')],turn('I need help.','我需要幫忙。',help,f("Let's pull together!",'我們一起拉！'))),
    page(15,t1,[b('The wagon is free!','小拉車出來了！'),b("Let's thank Fox.",'我們一起謝謝小狐狸。')],turn('Thank you!','謝謝你！',thanks,f("You're welcome!",'不客氣！'))),
    page(4,t2,[b('Who can fly up high?','誰可以飛得好高？')],turn('Bird!','小鳥！',bird,d("I'm Bird! I can fly!",'我是小鳥。我會飛！'),{friend:'Bird',replyPic:6})),
    page(0,t2,[b('Who is strong? Who can push a log?','誰的力氣大，可以推動大木頭？')],turn('Bear!','大熊！',bear,r("I'm Bear. Push, push, push!",'我是大熊。推呀，推呀，推！'),{friend:'Bear',replyPic:9})),
    page(4,t2,[b('Who is little and wears red?','誰小小的，穿著紅色的衣服？')],turn('Mouse!','小老鼠！',mouse,m("It's me! I'm Mouse!",'是我！我是小老鼠！'),{friend:'Mouse',replyPic:10})),
    page(16,t3,[b("I'm thirsty.",'我口渴了。'),b('Can you say “water”?','你也可以說一聲「水」嗎？')],turn('Water!','水！',water,f('Water! Here you go.','水來了！給你。'))),
    page(17,t3,[b('The cap is stuck. What can I say?','瓶蓋打不開。我可以怎麼說？')],capHelp()),
    page(18,t3,[b('I want water.','我想喝水。'),f('What do you want?','你想要什麼呢？')],askWater()),
    page(16,t3,[b('I want to drink water.','我想喝水。'),b('Say it with me!','跟我一起說！')],turn('I want to drink water.','我想喝水。',water,f("Let's drink some water!",'我們一起喝水吧！'),{replyPic:18})),
    page(12,t4,[f('Pretend your toy is stuck.','想像一下，你的玩具卡住了。'),f('What can you say?','你可以怎麼說呢？')],turn('I need help.','我需要幫忙。',help,f("I'll help you get it out.",'我幫你把它拿出來。'))),
    page(16,t4,[b("Now you're thirsty. What do you want?",'現在你口渴了。你想要什麼？')],askWater()),
    page(18,t4,[f('Tell your grown-up what you want to drink.','跟身邊的大人說，你想喝什麼。')],turn('I want to drink water.','我想喝水。',water,b('I want to drink water, too!','我也想喝水！'))),
    page(19,t4,[f('Bye-bye, my friend!','好朋友，掰掰！')],wave())
  ];
  const [v1,v2,v3,v4]=['Roll, Roll!','Little Helpers','One, Two, Three','Picnic Song'];
  const song=[
    page(1,v1,[b('Roll, roll, here we go!','輪子轉呀轉，我們出發囉！')]),
    page(2,v1,[b("Bump! I'm stuck! Oh no!",'咚！卡住了！糟糕！')]),
    page(3,v1,[b('Help! I need help, please!','幫幫我！拜託，我需要幫忙！')],turn('Help!','幫幫我！',help,f('I hear you!','我聽到了！'))),
    page(4,v1,[n('Friends among the trees!','樹林裡的好朋友來啦！')]),
    page(7,v2,[n('Little Bird, fly high!','小鳥，往高處飛吧！')]),
    page(6,v2,[d('Up into the sky!','往上飛到天上去！')],turn('High!','好高！',high,d('Up high!','飛得好高！'))),
    page(9,v2,[n('Strong Bear clears the way.','大熊把路上的木頭推開。')]),
    page(10,v2,[m("Bunny, it's okay!",'小兔子，沒事了！')]),
    page(13,v3,[b('Fox is on the way!','小狐狸正往這裡來！')]),
    page(14,v3,[b('Fox is here! Hooray!','小狐狸到了！太好了！')]),
    page(14,v3,[f('Pull with me! One, two…','跟我一起拉！一、二……')],turn('Three!','三！',three,b('Three!','三！'),{replyPic:15})),
    page(15,v3,[b('Three! We made it through!','三！我們拉出來了！')]),
    page(16,v4,[b('I want water, please.','請給我水喝。')]),
    page(17,v4,[b('Help! I need help, please!','幫幫我！拜託，我需要幫忙！')],capHelp()),
    page(18,v4,[b('Sip, sip, what a treat!','喝一口，再喝一口，好好喝！')]),
    page(19,v4,[b("Thank you, friends! Let's eat!",'謝謝朋友們！一起吃吧！')])
  ];
  window.PICNIC={alt,song,story,talk};
})();
