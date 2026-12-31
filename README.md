# Storybooks · 故事書

Voice-controlled read-along picture books for a toddler, as a static site on GitHub Pages.
Plain HTML, CSS and JavaScript, no build step.

- Shelf: `index.html` lists the books from `books.js`.
- Each book lives in `books/<book-id>/` and uses the shared reader in `assets/reader.js` and `assets/reader.css`.
- Each book has its own `book.js` that sets `window.BOOK`. Each page can carry `text`, the English words spoken on that page; the Always-listening mode uses it so the narration itself doesn't trigger a command.
- Two voice modes: **Voice** listens only after each page finishes reading; **Always listening 一直聽** listens all the time and acts on interim results, interrupting the narration. Add `?debug=1` to a book URL to see what the recognizer heard.

## Parent feedback

Open **Parent feedback** under the collections or visit [feedback/](feedback/). Create a passphrase on a private device. Unlocking alone never starts the microphone. Confirm that you have permission from everyone present, then choose **Start recording** for each session. This opens the bookshelf under a recording bar. Speak as you read and tap **Mark idea** to flag a moment. The voice command buttons control recognition independently.

Select **Stop** and wait for the save message before leaving. Hiding the tab or losing the microphone ends the session. A browser crash, sudden close or device shutdown can lose unsaved audio. Use the timeline to hear a few seconds before an action. Compare time, backward turns, replay taps and ideas under **Usage by story**. Download one recording and its matching JSON or choose **Export all** for a ZIP. Event offsets are in milliseconds from recording start. The files are unencrypted and may contain children's voices. Keep them out of source control.

Recordings and timelines are encrypted in IndexedDB for the current browser and site origin. The library does not sync between devices or between GitHub Pages and Vercel. It removes sessions over 30 days old when opened. The passphrase cannot be recovered. Lock after review. Resetting the passphrase erases the library.

The private Windows reader can save recordings to a personal OneDrive folder. Its local server supplies a write token at runtime. On the PC, previously uncopied sessions are copied after unlocking. OneDrive syncs the folder separately. Folder copies can be opened without a passphrase and must be deleted separately.

### Paired tablets

The website has no preconfigured destination. On a configured PC, open **Pair tablet** in the private reader. Connect both devices to the same private Tailscale network and scan the single-use code within ten minutes. Check the address, unlock or create the library on the tablet, then choose **Connect tablet**. Use the same browser and site on subsequent visits. Check for **OneDrive auto-save is on** before recording.

Each session still requires permission. Keep the PC awake and the private reader running. New paired sessions send audio and a matching timeline by HTTPS to the PC. Browser-only sessions and pending copies belonging to an earlier pairing stay local. An interrupted copy retries on unlock and when connectivity returns while the library is open. A receipt prevents repeated copies. The tablet stores the write credential encrypted with the library passphrase. Disconnect in the browser or revoke from the PC. The private receiver, its address and credentials are not bundled in this site.

The recorder uses the microphone and mixes in supported built-in narration where possible. Device speech synthesis and unsupported media may only be heard through the microphone. There is no system audio capture. All 22 shelf titles work inside the recorder. Camera and third-party player prototypes stay outside it. The recorder omits PostHog and uses a limited local timeline instead. The browser may still use an online speech service for voice commands.

For browser checks, make Playwright available to Node and run `node feedback/session.check.cjs` and `node feedback/store.check.cjs`. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. Both checks use local routes and synthetic data.

## Using a book

Tap **▶ Start 開始** to open a page-turning story with **Always listening 一直聽**. Allow microphone access if prompted. Your browser may process speech online. Choose **No mic 不開麥克風** to start without voice control. Browsers without speech recognition offer a single Start button.

Say **“next”**, **“next page”**, or **“forward”** to go forward. Say **“back”**, **“go back”**, or **“previous page”** to go back. You can also swipe or use the arrow keys. Narrated pages play automatically.

To jump to a page, say **“first page”**, **“go back to the first page”**, **“second page”**, **“page three”** or **“last page”**. The first reading screen counts as page 1, including the cover when it appears in the story. In Bunny’s Picnic Rescue, follow the numbers shown for the selected mode or chapter. In The Vehicle Trip, each dot counts as a page, including alternate scenes. A request outside the page range leaves the current page in place.

Say **“again”** to replay the current page without changing your place, or **“home”** to stop playback and listening and return to the bookshelf. Say either word by itself. If the narrator says the same word on that page, wait a second after the narration ends. For pages with text but no recording, “again” uses the device’s English voice when available. Image-only parent notes have no narration.

Stories open in the normal view with controls visible. Use the full-screen button to enter full screen. Tap the middle of the picture, use the same button, or press Escape to leave full screen; the view changes only when you choose. Tap **Always listening** to turn the microphone off, or **Voice 語音** to listen only after narration. **Again** replays the page. **Mama 媽媽** and **Papa 爸爸** switch narrators where available.

Use landscape orientation. You can also add the bookshelf to the home screen on your iPad or Android device.

## Adding a book

