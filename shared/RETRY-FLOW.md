# RetryFlow: toddler retry flow for spoken words (prototype)

`shared/retry-flow.js` (+ `shared/retry-flow.css`) asks a child to say ONE known word and makes sure they
never get stuck. Demo: `/retry-demo/` (linked as "Labs" at the bottom of the bookshelf).

Audience: English stories for Taiwanese families. Children are Mandarin-L1 toddlers learning English,
so the matcher tolerates both toddler speech and common Mandarin-L1 English patterns.

## API

```html
<link rel="stylesheet" href="../shared/retry-flow.css">
<script src="../shared/retry-flow.js"></script>
```

```js
const c = RetryFlow.ask({
  target: 'banana',                       // the one word expected now
  synonyms: [],                           // optional extra accepted answers (any language)
  modelText: 'ba... naa... na. Banana!',  // what the voice says when modelling the word
  promptText: 'Can you say banana?',
  onState(s)  { /* s.phase: prompting | listening | modeling | success | final-model; s.tryNumber, s.threshold, s.message */ },
  onResult(r) { /* { passed, outcome, reason, tries, bestScore, bestTranscript } */ },
  onDebug(e)  {}, onVadLevel(l) {},
});
await c.promise;   // same object passed to onResult for completed turns
c.cancel(); c.skip();                       // e.g. hidden grown-up "skip" key
c.simulateRecognition(['nana'], true);      // test hooks
c.simulateVad({ durationMs: 400 });
```

Must be called from a user gesture the first time (mic permission, audio unlock).
Other exports: `scoreAttempt(alternatives, target, synonyms)`, `getThresholdForTry(n, settings)`,
`loadSettings()/saveSettings()`, `speakText()`, `createVadMonitor()`, `getCapabilities()`, `setEnrollmentProvider()`.

## How it decides

1. **Scoring, no open transcription.** Every SpeechRecognition alternative (maxAlternatives 5, interim results
   included) is compared with the single target: normalized edit distance, a toddler/Mandarin-L1 phonetic key,
   prefix/suffix syllable fragments ("ba", "bana", "nana" for banana), and a retry with an epenthetic final
   vowel removed ("bookuh" -> "book"). The phonetic key: r/l -> w (covers r/l swaps and toddler gliding),
   v -> w, th -> d/f/s, sh/ch -> s, k/c/q unification, cluster reduction ("kween", "keen" for clean), and
   final-consonant drop ("cah", "ca" for car/cat). Score is 0..1.
2. **Voice activity (local).** The detector calibrates on ambient audio, then looks for a fresh
   rise, a changing envelope and a release. Steady plateaus update the noise floor. Ordinary
   attempts need `vadMinMs` (250 ms by default). A short, loud burst can count even when
   clipping flattens the middle. Actual speech on TV can still sound like an answer.
   The detector is muted during app speech and for a 350 ms tail.
3. **Ladder.** Try 1 needs the strictness threshold (Strict 0.78, Normal 0.62, Loose 0.45). A miss or silence
   gets warm encouragement, a slow modelled word via speechSynthesis (en-US), and a looser threshold. On the final
   try (default 3) any real voice attempt passes ("Great trying! Banana!"). If the child stays silent, the app
   models the word once more and continues.
4. **Parent settings** (gear icon or long-press on the title): strictness, tries, VAD sensitivity, minimum voice
   length, wait time, TTS voice and speed, debug view (heard alternatives, scores, mic level). Saved in
   localStorage key `tsb_retry_flow_settings_v1`.

## Privacy

No audio is recorded, stored or uploaded by this code. VAD and scoring run in the browser and only keep
numbers (loudness). Caveat: the browser's speech recognizer is not ours. Chrome's Web Speech API sends audio to
Google's servers; Safari uses Apple's speech service (on-device on some newer devices). For a commercial version,
consider an on-device recognizer (e.g. a small WASM keyword model) so nothing leaves the device.

## Enrollment hook (not implemented)

```js
RetryFlow.setEnrollmentProvider({
  hasTemplates(childId, word) { return false; },               // parent recorded 10-20 references?
  async scoreAudioFeatures(childId, word, audioStats) { return { score: 0.0, templateCount: 0 }; }
});
RetryFlow.ask({ target: 'banana', childId: 'ko', ... });
```

When a provider is set and has templates for the child + word, each voice attempt is also scored against those
templates (e.g. MFCC + DTW), and a score above the current try's threshold passes. To implement, the VAD would
also need to hand over the features of the attempt (`audioStats`); today it passes only duration and loudness.

## Tests

- `node shared/retry-flow.test.cjs`: scoring table (toddler variants, Mandarin-L1 patterns, unrelated words that
  must fail Strict and Normal), thresholds, and the ladder through the simulate hooks.
- `python3 shared/retry-flow.headless_check.py`: headless Chrome with a fake mic. Checks no console errors,
  real-mode start, settings persistence, the ladder via `/retry-demo/?test=1`, and the bookshelf Labs link.

## Limits

- Toddler speech recognition is inherently poor: general recognizers are trained on adult speech, and 2-3 year
  olds are often unintelligible to them. That is why the ladder ends on "any real voice attempt passes"; treat the
  score as encouragement, not assessment.
- Loose matching accepts near neighbours ("right" for "light", "free" for "three") by design.
- iOS / iPadOS Safari: `webkitSpeechRecognition` exists from Safari 14.1, needs Siri / Dictation enabled, and asks
  for both microphone and speech-recognition permission. It is unreliable or missing when the site is opened from
  a Home Screen icon (standalone), so open the page in Safari itself. Safari asks for the microphone again on each
  visit unless the site's setting is "Allow". Using getUserMedia while recognition runs can fail or route audio to
  the quiet earpiece speaker; if VAD fails the ladder still works on recognition and timeouts.
  speechSynthesis must start from a tap, and voices load late (pick one in settings after first use).
- Firefox has no SpeechRecognition: only VAD works, so children pass on the final try by voice.

## What Can Momo Do?

After each page is read, the book asks for the next action. The child can still say any other action,
or "next", "back", "again" or "home". A bunny indicator moves with the child's voice.
Parent override: press Enter, or double-tap the small check mark in the top-right corner.
Test: `python3 books/what-can-momo-do/momo.headless_check.py`.

## All voice stories

The same listener is used by the other action-word books, The Vehicle Trip's choices, the Talk Together
books, Bunny's Picnic Rescue, the Woodland read-together books and Miss Sunny. `shared/story-voice.js`
provides the shared listening indicator and parent override. Pages that only listen for page-turn commands
show the volume indicator but do not use the retry ladder.
Test: `python3 shared/story-voice.headless_check.py`.

### Turn results and time limits

Use `outcome` for progress. Only `matched` and `sound-attempt` grow the garden.
`parent`, `modeled` and `skipped` also let play continue. A cancellation keeps
`reason: "cancelled"` and is excluded from practice history. Existing `reason`
values are still available. The garden switch controls the local history of the
last 200 outcomes (time, try count and outcome) and 2,000 practice rows (also
including the target or chosen word). Reset removes both. Local practice history excludes transcripts.
In full analytics mode, recognized lesson phrases and numeric scores are sent
to PostHog separately. See [usage analytics](ANALYTICS.md) for masking and opt-out.

A pending microphone prompt offers a skip button after 800 ms. Pages already
showing that control can pass `hasSkipButton: true`. The default `micTimeoutMs`
is 6,000. A late permission grant is immediately released. Optional
`turnTimeoutMs` bounds waiting across all tries, including hints and permission.
