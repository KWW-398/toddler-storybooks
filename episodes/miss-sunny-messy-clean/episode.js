// Episode data for "Miss Sunny: Messy and Clean". Future episodes are just a new data file like this one.
//
// steps run in order:
//   { type: "clip", clip: "<id>" }                  play a clip
//   { type: "checkpoint", ... }                    pause on the last frame and listen for an answer
//   { type: "end" }                                show the end screen
// A checkpoint: answers = accepted answers, others = the other choice's answers (never accepted here).
//   English answers match whole words, case-insensitive. Chinese answers match as substrings.
//   praise plays after a correct answer; hint plays after a miss, then it listens again;
//   model plays if the second try also misses, then the episode continues (never stuck).
window.EPISODE = {
  id: "miss-sunny-messy-clean",
  title: "Miss Sunny: Messy and Clean",
  titleZh: "Sunny 老師：亂亂和乾淨",
  poster: "img/poster.webp",
  listenMs: 8000,          // how long to listen for an answer
  clips: {
    m1_messy_q: "video/m1_messy_q.mp4",
    m1_praise:  "video/m1_praise.mp4",
    m1_hint:    "video/m1_hint.mp4",
    m1_model:   "video/m1_model.mp4",
    m2_cleanup: "video/m2_cleanup.mp4",
    m2_clean_q: "video/m2_clean_q.mp4",
    m2_praise:  "video/m2_praise.mp4",
    m2_hint:    "video/m2_hint.mp4",
    m2_model:   "video/m2_model.mp4",
    m3_bye:     "video/m3_bye.mp4"
  },
  steps: [
    { type: "clip", clip: "m1_messy_q" },
    { type: "checkpoint", id: "cp1", answer: "messy", answerZh: "亂亂",
      question: "Is the table messy or clean?", questionZh: "亂亂的還是乾淨的？",
      answers: ["messy", "mess", "messi", "meshy", "messie", "亂", "亂亂", "亂七八糟", "很亂"],
      others:  ["clean", "cwean", "kleen", "cleen", "clin", "tidy", "乾淨", "整齊", "乾乾淨淨", "收好了"],
      praise: "m1_praise", hint: "m1_hint", model: "m1_model" },
    { type: "clip", clip: "m2_cleanup" },
    { type: "clip", clip: "m2_clean_q" },
    { type: "checkpoint", id: "cp2", answer: "clean", answerZh: "乾淨",
      question: "Now, is the table messy or clean?", questionZh: "現在是亂亂的還是乾淨的？",
      answers: ["clean", "cwean", "kleen", "cleen", "clin", "tidy", "乾淨", "整齊", "乾乾淨淨", "收好了"],
      others:  ["messy", "mess", "messi", "meshy", "messie", "亂", "亂亂", "亂七八糟", "很亂"],
      praise: "m2_praise", hint: "m2_hint", model: "m2_model" },
    { type: "clip", clip: "m3_bye" },
    { type: "end" }
  ]
};