1. Create `books/<book-id>/` with `img/`, `audio/female/` and `audio/male/`.
2. Put the page images in `img/` as WebP about 1400 px wide, named `page00.webp` (cover), `page01.webp`, and so on.
   Example conversion: `python3 -c "from PIL import Image; im=Image.open('page_01.png').convert('RGB'); im.resize((1400, round(im.height*1400/im.width))).save('page01.webp','WEBP',quality=82)"`
3. Put the per-page mp3s in `audio/female/` and `audio/male/` as `page00.mp3`, `page01.mp3`, ...
4. Copy `index.html` from an existing book folder and change its `<title>`.
5. Copy `book.js` from an existing book and edit it. One entry per page, in order, with `text` set to the page's spoken English (from the book's audio script).
   Pages without audio (for example a parents' page) just have `{ image: "img/pageNN.webp" }`.
6. Add an entry to `books.js` with the title, Chinese title, cover path and folder link.
7. Commit and push to `main`. GitHub Pages redeploys automatically.

## Local preview

`python3 -m http.server 8765` in this folder, then open http://localhost:8765/.
Speech recognition needs https (or localhost) and works in Chrome/Edge and Safari 14.1+; it cannot be tested headless.

## Verb book: What Can Momo Do? · 茉茉會做什麼？

`books/what-can-momo-do/` adds a `verbs` list to its `book.js`. Only a book that defines `verbs` gets the verb commands and the row of verb buttons.
Saying a verb (or a close form such as "jumping", "sleepy", "sit down") shows that verb's page and plays its sentence.
Saying the same verb again after the page has finished reading repeats the sentence. In Always-listening mode the page's own
narration is ignored while it plays and for 1 s after it ends. "Next" and "back" still turn pages.

## Talk together

The three "Talk together" shelf entries use the companion reader under `assets/talk/`. Each has a separate page and cover in `books/`. The other books use the original reader.

* Choose **Start with voice** and grant mic permission, or **Read & tap** to use just the buttons. The speaker toggles narration. The mic is opt-in and pauses while the characters speak.
* Wait for **Listening** before answering. Say **“again”** to repeat the scene or **“home”** to return to the bookshelf. You can also say one option, a short English phrase, “replay”, “go back”, “start over” or “mic off”. The current page stays put after silence or a missed choice. Use the choices at any time. With voice on, the last scene listens for commands for up to 15 seconds after the final line, then turns the mic off.
* Duck is a part for the grown-up. The storyteller describes the scene aloud and the grown-up can read the displayed Duck lines. Bear and Little Rabbit have recorded dialogue. The info button shows a tip for the current turn and an optional manual microphone pause for Duck’s lines.
* The browser supplies speech recognition and may use an online service. Outside Parent feedback, full analytics may send recognized text to PostHog as described in the [privacy notice](privacy/). Where recognition is unavailable the buttons still work. Use HTTPS or localhost for testing.

Story data and branch targets are in `stories.js`. Original vector art is in `cast.js`, `scenes.js` and `rest.js`. The captions and audio file map are in `recordings.js`. To check reply matching and walk all branches, run `node assets/talk/matcher.test.cjs` from the project root. Use `python3 -m http.server 8765` and open http://localhost:8765/ to test audio playback in a browser.

## Miss Sunny episodes (voice checkpoints) · Sunny 老師

`episodes/miss-sunny-messy-clean/` is a Ms Rachel–style show episode: a live-action teacher asks KO a question, the video pauses on its last frame, and it continues only after he answers out loud.

- `episode.js` holds the whole episode as data (`window.EPISODE`): the clip list and the `steps` (`clip`, `checkpoint`, `end`). A checkpoint lists its accepted `answers`, the other choice's words (`others`, never accepted there), the question with Traditional Chinese support text, and its `praise`, `hint` and `model` clips. A new episode is a new folder with a new `episode.js` and the same `index.html`, `player.js` and `player.css`.
- `player.js` runs the flow. At a checkpoint the mic opens only after the question clip ends. It listens for about 8 s, alternating en-US and zh-TW recognition with up to 5 alternatives. A correct answer plays praise and continues. No answer or a wrong answer plays the hint and listens again, and a second miss plays the model answer and continues, so it never gets stuck. English answers match whole words, Chinese answers match as substrings after simplified-to-traditional normalization. A sentence that contains both choices with "or" or 還是 (an echo of the question) is never accepted.
- Grown-up keys: **Space** or **Enter** (also the remote's Play/Select) counts as a correct answer. **Right arrow** (also Fast-forward, Next track, Page Down) skips ahead. **D** shows what the recognizer heard. Add `?debug=1` to open with that panel.
- Test parameters: `?rate=4` plays clips faster, `?listen=3` shortens the listening window, and `window.__simulateHeard('messy')` and `window.__episodeState()` drive and inspect the flow.
- `prepare-clips.sh [source-folder]` rebuilds every clip from the source folder (default `/workspace/rachel-style/mini/videos`, `*_alt.mp4` ignored). It trims dead air to 1 s after the last word (m2_cleanup is kept whole), normalizes loudness to −16 LUFS, scales to 1280×720 H.264 with faststart, and writes `available.json`. The player shows a short "clip not ready" card for any clip that is not listed.
- Voice answers need Chrome or Edge (or Safari 14.1+) over HTTPS, with an internet connection, because the browser's speech service runs online.
