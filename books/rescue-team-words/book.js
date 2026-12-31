// Data for this book. Paths are relative to this folder.
// "verbs" turns on the phrase commands and the phrase buttons in the shared reader (same mechanism as What Can Momo Do?).
// Each phrase page plays a short video.
// Voice choice: "Grok Imagine voice" (default, the video's own English voice), Mama, Papa (edge-tts recordings).
window.BOOK = {
  id: "rescue-team-words",
  title: "Rescue Team Words",
  titleZh: "救援隊的詞語",
  pages: [
    { text: "Here comes the rescue team! Say a phrase, and watch them go!", image: "img/page00.webp", audio: { female: "audio/female/page00.mp3", male: "audio/male/page00.mp3" } },
    { verb: "flying high", video: "video/flying_high.mp4", text: "The airplane is flying high, high, high!", image: "img/page01.webp", audio: { female: "audio/female/page01.mp3", male: "audio/male/page01.mp3" } },
    { verb: "way up high in the sky", video: "video/way_up_high.mp4", text: "Look up! The helicopter is way up high in the sky.", image: "img/page02.webp", audio: { female: "audio/female/page02.mp3", male: "audio/male/page02.mp3" } },
    { verb: "brave", video: "video/brave.mp4", text: "The fire truck is brave. It is not scared!", image: "img/page03.webp", audio: { female: "audio/female/page03.mp3", male: "audio/male/page03.mp3" } },
    { verb: "strong", video: "video/strong.mp4?v=rescue-strong-bear1", text: "The log is so heavy. The fire truck is strong!", image: "img/page04.webp?v=rescue-strong-bear1", audio: { female: "audio/female/page04.mp3", male: "audio/male/page04.mp3" } },
    { verb: "smart", video: "video/smart.mp4?v=rescue-smart-kitten1", text: "The kitten is smart. It found a way!", image: "img/page05.webp?v=rescue-smart-kitten1", audio: { female: "audio/female/page05.mp3?v=rescue-smart-kitten1", male: "audio/male/page05.mp3?v=rescue-smart-kitten1" } },
    { verb: "friendly", video: "video/friendly.mp4", text: "The ambulance is friendly. Hello, kitten! Let's play!", image: "img/page06.webp", audio: { female: "audio/female/page06.mp3", male: "audio/male/page06.mp3" } },
    { verb: "here to help", video: "video/here_to_help.mp4", text: "Don't worry, little duckling. The police car is here to help.", image: "img/page07.webp", audio: { female: "audio/female/page07.mp3", male: "audio/male/page07.mp3" } },
    { verb: "on the way", video: "video/on_the_way.mp4", text: "Help is coming! The ambulance is on the way!", image: "img/page08.webp", audio: { female: "audio/female/page08.mp3", male: "audio/male/page08.mp3" } },
    { verb: "save the day", video: "video/save_the_day.mp4", text: "Hooray! The rescue team saves the day!", image: "img/page09.webp", audio: { female: "audio/female/page09.mp3", male: "audio/male/page09.mp3" } }
  ],
  verbs: [
    { verb: "flying high", page: 1, zh: "飛得高高", forms: "flying high|fly high|flies high|flying hi|flying highs|flying higher|fly higher" },
    { verb: "way up high in the sky", page: 2, zh: "高高在天上", forms: "way up high in the sky|way up high|up high in the sky|high in the sky|up high|way up high in sky|way up high in the skies" },
    { verb: "brave", page: 3, zh: "勇敢", forms: "brave|braves|bravely|braver" },
    { verb: "strong", page: 4, zh: "強壯", forms: "strong|stronger|strongly" },
    { verb: "smart", page: 5, zh: "聰明", forms: "smart|smarter|smarts" },
    { verb: "friendly", page: 6, zh: "友善", forms: "friendly|friend|friends|friendliest" },
    { verb: "here to help", page: 7, zh: "來幫忙", forms: "here to help|here to helps|come to help|comes to help|here help|to help" },
    { verb: "on the way", page: 8, zh: "在路上", forms: "on the way|on the ways|on way|on their way|on its way" },
    { verb: "save the day", page: 9, zh: "解救大家", forms: "save the day|saves the day|saved the day|saving the day|save the days|save day" }
  ]
};
