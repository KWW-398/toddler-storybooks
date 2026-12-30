// Data for this book. Paths are relative to this folder.
// "verbs" turns on the word commands and the word buttons in the shared reader (same mechanism as Rescue Team Words).
// An all-animal book of words from the Robocar Poli theme song. Each word page plays a short video.
// Voice choice: "Grok Imagine voice" (default, the video's own English voice), Mama, Papa (edge-tts recordings).
window.BOOK = {
  id: "animal-friends-words",
  title: "Animal Friends Words",
  titleZh: "動物朋友的詞語",
  pages: [
    { text: "Here are the animal friends! Say a word, and watch them go!", image: "img/page00.webp", audio: {"female": "audio/female/page00.mp3", "male": "audio/male/page00.mp3"} },
    { verb: "meet", video: "video/meet.mp4", text: "Bunny meets Bear. Hello! Nice to meet you!", image: "img/page01.webp", audio: {"female": "audio/female/page01.mp3", "male": "audio/male/page01.mp3"} },
    { verb: "always", video: "video/always.mp4", text: "Sunny day, rainy day, snowy day. Puppy is always there!", image: "img/page02.webp", audio: {"female": "audio/female/page02.mp3", "male": "audio/male/page02.mp3"} },
    { verb: "anywhere", video: "video/anywhere.mp4", text: "Hop, hop, hop! Bunny can hop anywhere!", image: "img/page03.webp", audio: {"female": "audio/female/page03.mp3", "male": "audio/male/page03.mp3"} },
    { verb: "through", video: "video/through.mp4", text: "Mouse runs through the log!", image: "img/page04.webp", audio: {"female": "audio/female/page04.mp3", "male": "audio/male/page04.mp3"} },
    { verb: "true", video: "video/true.mp4", text: "Is it a duck? Yes! True!", image: "img/page05.webp", audio: {"female": "audio/female/page05.mp3", "male": "audio/male/page05.mp3"} },
    { verb: "false", video: "video/false.mp4", text: "Is it a cat? No! False!", image: "img/page06.webp", audio: {"female": "audio/female/page06.mp3", "male": "audio/male/page06.mp3"} },
    { verb: "guaranteed", video: "video/guaranteed.mp4", text: "Drop the ball. It falls down, every time. Guaranteed!", image: "img/page07.webp", audio: {"female": "audio/female/page07.mp3", "male": "audio/male/page07.mp3"} },
    { verb: "amazing", video: "video/amazing.mp4", text: "Wow! Monkey is amazing!", image: "img/page08.webp", audio: {"female": "audio/female/page08.mp3", "male": "audio/male/page08.mp3"} },
    { verb: "doubt", video: "video/doubt.mp4", text: "Can I jump that far? Kitten has a doubt.", image: "img/page09.webp", audio: {"female": "audio/female/page09.mp3", "male": "audio/male/page09.mp3"} },
    { verb: "until", video: "video/until.mp4", text: "Bear sleeps until the sun comes up.", image: "img/page10.webp", audio: {"female": "audio/female/page10.mp3", "male": "audio/male/page10.mp3"} }
  ],
  verbs: [
    { verb: "meet", page: 1, zh: "遇見", forms: "meet|meets|met|meeting|nice to meet you|nice to met you|good to meet you|happy to meet you" },
    { verb: "always", page: 2, zh: "總是", forms: "always|always there|always here" },
    { verb: "anywhere", page: 3, zh: "任何地方", forms: "anywhere|any where|go anywhere|hop anywhere" },
    { verb: "through", page: 4, zh: "穿過", forms: "through|thru|go through|goes through|going through|run through|runs through|running through" },
    { verb: "true", page: 5, zh: "對", forms: "true|yes true|its true" },
    { verb: "false", page: 6, zh: "錯", forms: "false|no false|its false" },
    { verb: "guaranteed", page: 7, zh: "保證", forms: "guaranteed|guarantee|guarantees" },
    { verb: "amazing", page: 8, zh: "好厲害", forms: "amazing|amazingly|so amazing|wow amazing" },
    { verb: "doubt", page: 9, zh: "懷疑", forms: "doubt|doubts|doubting|doubtful|have a doubt|i doubt" },
    { verb: "until", page: 10, zh: "直到", forms: "until|until the sun comes up|un till" }
  ]
};
