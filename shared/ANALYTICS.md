# Anonymous usage analytics

Configuration is in `shared/analytics-config.js`. Only the public PostHog project key belongs there.
Leave `POSTHOG_KEY` empty to disable analytics. Parents can opt out at `privacy/`.

`window.Analytics.track(event, props)` accepts only the events and values listed in
`shared/analytics.js`. To add another provider, implement an adapter with
`enabled(config)`, `start(config, bridge)`, `send(event, props, options)`, and optional `stop()`,
then call `Analytics.registerAdapter(name, adapter)` and `Analytics.useAdapter(name)`.
The bridge provides `ready()`, `failed()`, `allowed()`, and `id()`.

- `app_open`: once per browser tab session.
- `shelf_view {shelf}`: main bookshelf or a collection.
- `story_open {story_id, format}`: format is `video`, `picture`, or `episode`; sent when reading starts.
- `page_view {story_id, page}`: pages and episode steps are numbered from 1.
- `story_complete {story_id}`: reaching the last page of a standard book, the ending of a branching book,
  or the end screen of another reader or an episode.
- `story_exit {story_id, last_page, seconds}`: when the page is hidden or closed. `seconds` is the
  cumulative visible time since the story started. If the reader returns and leaves again, another exit is sent.
- `voice_switch {story_id, voice}`: Mama, Papa, Grok, ElevenLabs, or Original.
- `video_progress {story_id, page, pct}`: 25, 50, 75, 100; once per quartile for each video in a reading.
- `retry_attempt {word, try, passed, score}` and `retry_pass {word, pass_try}`: only the word the site asked for.
  Miss Sunny has no numeric score, so it sends 1 for a correct answer and 0 for a timeout.
- `settings_change {key, value}`: allowed settings only.

When adding a new story, include the two analytics scripts and add its ID to `STORIES` in `shared/analytics.js`.

PostHog project settings: discard client IP data and turn off the GeoIP transformation.
The browser's `ip: false` option is deprecated and does not itself discard IP addresses.

Tests:

```sh
node shared/analytics.test.cjs
python3 shared/analytics.headless_check.py
node shared/retry-flow.test.cjs
```
