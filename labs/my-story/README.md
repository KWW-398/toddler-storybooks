# My Story Maker · 我的小故事 (Labs prototype)

A parent enters a favorite toy or animal, a place from today, a word the child is learning,
and optionally a nickname. The page builds a 7-screen story (cover + 5 pages + The end) from
five story shapes (adventure, lost, picnic, bedtime, surprise), with 1–2 simple English
sentences per page and a Traditional Chinese translation for the parent.

- Stories are generated locally by `stories.js`. Full analytics sends the typed toy, place and word and the generated bilingual story, with the nickname replaced by Friend / 小朋友. See `shared/ANALYTICS.md`.
- Pictures are SVG scenes drawn in `scenes.js` (place backgrounds, a generic child character, toy emoji, a word card).
- Narration uses the browser's speechSynthesis (en-US, rate 0.8). "Read to me" reads each page and turns it automatically.
- Saved stories live in localStorage under `tsb-my-stories-v1` ("My stories" list, up to 30).
- Parents can type English or common Traditional Chinese words (e.g. 水豚, 夜市, 跳). If a term is missing from the built-in vocabulary, the form asks for English before making the story. Both versions are saved together in this browser. Older stories with missing translations open in the form for correction.
