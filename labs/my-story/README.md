# My Story Maker · 我的小故事 (Labs prototype)

A parent enters a favorite toy or animal, a place from today, a word the child is learning,
and optionally a nickname. The page builds a 7-screen story (cover + 5 pages + The end) from
five story shapes (adventure, lost, picnic, bedtime, surprise), with 1–2 simple English
sentences per page and a Traditional Chinese translation for the parent.

- No server and no AI: stories come from a template grammar in `stories.js`. Nothing typed is sent anywhere.
- Pictures are SVG scenes drawn in `scenes.js` (place backgrounds, a generic child character, toy emoji, a word card).
- Narration uses the browser's speechSynthesis (en-US, rate 0.8). "Read to me" reads each page and turns it automatically.
- Saved stories live in localStorage under `tsb-my-stories-v1` ("My stories" list, up to 30).
- Parents can type English or common Traditional Chinese words (e.g. 小汽車, 海邊, 跳); unknown Chinese words fall back to a default and keep the parent's Chinese in the translation.
