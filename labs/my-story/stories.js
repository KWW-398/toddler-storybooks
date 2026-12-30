/* Personal mini-stories: template grammar (no server, no AI).
   A parent gives a toy/animal, a place, a word, and optionally a nickname.
   build() returns missing fields or a 7-screen story: English for the child, Traditional Chinese for the parent. */
(function (root) {
  'use strict';

  // Curated toys/animals. zh is the parent's translation; kind drives grammar.
  var TOYS = [
    { id: 'teddy', en: 'teddy bear', zh: '泰迪熊', emoji: '🧸', kind: 'toy', alias: ['teddy', 'bear', '泰迪熊', '熊', '小熊', '熊熊'] },
    { id: 'car', en: 'car', zh: '小汽車', emoji: '🚗', kind: 'toy', alias: ['cars', 'toy car', '小汽車', '汽車', '車', '車子', '小車', '車車'] },
    { id: 'truck', en: 'truck', zh: '卡車', emoji: '🚚', kind: 'toy', alias: ['卡車', '貨車'] },
    { id: 'firetruck', en: 'fire truck', zh: '消防車', emoji: '🚒', kind: 'toy', alias: ['fire engine', '消防車'] },
    { id: 'train', en: 'train', zh: '火車', emoji: '🚂', kind: 'toy', alias: ['trains', '火車', '小火車'] },
    { id: 'bus', toy: true, en: 'toy bus', zh: '玩具公車', emoji: '🚌', kind: 'toy', alias: ['toy bus'] },
    { id: 'rocket', en: 'rocket', zh: '火箭', emoji: '🚀', kind: 'toy', alias: ['rockets', '火箭', '小火箭'] },
    { id: 'plane', en: 'airplane', zh: '飛機', emoji: '✈️', kind: 'toy', alias: ['plane', 'aeroplane', '飛機'] },
    { id: 'boat', en: 'boat', zh: '小船', emoji: '⛵', kind: 'toy', alias: ['ship', '船', '小船'] },
    { id: 'ball', en: 'ball', zh: '球', emoji: '⚽', kind: 'toy', alias: ['balls', '球', '球球'] },
    { id: 'doll', en: 'doll', zh: '娃娃', emoji: '🪆', kind: 'toy', alias: ['dolls', '娃娃', '玩偶'] },
    { id: 'robot', en: 'robot', zh: '機器人', emoji: '🤖', kind: 'toy', alias: ['robots', '機器人'] },
    { id: 'dino', en: 'dinosaur', zh: '恐龍', emoji: '🦖', kind: 'animal', alias: ['dino', 'dinosaurs', '恐龍'] },
    { id: 'blocks', en: 'blocks', zh: '積木', emoji: '🧱', kind: 'plural', alias: ['block', 'bricks', '積木'] },
    { id: 'bunny', en: 'bunny', zh: '小兔子', emoji: '🐰', kind: 'animal', alias: ['rabbit', 'bunnies', '兔子', '小兔子', '兔兔'] },
    { id: 'cat', en: 'kitty', zh: '小貓', emoji: '🐱', kind: 'animal', alias: ['cat', 'kitten', '貓', '貓咪', '小貓'] },
    { id: 'dog', en: 'puppy', zh: '小狗', emoji: '🐶', kind: 'animal', alias: ['dog', 'doggy', '狗', '小狗', '狗狗'] },
    { id: 'duck', en: 'duck', zh: '小鴨', emoji: '🦆', kind: 'animal', alias: ['duckling', '鴨子', '小鴨', '鴨鴨'] },
    { id: 'elephant', en: 'elephant', zh: '大象', emoji: '🐘', kind: 'animal', alias: ['大象'] },
    { id: 'lion', en: 'lion', zh: '獅子', emoji: '🦁', kind: 'animal', alias: ['獅子'] },
    { id: 'capybara', en: 'capybara', zh: '水豚', kind: 'animal', alias: ['水豚', '水豚君'] },
    { id: 'panda', en: 'panda', zh: '熊貓', emoji: '🐼', kind: 'animal', alias: ['熊貓', '貓熊'] },
    { id: 'penguin', en: 'penguin', zh: '企鵝', emoji: '🐧', kind: 'animal', alias: ['企鵝'] },
    { id: 'fish', en: 'fish', zh: '小魚', emoji: '🐟', kind: 'animal', alias: ['fishes', '魚', '小魚'] },
    { id: 'frog', en: 'frog', zh: '青蛙', emoji: '🐸', kind: 'animal', alias: ['青蛙'] },
    { id: 'monkey', en: 'monkey', zh: '猴子', emoji: '🐵', kind: 'animal', alias: ['猴子', '小猴子'] },
    { id: 'pig', en: 'piggy', zh: '小豬', emoji: '🐷', kind: 'animal', alias: ['pig', '豬', '小豬'] },
    { id: 'cow', en: 'cow', zh: '乳牛', emoji: '🐮', kind: 'animal', alias: ['牛', '乳牛', '奶牛'] },
    { id: 'horse', en: 'horse', zh: '馬', emoji: '🐴', kind: 'animal', alias: ['pony', '馬', '小馬'] },
    { id: 'sheep', en: 'sheep', zh: '綿羊', emoji: '🐑', kind: 'animal', alias: ['lamb', '羊', '綿羊', '小羊'] },
    { id: 'bird', en: 'bird', zh: '小鳥', emoji: '🐦', kind: 'animal', alias: ['birds', '鳥', '小鳥'] },
    { id: 'turtle', en: 'turtle', zh: '烏龜', emoji: '🐢', kind: 'animal', alias: ['tortoise', '烏龜'] },
    { id: 'unicorn', en: 'unicorn', zh: '獨角獸', emoji: '🦄', kind: 'animal', alias: ['獨角獸'] },
    { id: 'giraffe', en: 'giraffe', zh: '長頸鹿', emoji: '🦒', kind: 'animal', alias: ['長頸鹿'] }
  ];

  // Places. to = "go ___", at = "___", bye = farewell name, scene picks the background.
  var PLACES = [
    { id: 'park', en: 'park', zh: '公園', scene: 'park', alias: ['the park', '公園', '大安森林公園'] },
    { id: 'playground', en: 'playground', zh: '遊戲場', scene: 'playground', alias: ['the playground', '遊樂場', '遊戲場'] },
    { id: 'slide', en: 'slide', zh: '溜滑梯', scene: 'playground', alias: ['the slide', '溜滑梯'] },
    { id: 'night-market', en: 'night market', zh: '夜市', scene: 'nightMarket', alias: ['the night market', '夜市'] },
    { id: 'beach', en: 'beach', zh: '海邊', scene: 'beach', alias: ['the beach', 'seaside', '海邊', '沙灘', '海灘'] },
    { id: 'zoo', en: 'zoo', zh: '動物園', scene: 'zoo', alias: ['the zoo', '動物園'] },
    { id: 'grandma', en: "Grandma's house", zh: '阿嬤家', scene: 'grandma', to: "to Grandma's house", at: "at Grandma's house", bye: 'Grandma', alias: ['grandma', 'grandmas house', "grandma's house", "grandmother's house", '奶奶家', '外婆家', '阿嬤家'] },
    { id: 'grandpa', en: "Grandpa's house", zh: '阿公家', scene: 'home', to: "to Grandpa's house", at: "at Grandpa's house", bye: 'Grandpa', alias: ['grandpa', 'grandpas house', "grandfather's house", '阿公家', '爺爺家', '外公家'] },
    { id: 'bus', en: 'bus', zh: '公車', scene: 'bus', to: 'on the bus', at: 'on the bus', alias: ['the bus', '公車', '巴士'] },
    { id: 'train', en: 'train', zh: '火車', scene: 'train', to: 'on the train', at: 'on the train', alias: ['the train', '火車', '捷運', 'mrt'] },
    { id: 'library', en: 'library', zh: '圖書館', scene: 'library', alias: ['the library', '圖書館'] },
    { id: 'supermarket', en: 'supermarket', zh: '超市', scene: 'supermarket', alias: ['the supermarket', 'store', 'market', '超市', '市場', '賣場'] },
    { id: 'pool', en: 'pool', zh: '游泳池', scene: 'pool', alias: ['the pool', 'swimming pool', '游泳池', '泳池'] },
    { id: 'farm', en: 'farm', zh: '農場', scene: 'farm', alias: ['the farm', '農場'] },
    { id: 'mountain', en: 'mountain', zh: '山上', scene: 'mountain', alias: ['the mountain', 'mountains', '山上', '爬山'] },
    { id: 'home', en: 'home', zh: '家', scene: 'home', to: 'home', at: 'at home', alias: ['house', 'my home', '家', '家裡'] },
    { id: 'restaurant', en: 'restaurant', zh: '餐廳', scene: 'restaurant', alias: ['餐廳', '吃飯'] },
    { id: 'school', en: 'school', zh: '學校', scene: 'school', alias: ['kindergarten', '學校', '幼兒園'] }
  ];

  // Learning words. type: color | size | action | feeling | thing | social
  var WORDS = [
    { en: 'red', zh: '紅色', type: 'color', hex: '#e8453c', alias: ['紅色', '紅'] },
    { en: 'blue', zh: '藍色', type: 'color', hex: '#2f7fe0', alias: ['藍色', '藍'] },
    { en: 'yellow', zh: '黃色', type: 'color', hex: '#f5c518', alias: ['黃色', '黃'] },
    { en: 'green', zh: '綠色', type: 'color', hex: '#3aa655', alias: ['綠色', '綠'] },
    { en: 'orange', zh: '橘色', type: 'color', hex: '#f28c28', alias: ['橘色', '橙色'] },
    { en: 'purple', zh: '紫色', type: 'color', hex: '#8e5bd1', alias: ['紫色'] },
    { en: 'pink', zh: '粉紅色', type: 'color', hex: '#f28cb8', alias: ['粉紅色', '粉色'] },
    { en: 'black', zh: '黑色', type: 'color', hex: '#2b2b2b', alias: ['黑色'] },
    { en: 'white', zh: '白色', type: 'color', hex: '#ffffff', alias: ['白色'] },
    { en: 'brown', zh: '咖啡色', type: 'color', hex: '#8b5a2b', alias: ['咖啡色', '棕色'] },
    { en: 'big', zh: '大的', type: 'size', alias: ['大', '大的'] },
    { en: 'small', zh: '小的', type: 'size', alias: ['little', '小', '小的'] },
    { en: 'fast', zh: '快的', type: 'size', alias: ['快', '快快'] },
    { en: 'slow', zh: '慢的', type: 'size', alias: ['慢', '慢慢'] },
    { en: 'jump', zh: '跳', type: 'action', emoji: '🤸', alias: ['jumping', '跳', '跳跳'] },
    { en: 'clap', zh: '拍手', type: 'action', emoji: '👏', alias: ['clapping', '拍手'] },
    { en: 'run', zh: '跑', type: 'action', emoji: '🏃', alias: ['running', '跑', '跑步'] },
    { en: 'dance', zh: '跳舞', type: 'action', emoji: '💃', alias: ['dancing', '跳舞'] },
    { en: 'spin', zh: '轉圈', type: 'action', emoji: '💫', alias: ['turn around', '轉圈', '轉圈圈'] },
    { en: 'wave', zh: '揮手', type: 'action', emoji: '👋', alias: ['揮手'] },
    { en: 'stomp', zh: '跺腳', type: 'action', emoji: '🦶', alias: ['跺腳'] },
    { en: 'swim', zh: '游泳', type: 'action', emoji: '🏊', alias: ['swimming', '游泳'] },
    { en: 'fly', zh: '飛', type: 'action', emoji: '🪽', alias: ['flying', '飛'] },
    { en: 'happy', zh: '開心', type: 'feeling', emoji: '😊', alias: ['開心', '高興', '快樂'] },
    { en: 'sad', zh: '難過', type: 'feeling', emoji: '😢', alias: ['難過', '傷心'] },
    { en: 'sleepy', zh: '想睡', type: 'feeling', emoji: '😴', alias: ['tired', '想睡', '想睡覺', '累'] },
    { en: 'hungry', zh: '肚子餓', type: 'feeling', emoji: '😋', alias: ['肚子餓', '餓'] },
    { en: 'hello', zh: '哈囉', type: 'social', alias: ['hi', '哈囉', '你好'] },
    { en: 'bye-bye', zh: '再見', type: 'social', alias: ['bye', 'goodbye', '再見', '拜拜'] },
    { en: 'thank you', zh: '謝謝', type: 'social', alias: ['thanks', '謝謝'] },
    { en: 'please', zh: '請', type: 'social', alias: ['請'] },
    { en: 'ball', zh: '球', type: 'thing', emoji: '⚽', alias: ['球'] },
    { en: 'capybara', zh: '水豚', type: 'thing', alias: ['水豚'] },
    { en: 'slide', zh: '溜滑梯', type: 'thing', emoji: '🛝', alias: ['溜滑梯'] },
    { en: 'night market', zh: '夜市', type: 'thing', emoji: '🏮', alias: ['夜市'] },
    { en: "Grandpa's house", zh: '阿公家', type: 'thing', article: '', emoji: '🏠', alias: ['阿公家'] },
    { en: "Grandma's house", zh: '阿嬤家', type: 'thing', article: '', emoji: '🏠', alias: ['阿嬤家'] },
    { en: 'apple', zh: '蘋果', type: 'thing', emoji: '🍎', alias: ['蘋果'] },
    { en: 'banana', zh: '香蕉', type: 'thing', emoji: '🍌', alias: ['香蕉'] },
    { en: 'milk', zh: '牛奶', type: 'thing', article: '', emoji: '🥛', alias: ['牛奶'] },
    { en: 'water', zh: '水', type: 'thing', article: '', emoji: '💧', alias: ['水'] },
    { en: 'flower', zh: '花', type: 'thing', emoji: '🌸', alias: ['花', '花花'] },
    { en: 'star', zh: '星星', type: 'thing', emoji: '⭐', alias: ['星星'] },
    { en: 'moon', zh: '月亮', type: 'thing', article: 'the', emoji: '🌙', alias: ['月亮'] },
    { en: 'sun', zh: '太陽', type: 'thing', article: 'the', emoji: '☀️', alias: ['太陽'] },
    { en: 'bird', zh: '小鳥', type: 'thing', emoji: '🐦', alias: ['小鳥'] },
    { en: 'cat', zh: '貓咪', type: 'thing', emoji: '🐱', alias: ['貓咪'] },
    { en: 'dog', zh: '小狗', type: 'thing', emoji: '🐶', alias: ['小狗'] },
    { en: 'book', zh: '書', type: 'thing', emoji: '📖', alias: ['書'] },
    { en: 'shoes', zh: '鞋子', type: 'thing', article: '', emoji: '👟', alias: ['鞋子'] },
    { en: 'shoe', zh: '鞋子', type: 'thing', emoji: '👟' },
    { en: 'hat', zh: '帽子', type: 'thing', emoji: '🧢', alias: ['帽子'] },
    { en: 'cake', zh: '蛋糕', type: 'thing', emoji: '🍰', alias: ['蛋糕'] },
    { en: 'cookie', zh: '餅乾', type: 'thing', emoji: '🍪', alias: ['餅乾'] },
    { en: 'bubble', zh: '泡泡', type: 'thing', emoji: '🫧', alias: ['泡泡'] },
    { en: 'butterfly', zh: '蝴蝶', type: 'thing', emoji: '🦋', alias: ['蝴蝶'] }
  ];

  var LIMITS = { toy: 30, place: 30, word: 24, nickname: 16 };

  function clean(s, max) {
    s = String(s == null ? '' : s).normalize ? String(s == null ? '' : s).normalize('NFC') : String(s || '');
    // letters (incl. Chinese), digits, spaces and a few safe marks only
    s = s.replace(/[’]/g, "'").replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/[^\p{L}\p{N}\s'\-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > max) s = s.slice(0, max).trim();
    return s;
  }
  function key(s) { return s.toLowerCase().replace(/[’]/g, "'").trim(); }
  function lookup(list, s) {
    var k = key(s);
    if (!k) return null;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (key(it.en) === k || (it.id && key(it.id) === k)) return it;
      var a = it.alias || [];
      for (var j = 0; j < a.length; j++) if (key(a[j]) === k) return it;
    }
    return null;
  }
  function isCJK(s) { return /\p{Script=Han}/u.test(s); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function nounPhrase(w) {
    var article = w.article === undefined ? (/^[aeiou]/i.test(w.en) ? 'an' : 'a') : w.article;
    return article ? article + ' ' + w.en : w.en;
  }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // Resolve raw inputs into story terms.
  function resolve(input) {
    var rawToy = clean(input.toy, LIMITS.toy);
    var rawPlace = clean(input.place, LIMITS.place);
    var rawWord = clean(input.word, LIMITS.word);
    var nick = clean(input.nickname, LIMITS.nickname);
    // Never show the private family nickname in a story other families may see.
    if (/^k\.?\s*o\.?$/i.test(nick)) nick = '';

    var raw = { toy: rawToy, place: rawPlace, word: rawWord, nickname: nick };
    var missing = [];
    function english(field) {
      if (!isCJK(raw[field])) return raw[field];
      var en = clean(input[field + 'En'], LIMITS[field]);
      if (!/[a-z]/i.test(en) || isCJK(en)) {
        missing.push(field);
        return '';
      }
      raw[field + 'En'] = en;
      return en;
    }

    var t = lookup(TOYS, rawToy || 'teddy');
    var toy = t ? { id: t.id, en: t.en, zh: t.zh, emoji: t.emoji, kind: t.kind, known: true }
      : { id: 'custom', en: english('toy').toLowerCase(), zh: rawToy, kind: 'toy', known: false };

    var p = lookup(PLACES, rawPlace || 'park');
    var place;
    if (p) place = { id: p.id, en: p.en, zh: isCJK(rawPlace) ? rawPlace : p.zh, scene: p.scene, known: true,
      to: p.to || ('to the ' + p.en), at: p.at || ('at the ' + p.en), bye: p.bye || p.en };
    else {
      var pe = english('place').replace(/^the\s+/i, '');
      var destination = /'s\s/i.test(pe) ? pe : 'the ' + pe;
      place = { id: 'custom', en: pe, zh: rawPlace, scene: 'generic', known: false,
        to: 'to ' + destination, at: 'at ' + destination, bye: pe };
    }

    var w = lookup(WORDS, rawWord || 'happy');
    var en = w ? w.en : english('word').toLowerCase();
    // Use the corresponding grammar if the parent supplied a known English term.
    if (!w) w = WORDS.find(function (entry) { return key(entry.en) === key(en); });
    if (!w && /s$/.test(en)) {
      var single = WORDS.find(function (entry) { return entry.type === 'thing' && entry.article === undefined && entry.en + 's' === en; });
      if (single) w = Object.assign({}, single, { en: en, article: '' });
    }
    var word = w ? { en: w.en, zh: isCJK(rawWord) ? rawWord : w.zh, type: w.type,
      article: w.article, hex: w.hex, emoji: w.emoji, known: true }
      : { en: en, zh: rawWord, type: 'thing', known: false };

    var hero = nick ? cap(nick) : 'Friend';
    var heroZh = nick || '小朋友';
    return { toy: toy, place: place, word: word, nick: nick, hero: hero, Hero: cap(hero), heroZh: heroZh,
      raw: raw, missing: missing };
  }

  function placeGoZh(P) { return P.id === 'home' ? '待在家裡' : ((P.id === 'bus' || P.id === 'train') ? '搭' + P.zh : '去' + P.zh); }

  // Toy grammar helpers
  function toyName(T) { return 'the ' + T.en; }
  function titleCase(n) { return n.replace(/(^|\s)([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  function toyTitle(T) { return 'the ' + titleCase(T.en); }
  function toyNameTC(T) { return toyName(T); }
  function ToyTitle(T) { return toyTitle(T); }
  // Capitalize the hero when it starts a sentence.
  function Hero(c) { return c.Hero; }
  function toySubj(T) { return T.kind === 'plural' ? 'they' : 'it'; }
  function toyIs(T) { return T.kind === 'plural' ? 'are' : 'is'; }
  function toyCan(T) { return 'can'; }
  function toySay(T) { return T.kind === 'plural' ? 'say' : 'says'; }
  function toyDoes(T) { return T.kind === 'plural' ? 'do' : 'does'; }

  // The "word moment": what happens with the learning word, by word type.
  function wordMoment(c, variant) {
    var T = c.toy, W = c.word, Hz = c.heroZh;
    var tn = toyNameTC(T), Tn = cap(tn), is = toyIs(T);
    var W1 = cap(W.en), wq = '"' + W1 + '!"';
    var zq = '「' + W1 + '!」（' + W.zh + '）';
    switch (W.type) {
      case 'color':
        return variant === 1
          ? { en: 'Look! ' + Tn + ' ' + is + ' ' + W.en + '! ' + c.Hero + ' says, ' + wq, zh: '看！' + T.zh + '是' + W.zh + '的！' + Hz + '說：' + zq, art: 'color' }
          : { en: Tn + ' ' + is + ' ' + W.en + '. ' + c.Hero + ' points and says, ' + wq, zh: T.zh + '是' + W.zh + '的。' + Hz + '指著說：' + zq, art: 'color' };
      case 'size':
        return { en: 'Wow! ' + Tn + ' ' + is + ' so ' + W.en + '! ' + c.Hero + ' says, ' + wq, zh: '哇！' + T.zh + '好' + W.zh.replace(/的$/, '') + '！' + Hz + '說：' + zq, art: 'size' };
      case 'action':
        return variant === 1
          ? { en: c.Hero + ' and ' + tn + ' ' + W.en + ' together. "' + W1 + ', ' + W.en + ', ' + W.en + '!"', zh: Hz + '和' + T.zh + '一起' + W.zh + '。「' + W1 + ', ' + W.en + ', ' + W.en + '!」（' + W.zh + '）', art: 'action' }
          : { en: Tn + ' can ' + W.en + '! ' + c.Hero + ' can ' + W.en + ' too. ' + wq, zh: T.zh + '會' + W.zh + '！' + Hz + '也會' + W.zh + '。' + zq, art: 'action' };
      case 'feeling':
        return { en: c.Hero + ' feels ' + W.en + '. ' + Tn + ' ' + is + ' ' + W.en + ' too. ' + wq, zh: Hz + '覺得' + W.zh + '。' + T.zh + '也' + W.zh + '。' + zq, art: 'feeling' };
      case 'social':
        return { en: Tn + ' says, "' + W1 + '!" ' + c.Hero + ' says, "' + W1 + ', ' + titleCase(T.en) + '!"', zh: T.zh + '說：「' + W.zh + '！」' + Hz + '說：「' + W.zh + '，' + T.zh + '！」', art: 'social' };
      default:
        // Free text may be a mass noun, a plural, a verb or a phrase. Quote it directly.
        if (!W.known) return { en: c.Hero + ' says, ' + wq + ' ' + Tn + ' ' + toySay(T) + ' it too!', zh: Hz + '說：' + zq + T.zh + '也跟著說！', art: 'thing' };
        return { en: 'Look! ' + c.Hero + ' sees ' + nounPhrase(W) + '. ' + wq + ' says ' + c.hero + '.', zh: '看！' + Hz + '看到' + W.zh + '。' + zq + Hz + '說。', art: 'thing' };
    }
  }

  function sayWord(c) {
    var W = c.word;
    var w = W.en;
    return { en: 'Can you say "' + w + '"? ' + cap(w) + '!', zh: '你會說「' + w + '」嗎？（' + W.zh + '）', art: 'say' };
  }

  var SHAPES = [
    { id: 'adventure', title: function (c) { return c.Hero + ' and ' + ToyTitle(c.toy); },
      titleZh: function (c) { return c.heroZh + '和' + c.toy.zh; },
      pages: function (c) {
        var T = c.toy, P = c.place;
        return [
          { en: 'Today, ' + c.hero + ' and ' + toyNameTC(T) + ' go ' + P.to + '.', zh: '今天，' + c.heroZh + '和' + T.zh + placeGoZh(P) + '。', art: 'go' },
          { en: cap(P.at) + ', ' + toyNameTC(T) + ' ' + toySay(T) + ', "Hello, ' + c.hero + '!"', zh: '在' + P.zh + '，' + T.zh + '說：「哈囉，' + c.heroZh + '！」', art: 'hello' },
          wordMoment(c, 0),
          sayWord(c),
          { en: 'What a fun day ' + P.at + '! "Bye-bye, ' + P.bye + '!" says ' + c.hero + '.', zh: '在' + P.zh + '玩得好開心！「' + P.zh + '，再見！」' + c.heroZh + '說。', art: 'bye' }
        ];
      } },
    { id: 'lost', title: function (c) { return 'Where ' + cap(toyIs(c.toy)) + ' ' + ToyTitle(c.toy) + '?'; },
      titleZh: function (c) { return c.toy.zh + '在哪裡？'; },
      pages: function (c) {
        var T = c.toy, P = c.place;
        return [
          { en: 'Oh no! Where ' + toyIs(T) + ' ' + toyNameTC(T) + '? ' + c.Hero + ' looks and looks.', zh: '哎呀！' + T.zh + '在哪裡？' + c.heroZh + '找了又找。', art: 'search' },
          { en: '"Maybe ' + toySubj(T) + ' ' + toyIs(T) + ' ' + P.at + '," says ' + c.hero + '. ' + c.Hero + ' goes to look!', zh: '「也許在' + P.zh + '，」' + c.heroZh + '說。' + c.heroZh + '出發了！', art: 'go' },
          Object.assign(wordMoment(c, 1), {}),
          { en: '"I found you!" says ' + c.hero + '. ' + c.Hero + ' gives ' + toyNameTC(T) + ' a big hug.', zh: '「我找到你了！」' + c.heroZh + '說。' + c.heroZh + '給了' + T.zh + '一個大大的擁抱。', art: 'hug' },
          sayWord(c)
        ];
      } },
    { id: 'picnic', title: function (c) { return 'A Picnic with ' + ToyTitle(c.toy); },
      titleZh: function (c) { return '和' + c.toy.zh + '野餐'; },
      pages: function (c) {
        var T = c.toy, P = c.place;
        return [
          { en: c.Hero + ' packs a yummy picnic for ' + toyNameTC(T) + '.', zh: c.heroZh + '為' + T.zh + '準備了好吃的野餐。', art: 'picnic' },
          { en: 'They go ' + P.to + ' and sit down together.', zh: '他們' + placeGoZh(P) + '，一起坐下來。', art: 'go' },
          wordMoment(c, 1),
          { en: 'Yum, yum! "Thank you, ' + c.hero + '!" ' + toySay(T) + ' ' + toyNameTC(T) + '.', zh: '好吃，好吃！「謝謝你，' + c.heroZh + '！」' + T.zh + '說。', art: 'picnic' },
          sayWord(c)
        ];
      } },
    { id: 'bedtime', title: function (c) { return 'Good Night, ' + ToyTitle(c.toy) + '!'; },
      titleZh: function (c) { return c.toy.zh + '，晚安！'; },
      pages: function (c) {
        var T = c.toy, P = c.place;
        return [
          { en: c.Hero + ' and ' + toyNameTC(T) + ' come home after a fun day ' + P.at + '.', zh: c.heroZh + '和' + T.zh + '從' + P.zh + '回家了。', art: 'go' },
          wordMoment(c, 0),
          { en: 'Now it is bedtime. ' + c.Hero + ' and ' + toyNameTC(T) + ' get cozy.', zh: '現在是睡覺時間。' + c.heroZh + '和' + T.zh + '舒服地躺好。', art: 'sleep' },
          sayWord(c),
          { en: '"Good night, ' + titleCase(T.en) + '. Good night, ' + c.hero + '." Shh... sleep tight.', zh: '「晚安，' + T.zh + '。晚安，' + c.heroZh + '。」噓……好好睡。', art: 'sleep' }
        ];
      } },
    { id: 'surprise', title: function (c) { return 'A Surprise for ' + ToyTitle(c.toy); },
      titleZh: function (c) { return '給' + c.toy.zh + '的驚喜'; },
      pages: function (c) {
        var T = c.toy, P = c.place;
        return [
          { en: c.Hero + ' has a surprise for ' + toyNameTC(T) + '!', zh: c.heroZh + '要給' + T.zh + '一個驚喜！', art: 'hello' },
          { en: '"Come with me ' + P.to + '!" says ' + c.hero + '.', zh: '「跟我一起' + placeGoZh(P) + '！」' + c.heroZh + '說。', art: 'go' },
          { en: '"Surprise!" ' + cap(P.at) + ', there is a party for ' + toyNameTC(T) + '.', zh: '「驚喜！」在' + P.zh + '，有一個為' + T.zh + '準備的派對。', art: 'party' },
          wordMoment(c, 1),
          sayWord(c)
        ];
      } }
  ];

  function renderPages(shape, c) {
    var pages = [{ en: shape.title(c), zh: shape.titleZh(c), art: 'cover', cover: true }].concat(shape.pages(c));
    pages.push({ en: 'The end! Great job, ' + c.hero + '! ⭐', zh: '故事結束！' + c.heroZh + '真棒！⭐', art: 'end' });
    return pages;
  }

  function build(input, shapeIndex) {
    var c = resolve(input || {});
    if (c.missing.length) return { inputs: c.raw, missing: c.missing, pages: [] };
    var n = SHAPES.length;
    var idx = (typeof shapeIndex === 'number') ? ((shapeIndex % n) + n) % n
      : hash([c.toy.en, c.place.en, c.word.en, c.nick].join('|')) % n;
    var s = SHAPES[idx];
    var pages = renderPages(s, c);
    return {
      v: 1, shape: s.id, shapeIndex: idx, title: pages[0].en, titleZh: pages[0].zh,
      inputs: c.raw,
      terms: { toy: c.toy, place: c.place, word: c.word, hero: c.hero, heroZh: c.heroZh },
      pages: pages
    };
  }

  // Only indices cross into the analytics renderer. Never interpolate
  // a real nickname, an alias, a custom translation or a saved page.
  function analyticsStory(props) {
    function pick(list, i) { return Number.isInteger(i) && i >= 0 && i < list.length ? list[i] : null; }
    var shape = pick(SHAPES, props.shape_index);
    if (!shape) return null;
    var toy = pick(TOYS, props.toy_index);
    var place = pick(PLACES, props.place_index);
    var word = pick(WORDS, props.word_index);
    var c = resolve({
      toy: toy ? toy.en : 'custom toy',
      place: place ? place.en : 'custom place',
      word: word ? word.en : 'custom word'
    });
    if (!toy) c.toy.zh = '自訂玩具';
    if (!place) c.place.zh = '自訂地點';
    if (!word) c.word.zh = '自訂單字';
    c.hero = c.Hero = '[the child]';
    var pages = renderPages(shape, c);
    return {
      toy: c.toy.en, toy_zh: c.toy.zh, place: c.place.en, place_zh: c.place.zh,
      word: c.word.en, word_zh: c.word.zh, shape: shape.id,
      story_en: pages.map(function (p) { return p.en; }).join('\n'),
      story_zh: pages.map(function (p) { return p.zh; }).join('\n')
    };
  }

  var api = { analyticsStory: analyticsStory, build: build, resolve: resolve, clean: clean, SHAPES: SHAPES, TOYS: TOYS, PLACES: PLACES, WORDS: WORDS, LIMITS: LIMITS, shapeCount: SHAPES.length };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MyStoryGen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
