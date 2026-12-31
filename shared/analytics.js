/* Pseudonymous usage analytics with a single full/basic/off switch. No key = silent no-op.
   Adapter interface: { enabled(config), start(config, bridge), send(event, props, options), stop(), resume(config) } */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var lib = factory();
    try { root.Analytics = lib.create(root, root.AnalyticsConfig || {}, true); }
    catch (_) {
      var noop = function () { return false; };
      root.Analytics = { track: noop, open: noop, page: noop, complete: noop, close: noop, video: noop };
    }
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var OPT_OUT = 'tsb_analytics_opt_out';
  var ID_KEY = 'tsb_analytics_id';
  var SESSION_KEY = 'tsb_analytics_opened';
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var STORIES = [
    'animal-friends-words', 'brush-brush-sparkle', 'bunnys-picnic-rescue', 'is-this-my-hat',
    'knock-knock-good-night', 'little-rocket', 'mix-the-colors', 'please-and-thank-you',
    'rescue-team-words', 'the-vehicle-trip', 'toys-go-home', 'wait-for-duck', 'what-can-momo-do',
    'where-does-the-sun-go-at-night', 'why-does-the-moon-change', 'woodland',
    'woodland-picnic', 'woodland-care', 'woodland-build', 'woodland-hide', 'woodland-bed', 'woodland-play',
    'miss-sunny-messy-clean',
    'interactive-video-rachel', 'interactive-video-test', 'my-story'
  ];
  var SHELVES = ['home', 'all-books', 'miss-sunny', 'poli-vocabulary', 'talk-together', 'everyday-english', 'explore'];
  var WORDS = ["banana", "car", "ball", "hello", "messy", "clean", "jump", "sit", "eat", "sleep", "run", "clap", "wave", "drink", "hug", "dance", "turn", "meet", "always", "anywhere", "through", "true", "false", "guaranteed", "amazing", "doubt", "until", "flying high", "way up high in the sky", "brave", "strong", "smart", "friendly", "here to help", "on the way", "save the day", "train", "rocket", "airplane", "beach", "park", "help!", "high!", "three!", "i need help.", "go!", "i need help!", "push!", "fox!", "i want water.", "bye-bye!", "thank you!", "bird!", "bear!", "mouse!", "water!", "i want to drink water.", "ready!", "i’m hungry!", "an apple, please.", "a banana, please.", "come sit with me!", "hop, hop!", "are you okay?", "it hurts.", "my foot!", "i feel better.", "it still hurts.", "up high!", "put it down.", "under the bench!", "in the basket!", "here i am!", "i’m tired.", "in the basket.", "my teeth!", "under the pillow!", "turn it off.", "good night.", "my turn, please!", "your turn!", "yes, come play!", "my turn!", "start", "arrive", "enter", "second", "swap", "wait for duck!", "drive the train", "stop!", "toot toot!", "hop in!", "a hug first!", "pond", "bear’s house", "wait!", "another ride!", "bye!", "a boot!", "nice hat!", "on your foot!", "on the floor!", "red hat", "blue hat", "no, head!", "yes!", "up!", "on your head!", "you keep it!", "who’s there?", "come in!", "duck!", "hi, duck!", "night, duck!", "listen!", "a hug!", "a wave!", "knock, knock!", "it’s me!", "someone else!", "good night!"];

  function oneOf(list) { return function (v) { return typeof v === 'string' && list.indexOf(v) >= 0; }; }
  function num(min, max, integer) {
    return function (v) { return typeof v === 'number' && isFinite(v) && v >= min && v <= max && (!integer || Math.floor(v) === v); };
  }
  function bool(v) { return typeof v === 'boolean'; }
  var story = oneOf(STORIES), page = num(1, 200, true), tries = num(1, 20, true), word = oneOf(WORDS.concat(['other']));

  var SETTINGS = {
    strictness: oneOf(['strict', 'normal', 'loose']),
    maxTries: num(1, 5, true),
    vadSensitivity: oneOf(['low', 'medium', 'high']),
    vadMinMs: num(100, 1000),
    silenceTimeoutMs: num(0, 120000),
    ttsRate: num(0.1, 2),
    ttsVoice: oneOf(['auto', 'custom']),
    debug: bool,
    listening: oneOf(['off', 'turn', 'always', 'on']),
    sound: bool,
    chinese: bool,
    language: oneOf(['en-US', 'zh-TW']),
    subtitles: oneOf(['en', 'both', 'none']),
    narration: oneOf(['en', 'both', 'none']),
    automatic: oneOf(['yes', 'no']),
    tune: oneOf(['echo', 'off']),
    picnicMode: oneOf(['song', 'story', 'talk']),
    fullscreen: bool
  };

  // Whole lesson phrases and reviewed recognition variants. Unknown text
  // retains a place in the alternative list, never a free-text escape hatch.
  function normalize(t) {
    return t.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').replace(/[!?.。，！？]+$/g, '');
  }
  var PHRASES = new Set(WORDS.concat([
    "jump", "jumps", "jumped", "jumping", "jumpy", "jamp", "jump up", "sit",
    "sits", "sat", "sitting", "sit down", "sits down", "sitting down", "seat", "set down",
    "sitdown", "eat", "eats", "ate", "eaten", "eating", "eat up", "eating up",
    "sleep", "sleeps", "slept", "sleeping", "sleepy", "asleep", "go to sleep", "going to sleep",
    "run", "runs", "ran", "running", "run run", "clap", "claps", "clapped",
    "clapping", "clap hands", "clapping hands", "klap", "wave", "waves", "waved", "waving",
    "wave bye", "bye bye wave", "waive", "waiving", "drink", "drinks", "drank", "drinking",
    "drink water", "drinking water", "hug", "hugs", "hugged", "hugging", "huggy", "hog",
    "give a hug", "giving a hug", "dance", "dances", "danced", "dancing", "dancy", "dense",
    "turn", "turns", "turned", "turning", "turn around", "turns around", "turned around", "turning around", "tun", "tun around", "tun aroun", "turn aroun", "turning aroun", "tunning", "tunning around", "tuning", "tern", "torn", "tuhn", "tur", "turnaround", "dun around", "the bunny is turning around", "轉一圈", "the bunny is sitting down", "坐下來", "the bunny is running", "跑步",
    "ready!", "準備好了！", "yes", "yeah", "yep", "ok", "okay", "sure",
    "ya", "i do", "好", "要", "好啊", "好呀", "是", "是的",
    "可以", "我要", "im ready", "ready to go", "go", "準備好了", "好了", "出發",
    "i'm hungry!", "我餓了！", "hungry", "hungry bunny", "im hungry", "i am hungry", "hes hungry", "bunny is hungry",
    "yum", "餓", "肚子餓", "好餓", "我肚子餓", "餓了", "他餓了", "想吃",
    "an apple, please.", "請給我蘋果。", "apple", "a apple", "an apple", "the apple", "red", "red apple",
    "i want an apple", "apple please", "蘋果", "苹果", "紅色", "紅蘋果", "我要蘋果", "我想吃蘋果",
    "a banana, please.", "請給我香蕉。", "banana", "a banana", "the banana", "yellow", "nana", "yellow banana",
    "i want a banana", "banana please", "香蕉", "黃色", "我要香蕉", "我想吃香蕉", "i want water.", "我想喝水。",
    "water", "wawa", "wa wa", "wata", "wader", "water please", "want water", "i want to drink water",
    "i wanna drink water", "水", "水水", "要水", "我要水", "喝水", "我要喝水", "想喝水",
    "我想喝水", "喝水水", "thank you!", "謝謝你！", "thanks", "thank you", "thank u", "tank you",
    "謝謝", "谢谢", "謝謝你", "come sit with me!", "來跟我坐！", "come", "come here", "sit here",
    "sit with me", "here", "來", "這裡", "坐", "坐這裡", "有", "一起坐",
    "hop, hop!", "跳呀跳！", "hop", "hop hop", "jump jump", "he can", "跳", "跳跳",
    "會", "會跳", "are you okay?", "你還好嗎？", "you okay", "you ok", "are you ok", "are you alright",
    "you all right", "還好嗎", "你還好嗎", "你還好嗎啊", "沒事吧", "怎麼了", "it hurts.", "好痛。",
    "ouch", "ow", "hurt", "hurts", "it hurt", "my foot hurts", "it hurts", "痛",
    "好痛", "腳痛", "我腳痛", "痛痛", "痛了", "my foot!", "我的腳！", "foot",
    "feet", "my feet", "right here", "paw", "腳", "腳腳", "我的腳", "i need help!",
    "我需要幫忙！", "help", "help me", "hep", "need help", "i need help", "can you help", "can you help me",
    "please help me", "幫忙", "幫幫我", "帮帮我", "我需要幫忙", "需要幫忙", "幫我", "幫我一下",
    "i feel better.", "我好多了。", "better", "much better", "i am better", "im better", "good", "i feel good",
    "好一點", "好多了", "好些了", "it still hurts.", "還是會痛。", "still hurts", "還痛", "還是痛",
    "還會痛", "up high!", "高高的！", "up", "high", "hi", "way up", "so high",
    "fly high", "flying high", "in the sky", "up in the sky", "上", "高", "上面", "在上面",
    "好高", "高高", "飛高高", "在天上", "put it down.", "放下來。", "down", "put down",
    "put it here", "down here", "on the floor", "放下", "放下來", "下面", "放這裡", "地上",
    "push!", "推！", "push", "push it", "push push", "push it down", "poosh", "推",
    "用力推", "推推", "一起推", "three!", "三！", "three", "tree", "free",
    "3", "1 2 3", "123", "one two three", "三", "一二三", "under the bench!", "在長椅下面！",
    "under", "underneath", "bench", "the bench", "under it", "under there", "under the chair", "under the seat",
    "there", "down there", "在下面", "椅子下面", "在椅子下面", "椅子下", "長椅下面", "fox!",
    "小狐狸！", "fox", "a fox", "foxy", "box", "folks", "its fox", "the fox",
    "fox is", "狐狸", "小狐狸", "是狐狸", "是小狐狸", "in the basket!", "在籃子裡！", "in",
    "inside", "basket", "the basket", "inside the basket", "in there", "in a basket", "籃子", "籃子裡",
    "在裡面", "在籃子裡面", "裡面", "篮子里", "here i am!", "我在這裡！", "here i am", "im here",
    "i am here", "peekaboo", "me", "我在這", "在這裡", "我在這裡", "躲貓貓", "i'm tired.",
    "我累了。", "tired", "im sleepy", "i am tired", "i am sleepy", "hes tired", "bunny is tired", "想睡",
    "累", "累了", "好累", "想睡覺", "我想睡", "睏了", "好睏", "in the basket.",
    "放進籃子裡。", "in the basket", "toy box", "in the box", "在籃子裡", "放進去", "裡頭", "my teeth!",
    "我的牙齒！", "teeth", "tooth", "my teeth", "brush", "brush teeth", "brush my teeth", "teef",
    "牙", "牙齒", "牙牙", "刷牙", "牙齿", "under the pillow!", "在枕頭下面！", "pillow",
    "under the blanket", "bed", "in bed", "枕頭", "枕頭下面", "被子下面", "床上", "turn it off.",
    "關燈。", "off", "light off", "lights off", "turn off", "turn the light off", "turn off the light", "關",
    "關掉", "關燈", "把燈關掉", "关灯", "good night.", "晚安。", "night", "night night",
    "good night", "goodnight", "good night bunny", "nite", "nite nite", "晚安", "睡覺", "晚安小兔子",
    "my turn, please!", "請讓我玩！", "my turn", "mine", "me please", "my turn please", "can i play", "can i have a turn",
    "我", "我來", "換我", "輪到我", "換我玩", "我要玩", "我也要玩", "bear!",
    "大熊！", "bear", "bare", "the bear", "big bear", "bear did", "熊", "大熊",
    "熊熊", "是大熊", "小熊", "your turn!", "換你了！", "your turn", "you", "you go",
    "you play", "here you go", "its your turn", "youre turn", "你", "換你", "輪到你", "輪到你了",
    "給你", "yes, come play!", "好呀，一起玩！", "yes you can", "come play", "join us", "come on", "of course",
    "一起玩", "好呀一起玩", "my turn!", "換我了！", "help!", "幫幫我！", "hewp", "halp",
    "help us", "help me please", "help please", "i need some help", "i need your help", "fox help", "fox help me", "fox i need help",
    "help i need help", "i need help with this", "帮忙", "請幫我", "我需要帮忙", "可以幫我嗎", "救我", "小狐狸幫幫我",
    "打不開", "幫我打開", "請幫忙", "high!", "好高！", "up high", "way up high", "飛高",
    "天上", "一二三拉", "三拉", "three pull", "i need help.", "我需要幫忙。", "go!", "出發！",
    "go go", "lets go", "go now", "gogo", "goal", "goh", "go bunny", "走",
    "走吧", "出发", "出發囉", "跑", "衝", "pushing", "puh", "bear push",
    "推它", "加油", "little fox", "orange fox", "小狐", "狐狸來了", "橘色的", "wah wah",
    "wa ter", "some water", "i want water", "i want some water", "i need water", "i want wawa", "want to drink water", "i want drink water",
    "can i have water", "要喝水", "我想要水", "我想喝水水", "我要喝水水", "我要一點水", "給我水", "我想喝一點水",
    "bye-bye!", "掰掰！", "bye", "by", "buy", "bye bye", "byebye", "goodbye",
    "good bye", "bye fox", "bye bunny", "bye bye fox", "see you", "see you soon", "掰掰", "拜拜",
    "再見", "再见", "下次見", "大家掰掰", "thank you fox", "thanks fox", "tanks", "thank you little fox",
    "謝謝狐狸", "謝謝小狐狸", "bird!", "小鳥！", "bird", "a bird", "the bird", "little bird",
    "blue bird", "bluebird", "birdie", "birdy", "birds", "bert", "bird can", "鳥",
    "小鳥", "鸟", "小鸟", "鳥鳥", "小藍鳥", "藍色的", "a bear", "brown bear",
    "big brown bear", "bear can", "bear is", "beah", "棕熊", "大熊熊", "mouse!", "小老鼠！",
    "mouse", "the mouse", "a mouse", "little mouse", "mousy", "mice", "maus", "小老鼠",
    "老鼠", "小鼠", "鼠鼠", "灰色的", "water!", "水！", "i want to drink water.", "吃",
    "拍手", "揮手", "抱抱", "跳舞", "轉一圈", "坐下來", "跑步", "meet", "always", "anywhere", "through",
    "true", "false", "guaranteed", "amazing", "doubt", "until", "遇見", "meets",
    "met", "meeting", "nice to meet you", "nice to met you", "good to meet you", "happy to meet you", "總是", "always there",
    "always here", "任何地方", "any where", "go anywhere", "hop anywhere", "穿過", "thru", "go through",
    "goes through", "going through", "run through", "runs through", "running through", "對", "yes true", "its true",
    "錯", "no false", "its false", "保證", "guarantee", "guarantees", "好厲害", "amazingly",
    "so amazing", "wow amazing", "懷疑", "doubts", "doubting", "doubtful", "have a doubt", "i doubt",
    "直到", "until the sun comes up", "un till", "way up high in the sky", "brave", "strong", "smart", "friendly",
    "here to help", "on the way", "save the day", "飛得高高", "flies high", "flying hi", "flying highs", "flying higher",
    "fly higher", "高高在天上", "up high in the sky", "high in the sky", "way up high in sky", "way up high in the skies", "勇敢", "braves",
    "bravely", "braver", "強壯", "stronger", "strongly", "聰明", "smarter", "smarts",
    "友善", "friend", "friends", "friendliest", "來幫忙", "here to helps", "come to help", "comes to help",
    "here help", "to help", "在路上", "on the ways", "on way", "on their way", "on its way", "解救大家",
    "saves the day", "saved the day", "saving the day", "save the days", "save day", "star", "星星", "stah",
    "stars", "wonder", "wonde", "wondering", "world", "世界", "wor", "hih",
    "diamond", "鑽石", "diamons", "diamon", "sky", "天空", "kai", "skee",
    "boat", "船", "小船", "bo", "boats", "bowt", "向下", "stream",
    "河流", "小溪", "esteem", "steam", "merrily", "merry", "merily", "dream",
    "夢", "dreams", "deam", "farm", "農場", "faam", "cow", "牛",
    "母牛", "kau", "moo", "哞", "哞哞", "mu", "muu", "moomoo",
    "moo moo", "pig", "豬", "小豬", "pi", "oink", "豬叫聲", "oink oink",
    "oinks", "oik", "oi", "duck", "鴨", "鴨子", "鴨鴨", "quack",
    "呱呱", "呱", "kwak", "quack quack", "quacks", "kwa", "messy", "mess",
    "messi", "meshy", "messie", "亂", "亂亂", "亂七八糟", "很亂", "clean",
    "cwean", "kleen", "cleen", "clin", "tidy", "乾淨", "整齊", "乾乾淨淨",
    "收好了", "i feel better", "feel better", "bedda", "bettah", "read", "瑞德", "boo",
    "布魯", "lellow", "yeyo", "geen", "cah", "咔", "baw", "cuh",
    "bookuh", "teddy", "dada bear", "next", "back", "home", "again", "next page",
    "go back", "previous", "go home", "previous page", "next / back", "please", "turn the page", "下一頁",
    "上一頁", "再一次", "回家", "再念一次", "回書架", "more", "play", "跳過",
    "car car", "cars", "trains", "choo choo", "rockets", "aeroplane", "plane", "planes",
    "airplanes", "beaches", "parks", "汽車", "火車", "火箭", "飛機", "海灘",
    "公園", "green", "blue", "cup", "book", "teddy bear", "teddy_bear", "ba na na",
    "ball", "bawl", "start", "dog", "cat", "i can jump", "i want to jump", "messy messy",
    "clean up", "nice", "bad", "sree", "no", "stop", "i am", "a",
    "the", "can", "i", "my", "it", "is", "one", "two",
    "four", "five", "we", "to", "hello", "and", "ah", "oh",
    "uh", "um", "wow", "big", "small", "out", "fast", "slow",
    "swim", "walk", "stomp", "toy", "bananas", "orange", "pear", "cut",
    "call", "red ball", "this", "that", "a ball", "please jump", "jump please", "move",
    "now", "starry", "stare", "starts", "red car", "runnin", "junk", "pump",
    "jam", "jammed", "bump", "job", "yes please", "more please", "red book", "next please",
    "go next", "play again", "next one", "next page please", "back please", "nope"
  ]).map(normalize));
  function vocabText(v) { return typeof v === 'string'; }
  function vocabList(v) { return Array.isArray(v) && v.every(vocabText); }
  function choiceAliases(v) { return Array.isArray(v) && v.every(vocabList); }
  function altList(v) { return Array.isArray(v) && v.length > 0; }
  // Recognized speech and practice vocabulary are logged as the recognizer or
  // the app produced them (lower-cased, trimmed, capped), because the raw text
  // is what improves matching. Only contact details are masked: email
  // addresses, web addresses, IP addresses and phone-like digit runs.
  function phrase(t, keepLines) {
    if (typeof t !== 'string') return '[redacted]';
    var value = t.trim().toLowerCase()
      .replace(keepLines ? /[^\S\n]+/g : /\s+/g, ' ')
      .replace(/\n{2,}/g, '\n').slice(0, keepLines ? 4000 : 200);
    if (!value) return '';
    return value
      .replace(/[^\s@]+@[^\s@]+/g, '[email]')
      .replace(/(?:https?:\/\/|www\.)\S+/g, '[link]')
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]')
      .replace(/\+?\d[\d\s().-]{5,}\d/g, '[number]');
  }
  // Parent-typed My Story text and the generated story (nickname already
  // replaced by the page). Contact details are masked the same way.
  var typedShort = function (t) { return typeof t === 'string' && t.length <= 60; };
  var typedLong = function (t) { return typeof t === 'string' && t.length <= 4000; };
  function project(check, value) {
    if (check === vocabText) return phrase(value);
    if (check === vocabList) return value.map(phrase);
    if (check === choiceAliases) return value.map(function (aliases) { return aliases.map(phrase); });
    if (check === altList) return value.map(function (a, i) {
      var c = a && a.confidence;
      return { rank: i + 1, transcript: phrase(a && a.transcript), confidence: num(0, 1)(c) ? c : null };
    });
    return value;
  }
  var LABS = ['songs','show-me','move-along','interactive-video','word-garden','my-story','my-voice'];
  var pageId = oneOf(STORIES.concat(LABS, ['bookshelf','privacy','retry-demo','other']));
  var duration = num(0, 604800000, true);
  var method = oneOf(['voice','tap','key','auto','other']);
  var narration = oneOf(['Mama','Papa','Grok','ElevenLabs','Original','Other']);
  var errors = ['Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError','EvalError','AggregateError',
    'SecurityError','AbortError','NotAllowedError','NotSupportedError','NetworkError','NotFoundError','QuotaExceededError','other'];
  var files = ['analytics.js','analytics-config.js','story-voice.js','retry-flow.js','demo.js','reader.js','mic.js','speech.js',
    'player.js','read.js','book.js','pages.js','stories.js','episode.js','app.js','garden.js','show-me.js','songs.js','gestures.js',
    'shelf.js','fullscreen.js','matcher.js','scenes.js','recordings.js','books.js','index.html','other'];
  var source = oneOf(['commands', 'fallback']);
  var micCode = oneOf(['aborted','audio-capture','network','not-allowed','service-not-allowed','no-speech',
    'language-not-supported','bad-grammar','phrases-not-supported','NotAllowedError','SecurityError','NotFoundError','NotReadableError','InvalidStateError','other']);
  // field -> [validator, required]
  var R = function (v) { return [v, true]; }, O = function (v) { return [v, false]; };
  var devices = {
    browser: O(oneOf(['Chrome','Safari','Firefox','Edge','Samsung','other'])),
    os: O(oneOf(['Android','iOS','macOS','Windows','ChromeOS','Linux','other'])),
    device: O(oneOf(['phone','tablet','desktop','tv','other'])),
    screen_width: O(num(0,65535,true)), screen_height: O(num(0,65535,true)),
    viewport_width: O(num(0,65535,true)), viewport_height: O(num(0,65535,true)),
    language: O(function (v) { return typeof v === 'string' && /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2})?$/.test(v); }),
    standalone: O(bool)
  };
  var BASIC = new Set(['app_open','page_open','page_close','shelf_view','story_open','page_view','story_exit','story_complete','page_turn','narration_choice','voice_switch']);
  function level(c) {
    if (c.level == null) return 'basic';
    return c.level === 'full' || c.level === 'basic' ? c.level : 'off';
  }
  function enabledEvent(cfg, event) {
    return level(cfg) === 'full' || (level(cfg) === 'basic' && BASIC.has(event));
  }

  var SCHEMA = {
    page_open: Object.assign({ resumed: R(bool) }, devices),
    page_close: { elapsed_ms: R(duration), last_page: O(page), completed: O(bool) },
    page_turn: { from_page: R(page), to_page: R(page), method: R(method), direction: R(oneOf(['next','back','jump','restart'])) },
    narration_choice: { voice: R(narration) },
    episode_step: { step: R(page), kind: R(oneOf(['clip','checkpoint','end'])),
      action: R(oneOf(['enter','missing','matched','parent','sound-attempt','modeled','skipped'])), method: R(method) },
    speech_result: { source: R(source), alternatives: R(altList), is_final: R(bool), result_index: R(num(0,1000000,true)) },
    mic_error: { source: R(source), error: R(micCode) },
    js_error: { kind: R(oneOf(['error','unhandledrejection'])), error_type: R(oneOf(errors)), file: O(oneOf(files)),
      line: O(num(0,10000000,true)), column: O(num(0,10000000,true)) },
    load_performance: { load_ms: O(duration), ttfb_ms: O(duration), dom_ready_ms: O(duration), first_paint_ms: O(duration),
      first_contentful_paint_ms: O(duration), transfer_bytes: O(num(0,1e10,true)), navigation: O(oneOf(['navigate','reload','back_forward','prerender'])) },
    song_session: {
      song: R(oneOf(['twinkle','row','farm'])), mode: R(oneOf(['last','more'])),
      action: R(oneOf(['start','exit','complete','skip','pause','resume','error'])),
      line: R(page), word_index: R(page), answered: R(num(0,200,true))
    },
    song_blank: {
      song: R(oneOf(['twinkle','row','farm'])), mode: R(oneOf(['last','more'])),
      line: R(page), word_index: R(page),
      target: R(oneOf(['star','wonder','world','high','diamond','sky','boat','down','stream','merrily','dream','farm','cow','moo','pig','oink','duck','quack'])),
      action: R(oneOf(['open','result','cancel'])), elapsed_ms: O(num(0,604800000,true)),
      outcome: O(oneOf(['matched','sound-attempt','parent','modeled','skipped'])), tries: O(tries)
    },
    gesture: {
      gesture: R(oneOf(['hands_up','clap','jump','wave','touch_head','airplane'])),
      action: R(oneOf(['start','detected','missed','parent','skipped','exit'])),
      during_demo: R(bool), hints: R(num(0,20,true)), manual: R(bool), elapsed_ms: R(num(0,604800000,true))
    },
    show_me: {
      action: R(oneOf(['start','found','parent','skipped','hint','fallback','complete','exit'])),
      target: O(oneOf(['red','blue','yellow','green','car','ball','cup','book','teddy_bear'])),
      round: O(page), say_back: R(bool), elapsed_ms: O(num(0,604800000,true)), found_count: R(num(0,20,true)),
      reason: O(oneOf(['timeout','model','camera']))
    },
    video_checkpoint: {
      story_id: R(oneOf(['interactive-video-rachel','interactive-video-test'])), checkpoint: R(page),
      target: R(oneOf(['better','blue','ball','moo'])), action: R(oneOf(['open','result','interrupted','seek'])),
      outcome: O(oneOf(['matched','sound-attempt','parent','modeled','skipped'])),
      tries: O(tries), position_ms: R(num(0,604800000,true))
    },
    my_voice: {
      book_id: O(story), page: R(page),
      action: R(oneOf(['request','record','denied','error','cancel','silent','saved','play_saved','play_original','delete','import','export','open','complete','select_voice'])),
      duration_ms: O(num(0,604800000,true))
    },
    my_story: {
      action: R(oneOf(['generated','version','saved'])), toy_index: R(num(-1,33,true)), place_index: R(num(-1,17,true)),
      word_index: R(num(-1,55,true)), shape_index: R(num(0,4,true)), has_nickname: R(bool), translated: R(bool),
      toy_input: O(typedShort), place_input: O(typedShort), word_input: O(typedShort),
      toy_en_input: O(typedShort), place_en_input: O(typedShort), word_en_input: O(typedShort),
      toy: O(typedShort), place: O(typedShort), word: O(typedShort),
      toy_zh: O(typedShort), place_zh: O(typedShort), word_zh: O(typedShort), shape: O(typedShort),
      story_en: O(typedLong), story_zh: O(typedLong)
    },
    voice_start: {
      turn_id: R(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      synonyms: R(vocabList), choices: R(vocabList), choice_synonyms: O(choiceAliases), max_tries: R(tries), mic_requested: R(bool)
    },
    voice_result: {
      turn_id: R(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      alternatives: R(altList), is_final: R(bool), lang: O(oneOf(['en-US','zh-TW','zh-CN','en-GB','other'])),
      elapsed_ms: R(num(0, 604800000, true)), result_index: R(num(0, 1000000, true))
    },
    voice_mic: {
      turn_id: R(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      source: R(oneOf(['vad','recognition','permissions'])),
      permission: R(oneOf(['granted','denied','prompt','pending','disabled','unavailable','timeout','unknown'])),
      elapsed_ms: R(num(0, 604800000, true)),
      error: O(oneOf(['NotAllowedError','SecurityError','PermissionDeniedError','NotFoundError','NotReadableError',
        'OverconstrainedError','AbortError','InvalidStateError','TypeError','NotSupportedError','TrackStartError',
        'DevicesNotFoundError','ConstraintNotSatisfiedError','NotSupported','timeout','aborted','audio-capture',
        'network','not-allowed','service-not-allowed','language-not-supported','no-speech','bad-grammar',
        'phrases-not-supported','other']))
    },
    voice_turn: {
      turn_id: R(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      synonyms: R(vocabList), chosen: O(vocabText),
      outcome: R(oneOf(['matched','sound-attempt','parent','modeled','skipped'])),
      reason: R(oneOf(['match','voice-attempt-pass','parent-approved','final-model','skipped','cancelled'])),
      match_type: R(oneOf(['exact','phonetic','fragment','edit','synonym','epenthesis','story-word','rejected','none','enrollment','parent','vad'])),
      score: R(num(0, 1)), elapsed_ms: R(num(0, 604800000, true)), first_sound_ms: O(num(0, 604800000, true)),
      rms_mean: O(num(0, 10)), rms_peak: O(num(0, 10)), noise_floor_mean: O(num(0, 10)),
      noise_floor_min: O(num(0, 10)), noise_floor_max: O(num(0, 10)),
      samples: R(num(0, 100000000, true)), clipped_samples: R(num(0, 100000000, true)),
      mic_permission: R(oneOf(['granted','denied','prompt','pending','disabled','unavailable','timeout','unknown'])),
      vad_triggered: R(bool)
    },
    parent_override: {
      turn_id: O(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      action: R(oneOf(['approve','skip'])), method: O(oneOf(['tap','key']))
    },
    garden_growth: {
      turn_id: R(num(1, 1000000000, true)), try: R(tries), target: R(vocabText),
      word: R(vocabText), outcome: R(oneOf(['matched','sound-attempt']))
    },
    app_open: {},
    shelf_view: { shelf: O(oneOf(SHELVES)) },
    story_open: { story_id: R(story), format: R(oneOf(['video', 'picture', 'episode'])) },
    page_view: { story_id: R(story), page: R(page) },
    story_complete: { story_id: R(story), last_page: O(page), elapsed_ms: O(duration) },
    story_exit: { story_id: R(story), last_page: R(page), completed: O(bool), elapsed_ms: O(duration), seconds: R(num(0, 604800)) },
    voice_switch: { story_id: R(story), voice: R(oneOf(['Mama', 'Papa', 'Grok', 'ElevenLabs', 'Original'])) },
    video_progress: { story_id: R(story), page: R(page), pct: R(function (v) { return v === 25 || v === 50 || v === 75 || v === 100; }) },
    retry_attempt: { word: R(word), try: R(tries), passed: R(bool), score: R(num(0, 1)) },
    retry_pass: { word: R(word), pass_try: R(tries) },
    settings_change: { key: R(function (v) { return typeof v === 'string' && own(SETTINGS, v); }), value: R(function (v) { return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'; }) }
  };

  function sanitize(event, props, win) {
    try {
      if (typeof event !== 'string' || !own(SCHEMA, event)) return null;
      var spec = SCHEMA[event], out = {};
      props = props && typeof props === 'object' ? props : {};
      var keys = Object.keys(spec);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (own(props, k) && spec[k][0](props[k])) out[k] = project(spec[k][0], props[k]);
        else if (spec[k][1]) {
          // Historical retry events retain the original reduced word list.
          if (k === 'word' && own(props, k) && typeof props[k] === 'string') out[k] = 'other';
          else return null;
        }
      }
      if (event === 'settings_change' && !SETTINGS[out.key](out.value)) return null;
      if (pageId(props.page_id)) out.page_id = props.page_id;
      if (story(props.story_id)) out.story_id = props.story_id;
      if (page(props.story_page)) out.story_page = props.story_page;
      if (event === 'my_story') {
        ['toy_input','place_input','word_input','toy_en_input','place_en_input','word_en_input',
          'toy','place','word','toy_zh','place_zh','word_zh','shape','story_en','story_zh'].forEach(function (k) {
          if (typeof out[k] === 'string') out[k] = phrase(out[k], k === 'story_en' || k === 'story_zh');
        });
        // Older pages that send only indices still get the template copy.
        if (typeof out.story_en !== 'string' && win && win.MyStoryGen && win.MyStoryGen.analyticsStory) {
          var storyText = win.MyStoryGen.analyticsStory(out);
          if (storyText) ['toy','place','word','toy_zh','place_zh','word_zh','shape','story_en','story_zh'].forEach(function (k) {
            if (typeof storyText[k] === 'string') out[k] = storyText[k];
          });
        }
      }
      return out;
    } catch (_) { return null; }
  }

  function posthogAdapter(win) {
    var doc = win.document, key = '', loading = false, scriptFailed = false, bridge = null, cfg = null;

    // Treat SDK-managed clicks and rrweb packets separately from app events.
    // Replay privacy must be applied by the recorder, before compression.
    function click(p) {
      if (p.$event_type !== 'click') return null;
      var items = Array.isArray(p.$elements) ? p.$elements : [];
      var tags = items.slice(0, 16).map(function (el) {
        var tag = el && el.tag_name;
        var row = { tag_name: typeof tag === 'string' && /^(a|button|li|div|span|main|section|input|summary|label|body|svg|path|img|p|h[1-6])$/.test(tag) ? tag : 'other' };
        if (num(1,10000,true)(el && el.nth_child)) row.nth_child = el.nth_child;
        if (num(1,10000,true)(el && el.nth_of_type)) row.nth_of_type = el.nth_of_type;
        return row;
      });
      return { $event_type: 'click', $elements: tags, page_id: bridge.pageId() };
    }

    function filter(data) {
      try {
        if (!data || !bridge || !bridge.allowed() || !enabledEvent(cfg, data.event)) return null;
        var p = data.properties || {}, clean;
        if (data.event === '$autocapture') clean = click(p);
        else if (data.event === '$snapshot') {
          if (!Array.isArray(p.$snapshot_data) || !p.$snapshot_data.length) return null;
          clean = { $snapshot_data: p.$snapshot_data };
          if (num(0, 1e9, true)(p.$snapshot_bytes)) clean.$snapshot_bytes = p.$snapshot_bytes;
        } else clean = sanitize(data.event, p, win);
        if (!clean) return null;
        // Use only the SDK's anonymous identity. Never call identify/alias
        // or restore a separate analytics identifier from the old adapter.
        var id = win.posthog.get_distinct_id();
        if (typeof id !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(id)) return null;
        clean.distinct_id = id;
        clean.token = key;
        clean.$process_person_profile = false;
        clean.$geoip_disable = true;
        ['$session_id', '$window_id'].forEach(function (k) {
          if (typeof p[k] === 'string' && /^[a-f0-9-]{16,64}$/i.test(p[k])) clean[k] = p[k];
        });
        if (p.$lib === 'web') clean.$lib = 'web';
        if (typeof p.$lib_version === 'string' && /^\d+\.\d+\.\d+$/.test(p.$lib_version)) clean.$lib_version = p.$lib_version;
        var out = { event: data.event, properties: clean };
        if (data.uuid) out.uuid = data.uuid;
        if (data.timestamp) out.timestamp = data.timestamp;
        return out;
      } catch (_) { return null; }
    }

    function options() {
      var full = level(cfg) === 'full';
      return {
        api_host: cfg.POSTHOG_HOST || 'https://us.i.posthog.com',
        ui_host: 'https://us.posthog.com',
        person_profiles: 'never',
        persistence: 'localStorage',
        request_batching: true,
        ip: false, // Also enable server-side IP discard. See ANALYTICS.md.
        disable_session_recording: !full,
        enable_recording_console_log: false,
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: '*',
          maskAllElementAttributes: true,
          blockSelector: 'video,audio,canvas,img,picture,iframe,object,embed,svg image,input,textarea,select,[contenteditable],#savedList,#debugBox,#debug,.ph-no-capture,#voices,#progress,#status,a[download],#scene,#storyTitle,#en,#zh,#plants,#word-list',
          recordCrossOriginIframes: false,
          recordHeaders: false, recordBody: false, collectFonts: false,
          captureCanvas: { recordCanvas: false }, recordCanvas: false,
          captureJsonLd: false,
          sampling: { mousemove: false, scroll: 300 },
          maskCapturedNetworkRequestFn: function (r) {
            // rrweb also uses this hook for the page location. Return
            // only a canonical path on that call. Drop network payloads.
            if (r && typeof r.name === 'string' && Object.keys(r).length === 1) {
              return { name: 'https://toddler-storybooks.vercel.app/' + bridge.pageId() + '/' };
            }
            return null;
          }
        },
        autocapture: full ? { dom_event_allowlist: ['click'] } : false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_heatmaps: false,
        enable_heatmaps: false,
        capture_dead_clicks: false,
        capture_dead_swipes: false,
        rageclick: false,
        disable_surveys: true,
        disable_surveys_automatic_display: true,
        disable_conversations: true,
        disable_product_tours: true,
        capture_exceptions: false,
        capture_performance: false,
        capture_webmcp: false,
        // Replay needs project config and the external recorder in full mode.
        advanced_disable_flags: !full,
        advanced_disable_feature_flags: true,
        get_current_url: function () { return 'https://toddler-storybooks.vercel.app/' + bridge.pageId() + '/'; },
        disable_external_dependency_loading: !full,
        save_campaign_params: false,
        save_referrer: false,
        disable_capture_url_hashes: true,
        disable_scroll_properties: true,
        mask_all_text: true,
        mask_all_element_attributes: true,
        mask_personal_data_properties: true,
        respect_dnt: true,
        before_send: filter
      };
    }

    var initialized = false, resuming = false;
    function resumeCapture(ph) {
      if (!resuming || !bridge.allowed()) return;
      resuming = false;
      // The SDK can retain consent across documents. Only an explicit
      // re-enable on the privacy page (or in another tab) undoes opt-out.
      if (ph.has_opted_out_capturing && ph.has_opted_out_capturing()) {
        ph.opt_in_capturing({ captureEventName: false });
      }
      // stopSessionRecording() sets disable_session_recording in SDK config.
      if (ph.set_config) ph.set_config({ disable_session_recording: level(cfg) !== 'full' });
    }
    function ready() {
      try {
        var ph = win.posthog;
        if (!ph || scriptFailed) return;
        if (!bridge.allowed()) {
          if (ph.__loaded && typeof ph.opt_out_capturing === 'function') ph.opt_out_capturing();
          initialized = !!ph.__loaded;
          return;
        }
        if (!ph.__loaded) {
          // The SDK loaded while the parent had opted out; initialize now.
          if (!Array.isArray(ph)) ph.init(key, options());
          else return;
        }
        initialized = !!ph.__loaded;
        if (initialized && !ph.__tsbGuard) {
          ph.__tsbGuard = true;
          // Stop any pending ingestion requests if the parent opts out or enables a browser privacy signal.
          var blocked = function (url) {
            try {
              var u = new win.URL(String(url), win.location.href);
              var host = new win.URL((cfg && cfg.POSTHOG_HOST) || 'https://us.i.posthog.com').host;
              return u.host === host && !(bridge && bridge.allowed());
            } catch (_) { return false; }
          };
          if (typeof win.fetch === 'function') {
            var originalFetch = win.fetch;
            win.fetch = function (input, init) {
              var url = input && typeof input === 'object' && input.url ? input.url : input;
              var method = (init && init.method) || (input && input.method) || 'GET';
              if (String(method).toUpperCase() === 'POST' && blocked(url)) {
                return win.Promise.resolve(new win.Response('{"status":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
              }
              return originalFetch.apply(this, arguments);
            };
          }
          var nav = win.navigator;
          if (nav && typeof nav.sendBeacon === 'function') {
            var originalBeacon = nav.sendBeacon;
            nav.sendBeacon = function (url) {
              if (blocked(url)) return true;
              return originalBeacon.apply(this, arguments);
            };
          }
          var X = win.XMLHttpRequest;
          if (X && X.prototype) {
            var originalOpen = X.prototype.open, originalSend = X.prototype.send;
            X.prototype.open = function (method, url) {
              this.__tsbBlockedUrl = String(method).toUpperCase() === 'POST' ? url : null;
              return originalOpen.apply(this, arguments);
            };
            X.prototype.send = function () {
              if (this.__tsbBlockedUrl && blocked(this.__tsbBlockedUrl)) { this.abort(); return; }
              return originalSend.apply(this, arguments);
            };
          }
        }
        if (initialized) { resumeCapture(ph); bridge.ready(); }
      } catch (_) { scriptFailed = true; if (bridge) bridge.failed(); }
    }

    return {
      enabled: function (c) { return !!(c && typeof c.POSTHOG_KEY === 'string' && c.POSTHOG_KEY.trim() && c.POSTHOG_KEY.indexOf('phx_') !== 0); },
      resume: function () { resuming = true; },
      start: function (c, b) {
        cfg = c; bridge = b; key = c.POSTHOG_KEY.trim();
        if (loading) {
          if (initialized) {
            resumeCapture(win.posthog);
            b.ready();
          } else if (win.posthog && !Array.isArray(win.posthog)) ready();
          else if (Array.isArray(win.posthog) && win.posthog._i && !win.posthog._i.length && !scriptFailed) {
            win.posthog._i.push([key, options(), 'posthog']);
          }
          return;
        }
        loading = true;
        var opts = options();
        if (win.posthog && !Array.isArray(win.posthog) && typeof win.posthog.init === 'function') {
          if (win.posthog.__loaded) {
            if (typeof win.posthog.set_config !== 'function') return b.failed();
            win.posthog.set_config(opts);
          }
          return ready();
        }
        // Official PostHog loader snippet, run only after a key exists and privacy checks pass.
        (function (document, window) {
          !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.referrerPolicy="no-referrer",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],Object.defineProperty(u,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e}}),Object.defineProperty(u.people,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(){return u.toString(1)+".people (stub)"}}),o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
        })(doc, win);
        win.posthog.init(key, opts);
        var src = opts.api_host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js";
        var scripts = doc.getElementsByTagName('script'), script = null;
        for (var i = 0; i < scripts.length; i++) if (scripts[i].src === src) script = scripts[i];
        if (script) {
          script.addEventListener('load', ready);
          script.addEventListener('error', function () {
            scriptFailed = true;
            try { b.failed(); } catch (_) {}
          });
        } else if (win.posthog && win.posthog.__loaded) ready();
      },
      send: function (event, props, o) {
        var ph = win.posthog;
        if (!ph || !ph.__loaded) return;
        // PostHog batches captures that have no extra options.
        if (o && o.beacon) return ph.capture(event, Object.assign({}, props), { transport: 'sendBeacon', send_instantly: true });
        return ph.capture(event, Object.assign({}, props));
      },
      stop: function () {
        resuming = false;
        var ph = win.posthog;
        if (!ph) return;
        if (Array.isArray(ph)) {
          // SDK not loaded yet: don't initialize it while opted out.
          if (ph._i) ph._i.length = 0;
          return;
        }
        if (ph.__loaded && typeof ph.stopSessionRecording === 'function') {
          try { ph.stopSessionRecording(); } catch (_) {}
        }
        if (ph.__loaded && typeof ph.opt_out_capturing === 'function') ph.opt_out_capturing();
      }
    };
  }

  // The parent recorder has its own local timeline. Select this path before
  // creating the SDK, attaching listeners, or reading analytics preferences.
  function feedbackUsage(parent) {
    var current = 0, completed = false;
    // Select individual, strictly typed fields. Never forward the payload,
    // which may contain speech alternatives, lesson text or typed answers.
    var fields = {
      shelf_view: [],
      page_turn: ['from_page', 'to_page', 'direction', 'method'],
      narration_choice: ['voice'],
      retry_attempt: ['try', 'passed'],
      parent_override: ['try', 'action', 'method'],
      episode_step: ['step', 'kind', 'action', 'method'],
      mic_error: ['error'],
      settings_change: ['key', 'value']
    };
    function emit(event, details) {
      try { parent.__storyFeedback(event, details); return true; }
      catch (_) { return false; } // A closing recorder must not interrupt reading.
    }
    function track(event, props) {
      try {
        if (typeof event !== 'string' || !own(fields, event)) return false;
        var out = {}, keys = fields[event];
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i], rule = SCHEMA[event][key], value = props[key];
          if (rule[0](value)) out[key] = value;
          else if (rule[1]) return false;
        }
        if (event === 'settings_change' && !SETTINGS[out.key](out.value)) return false;
        return emit(event, out);
      } catch (_) { return false; }
    }
    function open() { current = 0; completed = false; return true; }
    function complete() {
      if (!current || completed) return false;
      completed = true;
      return emit('story_complete', { page: current });
    }
    function noop() { return false; }
    return {
      track: track, open: open, complete: complete,
      page: function (number, format, isEnd) {
        if (!page(number)) return false;
        if (current !== number) {
          current = number;
          emit('page_view', { page: number });
        }
        if (isEnd) complete();
        return true;
      },
      close: function () {
        if (current) emit('story_exit', { page: current });
        open();
      },
      micError: function (error) { return track('mic_error', { error: error }); },
      fullEnabled: noop, recognition: noop, video: noop
    };
  }

  function create(win, config, auto) {
    try {
      // Access to a custom window property requires a same-origin parent.
      if (win.parent && win.parent !== win && typeof win.parent.__storyFeedback === 'function') {
        // These scripts are deferred. Register controls before images finish
        // loading, without letting any recorder failure enable remote analytics.
        try { win.parent.__storyFeedbackReady?.(win); } catch (_) {}
        return feedbackUsage(win.parent);
      }
    } catch (_) { /* Cross-origin embeds keep the ordinary site behavior. */ }
    config = config || {};
    var doc = win.document;
    var adapters = { posthog: posthogAdapter(win) };
    var adapterName = config.PROVIDER || 'posthog';
    var adapter = adapters[adapterName];
    var started = false, isReady = false, failed = false, queue = [], memoryId = null, memoryOptOut = false;
    var current = null, videos = typeof WeakMap === 'function' ? new WeakMap() : null;
    // Only fixed route labels ever leave the browser. No raw URLs, titles,
    // arbitrary path components, query strings, referrers or hash values.
    function route() {
      var path = (win.location && win.location.pathname || '/').replace(/\/index\.html$/, '/').replace(/\/$/, '');
      var known = locationStory();
      if (known) return known;
      var lab = /\/labs\/([^/]+)$/.exec(path);
      if (lab && LABS.indexOf(lab[1]) >= 0) return lab[1];
      if (/\/privacy$/.test(path)) return 'privacy';
      if (/\/retry-demo$/.test(path)) return 'retry-demo';
      return !path || /\/toddler-storybooks$/.test(path) ? 'bookshelf' : 'other';
    }
    var routeId = route();
    function fullEnabled() { return level(config) === 'full' && allowed() && !failed; }

    function recognition(event, context) {
      if (!fullEnabled() || !event || !event.results) return;
      for (var i = event.resultIndex || 0; i < event.results.length; i++) {
        var row = event.results[i], alts = [];
        for (var j = 0; j < row.length; j++) {
          alts.push({ transcript: row[j].transcript, confidence: row[j].confidence });
        }
        track('speech_result', { source: context, alternatives: alts, is_final: !!row.isFinal, result_index: i });
      }
    }
    function micError(code, context) {
      if (fullEnabled()) track('mic_error', { source: context, error: micCode(code) ? code : 'other' });
    }

    function deviceInfo() {
      var n = win.navigator || {}, a = n.userAgent || '', screen = win.screen || {};
      var ipad = /iPad/.test(a) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
      var standalone = n.standalone === true || !!(win.matchMedia && win.matchMedia('(display-mode: standalone)').matches);
      return {
        browser: /Edg[eiA]*\//i.test(a) ? 'Edge' : /SamsungBrowser/.test(a) ? 'Samsung' : /Firefox|FxiOS/.test(a) ? 'Firefox' :
          /Chrome|CriOS/.test(a) ? 'Chrome' : /Safari/.test(a) ? 'Safari' : 'other',
        os: ipad || /iPhone|iPod/.test(a) ? 'iOS' : /Android/.test(a) ? 'Android' : /Windows/.test(a) ? 'Windows' :
          /CrOS/.test(a) ? 'ChromeOS' : /Macintosh/.test(a) ? 'macOS' : /Linux/.test(a) ? 'Linux' : 'other',
        device: /smart-tv|smarttv|hbbtv|googletv/i.test(a) ? 'tv' : ipad || /Tablet|Android(?!.*Mobile)/.test(a) ? 'tablet' :
          /iPhone|iPod|Mobile/.test(a) ? 'phone' : a ? 'desktop' : 'other',
        screen_width: screen.width, screen_height: screen.height, viewport_width: win.innerWidth, viewport_height: win.innerHeight,
        language: n.language, standalone: standalone
      };
    }

    var visibleSince = null, loggedLoad = false, errorCount = 0;
    function pageOpen(resumed) {
      if (!auto || visibleSince != null || !allowed() || (doc && doc.visibilityState === 'hidden')) return;
      visibleSince = now();
      var info = {};
      if (fullEnabled()) { try { info = deviceInfo(); } catch (_) {} }
      info.resumed = resumed;
      track('page_open', info);
    }
    function pageClose() {
      if (visibleSince == null) return;
      var ms = Math.max(0, now() - visibleSince);
      visibleSince = null;
      var p = { elapsed_ms: ms };
      if (current) { p.last_page = current.page; p.completed = current.completed; }
      track('page_close', p);
    }
    function loadMetrics() {
      if (!fullEnabled() || loggedLoad) return;
      var perf = win.performance;
      if (!perf || !perf.getEntriesByType) return;
      var nav = perf.getEntriesByType('navigation')[0];
      if (!nav) return;
      loggedLoad = true;
      var metrics = { navigation: nav.type, transfer_bytes: nav.transferSize, ttfb_ms: Math.round(nav.responseStart),
        dom_ready_ms: Math.round(nav.domContentLoadedEventEnd), load_ms: Math.round(nav.loadEventEnd || perf.now()) };
      perf.getEntriesByType('paint').forEach(function (entry) {
        if (entry.name === 'first-paint') metrics.first_paint_ms = Math.round(entry.startTime);
        if (entry.name === 'first-contentful-paint') metrics.first_contentful_paint_ms = Math.round(entry.startTime);
      });
      track('load_performance', metrics);
    }
    function onLoad() {
      if (fullEnabled()) win.setTimeout(safe(loadMetrics), 0);
    }
    function onError(e) {
      // Messages, rejection values and stacks can contain input, URLs or credentials.
      if (!fullEnabled() || errorCount >= 20) return;
      errorCount++;
      var kind = e.type === 'error' ? 'error' : 'unhandledrejection';
      var exception = kind === 'error' ? e.error : e.reason;
      var name = exception && exception.name;
      var file = typeof e.filename === 'string' ? e.filename.split(/[?#]/)[0].split('/').pop() : '';
      track('js_error', { kind: kind, error_type: errors.indexOf(name) >= 0 ? name : 'other',
        file: files.indexOf(file) >= 0 ? file : 'other', line: e.lineno, column: e.colno });
    }

    function now() { return Date.now(); }
    function get(store, k) { try { return win[store].getItem(k); } catch (_) { return null; } }
    function set(store, k, v) { try { win[store].setItem(k, v); return true; } catch (_) { return false; } }
    function remove(store, k) { try { win[store].removeItem(k); } catch (_) {} }

    function browserOptOut() {
      try {
        var n = win.navigator || {};
        var vals = [n.doNotTrack, win.doNotTrack, n.msDoNotTrack];
        return n.globalPrivacyControl === true || vals.some(function (v) { return v === '1' || v === 1 || v === 'yes' || v === true; });
      } catch (_) { return true; }
    }
    function optedOut() { return memoryOptOut || get('localStorage', OPT_OUT) === '1'; }
    function configured() {
      try { return level(config) !== 'off' && adapters.posthog.enabled(config) && !!adapter && !!adapter.enabled(config); } catch (_) { return false; }
    }
    function allowed() { return configured() && !optedOut() && !browserOptOut(); }

    function randomId() {
      try {
        var c = win.crypto;
        if (c && typeof c.randomUUID === 'function') return c.randomUUID();
        if (c && typeof c.getRandomValues === 'function') {
          var a = new Uint8Array(16); c.getRandomValues(a);
          return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
        }
      } catch (_) {}
      return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
    function id() {
      if (adapter === adapters.posthog) {
        var ph = win.posthog;
        return ph && ph.__loaded && ph.get_distinct_id ? ph.get_distinct_id() : null;
      }
      // Non-PostHog adapters get an ephemeral ID for this document only.
      return memoryId || (memoryId = randomId());
    }

    function safe(fn) {
      return function () {
        try { return fn.apply(null, arguments); } catch (_) { return false; }
      };
    }
    function swallow(result) {
      if (result && typeof result.catch === 'function') result.catch(function () {});
    }

    // Keep synchronous SDK work out of keyboard, speech and media callbacks.
    // PostHog then batches the captures on its normal transport. A page hide
    // drains pending items before the browser can suspend the JS context.
    var pendingSDK = [], drainTimer = null;
    function drain(flush) {
      drainTimer = null;
      var batch = pendingSDK.splice(0, flush ? pendingSDK.length : 20);
      batch.forEach(function (item) {
        if (flush) item.beacon = true;
        deliver(item);
      });
      if (pendingSDK.length) schedule();
    }
    function schedule() {
      if (drainTimer != null) return;
      drainTimer = win.setTimeout(function () { drain(false); }, 0);
    }
    function sendLater(item) {
      if (adapter !== adapters.posthog) return deliver(item);
      if (pendingSDK.length >= 300) pendingSDK.shift();
      pendingSDK.push(item);
      if (item.beacon) {
        if (drainTimer != null && win.clearTimeout) win.clearTimeout(drainTimer);
        drain(true);
      } else schedule();
    }
    function discardPending() {
      pendingSDK = [];
      if (drainTimer != null && win.clearTimeout) win.clearTimeout(drainTimer);
      drainTimer = null;
    }

    function deliver(item) {
      try {
        if (!allowed()) return;
        swallow(adapter.send(item.event, item.props, { beacon: item.beacon, timestamp: item.timestamp }));
      } catch (_) {}
    }

    function start() {
      if (!allowed() || failed) return;
      if (started && isReady) return;
      if (started && !isReady && adapter.__active) return;
      started = true;
      adapter.__active = true;
      try {
        adapter.start(config, {
          allowed: allowed,
          id: id,
          pageId: function () { return routeId; },
          ready: function () {
            try {
              isReady = true;
              var pending = queue; queue = [];
              pending.forEach(sendLater);
            } catch (_) {}
          },
          failed: function () { failed = true; isReady = false; queue = []; }
        });
      } catch (_) { failed = true; queue = []; }
    }

    function clearStoredIds() {
      memoryId = null;
      remove('localStorage', ID_KEY);
      remove('sessionStorage', SESSION_KEY);
      try {
        var ls = win.localStorage, doomed = [];
        var key = typeof config.POSTHOG_KEY === 'string' ? config.POSTHOG_KEY.trim() : '';
        for (var i = 0; i < ls.length; i++) {
          var k = ls.key(i);
          if (k && (key ? k.indexOf('ph_' + key) === 0 && k.indexOf('consent') < 0 : false)) doomed.push(k);
        }
        doomed.forEach(function (k) { ls.removeItem(k); });
      } catch (_) {}
    }

    function reenable() {
      failed = false;
      if (!allowed()) return;
      try { if (adapter && adapter.resume && !isReady) adapter.resume(); } catch (_) {}
      appOpen();
    }

    function disable() {
      discardPending();
      queue = [];
      current = null; visibleSince = null;
      isReady = false;
      try { if (adapter) { adapter.__active = false; if (adapter.stop) adapter.stop(); } } catch (_) {}
      clearStoredIds();
    }

    function track(event, props) {
      try {
        if (!enabledEvent(config, event) || !allowed()) return false;
        var clean = sanitize(event, props, win);
        if (!clean || failed) return false;
        clean.page_id = routeId;
        if (current) {
          if (!clean.story_id) clean.story_id = current.id;
          clean.story_page = current.page;
        } else if (!clean.story_id && story(routeId) && routeId !== 'my-story') clean.story_id = routeId;
        start();
        var beacon = event === 'story_exit' || event === 'page_close' || !!(doc && doc.visibilityState === 'hidden');
        var item = { event: event, props: clean, beacon: beacon, timestamp: now() };
        if (isReady) sendLater(item);
        else {
          if (queue.length >= 300) queue.shift();
          queue.push(item);
        }
        return true;
      } catch (_) { return false; }
    }

    function appOpen() {
      if (!allowed()) return;
      remove('localStorage', ID_KEY);
      start();
      if (get('sessionStorage', SESSION_KEY) !== '1' && track('app_open')) set('sessionStorage', SESSION_KEY, '1');
      pageOpen(false);
    }

    function locationStory() {
      try {
        var m = /\/(?:books|episodes)\/([^/]+)(?:\/|$)/.exec(win.location.pathname);
        if (!m) return null;
        if (m[1] === 'woodland') {
          var s = new win.URLSearchParams(win.location.search).get('story');
          return s && STORIES.indexOf('woodland-' + s) >= 0 ? 'woodland-' + s : 'woodland-picnic';
        }
        return STORIES.indexOf(m[1]) >= 0 ? m[1] : null;
      } catch (_) { return null; }
    }

    function elapsed(s) {
      return s.elapsed + (s.since == null ? 0 : Math.max(0, now() - s.since));
    }
    function exitStory() {
      if (!current || current.exited) return;
      current.elapsed = elapsed(current);
      current.since = null;
      current.exited = true;
      track('story_exit', {
        story_id: current.id,
        last_page: current.page,
        elapsed_ms: current.elapsed, completed: current.completed, seconds: Math.round(current.elapsed / 1000)
      });
    }
    function resumeStory() {
      if (!current || (doc && doc.visibilityState === 'hidden')) return;
      if (current.exited) {
        current.exited = false;
        current.since = now();
      }
    }

    function open(format, explicitId, restart) {
      if (!allowed()) return false;
      var storyId = explicitId || locationStory();
      if (!story(storyId)) return false;
      if (current && current.id === storyId && !restart) return false;
      if (current) { resumeStory(); exitStory(); }
      current = { id: storyId, format: format, page: 1, elapsed: 0, since: doc && doc.visibilityState === 'hidden' ? null : now(),
        exited: false, completed: false, shown: false, progress: {} };
      var ok = track('story_open', { story_id: storyId, format: format });
      if (!ok) current = null;
      return ok;
    }

    function markVideo(v, p, key) {
      if (!v || !videos || !current) return;
      videos.set(v, { page: p, key: String(key == null ? p : key), last: 0, story: current });
    }

    function complete() {
      if (!current || current.completed) return false;
      current.completed = true;
      return track('story_complete', { story_id: current.id, last_page: current.page, elapsed_ms: elapsed(current) });
    }

    function showPage(p, format, isEnd, explicitId) {
      if (!allowed()) { current = null; return false; }
      if (!current || (explicitId && current.id !== explicitId)) {
        if (!open(format || 'picture', explicitId)) return false;
      }
      if (current.exited) resumeStory();
      var changed = !current.shown || current.page !== p;
      current.page = p;
      current.shown = true;
      if (changed) track('page_view', { story_id: current.id, page: p });
      if (doc) {
        var mainVideo = doc.getElementById('pageVideo');
        if (mainVideo && changed) markVideo(mainVideo, p);
      }
      if (isEnd) complete();
      return true;
    }

    function close() {
      if (!current) return;
      exitStory();
      current = null;
    }

    function videoEvent(e) {
      if (!current || !videos || !allowed()) return;
      var v = e.target;
      if (!v || v.tagName !== 'VIDEO') return;
      var st = videos.get(v);
      if (!st || st.story !== current) return;
      if (v.id === 'pageVideo' && (v.hidden || st.page !== current.page)) return;
      var d = v.duration;
      if (!(d > 0) || !isFinite(d)) return;
      var fraction = v.currentTime / d;
      if (e.type === 'ended') fraction = 1;
      else if (v.loop && st.last >= 0.75 && fraction < 0.25) fraction = 1;
      var seen = current.progress[st.key] || (current.progress[st.key] = {});
      [25, 50, 75, 100].forEach(function (q) {
        if (fraction * 100 + 0.01 >= q && !seen[q]) {
          seen[q] = true;
          track('video_progress', { story_id: current.id, page: st.page, pct: q });
        }
      });
      st.last = v.currentTime / d;
    }

    function closest(target, selector) {
      try { return target && target.closest ? target.closest(selector) : null; } catch (_) { return null; }
    }

    var VOICES = { female: 'Mama', male: 'Papa', grok: 'Grok', elevenlabs: 'ElevenLabs', original: 'Original' };

    function onClick(e) {
      if (!allowed()) return;
      var b = closest(e.target, 'button.vbtn[data-voice], button[data-narration]');
      if (b && !b.disabled) {
        var isNarration = b.hasAttribute('data-narration');
        var raw = b.getAttribute(isNarration ? 'data-narration' : 'data-voice');
        var group = closest(b, '#voices');
        var already = isNarration ? b.getAttribute('aria-pressed') === 'true' :
          (b.classList.contains('on') && !(group && group.classList.contains('overridden')));
        var sid = current ? current.id : locationStory();
        if (!already && own(VOICES, raw) && sid) {
          // Selecting Original returns to the book's underlying voice.
          if (isNarration && raw === 'original') {
            var underlying = doc.querySelector('#voices .vbtn.on[data-voice]');
            if (underlying && underlying.getAttribute('data-voice') === 'grok') raw = 'grok';
          }
          track('voice_switch', { story_id: sid, voice: VOICES[raw] });
        }
        return;
      }
      var mic = closest(e.target, '#micBtn, #alwaysBtn');
      if (mic && win.__reader) {
        var before = win.__reader.mode;
        win.setTimeout(safe(function () {
          var after = win.__reader.mode;
          if (after !== before) track('settings_change', { key: 'listening', value: after });
        }), 0);
      }
    }

    function flushOnHide() {
      try {
        if (adapter && adapter.flush && isReady && allowed()) adapter.flush();
      } catch (_) {}
    }

    function listen(target, type, fn, capture) {
      if (target && target.addEventListener) target.addEventListener(type, safe(fn), !!capture);
    }

    // Manual full-screen toggles (assets/fullscreen.js adds/removes body.picture-mode).
    if (doc && doc.body && typeof win.MutationObserver === 'function') {
      try {
        var fsLast = doc.body.classList.contains('picture-mode');
        new win.MutationObserver(safe(function () {
          var on = doc.body.classList.contains('picture-mode');
          if (on !== fsLast) {
            fsLast = on;
            track('settings_change', { key: 'fullscreen', value: on });
          }
        })).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
      } catch (_) {}
    }

    if (doc) {
      listen(win, 'error', onError);
      listen(win, 'unhandledrejection', onError);
      listen(win, 'load', onLoad);
      if (doc.readyState === 'complete') safe(onLoad)();
      listen(doc, 'visibilitychange', function () {
        if (doc.visibilityState === 'hidden') { exitStory(); pageClose(); flushOnHide(); }
        else { resumeStory(); pageOpen(true); }
      });
      listen(win, 'pagehide', function () { exitStory(); pageClose(); flushOnHide(); });
      listen(win, 'pageshow', function (e) { if (e && e.persisted) { resumeStory(); pageOpen(true); } });
      listen(doc, 'timeupdate', videoEvent, true);
      listen(doc, 'ended', videoEvent, true);
      listen(doc, 'click', onClick, true);
      listen(win, 'storage', function (e) {
        if (!e || (e.key !== OPT_OUT && e.key !== null)) return;
        if (!configured()) return;
        memoryOptOut = false;
        if (!allowed()) disable();
        else reenable();
      });
    }

    var api = {
      track: track,
      fullEnabled: safe(fullEnabled),
      recognition: safe(recognition),
      micError: safe(micError),
      open: safe(open),
      page: safe(showPage),
      complete: safe(complete),
      close: safe(close),
      video: safe(markVideo),
      registerAdapter: safe(function (name, a) {
        if (!name || !a || typeof a.start !== 'function' || typeof a.send !== 'function') return false;
        adapters[name] = a;
        return true;
      }),
      useAdapter: safe(function (name) {
        if (!own(adapters, name)) return false;
        if (started && adapter && adapter.stop) { try { adapter.stop(); } catch (_) {} }
        discardPending();
        adapterName = name; adapter = adapters[name];
        started = false; isReady = false; failed = false; queue = [];
        start();
        return true;
      }),
      status: safe(function () {
        return { level: level(config), configured: configured(), optedOut: optedOut(), browserSignal: browserOptOut(), provider: adapterName };
      }),
      setOptOut: safe(function (value) {
        var saved = true;
        if (value) {
          memoryOptOut = true;
          saved = set('localStorage', OPT_OUT, '1');
          disable();
          current = null;
        } else {
          memoryOptOut = false;
          remove('localStorage', OPT_OUT);
          if (get('localStorage', OPT_OUT) === '1') saved = false;
          reenable();
        }
        return saved;
      })
    };

    if (auto) {
      try { appOpen(); } catch (_) {}
    }
    return api;
  }

  return { create: create, sanitize: sanitize, posthogAdapter: posthogAdapter };

}));
