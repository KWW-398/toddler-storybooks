# Interactive video pauses (Labs, proof of concept)

The page plays an existing video, pauses right after the person in the video asks the child a
question, shows a cue (a friendly mic plus the question in English and Traditional Chinese),
listens with the forgiving listener (`shared/retry-flow.js`), praises the child, and then
continues the video. The video already asks the question, so the page does not ask it again.

- Ms Rachel proof of concept: `labs/interactive-video/`
- Local mp4 test clip: `labs/interactive-video/?episode=test`

The Ms Rachel video is a third-party video used only as a proof of concept. It is played through
the official YouTube embed (youtube-nocookie.com) and is not downloaded or re-hosted.
It is linked only from the Labs line at the bottom of the bookshelf.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `player.css` | Page and cue styling |
| `player.js` | Checkpoint logic, cue, listening, parent keys, analytics |
| `episode-rachel.js` | Config for the YouTube proof of concept |
| `episode-test.js` | Config for the local mp4 test clip |
| `media/test.mp4` | ffmpeg-generated test clip |

## Using your own recording

1. Put the video file in `labs/interactive-video/media/`, for example `media/my-story.mp4`
   (H.264 video + AAC audio in an .mp4 plays everywhere).
2. Copy `episode-test.js` to `episode-my-story.js` and edit it:

   ```js
   window.IV_EPISODES = window.IV_EPISODES || {};
   window.IV_EPISODES['my-story'] = {
     id: 'interactive-video-test',          // analytics id (must be listed in shared/analytics.js STORIES)
     title: 'My story',
     titleZh: '我的故事',
     source: { type: 'mp4', src: 'media/my-story.mp4', start: 0 },   // end: optional stop time
     checkpoints: [
       {
         pauseAt: 12.4,                     // seconds, just after the question ends
         prompt: { en: 'What color is it?', zh: '這是什麼顏色？' },
         target: 'red',                     // the word the child should say
         synonyms: ['紅色'],                 // other accepted answers, any language
         modelText: 'Red! Red!',            // what the helper voice says on a retry
         resumeAt: 14.0                     // optional: continue from here instead of the pause point
       }
     ]
   };
   ```

3. Add `<script src="episode-my-story.js"></script>` to `index.html` before `player.js`.
4. Open `labs/interactive-video/?episode=my-story`.

To find pause times, open the video in any player and note the time just after each question.
`resumeAt` is useful when the video says the answer itself right after the question and you
would rather skip that part.

A YouTube video works the same way with
`source: { type: 'youtube', id: 'VIDEO_ID', start: seconds, end: seconds }`.
Times are seconds from the start of the YouTube video.

## Behaviour

- The current time is checked every 100 ms. A checkpoint fires once when the time reaches `pauseAt`.
- Seeking backwards re-arms later checkpoints. Seeking forwards past a checkpoint skips it.
- Listening uses `RetryFlow.ask` with `skipPrompt: true` (the video asked already) and
  `storyMode: true` (shouting counts). On misses the helper voice models the word and gets more
  lenient; by the last try any real voice attempt passes. If the child stays silent, the word is
  modelled and the video continues, so nobody gets stuck.
- The mic and meter move with the child's voice ("I hear you! 我聽到了！").
- Grown-ups: while a question waits, **Space** accepts the answer and **Right arrow** skips it.
  Double-tapping the small ✓ in the top-right corner also accepts.
- Analytics (if `shared/analytics.js` is present): `story_open` (format `episode`),
  `page_view` per question, `retry_attempt` / `retry_pass` (sent by RetryFlow), `story_complete`.

## Test

```sh
python3 labs/interactive-video/interactive.headless_check.py
```
