// One picture and a short line for the grown-up to read. Each answer
// can be said or tapped and leads to another line to read together.
(() => {
  'use strict';
  const say=(answer,zh,words,reply,responseZh)=>({answer,zh,words:words.split('|'),reply,responseZh});
  const page=(alt,text,zh,...answers)=>({alt,text,zh,answers});
  const yes='yes|yeah|yep|ok|okay|sure|ya|i do|好|要|好啊|好呀|是|是的|可以|我要';
  const ready=say('Ready!','準備好了！',yes+'|im ready|ready to go|go|準備好了|好了|出發','Ready, set, go!','預備，出發！');
  const help=say('I need help!','我需要幫忙！','help|help me|hep|need help|i need help|can you help|can you help me|please help me|幫忙|幫幫我|帮帮我|我需要幫忙|需要幫忙|幫我|幫我一下','I’m here. I can help!','我在這裡。我來幫忙！');
  const thanks=say('Thank you!','謝謝你！','thanks|thank you|thank u|tank you|謝謝|谢谢|謝謝你','You’re welcome, my friend!','好朋友，不客氣！');
  const water=say('I want water.','我想喝水。','water|wawa|wa wa|wata|wader|water please|want water|drink water|i want to drink water|i wanna drink water|水|水水|要水|我要水|喝水|我要喝水|想喝水|我想喝水|喝水水','Water, please. Here you go!','想喝水呀。給你！');
  const push=say('Push!','推！','push|push it|push push|push it down|poosh|推|用力推|推推|一起推','Push, push, push!','推呀，推呀，推！');
  const high=say('Up high!','高高的！','up|high|hi|way up|so high|fly high|flying high|in the sky|up in the sky|上|高|上面|在上面|好高|高高|飛高高|在天上','Up, up, up!','高高的，再高一點！');
  const three=say('Three!','三！','three|tree|free|3|1 2 3|123|one two three|三|一二三','Three! Here I come!','三！我要來找你們囉！');
  const turn=say('My turn, please!','請讓我玩！','my turn|me|mine|me please|my turn please|can i play|can i have a turn|我|我來|換我|輪到我|換我玩|我要玩|我也要玩','Of course. It’s your turn!','好呀，換你了！');
  window.WOODLAND = {
    picnic: {
      title:'Fox’s Surprise Picnic', zh:'小狐狸的驚喜野餐', color:'#196547',
      focus:'I’m hungry. · I want water.', focusZh:'我餓了。 · 我想喝水。',
      song:["Ready, set","預備","Hold the basket shut. Say “Ready, set…” and wait for “Go!”","先把籃子蓋好，說「Ready, set…」，等孩子說「Go!」再打開。"],
      tip:'Offer a snack and ask “What would you like?” A point or one word is enough.', tipZh:'拿出點心，問孩子想吃什麼。用手指或說一個字都可以。',
      pages:[
        page('Fox greets Bunny with a picnic basket by the lake.','Fox has a surprise for Bunny. Are you ready?','小狐狸給小兔子準備了驚喜。你準備好了嗎？',ready),
        page('Bunny rubs a little tummy beside the basket.','Rumble, rumble! Bunny rubs his tummy. How does he feel?','咕嚕咕嚕！小兔子摸摸肚子。他怎麼了？',
          say('I’m hungry!','我餓了！','hungry|hungry bunny|im hungry|i am hungry|hes hungry|bunny is hungry|eat|yum|餓|肚子餓|好餓|我肚子餓|餓了|他餓了|想吃','I’m hungry, too. Let’s look inside!','我也餓了。看看裡面有什麼！')),
        page('Fox opens the basket full of fruit.','Up goes the lid. Red apples! Yellow bananas!','蓋子打開了。紅蘋果！黃香蕉！'),
        page('Fox offers an apple and a banana.','Fox asks, “What would you like?”','小狐狸問：「你想吃什麼？」',
          say('An apple, please.','請給我蘋果。','apple|a apple|an apple|the apple|red|red apple|i want an apple|apple please|蘋果|苹果|紅色|紅蘋果|我要蘋果|我想吃蘋果','One red apple for you. Crunch!','給你一顆紅蘋果。喀嚓！'),
          say('A banana, please.','請給我香蕉。','banana|a banana|the banana|yellow|nana|yellow banana|i want a banana|banana please|香蕉|黃色|我要香蕉|我想吃香蕉','One yellow banana for you. Peel it!','給你一根黃香蕉。剝開來吧！')),
        page('Bunny and Fox share their picnic fruit.','Crunch, crunch! Bunny takes a bite. Fox takes a bite, too.','喀嚓喀嚓！小兔子吃一口，小狐狸也吃一口。'),
        page('Fox looks at a water pitcher and a yellow cup.','Now Fox is thirsty. What does he want to drink?','小狐狸口渴了。他想喝什麼？',water),
        page('Bunny pours water into Fox’s cup.','Bunny fills the cup. What can Fox say?','小兔子倒好了水。小狐狸可以說什麼？',thanks),
        page('All the friends gather around the picnic blanket.','All our friends are here! Is there room for us?','好朋友都來了！還有我們的位子嗎？',
          say('Come sit with me!','來跟我坐！',yes+'|come|come here|sit|sit down|sit here|sit with me|here|來|這裡|坐|坐這裡|有|一起坐','Scoot over, Bunny. A picnic for everyone!','小兔子，挪一挪。我們大家一起野餐！'))
      ]
    },
    care: {
      title:'Mouse and the Sore Paw', zh:'小老鼠和受傷的腳掌', color:'#8d4a43',
      focus:'Are you okay? · It hurts.',focusZh:'你還好嗎？ · 好痛。',
      song:["Here to help","來幫忙","Point to Mouse with the bag. “Who’s here to help?”","指著拿小包包的小老鼠，問「誰來幫忙了？」"],
      tip:'Use a stuffed toy as the patient. Let your child comfort it.',tipZh:'讓布偶當小病人，請孩子問問它、安慰它。',
      pages:[
        page('Mouse and Bunny see a butterfly by the path.','Mouse and Bunny go for a walk. Look! A butterfly!','小老鼠和小兔子去散步。看！有蝴蝶！'),
        page('Bunny hops along after the butterfly.','Bunny wants to fly, too. Can Bunny hop?','小兔子也想飛。他會跳嗎？',
          say('Hop, hop!','跳呀跳！',yes+'|hop|hop hop|jump|jump jump|he can|跳|跳跳|會|會跳','Hop, hop, hop!','跳呀，跳呀，跳！')),
        page('Bunny sits on soft moss holding a sore paw.','Oops! Bunny falls down. What can we ask Bunny?','哎呀！小兔子跌倒了。我們可以怎麼問他？',
          say('Are you okay?','你還好嗎？','okay|ok|you okay|you ok|are you ok|are you alright|you all right|還好嗎|你還好嗎|你還好嗎啊|沒事吧|怎麼了','Bunny says, “Ouch!”','小兔子說：「哎喲！」')),
        page('Mouse kneels close to comfort Bunny.','Mouse sits close. “Bunny, what’s wrong?”','小老鼠坐到旁邊。「小兔子，你怎麼了？」',
          say('It hurts.','好痛。','ouch|ow|hurt|hurts|it hurt|my foot hurts|it hurts|痛|好痛|腳痛|我腳痛|痛痛|痛了','I’m here with you.','我在這裡陪你。')),
        page('Bunny shows Mouse where it hurts.','Bunny points to a paw. Can you point to your foot?','小兔子指著腳掌。你也可以指指自己的腳嗎？',
          say('My foot!','我的腳！','foot|feet|my feet|here|right here|paw|腳|腳腳|這裡|我的腳','There it is! Wiggle your toes.','找到了！動動你的腳趾。')),
        page('Mouse finds a little bandage with a heart.','Mouse opens a little bag. “Can I help?”','小老鼠打開小包包。「我可以幫忙嗎？」',help),
        page('Bunny shows a little heart on the bandage.','A little heart for a brave little Bunny. How do you feel now?','勇敢的小兔子，送你一顆小愛心。現在感覺怎麼樣？',
          say('I feel better.','我好多了。','better|much better|i am better|im better|good|i feel good|好了|好一點|好多了|好些了','I’m glad. Let’s rest together.','太好了。我們一起休息吧。'),
          say('It still hurts.','還是會痛。','hurts|hurt|it hurts|ouch|ow|still hurts|還痛|痛|好痛|還是痛|還會痛','Let’s tell a grown-up together.','我們一起去跟大人說。')),
        page('Bunny and Mouse hug as their butterfly returns.','“Thank you, Mouse.” A hug for a kind friend.','「謝謝你，小老鼠。」給溫柔的好朋友一個抱抱。')
      ]
    },
    build: {
      title:'Bear Builds a Bridge', zh:'大熊來搭橋',color:'#805126',
      focus:'Pick it up. · Put it down.',focusZh:'拿起來。 · 放下來。',
      song:["Strong","有力氣","Lift your arms like Bear lifting the block. “Look how strong you are!”","像大熊舉積木一樣舉起雙手，說「你力氣好大！」"],
      tip:'Try the same words with two blocks and a toy car.',tipZh:'拿兩塊積木和一部玩具車，一邊玩一邊說。',
      pages:[
        page('Bear and Mouse play with a red toy car and a blue cloth river.','Beep, beep! Mouse wants to visit Bear.','叭叭！小老鼠要開車去找大熊。'),
        page('A strip of blue cloth blocks the car’s path.','Oh! A river. The car can’t swim. What can Mouse say?','咦！有條小河。小汽車不會游泳。小老鼠可以怎麼說？',help),
        page('Bear has an idea for the wooden blocks.','Bear has an idea. “Let’s build a bridge!”','大熊想到辦法了。「我們來搭一座橋！」'),
        page('Strong Bear holds one red wooden block up high.','Look how strong Bear is! Where is the red block?','大熊力氣真大！紅積木在哪裡？',high),
        page('Bear sets the red blocks beside the pretend river.','Pick it up. Now where does it go?','拿起來。現在要放哪裡呢？',
          say('Put it down.','放下來。','down|put down|put it here|down here|on the floor|放下|放下來|下面|放這裡|地上','Down it goes. One on each side!','放下來囉。一邊一塊！')),
        page('A long yellow plank reaches between two blocks.','Mouse says, “A yellow block on top!” Is the bridge ready?','小老鼠說：「上面放一塊黃色的！」橋搭好了嗎？',ready),
        page('Mouse rolls the little car over the block bridge.','The car needs a little push. Can you help?','小汽車需要有人推一下。你能幫忙嗎？',push),
        page('The little car is safely across the bridge.','Beep, beep! “I’m here, Bear!” What a team!','叭叭！「大熊，我到了！」我們合作得真好！')
      ]
    },
    hide: {
      title:'Bird Plays Hide-and-Seek',zh:'小鳥玩捉迷藏',color:'#216788',
      focus:'Where are you? · Here I am!',focusZh:'你在哪裡？ · 我在這裡！',
      song:["Flying high","飛得高高的","Make your hand fly like Bird, then ask “How high?”","用手模仿小鳥飛，問「飛多高？」"],
      tip:'Hide a toy under a towel. Whisper “Where are you?” and let the toy answer.',tipZh:'把一個玩具藏在毛巾下，輕聲問它在哪裡，再讓孩子幫玩具回答。',
      pages:[
        page('Bird and friends gather in the garden.','Bird flies high. “Let’s play hide-and-seek!”','小鳥飛得高高的。「我們來玩捉迷藏吧！」'),
        page('Bird covers both eyes while the others hide.','Bird closes both eyes. Can you count with Bird? One, two…','小鳥閉上眼睛。一起數數吧！一、二……',three),
        page('A little tail peeks out under the bench.','I see a little tail. Mouse, where are you?','我看到一條小尾巴。小老鼠，你在哪裡？',
          say('Under the bench!','在長椅下面！','under|underneath|bench|the bench|under it|under there|under the chair|under the seat|there|down there|下面|在下面|椅子下面|在椅子下面|椅子下|長椅下面','Let’s look under the bench.','我們來看看長椅下面。')),
        page('Mouse giggles under the bench.','“Here I am!” Mouse giggles under the bench.','「我在這裡！」小老鼠躲在長椅下面，咯咯地笑。'),
        page('A fluffy orange tail sticks out from behind the tree.','A big, fluffy tail! Who’s behind the tree?','好大一條毛茸茸的尾巴！誰躲在樹後面？',
          say('Fox!','小狐狸！','fox|a fox|foxy|box|folks|its fox|the fox|fox is|狐狸|小狐狸|是狐狸|是小狐狸','Fox, come on out!','小狐狸，快出來吧！')),
        page('Fox pops out from behind the tree.','“Here I am!” Fox peeks out. But where is Bunny?','「我在這裡！」小狐狸探出頭。可是小兔子呢？'),
        page('Two long ears stick out of the basket.','Two long ears! Where is Bunny hiding?','兩隻長耳朵！小兔子躲在哪裡？',
          say('In the basket!','在籃子裡！','in|inside|basket|the basket|inside the basket|in there|in a basket|籃子|籃子裡|在裡面|在籃子裡面|裡面|篮子里','Bunny, we see your ears!','小兔子，我們看到你的耳朵了！')),
        page('Bunny pops up. All five friends are together.','Up pops Bunny! What does Bunny shout?','小兔子跳出來了！他大聲說什麼呢？',
          say('Here I am!','我在這裡！','here|here i am|im here|i am here|peekaboo|me|這裡|我在這|在這裡|我在這裡|躲貓貓','There you are, buddy! We found you!','找到你了，好朋友！'))
      ]
    },
    bed:{
      title:'Bunny Gets Ready for Bed', zh:'小兔子準備睡覺',color:'#554787',
      focus:'I’m tired. · Good night.',focusZh:'我累了。 · 晚安。',
      song:["Buddy","好朋友","Point to Teddy. “Teddy is Bunny’s buddy. Who’s your buddy?”","指著小熊問「小熊是小兔子的好朋友。你的好朋友是誰呢？」"],
      tip:'Whisper the last two pages. Let your child say good night to a favorite toy.',tipZh:'最後兩頁輕聲念，讓孩子跟喜歡的玩具說晚安。',
      pages:[
        page('Bunny cuddles Teddy and yawns in the lamplight.','Yaaawn! Bunny rubs his eyes. How does Bunny feel?','哈啊！小兔子揉揉眼睛。他怎麼了？',
          say('I’m tired.','我累了。','tired|sleepy|sleep|im sleepy|i am tired|i am sleepy|hes tired|bunny is tired|想睡|累|累了|好累|想睡覺|我想睡|睏了|好睏','Time to get ready for bed.','該準備睡覺囉。')),
        page('Bunny puts the little red car into the toy basket.','The little car needs a bed, too. Where does it go?','小汽車也想睡覺。要放在哪裡呢？',
          say('In the basket.','放進籃子裡。','basket|in|in the basket|in there|toy box|box|inside|in the box|籃子|籃子裡|在籃子裡|放進去|裡面|裡頭','Good night, little car.','小汽車，晚安。')),
        page('Bunny has star pajamas and a toothbrush.','Pajamas on! A toothbrush in one paw. What do we brush?','穿好睡衣，拿起牙刷。我們要刷哪裡？',
          say('My teeth!','我的牙齒！','teeth|tooth|my teeth|brush|brush teeth|brush my teeth|teef|牙|牙齒|牙牙|刷牙|牙齿','Let’s brush our teeth together.','我們一起刷牙吧。')),
        page('Bunny brushes in front of the mirror.','Brush, brush. Up and down. Can you show me?','刷一刷，上上下下。你可以做給我看嗎？'),
        page('A brown ear peeks out as Bunny lifts the pillow.','Wait! Where’s Teddy? I see one little ear.','等一下！小熊在哪裡？我看到一隻小耳朵。',
          say('Under the pillow!','在枕頭下面！','under|pillow|under it|under there|under the blanket|there|bed|in bed|下面|枕頭|枕頭下面|被子下面|在下面|床上','Let’s peek under there.','我們偷偷看一下下面。')),
        page('Bunny hugs Teddy close.','“There you are, my friend!” One big hug for Teddy.','「好朋友，原來你在這裡！」給小熊一個大大的擁抱。'),
        page('Bunny reaches a paw toward the bedside lamp.','Bunny is in bed. The light is on. What shall we do?','小兔子躺好了。燈還亮著。現在怎麼辦？',
          say('Turn it off.','關燈。','off|light off|lights off|turn off|turn the light off|turn off the light|關|關掉|關燈|把燈關掉|关灯','Click. Now the moon can shine.','喀嚓。現在輪到月亮發光了。')),
        page('Bunny and Teddy sleep in the moonlight.','Shhh. Let’s whisper to Bunny and Teddy.','噓。輕輕跟小兔子和小熊說一聲。',
          say('Good night.','晚安。','night|night night|good night|goodnight|good night bunny|nite|nite nite|晚安|睡覺|晚安小兔子','Good night, little one.','晚安，小寶貝。'))
      ]
    },
    play:{
      title:'My Turn, Your Turn', zh:'換我玩，換你玩',color:'#9b421e',
      focus:'My turn, please. · Your turn!',focusZh:'可以換我玩嗎？ · 換你了！',
      song:["Friendly","友善的","When Fox asks to play, open your arms. “Come play with us!”","小狐狸想加入時，張開雙手邀請牠「來，跟我們一起玩！」"],
      tip:'Roll a ball to each other. Pause before each roll for “My turn” or “Your turn.”',tipZh:'一起滾球，每次滾之前停一下，等孩子說換誰玩。',
      pages:[
        page('Mouse and Bear sit by the pond with one red ball.','Mouse has a red ball. Bear wants to play, too.','小老鼠有一顆紅球。大熊也想玩。'),
        page('Bear holds out two empty paws.','Bear holds out both paws. What can Bear say?','大熊伸出兩隻手。他可以怎麼說呢？',turn),
        page('Mouse rolls the red ball to Bear.','“Your turn, Bear!” Roll, roll, roll!','「大熊，換你了！」滾呀滾，滾過去！'),
        page('Bear catches the ball between both paws.','Who caught the ball?','誰接到球了？',
          say('Bear!','大熊！','bear|bare|the bear|big bear|bear did|熊|大熊|熊熊|是大熊|小熊','Bear caught it with two big paws!','大熊用兩隻大手接住了！')),
        page('Mouse stretches out two little paws toward Bear.','Now Mouse wants the ball. What can Mouse ask?','現在小老鼠想拿球了。可以怎麼問呢？',turn),
        page('Bear rolls the ball toward Mouse.','Bear rolls it to Mouse. What does Bear say?','大熊把球滾給小老鼠。他說什麼呢？',
          say('Your turn!','換你了！','your turn|you|you go|you play|here you go|its your turn|youre turn|你|換你|輪到你|輪到你了|給你','“Thank you!” says Mouse.','小老鼠說：「謝謝你！」')),
        page('Fox joins the friends by the pond.','Fox asks, “Can I play, too?”','小狐狸問：「我也可以一起玩嗎？」',
          say('Yes, come play!','好呀，一起玩！',yes+'|yes you can|come play|come|join us|come on|of course|可以|一起玩|來|好呀一起玩','Now we have three friends!','現在有三個好朋友了！')),
        page('Fox, Bear and Mouse sit in a circle at sunset.','Three friends. One ball. Whose turn is it now?','三個朋友，一顆球。現在換誰了？',
          say('My turn!','換我了！','my turn|me|mine|i do|我|我來|換我|輪到我','Here it comes! Catch!','球來囉！接住！'),
          say('Your turn!','換你了！','your turn|you|you go|你|換你|輪到你','Thank you! I’ll roll it to you.','謝謝你！我會把球滾給你。'))
      ]
    }
  };
})();
