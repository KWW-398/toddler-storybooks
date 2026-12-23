# Storybooks · 故事書

Voice-controlled read-along picture books for a toddler, as a static site on GitHub Pages.
Plain HTML, CSS and JavaScript, no build step.

- Shelf: `index.html` lists the books from `books.js`.
- Each book lives in `books/<book-id>/` and uses the shared reader in `assets/reader.js` and `assets/reader.css`.
- Each book has its own `book.js` that sets `window.BOOK`. Each page can carry `text`, the English words spoken on that page; the Always-listening mode uses it so the narration itself doesn't trigger a command.
- Two voice modes: **Voice** listens only after each page finishes reading; **Always listening 一直聽** listens all the time and acts on interim results, interrupting the narration. Add `?debug=1` to a book URL to see what the recognizer heard.

## Using a book

Tap **▶ Start 開始**. Each page reads itself aloud when it turns.
Turn pages with the big arrows, a swipe, or the keyboard arrow keys. **🔁 Again** re-reads the page.
**Mama 媽媽 / Papa 爸爸** switches the voice and re-reads the current page.
Tap **🎤 Voice off** to turn on voice control and allow the microphone.
When the pulsing green mic shows "Listening…", say **"next page"** (or "next", "forward") to go forward,
or **"previous page"** (or "back", "go back") to go back. The mic pauses while the page is being read.
Works best in landscape. On iPad or Android, "Add to Home Screen" opens it full-screen.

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
