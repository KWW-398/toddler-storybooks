# Usage analytics

## Parent feedback exception

`feedback/` loads no analytics scripts. The shared analytics entry point detects its same-origin reader frame before initializing any adapter. The frame forwards only selected, validated navigation, settings and practice signals to the local recorder. There is no PostHog capture, replay, speech text forwarding or change to analytics preferences in this mode. The parent recorder keeps time, fixed control labels and catalog titles alongside locally recorded audio. Keep new controls on an explicit allowlist in `feedback/usage.js`. Never forward whole reader payloads or user-entered content. Verify with `node --test shared/feedback-usage.test.cjs` and the browser checks in the README.

## Regular browsing

Set `level` in `shared/analytics-config.js` and reload. This static site needs no build. Use only the public project key. A blank key, `off`, the parent switch at `/privacy/`, Do Not Track or Global Privacy Control prevents SDK loading. Opting out also stops active capture. An invalid level disables collection.

## Basic events

`basic` keeps these events across the site. Each carries a fixed `page_id` plus `story_id` and `story_page` where applicable. Reader pages and episode steps start at 1.

- `app_open` once per tab session, `shelf_view` by collection and `page_open` / `page_close` per visible interval. Sum page-close `elapsed_ms` for visible time.
- `story_open` with format, `page_view`, `page_turn` with from/to pages, direction and method (voice, tap, key or automatic), `narration_choice` and `voice_switch`.
- `story_complete` and `story_exit` with last page and cumulative visible time. Exit includes `completed`. A backgrounded reader can return, so use its latest exit for drop-off and avoid summing cumulative times.

## Extra events in full mode

- `voice_start` gives target, synonyms, choices and each choice's synonyms. Join `voice_result`, `voice_mic` and `voice_turn` by `turn_id` within a document. Results cover each changed interim/final row, every alternative's rank, text and confidence (null if unavailable). Mic fields cover permission and error codes. The terminal event includes try, match type, score, outcome (matched, sound-attempt, parent, modeled, skipped), elapsed time, first sound from listening start, RMS and noise floor when available.
- `parent_override`, `retry_attempt`, `retry_pass` and `garden_growth` measure help, attempts and successful growth. `speech_result` and `mic_error` cover standalone command and fallback recognizers. `episode_step`, `video_progress` and `settings_change` cover progress and controls.
- `song_session`, `song_blank`, `gesture`, `show_me`, `video_checkpoint` and `my_voice` report actions and relevant targets, outcomes, timings or fallback reasons. A gesture miss marks a hint. `my_story` sends the vocabulary indices, the toy, place and word the parent typed (`toy_input`, `place_input`, `word_input` and `*_en_input`), the resolved terms and the generated bilingual story, with the nickname replaced by Friend / 小朋友. Vocabulary indices start at 0, with -1 for custom entries.
- `page_open` adds browser, OS, device, screen, viewport, language and standalone status. `load_performance` uses navigation and paint timings. `js_error` reports up to 20 errors or unhandled rejections per document, with exception class and source position where available. Messages and stacks are excluded.
- PostHog click autocapture keeps element structure. Session replay masks text and inputs, blocks media, embedded players, canvases and sensitive controls, and excludes console and network content.

## Privacy and delivery

Only PostHog's anonymous browser ID links visits. Recognized speech text and alternatives are logged as recognized (lower-cased, trimmed, capped at 200 characters), so misses can be studied. Email addresses, web links, IP addresses and phone-like digit runs are masked as `[email]`, `[link]`, `[ip]` and `[number]`. My Story logs the parent's typed toy, place and word and the generated story, but never the nickname, which is replaced by Friend / 小朋友. Analytics never takes audio, video or pictures. Browser speech services are separate. Parent narration stays on the device.

Before deploying to PostHog US project 856407, enable **Discard client IP data** and turn off the **GeoIP** transformation. The connection still exposes the source address to the service. Enable web session replay and click autocapture, choose sampling, keep input masking on, and leave canvas, console and network recording off.

The SDK loads asynchronously. Events use a bounded in-memory queue and SDK batching, with best-effort beacons on exit. Blocked scripts, offline use or fast exits can lose events. New pages should load the two deferred scripts in config-first order. Register fixed route labels in `shared/analytics.js` or they appear as `other`.

Run the suite from the repository root with `node --test $(find . -name '*.test.cjs' | sort)`.
