/* Anonymous, privacy-first usage analytics. No key = silent no-op.
   Adapter interface: { enabled(config), start(config, bridge), send(event, props, options), stop(), resume(config) } */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var lib = factory();
    try { root.Analytics = lib.create(root, root.AnalyticsConfig || {}, true); }
    catch (_) {
      var noop = function () { return false; };
      root.Analytics = { track: noop, open: noop, page: noop, complete: noop, close: noop, video: noop };
    }
    // Local-only word garden: independent of analytics consent and never sent anywhere.
    root.WordGarden = { add: function (word, passTry) {
      try {
        var s = root.localStorage, off = s.getItem('wordGarden.off');
        if (off !== null && off !== '' && off !== '0' && off !== 'false') return false;
        if (typeof word !== 'string' || !word.trim()) return false;
        var list;
        try { list = JSON.parse(s.getItem('wordGarden.v1') || '[]'); } catch (_) { list = []; }
        if (!Array.isArray(list)) list = [];
        list.push({ word: word.trim().slice(0, 100), pass_try: typeof passTry === 'number' && passTry >= 1 ? passTry : 1, t: Date.now() });
        s.setItem('wordGarden.v1', JSON.stringify(list));
        try { root.dispatchEvent(new root.Event('wordgardenchange')); } catch (_) {}
        return true;
      } catch (_) { return false; }
    } };
    var analyticsTrack = root.Analytics.track;
    root.Analytics.track = function (event, props) {
      if (event === 'retry_pass' && props) root.WordGarden.add(props.word, props.pass_try);
      return analyticsTrack.apply(this, arguments);
    };
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var OPT_OUT = 'tsb_analytics_opt_out';
  var ID_KEY = 'tsb_analytics_id';
  var SESSION_KEY = 'tsb_analytics_opened';
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var STORIES = [
    'animal-friends-words', 'brush-brush-sparkle', 'bunnys-picnic-rescue', 'is-this-my-hat',
    'knock-knock-good-night', 'little-rocket', 'mix-the-colors', 'please-and-thank-you',
    'rescue-team-words', 'the-vehicle-trip', 'toys-go-home', 'wait-for-duck', 'what-can-momo-do',
    'where-does-the-sun-go-at-night', 'why-does-the-moon-change', 'woodland',
    'woodland-picnic', 'woodland-care', 'woodland-build', 'woodland-hide', 'woodland-bed', 'woodland-play',
    'miss-sunny-messy-clean',
    'interactive-video-rachel', 'interactive-video-test'
  ];
  var SHELVES = ['home', 'all-books', 'miss-sunny', 'poli-vocabulary', 'talk-together', 'everyday-english', 'explore'];
  var WORDS = ["banana", "car", "ball", "hello", "messy", "clean", "jump", "sit", "eat", "sleep", "run", "clap", "wave", "drink", "hug", "dance", "meet", "always", "anywhere", "through", "true", "false", "guaranteed", "amazing", "doubt", "until", "flying high", "way up high in the sky", "brave", "strong", "smart", "friendly", "here to help", "on the way", "save the day", "train", "rocket", "airplane", "beach", "park", "help!", "high!", "three!", "i need help.", "go!", "i need help!", "push!", "fox!", "i want water.", "bye-bye!", "thank you!", "bird!", "bear!", "mouse!", "water!", "i want to drink water.", "ready!", "i’m hungry!", "an apple, please.", "a banana, please.", "come sit with me!", "hop, hop!", "are you okay?", "it hurts.", "my foot!", "i feel better.", "it still hurts.", "up high!", "put it down.", "under the bench!", "in the basket!", "here i am!", "i’m tired.", "in the basket.", "my teeth!", "under the pillow!", "turn it off.", "good night.", "my turn, please!", "your turn!", "yes, come play!", "my turn!", "start", "arrive", "enter", "second", "swap", "wait for duck!", "drive the train", "stop!", "toot toot!", "hop in!", "a hug first!", "pond", "bear’s house", "wait!", "another ride!", "bye!", "a boot!", "nice hat!", "on your foot!", "on the floor!", "red hat", "blue hat", "no, head!", "yes!", "up!", "on your head!", "you keep it!", "who’s there?", "come in!", "duck!", "hi, duck!", "night, duck!", "listen!", "a hug!", "a wave!", "knock, knock!", "it’s me!", "someone else!", "good night!"];

  function oneOf(list) { return function (v) { return typeof v === 'string' && list.indexOf(v) >= 0; }; }
  function num(min, max, integer) {
    return function (v) { return typeof v === 'number' && isFinite(v) && v >= min && v <= max && (!integer || Math.floor(v) === v); };
  }
  function bool(v) { return typeof v === 'boolean'; }
  var story = oneOf(STORIES), page = num(1, 200, true), tries = num(1, 20, true), word = oneOf(WORDS.concat(['other']));

  var SETTINGS = {
    strictness: oneOf(['strict', 'normal', 'loose']),
    maxTries: num(1, 5, true),
    vadSensitivity: oneOf(['low', 'medium', 'high']),
    vadMinMs: num(100, 1000),
    silenceTimeoutMs: num(0, 120000),
    ttsRate: num(0.1, 2),
    ttsVoice: oneOf(['auto', 'custom']),
    debug: bool,
    listening: oneOf(['off', 'turn', 'always', 'on']),
    sound: bool,
    chinese: bool,
    language: oneOf(['en-US', 'zh-TW']),
    subtitles: oneOf(['en', 'both', 'none']),
    narration: oneOf(['en', 'both', 'none']),
    automatic: oneOf(['yes', 'no']),
    tune: oneOf(['echo', 'off']),
    picnicMode: oneOf(['song', 'story', 'talk']),
    fullscreen: bool
  };

  // field -> [validator, required]
  var R = function (v) { return [v, true]; }, O = function (v) { return [v, false]; };
  var SCHEMA = {
    app_open: {},
    shelf_view: { shelf: O(oneOf(SHELVES)) },
    story_open: { story_id: R(story), format: R(oneOf(['video', 'picture', 'episode'])) },
    page_view: { story_id: R(story), page: R(page) },
    story_complete: { story_id: R(story) },
    story_exit: { story_id: R(story), last_page: R(page), seconds: R(num(0, 604800)) },
    voice_switch: { story_id: R(story), voice: R(oneOf(['Mama', 'Papa', 'Grok', 'ElevenLabs', 'Original'])) },
    video_progress: { story_id: R(story), page: R(page), pct: R(function (v) { return v === 25 || v === 50 || v === 75 || v === 100; }) },
    retry_attempt: { word: R(word), try: R(tries), passed: R(bool), score: R(num(0, 1)) },
    retry_pass: { word: R(word), pass_try: R(tries) },
    settings_change: { key: R(function (v) { return typeof v === 'string' && own(SETTINGS, v); }), value: R(function (v) { return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'; }) }
  };

  function sanitize(event, props) {
    try {
      if (typeof event !== 'string' || !own(SCHEMA, event)) return null;
      var spec = SCHEMA[event], out = {};
      props = props && typeof props === 'object' ? props : {};
      var keys = Object.keys(spec);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (own(props, k) && spec[k][0](props[k])) out[k] = props[k];
        else if (spec[k][1]) {
          // Unknown practice words are reduced to a generic value; nothing the child said is sent.
          if (k === 'word' && own(props, k) && typeof props[k] === 'string') out[k] = 'other';
          else return null;
        }
      }
      if (event === 'settings_change' && !SETTINGS[out.key](out.value)) return null;
      return out;
    } catch (_) { return null; }
  }

  function posthogAdapter(win) {
    var doc = win.document, key = '', loading = false, scriptFailed = false, bridge = null, cfg = null;

    function filter(data) {
      try {
        if (!data || !bridge || !bridge.allowed()) return null;
        var p = data.properties || {};
        var clean = sanitize(data.event, p);
        if (!clean) return null;
        clean.token = key;
        clean.distinct_id = bridge.id();
        clean.$process_person_profile = false;
        clean.$geoip_disable = true;
        ['$lib', '$lib_version', '$session_id', '$browser', '$os', '$device_type'].forEach(function (k) {
          if (typeof p[k] === 'string' && p[k].length <= 80) clean[k] = p[k];
        });
        var out = { event: data.event, properties: clean };
        if (data.uuid) out.uuid = data.uuid;
        if (data.timestamp) out.timestamp = data.timestamp;
        return out;
      } catch (_) { return null; }
    }

    function options(id) {
      return {
        api_host: (cfg && cfg.POSTHOG_HOST) || 'https://us.i.posthog.com',
        ui_host: 'https://us.posthog.com',
        person_profiles: 'identified_only',
        bootstrap: { distinctID: id, isIdentifiedID: false },
        persistence: 'localStorage',
        ip: false,
        disable_session_recording: true,
        enable_recording_console_log: false,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_heatmaps: false,
        enable_heatmaps: false,
        capture_dead_clicks: false,
        capture_dead_swipes: false,
        rageclick: false,
        disable_surveys: true,
        disable_surveys_automatic_display: true,
        disable_conversations: true,
        disable_product_tours: true,
        capture_exceptions: false,
        capture_performance: false,
        capture_webmcp: false,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        save_campaign_params: false,
        save_referrer: false,
        disable_capture_url_hashes: true,
        disable_scroll_properties: true,
        mask_all_text: true,
        mask_all_element_attributes: true,
        mask_personal_data_properties: true,
        respect_dnt: true,
        before_send: filter
      };
    }

    var initialized = false;
    function ready() {
      try {
        var ph = win.posthog;
        if (!ph || scriptFailed) return;
        if (!bridge.allowed()) {
          if (ph.__loaded && typeof ph.opt_out_capturing === 'function') ph.opt_out_capturing();
          initialized = !!ph.__loaded;
          return;
        }
        if (!ph.__loaded) {
          // The SDK loaded while the parent had opted out; initialize now.
          if (!Array.isArray(ph)) ph.init(key, options(bridge.id()));
          else return;
        }
        initialized = !!ph.__loaded;
        if (initialized && !ph.__tsbGuard) {
          ph.__tsbGuard = true;
          // Stop any pending ingestion requests if the parent opts out or enables a browser privacy signal.
          var blocked = function (url) {
            try {
              var u = new win.URL(String(url), win.location.href);
              var host = new win.URL((cfg && cfg.POSTHOG_HOST) || 'https://us.i.posthog.com').host;
              return u.host === host && !(bridge && bridge.allowed());
            } catch (_) { return false; }
          };
          if (typeof win.fetch === 'function') {
            var originalFetch = win.fetch;
            win.fetch = function (input, init) {
              var url = input && typeof input === 'object' && input.url ? input.url : input;
              var method = (init && init.method) || (input && input.method) || 'GET';
              if (String(method).toUpperCase() === 'POST' && blocked(url)) {
                return win.Promise.resolve(new win.Response('{"status":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
              }
              return originalFetch.apply(this, arguments);
            };
          }
          var nav = win.navigator;
          if (nav && typeof nav.sendBeacon === 'function') {
            var originalBeacon = nav.sendBeacon;
            nav.sendBeacon = function (url) {
              if (blocked(url)) return true;
              return originalBeacon.apply(this, arguments);
            };
          }
          var X = win.XMLHttpRequest;
          if (X && X.prototype) {
            var originalOpen = X.prototype.open, originalSend = X.prototype.send;
            X.prototype.open = function (method, url) {
              this.__tsbBlockedUrl = String(method).toUpperCase() === 'POST' ? url : null;
              return originalOpen.apply(this, arguments);
            };
            X.prototype.send = function () {
              if (this.__tsbBlockedUrl && blocked(this.__tsbBlockedUrl)) { this.abort(); return; }
              return originalSend.apply(this, arguments);
            };
          }
        }
        if (initialized) bridge.ready();
      } catch (_) { scriptFailed = true; if (bridge) bridge.failed(); }
    }

    return {
      enabled: function (c) { return !!(c && typeof c.POSTHOG_KEY === 'string' && c.POSTHOG_KEY.trim() && c.POSTHOG_KEY.indexOf('phx_') !== 0); },
      start: function (c, b) {
        cfg = c; bridge = b; key = c.POSTHOG_KEY.trim();
        if (loading) {
          if (initialized) { 
            var ph = win.posthog;
            if (ph && ph.has_opted_out_capturing && ph.has_opted_out_capturing()) ph.opt_in_capturing({ captureEventName: false });
            b.ready();
          } else if (win.posthog && !Array.isArray(win.posthog)) ready();
          else if (Array.isArray(win.posthog) && win.posthog._i && !win.posthog._i.length && !scriptFailed) {
            win.posthog._i.push([key, options(b.id()), 'posthog']);
          }
          return;
        }
        loading = true;
        var opts = options(b.id());
        // Official PostHog loader snippet, run only after a key exists and privacy checks pass.
        (function (document, window) {
          !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],Object.defineProperty(u,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e}}),Object.defineProperty(u.people,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(){return u.toString(1)+".people (stub)"}}),o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
        })(doc, win);
        win.posthog.init(key, opts);
        var src = opts.api_host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js";
        var scripts = doc.getElementsByTagName('script'), script = null;
        for (var i = 0; i < scripts.length; i++) if (scripts[i].src === src) script = scripts[i];
        if (script) {
          script.addEventListener('load', ready);
          script.addEventListener('error', function () {
            scriptFailed = true;
            try { b.failed(); } catch (_) {}
          });
        } else if (win.posthog && win.posthog.__loaded) ready();
      },
      send: function (event, props, o) {
        var ph = win.posthog;
        if (!ph || !ph.__loaded) return;
        // PostHog batches captures that have no extra options.
        if (o && o.beacon) ph.capture(event, Object.assign({}, props), { transport: 'sendBeacon', send_instantly: true });
        else ph.capture(event, Object.assign({}, props));
      },
      stop: function () {
        var ph = win.posthog;
        if (!ph) return;
        if (Array.isArray(ph)) {
          // SDK not loaded yet: don't initialize it while opted out.
          if (ph._i) ph._i.length = 0;
          return;
        }
        if (ph.__loaded && typeof ph.opt_out_capturing === 'function') ph.opt_out_capturing();
      }
    };
  }

  function create(win, config, auto) {
    config = config || {};
    var doc = win.document;
    var adapters = { posthog: posthogAdapter(win) };
    var adapterName = config.PROVIDER || 'posthog';
    var adapter = adapters[adapterName];
    var started = false, isReady = false, failed = false, queue = [], memoryId = null, memoryOptOut = false;
    var current = null, videos = typeof WeakMap === 'function' ? new WeakMap() : null;
    var privacyPage = /\/privacy\/(?:index\.html)?$/.test(win.location ? win.location.pathname : '');

    function now() { return Date.now(); }
    function get(store, k) { try { return win[store].getItem(k); } catch (_) { return null; } }
    function set(store, k, v) { try { win[store].setItem(k, v); return true; } catch (_) { return false; } }
    function remove(store, k) { try { win[store].removeItem(k); } catch (_) {} }

    function browserOptOut() {
      try {
        var n = win.navigator || {};
        var vals = [n.doNotTrack, win.doNotTrack, n.msDoNotTrack];
        return n.globalPrivacyControl === true || vals.some(function (v) { return v === '1' || v === 1 || v === 'yes' || v === true; });
      } catch (_) { return true; }
    }
    function optedOut() { return memoryOptOut || get('localStorage', OPT_OUT) === '1'; }
    function configured() {
      try { return !!adapter && !!adapter.enabled(config); } catch (_) { return false; }
    }
    function allowed() { return configured() && !optedOut() && !browserOptOut(); }

    function randomId() {
      try {
        var c = win.crypto;
        if (c && typeof c.randomUUID === 'function') return c.randomUUID();
        if (c && typeof c.getRandomValues === 'function') {
          var a = new Uint8Array(16); c.getRandomValues(a);
          return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
        }
      } catch (_) {}
      return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
    function id() {
      var saved = get('localStorage', ID_KEY);
      if (saved && /^[a-f0-9-]{16,64}$/i.test(saved)) return saved;
      if (!memoryId) memoryId = randomId();
      set('localStorage', ID_KEY, memoryId);
      return memoryId;
    }

    function safe(fn) {
      return function () {
        try { return fn.apply(null, arguments); } catch (_) { return false; }
      };
    }
    function swallow(result) {
      if (result && typeof result.catch === 'function') result.catch(function () {});
    }

    function deliver(item) {
      try {
        if (!allowed()) return;
        swallow(adapter.send(item.event, item.props, { beacon: item.beacon, timestamp: item.timestamp }));
      } catch (_) {}
    }

    function start() {
      if (!allowed() || failed) return;
      if (started && isReady) return;
      if (started && !isReady && adapter.__active) return;
      started = true;
      adapter.__active = true;
      try {
        adapter.start(config, {
          allowed: allowed,
          id: id,
          ready: function () {
            try {
              isReady = true;
              var pending = queue; queue = [];
              pending.forEach(deliver);
            } catch (_) {}
          },
          failed: function () { failed = true; isReady = false; queue = []; }
        });
      } catch (_) { failed = true; queue = []; }
    }

    function clearStoredIds() {
      memoryId = null;
      remove('localStorage', ID_KEY);
      remove('sessionStorage', SESSION_KEY);
      try {
        var ls = win.localStorage, doomed = [];
        var key = typeof config.POSTHOG_KEY === 'string' ? config.POSTHOG_KEY.trim() : '';
        for (var i = 0; i < ls.length; i++) {
          var k = ls.key(i);
          if (k && (key ? k.indexOf('ph_' + key) === 0 && k.indexOf('consent') < 0 : false)) doomed.push(k);
        }
        doomed.forEach(function (k) { ls.removeItem(k); });
      } catch (_) {}
    }

    function disable() {
      queue = [];
      isReady = false;
      try { if (adapter) { adapter.__active = false; if (adapter.stop) adapter.stop(); } } catch (_) {}
      clearStoredIds();
    }

    function track(event, props) {
      try {
        if (!allowed()) return false;
        if (privacyPage) return false;
        var clean = sanitize(event, props);
        if (!clean || failed) return false;
        start();
        var beacon = event === 'story_exit' || !!(doc && doc.visibilityState === 'hidden');
        var item = { event: event, props: clean, beacon: beacon, timestamp: now() };
        if (isReady) deliver(item);
        else {
          if (queue.length >= 100) queue.shift();
          queue.push(item);
        }
        return true;
      } catch (_) { return false; }
    }

    function appOpen() {
      if (!allowed() || privacyPage) return;
      start();
      if (get('sessionStorage', SESSION_KEY) === '1') return;
      if (track('app_open')) set('sessionStorage', SESSION_KEY, '1');
    }

    function locationStory() {
      try {
        var m = /\/(?:books|episodes)\/([^/]+)(?:\/|$)/.exec(win.location.pathname);
        if (!m) return null;
        if (m[1] === 'woodland') {
          var s = new win.URLSearchParams(win.location.search).get('story');
          return s && STORIES.indexOf('woodland-' + s) >= 0 ? 'woodland-' + s : 'woodland-picnic';
        }
        return STORIES.indexOf(m[1]) >= 0 ? m[1] : null;
      } catch (_) { return null; }
    }

    function elapsed(s) {
      return s.elapsed + (s.since == null ? 0 : Math.max(0, now() - s.since));
    }
    function exitStory() {
      if (!current || current.exited) return;
      current.elapsed = elapsed(current);
      current.since = null;
      current.exited = true;
      track('story_exit', {
        story_id: current.id,
        last_page: current.page,
        seconds: Math.round(current.elapsed / 1000)
      });
    }
    function resumeStory() {
      if (!current || (doc && doc.visibilityState === 'hidden')) return;
      if (current.exited) {
        current.exited = false;
        current.since = now();
      }
    }

    function open(format, explicitId, restart) {
      if (!allowed()) return false;
      var storyId = explicitId || locationStory();
      if (!story(storyId)) return false;
      if (current && current.id === storyId && !restart) return false;
      if (current) { resumeStory(); exitStory(); }
      current = { id: storyId, format: format, page: 1, elapsed: 0, since: doc && doc.visibilityState === 'hidden' ? null : now(),
        exited: false, completed: false, shown: false, progress: {} };
      var ok = track('story_open', { story_id: storyId, format: format });
      if (!ok) current = null;
      return ok;
    }

    function markVideo(v, p, key) {
      if (!v || !videos || !current) return;
      videos.set(v, { page: p, key: String(key == null ? p : key), last: 0, story: current });
    }

    function complete() {
      if (!current || current.completed) return false;
      current.completed = true;
      return track('story_complete', { story_id: current.id });
    }

    function showPage(p, format, isEnd, explicitId) {
      if (!allowed()) { current = null; return false; }
      if (!current || (explicitId && current.id !== explicitId)) {
        if (!open(format || 'picture', explicitId)) return false;
      }
      if (current.exited) resumeStory();
      var changed = !current.shown || current.page !== p;
      current.page = p;
      current.shown = true;
      if (changed) track('page_view', { story_id: current.id, page: p });
      if (doc) {
        var mainVideo = doc.getElementById('pageVideo');
        if (mainVideo && changed) markVideo(mainVideo, p);
      }
      if (isEnd) complete();
      return true;
    }

    function close() {
      if (!current) return;
      exitStory();
      current = null;
    }

    function videoEvent(e) {
      if (!current || !videos || !allowed()) return;
      var v = e.target;
      if (!v || v.tagName !== 'VIDEO') return;
      var st = videos.get(v);
      if (!st || st.story !== current) return;
      if (v.id === 'pageVideo' && (v.hidden || st.page !== current.page)) return;
      var d = v.duration;
      if (!(d > 0) || !isFinite(d)) return;
      var fraction = v.currentTime / d;
      if (e.type === 'ended') fraction = 1;
      else if (v.loop && st.last >= 0.75 && fraction < 0.25) fraction = 1;
      var seen = current.progress[st.key] || (current.progress[st.key] = {});
      [25, 50, 75, 100].forEach(function (q) {
        if (fraction * 100 + 0.01 >= q && !seen[q]) {
          seen[q] = true;
          track('video_progress', { story_id: current.id, page: st.page, pct: q });
        }
      });
      st.last = v.currentTime / d;
    }

    function closest(target, selector) {
      try { return target && target.closest ? target.closest(selector) : null; } catch (_) { return null; }
    }

    var VOICES = { female: 'Mama', male: 'Papa', grok: 'Grok', elevenlabs: 'ElevenLabs', original: 'Original' };

    function onClick(e) {
      if (!allowed()) return;
      var b = closest(e.target, 'button.vbtn[data-voice], button[data-narration]');
      if (b && !b.disabled) {
        var isNarration = b.hasAttribute('data-narration');
        var raw = b.getAttribute(isNarration ? 'data-narration' : 'data-voice');
        var group = closest(b, '#voices');
        var already = isNarration ? b.getAttribute('aria-pressed') === 'true' :
          (b.classList.contains('on') && !(group && group.classList.contains('overridden')));
        var sid = current ? current.id : locationStory();
        if (!already && own(VOICES, raw) && sid) {
          // Selecting Original returns to the book's underlying voice.
          if (isNarration && raw === 'original') {
            var underlying = doc.querySelector('#voices .vbtn.on[data-voice]');
            if (underlying && underlying.getAttribute('data-voice') === 'grok') raw = 'grok';
          }
          track('voice_switch', { story_id: sid, voice: VOICES[raw] });
        }
        return;
      }
      var mic = closest(e.target, '#micBtn, #alwaysBtn');
      if (mic && win.__reader) {
        var before = win.__reader.mode;
        win.setTimeout(safe(function () {
          var after = win.__reader.mode;
          if (after !== before) track('settings_change', { key: 'listening', value: after });
        }), 0);
      }
    }

    function flushOnHide() {
      try {
        if (adapter && adapter.flush && isReady && allowed()) adapter.flush();
      } catch (_) {}
    }

    function listen(target, type, fn, capture) {
      if (target && target.addEventListener) target.addEventListener(type, safe(fn), !!capture);
    }

    if (doc) {
      listen(doc, 'visibilitychange', function () {
        if (doc.visibilityState === 'hidden') { exitStory(); flushOnHide(); }
        else resumeStory();
      });
      listen(win, 'pagehide', function () { exitStory(); flushOnHide(); });
      listen(win, 'pageshow', function (e) { if (e && e.persisted) resumeStory(); });
      listen(doc, 'timeupdate', videoEvent, true);
      listen(doc, 'ended', videoEvent, true);
      listen(doc, 'click', onClick, true);
      listen(win, 'storage', function (e) {
        if (!e || (e.key !== OPT_OUT && e.key !== null)) return;
        if (!configured()) return;
        memoryOptOut = false;
        if (!allowed()) disable();
        else if (!privacyPage) { failed = false; start(); appOpen(); }
      });
    }

    var api = {
      track: track,
      open: safe(open),
      page: safe(showPage),
      complete: safe(complete),
      close: safe(close),
      video: safe(markVideo),
      registerAdapter: safe(function (name, a) {
        if (!name || !a || typeof a.start !== 'function' || typeof a.send !== 'function') return false;
        adapters[name] = a;
        return true;
      }),
      useAdapter: safe(function (name) {
        if (!own(adapters, name)) return false;
        if (started && adapter && adapter.stop) { try { adapter.stop(); } catch (_) {} }
        adapterName = name; adapter = adapters[name];
        started = false; isReady = false; failed = false; queue = [];
        start();
        return true;
      }),
      status: safe(function () {
        return { configured: configured(), optedOut: optedOut(), browserSignal: browserOptOut(), provider: adapterName };
      }),
      setOptOut: safe(function (value) {
        var saved = true;
        if (value) {
          memoryOptOut = true;
          saved = set('localStorage', OPT_OUT, '1');
          disable();
          current = null;
        } else {
          memoryOptOut = false;
          remove('localStorage', OPT_OUT);
          if (get('localStorage', OPT_OUT) === '1') saved = false;
          failed = false;
          if (allowed() && !privacyPage) { start(); appOpen(); }
        }
        return saved;
      })
    };

    if (auto) {
      try { appOpen(); } catch (_) {}
    }
    return api;
  }

  return { create: create, sanitize: sanitize, posthogAdapter: posthogAdapter };

}));
