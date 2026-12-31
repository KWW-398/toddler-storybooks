/**
 * RetryFlow — Toddler-friendly spoken-word retry ladder for browser apps.
 *
 * Features:
 *  1. Single-target fuzzy + toddler-phonetic scoring (no open transcription), tuned for
 *     toddler speech AND common Mandarin-L1 English patterns (final-consonant drop,
 *     th->s/f/d, v->w, l/r swaps, epenthetic vowels like "bookuh").
 *  2. On-device Voice Activity Detection (Web Audio AnalyserNode + adaptive noise floor).
 *  3. Escalating retry ladder: normal threshold -> TTS syllable model + looser threshold ->
 *     any real voice attempt passes by try N -> final model-and-continue on silence.
 *  4. Parent settings panel (strictness, tries, VAD sensitivity, TTS voice/rate, debug view)
 *     persisted in localStorage.
 *  5. Privacy-first: VAD and scoring run locally in-browser; zero recordings are stored or uploaded.
 *  6. Enrollment hook: clean interface for future per-child voice enrollment templates.
 *
 * Works in browser (window.RetryFlow) and Node (module.exports) for unit testing.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RetryFlow = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'tsb_retry_flow_settings_v1';

  var DEFAULT_SETTINGS = {
    strictness: 'normal',       // 'strict' | 'normal' | 'loose'
    maxTries: 3,                // 2..5 (by try N, any real voice attempt passes)
    vadSensitivity: 'medium',   // 'low' | 'medium' | 'high'
    vadMinMs: 250,              // minimum voiced duration (ms) for a real attempt
    silenceTimeoutMs: 6500,     // wait before gentle prompt / next try
    ttsVoiceURI: '',            // '' = auto en-US
    ttsRate: 0.78,              // 0.55..1.10 (slow & clear for toddlers)
    debug: false
  };

  var THRESHOLD_PROFILES = {
    strict: { try1: 0.78, midFloor: 0.58 },
    normal: { try1: 0.62, midFloor: 0.42 },
    loose:  { try1: 0.45, midFloor: 0.28 }
  };

  var VAD_PROFILES = {
    low:    { multiplier: 3.4, minRms: 0.032 },
    medium: { multiplier: 2.4, minRms: 0.020 },
    high:   { multiplier: 1.7, minRms: 0.012 }
  };

  // =========================================================================
  // 1. Text normalization, toddler phonetics & single-target scoring
  // =========================================================================

  var VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

  function isVowel(ch) {
    return VOWELS.has(ch);
  }

  function normalizeText(str) {
    if (typeof str !== 'string') return '';
    return str
      .toLowerCase()
      .replace(/['’‘`]/g, '')
      .replace(/[-–—_]/g, '') // "ba-na" -> "bana"
      .replace(/[^a-z0-9\u3400-\u9fff\s]+/g, ' ')
      .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeCjk(str) {
    return normalizeText(str).replace(/[呀啊喔哦啦吧呢嘛]+$/g, '').trim();
  }

  function collapseRepeats(str) {
    return str.replace(/(.)\1+/g, '$1');
  }

  /**
   * Generate toddler-tuned phonetic keys for an English word.
   * Returns { primary, variants } where variants include th->f, cluster-reduced,
   * and final-consonant-dropped forms.
   */
  function toddlerPhonetic(rawWord) {
    var w = normalizeText(rawWord).replace(/[^a-z]/g, '');
    if (!w) return { primary: '', variants: [], droppedFinal: '' };

    function transform(s, thSub) {
      var t = s;
      // Silent / digraph leaders
      t = t.replace(/^kn/, 'n').replace(/^wr/, 'w').replace(/^wh/, 'w');
      t = t.replace(/qu/g, 'kw');
      t = t.replace(/ph/g, 'f');
      t = t.replace(/gh/g, '');
      t = t.replace(/ck/g, 'k');
      t = t.replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
      t = t.replace(/x/g, 'ks');
      // Mandarin-L1 / toddler: v -> w ("wery" for "very")
      t = t.replace(/v/g, 'w');
      t = t.replace(/th/g, thSub);
      t = t.replace(/sh|ch/g, 's');
      t = t.replace(/z/g, 's');
      // Toddler gliding: r and l -> w
      t = t.replace(/[rl]/g, 'w');
      // Vowel smoothing
      t = t.replace(/ee|ea|ie|ei/g, 'i');
      t = t.replace(/oo|ew/g, 'u');
      t = t.replace(/ah/g, 'a');
      t = t.replace(/au/g, 'o');
      t = t.replace(/y$/g, 'i');
      t = collapseRepeats(t);
      // Silent trailing e (except short words like "me", "be", "we")
      if (t.length > 2 && t.endsWith('e')) {
        t = t.slice(0, -1);
      }
      return t;
    }

    var primary = transform(w, 'd');
    var set = new Set([primary]);

    if (w.indexOf('th') !== -1) {
      set.add(transform(w, 'f'));
      set.add(transform(w, 's')); // Mandarin-L1: "sank you", "sree"
    }

    // Consonant cluster reduction (e.g. "clean" -> "keen", "stop" -> "top", "tree" -> "tee")
    var clusterReduced = primary
      .replace(/^s([ptkmnw])/, '$1')
      .replace(/^([bdfgkpt])w/, '$1');
    if (clusterReduced && clusterReduced !== primary) {
      set.add(clusterReduced);
    }

    // Final consonant / glide deletion (e.g. "car" -> "ka", "ball" -> "ba", "clean" -> "kwi")
    var droppedFinal = primary;
    if (primary.length >= 3 && !isVowel(primary[primary.length - 1])) {
      droppedFinal = primary.slice(0, -1);
    } else if (primary.length >= 3 && primary.endsWith('w')) {
      droppedFinal = primary.slice(0, -1);
    }

    return {
      primary: primary,
      variants: Array.from(set),
      droppedFinal: droppedFinal
    };
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var al = a.length, bl = b.length;
    if (al === 0) return bl;
    if (bl === 0) return al;
    var prev = new Array(bl + 1);
    var curr = new Array(bl + 1);
    for (var j = 0; j <= bl; j++) prev[j] = j;
    for (var i = 1; i <= al; i++) {
      curr[0] = i;
      var ca = a.charCodeAt(i - 1);
      for (var j2 = 1; j2 <= bl; j2++) {
        var cost = ca === b.charCodeAt(j2 - 1) ? 0 : 1;
        curr[j2] = Math.min(
          prev[j2] + 1,
          curr[j2 - 1] + 1,
          prev[j2 - 1] + cost
        );
      }
      var tmp = prev; prev = curr; curr = tmp;
    }
    return prev[bl];
  }

  function normalizedEditDistance(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    var maxLen = Math.max(a.length, b.length);
    return Math.max(0, 1 - levenshtein(a, b) / maxLen);
  }

  /**
   * Score a single candidate token/phrase against a single English target word.
   */
  // Mandarin-L1 epenthesis: a vowel added after a final consonant ("bookuh", "cleanuh", "cata").
  function stripEpenthesis(word) {
    var m = /^(.*[bcdfgjklmnpqrstvwxz])(?:uh|ah|eh|er|a|e|u|o)$/.exec(word);
    return m && m[1].length >= 2 ? m[1] : word;
  }

  /**
   * Score a single candidate token/phrase against a single English target word.
   * Tries the candidate as heard and with an epenthetic trailing vowel removed.
   */
  function scoreSingleWord(candidateRaw, targetRaw) {
    var c = normalizeText(candidateRaw).replace(/[^a-z]/g, '');
    var base = scoreCore(c, targetRaw);
    var stripped = stripEpenthesis(c);
    if (stripped !== c && base.score < 1) {
      var alt = scoreCore(stripped, targetRaw);
      var adj = Math.round(alt.score * 0.97 * 1000) / 1000;
      if (adj > base.score) {
        alt.score = adj;
        alt.breakdown.matchType = 'epenthesis:' + alt.breakdown.matchType;
        return alt;
      }
    }
    return base;
  }

  function scoreCore(candidateRaw, targetRaw) {
    var cand = normalizeText(candidateRaw).replace(/[^a-z]/g, '');
    var targ = normalizeText(targetRaw).replace(/[^a-z]/g, '');
    if (!cand || !targ) {
      return { score: 0, breakdown: { raw: 0, phonetic: 0, fragment: 0, matchType: 'none' } };
    }

    // 1. Exact match
    if (cand === targ) {
      return { score: 1.0, breakdown: { raw: 1, phonetic: 1, fragment: 1, matchType: 'exact' } };
    }

    // 2. Raw normalized edit distance
    var rawSim = normalizedEditDistance(cand, targ);

    // 3. Toddler phonetic similarity
    var cPh = toddlerPhonetic(cand);
    var tPh = toddlerPhonetic(targ);
    var phoneticSim = 0;

    for (var i = 0; i < cPh.variants.length; i++) {
      for (var j = 0; j < tPh.variants.length; j++) {
        var cv = cPh.variants[i];
        var tv = tPh.variants[j];
        if (!cv || !tv) continue;
        if (cv === tv) {
          phoneticSim = Math.max(phoneticSim, 0.95);
        } else {
          var sim = normalizedEditDistance(cv, tv);
          // Guard against false positives on short words with mismatched initial consonants
          // (e.g. "car" -> "kaw" vs "ball" -> "baw").
          var maxL = Math.max(cv.length, tv.length);
          if (maxL <= 4 && cv[0] !== tv[0] && !isVowel(cv[0]) && !isVowel(tv[0])) {
            sim *= 0.62;
          }
          phoneticSim = Math.max(phoneticSim, sim * 0.92);
        }
      }
    }

    // Final-consonant-dropped comparison (e.g. "cah" -> "ka" vs "car" -> "ka", "ba" vs "ball")
    if (cPh.primary && tPh.droppedFinal && cPh.primary.length >= 2) {
      if (cPh.primary === tPh.droppedFinal) {
        phoneticSim = Math.max(phoneticSim, 0.88);
      } else if (cPh.droppedFinal && cPh.droppedFinal === tPh.droppedFinal && cPh.primary[0] === tPh.primary[0]) {
        phoneticSim = Math.max(phoneticSim, 0.82);
      }
    }

    // 4. Prefix / suffix / syllable fragment matching (e.g. "ba-na", "nana", "ba" for "banana")
    var fragmentSim = 0;
    if (cand.length >= 2 && cand.length < targ.length) {
      var ratio = cand.length / targ.length;
      if (targ.startsWith(cand)) {
        // Strong prefix match: 2/6 ("ba") -> ~0.58, 4/6 ("bana") -> ~0.84, 4/5 ("mess") -> ~0.88
        fragmentSim = Math.max(fragmentSim, Math.min(0.92, 0.42 + ratio * 0.62));
      } else if (targ.endsWith(cand) && cand.length >= 3) {
        // Suffix syllable match: "nana" (4/6 of "banana") -> ~0.80
        fragmentSim = Math.max(fragmentSim, Math.min(0.88, 0.38 + ratio * 0.62));
      }
    } else if (targ.length >= 3 && cand.startsWith(targ) && cand.length <= targ.length + 2) {
      // Plural or trailing vowel (e.g. "cars", "bally")
      fragmentSim = Math.max(fragmentSim, 0.86);
    }

    // Also check phonetic prefix/suffix
    if (cPh.primary.length >= 2 && cPh.primary.length < tPh.primary.length) {
      var pRatio = cPh.primary.length / tPh.primary.length;
      if (tPh.primary.startsWith(cPh.primary)) {
        fragmentSim = Math.max(fragmentSim, Math.min(0.88, 0.40 + pRatio * 0.60));
      } else if (tPh.primary.endsWith(cPh.primary) && cPh.primary.length >= 3) {
        fragmentSim = Math.max(fragmentSim, Math.min(0.85, 0.36 + pRatio * 0.60));
      }
    }

    var best = Math.max(rawSim, phoneticSim, fragmentSim);
    var matchType = best === phoneticSim ? 'phonetic' : (best === fragmentSim ? 'fragment' : 'edit');

    return {
      score: Math.round(best * 1000) / 1000,
      breakdown: {
        raw: Math.round(rawSim * 1000) / 1000,
        phonetic: Math.round(phoneticSim * 1000) / 1000,
        fragment: Math.round(fragmentSim * 1000) / 1000,
        matchType: matchType
      }
    };
  }

  function scoreSynonym(candidateRaw, synonymRaw) {
    var cand = normalizeCjk(candidateRaw);
    var syn = normalizeCjk(synonymRaw);
    if (!cand || !syn) return 0;

    var hasCjk = /[\u3400-\u9fff]/.test(syn);
    if (hasCjk) {
      if (cand === syn || cand.indexOf(syn) !== -1) return 1.0;
      if (syn.length >= 2 && cand.length >= 1 && syn.indexOf(cand) !== -1) {
        return Math.min(0.85, 0.45 + (cand.length / syn.length) * 0.5);
      }
      return 0;
    }

    // English synonym: score via single-word matcher
    if (cand === syn) return 1.0;
    return scoreSingleWord(cand, syn).score * 0.96;
  }

  /**
   * Score an array of SpeechRecognition alternatives against ONE target word
   * (plus optional synonyms, e.g. Chinese translations or baby-talk aliases).
   *
   * @param {Array<string|{transcript:string, confidence?:number}>} alternatives
   * @param {string} target
   * @param {string[]} [synonyms]
   * @returns {{ score: number, bestTranscript: string, matchedVia: string, details: Array }}
   */
  function scoreAttempt(alternatives, target, synonyms) {
    var alts = Array.isArray(alternatives) ? alternatives : (alternatives ? [alternatives] : []);
    var syns = Array.isArray(synonyms) ? synonyms : [];
    var bestScore = 0;
    var bestTranscript = '';
    var matchedVia = 'none';
    var details = [];

    for (var i = 0; i < alts.length; i++) {
      var item = alts[i];
      var transcript = typeof item === 'string' ? item : (item && item.transcript ? String(item.transcript) : '');
      var cleaned = normalizeText(transcript);
      if (!cleaned) continue;

      // Candidate chunks: full utterance + collapsed no-space form + individual tokens
      var tokens = cleaned.split(' ').filter(Boolean);
      var candidates = [cleaned];
      if (tokens.length > 1) {
        candidates.push(tokens.join('')); // handles "ba na" -> "bana"
        for (var t = 0; t < tokens.length; t++) {
          candidates.push(tokens[t]);
        }
      }

      var altBest = 0;
      var altVia = 'none';
      var altBreakdown = null;

      for (var c = 0; c < candidates.length; c++) {
        var res = scoreSingleWord(candidates[c], target);
        if (res.score > altBest) {
          altBest = res.score;
          altVia = res.breakdown.matchType;
          altBreakdown = res.breakdown;
        }
      }

      for (var s = 0; s < syns.length; s++) {
        var sScore = scoreSynonym(transcript, syns[s]);
        if (sScore > altBest) {
          altBest = sScore;
          altVia = 'synonym:' + syns[s];
        }
      }

      altBest = Math.round(altBest * 1000) / 1000;
      details.push({
        transcript: transcript,
        score: altBest,
        via: altVia,
        breakdown: altBreakdown
      });

      if (altBest > bestScore) {
        bestScore = altBest;
        bestTranscript = transcript;
        matchedVia = altVia;
      }
    }

    // Keep the transcript for immediate retry feedback even if nothing scored.
    if (!bestTranscript && details.length) bestTranscript = details[0].transcript;

    return {
      score: bestScore,
      bestTranscript: bestTranscript,
      matchedVia: matchedVia,
      details: details
    };
  }

  /**
   * Compute the score threshold for a given 1-based try number.
   * Try 1 uses the profile's normal threshold; intermediate tries step down;
   * the final try (tryNumber >= maxTries) returns 0 so ANY real voice attempt passes.
   */
  function getThresholdForTry(tryNumber, settings) {
    var cfg = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    var maxTries = Math.max(1, Math.min(5, Number(cfg.maxTries) || 3));
    if (tryNumber >= maxTries) return 0; // Final try: any real voice attempt passes
    var profile = THRESHOLD_PROFILES[cfg.strictness] || THRESHOLD_PROFILES.normal;
    if (tryNumber <= 1) return profile.try1;
    // Linear step down from try1 to midFloor across intermediate tries
    var intermediateCount = Math.max(1, maxTries - 2);
    var stepIndex = tryNumber - 1;
    var t = stepIndex / intermediateCount;
    var val = profile.try1 - (profile.try1 - profile.midFloor) * t;
    return Math.round(val * 100) / 100;
  }

  // =========================================================================
  // 2. Future Per-Child Voice Enrollment Hook (not implemented in prototype)
  // =========================================================================

  /**
   * Documented extension point for future per-child voice enrollment.
   *
   * Future usage:
   *   RetryFlow.setEnrollmentProvider({
   *     // Returns true if parent has recorded reference templates for this child + word.
   *     hasTemplates(childId, targetWord) { return false; },
   *     // Scores live acoustic features (e.g. MFCC / DTW) against saved reference templates.
   *     // Must return Promise<{ score: number (0..1), templateCount: number } | null>.
   *     async scoreAudioFeatures(childId, targetWord, audioStats) { return null; }
   *   });
   */
  var enrollmentProvider = null;

  function setEnrollmentProvider(provider) {
    if (provider !== null && (typeof provider !== 'object' || typeof provider.scoreAudioFeatures !== 'function')) {
      throw new Error('Enrollment provider must implement scoreAudioFeatures(childId, targetWord, audioStats)');
    }
    enrollmentProvider = provider;
  }

  function getEnrollmentProvider() {
    return enrollmentProvider;
  }

  // =========================================================================
  // 3. Settings persistence (localStorage)
  // =========================================================================

  function loadSettings() {
    var out = Object.assign({}, DEFAULT_SETTINGS);
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            Object.assign(out, parsed);
          }
        }
      }
    } catch (_) {}
    out.maxTries = Math.max(1, Math.min(5, Number(out.maxTries) || 3));
    out.vadMinMs = Math.max(100, Math.min(1000, Number(out.vadMinMs) || 250));
    out.ttsRate = Math.max(0.55, Math.min(1.1, Number(out.ttsRate) || 0.78));
    if (!THRESHOLD_PROFILES[out.strictness]) out.strictness = 'normal';
    if (!VAD_PROFILES[out.vadSensitivity]) out.vadSensitivity = 'medium';
    return out;
  }

  function trackAnalytics(event, props) {
    try {
      if (typeof window === 'undefined' || !window.Analytics) return;
      var sent = window.Analytics.track(event, props);
      if (sent && typeof sent.catch === 'function') sent.catch(function () {});
    } catch (_) {}
  }

  // A counter local to this document, never persisted as a user identifier.
  var nextTurnId = 0;
  function fullAnalytics() {
    try {
      var a = typeof window !== 'undefined' && window.Analytics;
      return !!(a && typeof a.track === 'function' && (!a.fullEnabled || a.fullEnabled()));
    } catch (_) { return false; }
  }

  // Progress is local and also works on pages without the analytics script.
  // Never retain a transcript. Only practice turns carry a vocabulary label.
  function recordTurn(result, growth) {
    if (typeof window === 'undefined') return;
    try {
      var storage = window.localStorage;
      var off = storage.getItem('wordGarden.off');
      if (off && off !== '0' && off !== 'false') return;
      function append(key, row, cap) {
        var rows;
        try { rows = JSON.parse(storage.getItem(key)); } catch (_) {}
        if (!Array.isArray(rows)) rows = [];
        rows.push(row);
        storage.setItem(key, JSON.stringify(rows.slice(-cap)));
      }
      var outcome = result.outcome, now = Date.now();
      append('wordGarden.turns.v1', { outcome: outcome, tries: result.tries, t: now }, 200);
      if (outcome !== 'matched' && outcome !== 'sound-attempt') return;
      var word = String((result.choice && result.choice.label) || result.chosen || result.target).trim().slice(0, 100);
      if (!word) return;
      append('wordGarden.v1', { word: word, pass_try: result.tries, outcome: outcome, t: now }, 2000);
      if (growth) growth(word, outcome);
      window.dispatchEvent(new window.Event('wordgardenchange'));
    } catch (_) { /* Private browsing and full storage must not interrupt play. */ }
  }

  function saveSettings(partial) {
    var before = loadSettings();
    var merged = Object.assign({}, before, partial || {});
    Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
      if (before[key] === merged[key]) return;
      if (key === 'ttsVoiceURI') trackAnalytics('settings_change', { key: 'ttsVoice', value: merged[key] ? 'custom' : 'auto' });
      else trackAnalytics('settings_change', { key: key, value: merged[key] });
    });
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }
    } catch (_) {}
    return merged;
  }

  // =========================================================================
  // 4. On-device Voice Activity Detector (Web Audio AnalyserNode)
  //    Privacy: computes scalar RMS in memory only; never stores or uploads audio.
  // =========================================================================

  function createVadMonitor(options) {
    var opts = options || {};
    var stream = null;
    var ctx = null;
    var source = null;
    var analyser = null;
    var buf = null;
    var timer = null;
    var active = false;
    var muted = false;
    var mutedUntil = 0;

    var noiseFloor = 0.008;
    var speaking = false;
    var voicedMs = 0;
    var silenceMs = 0;
    var peakRms = 0;
    var lastTick = 0;
    var heardLoud = 0;
    var calibration = 0;
    var lastLevel = 0;
    var startFloor = 0;
    var loudBurst = false;
    var changes = 0;
    var frames = 0;
    var steadyMs = 0;
    var anchor = 0;
    var crossingAnchor = 0;

    var byteBuf = null;
    var TICK_MS = 40;
    var END_SILENCE_MS = 240;
    var MAX_UTTERANCE_MS = 2600;

    function getVadConfig() {
      var s = opts.getSettings ? opts.getSettings() : loadSettings();
      var prof = VAD_PROFILES[s.vadSensitivity] || VAD_PROFILES.medium;
      return {
        multiplier: prof.multiplier,
        minRms: prof.minRms,
        minSpeechMs: s.vadMinMs || 250
      };
    }

    var stopped = false;
    var starting = false;
    var sharedCtx = false;

    async function start() {
      if (active) return true;
      if (starting) return false;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return false;
      }
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      starting = true;
      try {
        var fresh = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        // The page may have changed while the permission prompt was open.
        if (stopped) {
          fresh.getTracks().forEach(function (t) { t.stop(); });
          starting = false;
          return false;
        }
        stream = fresh;
        if (opts.useUnlockedAudio && unlockedMicCtx && unlockedMicCtx.state !== 'closed') {
          ctx = unlockedMicCtx; sharedCtx = true;
        } else {
          ctx = new AudioCtx(); sharedCtx = false;
        }
        if (ctx.state !== 'running' && ctx.resume) {
          var resumed = Promise.resolve(ctx.resume()).catch(function () {});
          // Never leave the child stuck if the browser will not start Web Audio.
          await Promise.race([resumed, new Promise(function (r) { setTimeout(r, 1200); })]);
          if (stopped) { starting = false; return false; }
        }
        source = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.25;
        source.connect(analyser);
        buf = new Float32Array(analyser.fftSize);
        active = true;
        starting = false;
        noiseFloor = 0.008;
        calibration = 0;
        resetUtterance();
        lastTick = Date.now();
        timer = setInterval(tick, TICK_MS);
        return true;
      } catch (err) {
        starting = false;
        stop();
        if (opts.onError) opts.onError(err);
        return false;
      }
    }

    function resetUtterance() {
      speaking = false;
      voicedMs = 0;
      silenceMs = 0;
      peakRms = 0;
      changes = frames = steadyMs = 0;
      loudBurst = false;
    }

    // Require a new rise, then a changing envelope and a release. A clipped
    // syllable can be flat in the middle, so retain its attack and release.
    function endBurst(cfg) {
      var shortLoud = loudBurst && frames >= 2 && voicedMs <= 320 &&
        peakRms >= Math.max(0.16, startFloor * 3);
      var shaped = frames >= 3 && changes >= 2 &&
        (voicedMs >= cfg.minSpeechMs || loudBurst);
      var attempt = { durationMs: voicedMs, peakRms: peakRms, noiseFloor: noiseFloor, synthetic: false };
      resetUtterance();
      if ((shaped || shortLoud) && opts.onAttempt) opts.onAttempt(attempt);
    }

    function observe(rms, clipped, crossings, dt, cfg, threshold) {
      // Calibrate on the first 240 ms of unmuted input. A clear rise after
      // two quiet samples can start an early answer during calibration.
      var rise = rms >= threshold && rms > lastLevel * 1.35;
      var fresh = rise && calibration >= 2;
      if (!speaking && calibration < 6 && !fresh) {
        noiseFloor = Math.max(0.004, (noiseFloor * calibration + rms) / (calibration + 1));
        calibration++;
      } else if (!speaking && !fresh) {
        // Track *both* directions, including loud continuous input. No
        // ceiling here: a saturated fan must not re-arm on each retry.
        var weight = rms < noiseFloor ? 0.24 : 0.09;
        noiseFloor = Math.max(0.004, noiseFloor + weight * (rms - noiseFloor));
      } else if (fresh || rms >= Math.max(cfg.minRms * 0.75, startFloor * 1.5)) {
        if (!speaking) {
          speaking = true;
          calibration = 6;
          startFloor = noiseFloor;
          anchor = rms;
          crossingAnchor = crossings;
        } else if (silenceMs || Math.abs(rms - anchor) > anchor * 0.24 ||
                   (loudBurst && Math.abs(crossings - crossingAnchor) > Math.max(2, crossingAnchor * 0.25))) {
          // Clipping can flatten a shout's envelope. A substantial change
          // in crossing rate can still reveal its changing pitch.
          changes++;
          steadyMs = 0;
          anchor = rms;
          crossingAnchor = crossings;
        }
        frames++;
        steadyMs += dt;
        voicedMs += dt;
        silenceMs = 0;
        peakRms = Math.max(peakRms, rms);
        if (rms >= 0.16 || clipped >= 8) loudBurst = true;
        // A plateau is a new ambient level, even if it began abruptly.
        // A time limit alone must never synthesize another attempt.
        if (steadyMs >= 480 || voicedMs >= MAX_UTTERANCE_MS) {
          noiseFloor = Math.max(0.004, rms);
          resetUtterance();
        }
      } else {
        silenceMs += dt;
        if (silenceMs >= END_SILENCE_MS) endBurst(cfg);
      }
      lastLevel = rms;
    }

    function setMuted(isMuted, tailGuardMs) {
      muted = !!isMuted;
      if (!muted && tailGuardMs) {
        mutedUntil = Date.now() + tailGuardMs;
      }
      resetUtterance();
    }

    function tick() {
      if (!active || !analyser || !buf) return;
      var now = Date.now();
      if (now - lastTick > 240) { resetUtterance(); calibration = 0; }
      var dt = Math.min(80, Math.max(10, now - lastTick));
      lastTick = now;

      var clipped = 0, crossings = 0;
      var sum = 0;
      var mean = 0;
      if (analyser.getFloatTimeDomainData) {
        analyser.getFloatTimeDomainData(buf);
      } else {
        // Older Safari
        if (!byteBuf) byteBuf = new Uint8Array(buf.length);
        analyser.getByteTimeDomainData(byteBuf);
        for (var k = 0; k < buf.length; k++) buf[k] = (byteBuf[k] - 128) / 128;
      }
      for (var j = 0; j < buf.length; j++) {
        if (!isFinite(buf[j])) buf[j] = 0;
        mean += buf[j];
        if (Math.abs(buf[j]) >= 0.98) clipped++;
      }
      mean /= buf.length;
      // Remove DC offset without imposing an upper loudness limit.
      for (var i = 0; i < buf.length; i++) {
        var sample = buf[i] - mean;
        if (i && (sample > 0) !== (buf[i - 1] > mean)) crossings++;
        sum += sample * sample;
      }
      var rms = Math.sqrt(sum / buf.length);

      var ttsSpeaking = typeof window !== 'undefined' && window.speechSynthesis && window.speechSynthesis.speaking;
      // In story mode the controller mutes the monitor itself while speaking. Don't let a stuck
      // speechSynthesis flag (seen on iOS) silence the detector.
      if (opts.tolerateShouting) ttsSpeaking = false;
      var isGated = muted || ttsSpeaking || now < mutedUntil;

      var cfg = getVadConfig();
      var threshold = Math.max(cfg.minRms, noiseFloor * cfg.multiplier);

      if (isGated) {
        resetUtterance();
        if (opts.onLevel) opts.onLevel({ rms: rms, noiseFloor: noiseFloor, threshold: threshold, speaking: false, gated: true });
        return;
      }

      // After a loud shout, automatic gain control may turn the microphone down.
      // Lower the floor a little afterwards so the child's next, quieter-sounding try still counts.
      if (opts.tolerateShouting && heardLoud && now - heardLoud < 30000) {
        threshold = Math.max(cfg.minRms * 0.7, noiseFloor * cfg.multiplier);
      }
      if (opts.tolerateShouting && (rms >= 0.45 || clipped > buf.length * 0.05)) heardLoud = now;
      observe(rms, clipped, crossings, dt, cfg, threshold);

      if (opts.onLevel) {
        opts.onLevel({ rms: rms, noiseFloor: noiseFloor, threshold: threshold, speaking: speaking, gated: false, clipped: clipped > 0 });
      }
    }

    function stop() {
      stopped = true;
      active = false;
      if (timer) { clearInterval(timer); timer = null; }
      try { if (source) source.disconnect(); } catch (_) {}
      try { if (ctx && !sharedCtx) { var cp = ctx.close(); if (cp && cp.catch) cp.catch(function () {}); } } catch (_) {}
      try {
        if (stream) {
          stream.getTracks().forEach(function (t) { t.stop(); });
        }
      } catch (_) {}
      stream = null; ctx = null; source = null; analyser = null; buf = null;
      resetUtterance();
    }

    return {
      start: start,
      stop: stop,
      setMuted: setMuted,
      isActive: function () { return active; },
      isSpeaking: function () { return active && speaking; }
    };
  }

  // =========================================================================
  // 5. Speech Synthesis helper (clear, slow, toddler-friendly modeling)
  // =========================================================================

  function pickVoice(voiceURI) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    if (voiceURI) {
      var exact = voices.find(function (v) { return v.voiceURI === voiceURI; });
      if (exact) return exact;
    }
    return (
      voices.find(function (v) { return /^en-US/i.test(v.lang) && /Samantha|Google US English|Aria|Jenny/i.test(v.name); }) ||
      voices.find(function (v) { return /^en-US/i.test(v.lang); }) ||
      voices.find(function (v) { return /^en/i.test(v.lang); }) ||
      voices[0]
    );
  }

  function speakText(text, settings, options) {
    var cfg = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    var opts = options || {};
    return new Promise(function (resolve) {
      if (typeof window === 'undefined' || !window.speechSynthesis || !text) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}

      var done = false;
      var fallbackTimer = null;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(fallbackTimer);
        resolve();
      }

      try {
        var u = new SpeechSynthesisUtterance(text);
        u.lang = opts.lang || 'en-US';
        u.rate = typeof opts.rate === 'number' ? opts.rate : cfg.ttsRate;
        u.pitch = typeof opts.pitch === 'number' ? opts.pitch : 1.08; // slightly warm/friendly
        var v = pickVoice(cfg.ttsVoiceURI);
        if (v) u.voice = v;
        u.onend = finish;
        u.onerror = finish;
        // Safety timeout in case a browser (e.g. iOS Safari or headless Chrome) drops onend
        var estMs = Math.max(1200, Math.min(8000, text.length * 95 / Math.max(0.5, u.rate) + 1200));
        fallbackTimer = setTimeout(finish, opts.timeoutMs || estMs);
        window.speechSynthesis.speak(u);
      } catch (_) {
        finish();
      }
    });
  }

  // =========================================================================
  // 6. Core RetryFlow.ask() controller
  // =========================================================================

  var activeSession = null;
  var unlockedMicCtx = null;

  // Call from a user gesture. iOS Safari only allows audio and speech to start from a tap.
  function unlockAudio() {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!unlockedMicCtx || unlockedMicCtx.state === 'closed') unlockedMicCtx = new AudioCtx();
        if (unlockedMicCtx.state !== 'running' && unlockedMicCtx.resume) {
          var p = unlockedMicCtx.resume(); if (p && p.catch) p.catch(function () {});
        }
        var src = unlockedMicCtx.createBufferSource();
        src.buffer = unlockedMicCtx.createBuffer(1, 1, 22050);
        src.connect(unlockedMicCtx.destination);
        src.start(0);
      }
    } catch (_) {}
    try {
      if (window.speechSynthesis && window.SpeechSynthesisUtterance && !window.speechSynthesis.speaking) {
        var u = new window.SpeechSynthesisUtterance(' ');
        u.volume = 0;
        window.speechSynthesis.speak(u);
      }
    } catch (_) {}
  }


  /**
   * Run the toddler retry ladder for ONE target word.
   *
   * @param {Object} params
   * @param {string} params.target               Required target word (e.g. "banana")
   * @param {string[]} [params.synonyms]         Optional aliases & Chinese answers (e.g. ["香蕉"])
   * @param {string} [params.modelText]          Syllable-stressed model text (e.g. "Ba-NA-na! Banana!")
   * @param {string} [params.promptText]         Initial prompt (e.g. "Can you say banana?")
   * @param {string} [params.childId]            Optional child id for future enrollment hook
   * @param {Object} [params.settings]           Optional settings override (otherwise reads saved settings)
   * @param {boolean} [params.useMic=true]       Set false in automated/headless test mode
   * @param {boolean} [params.useTts=true]       Set false to skip speechSynthesis in fast tests
   * @param {Function} [params.onState]          Callback({ phase, tryNumber, maxTries, threshold, message, ... })
   * @param {Function} [params.onDebug]          Callback({ type, ... })
   * @param {Function} [params.onVadLevel]       Callback({ rms, noiseFloor, threshold, speaking, gated })
   * @param {Function} [params.onResult]         Callback(finalResult)
   * @returns {Object} controller with { promise, cancel, skip, simulateRecognition, simulateVad }
   */
  function ask(params) {
    if (!params || !params.target) {
      throw new Error('RetryFlow.ask requires a target word');
    }

    // Cancel any previous running session cleanly
    if (activeSession && typeof activeSession.cancel === 'function') {
      activeSession.cancel();
    }

    var target = String(params.target).trim();
    var synonyms = Array.isArray(params.synonyms) ? params.synonyms : [];
    var modelText = params.modelText || (target.charAt(0).toUpperCase() + target.slice(1) + '!');
    var promptText = params.promptText || ('Can you say ' + target + '?');
    var chosenTarget = null;
    var chosenIndex = null;
    var currentChoice = null;
    var useMic = params.useMic !== false;
    var useTts = params.useTts !== false;

    function currentSettings() {
      return Object.assign(loadSettings(), params.settings || {});
    }

    var cancelled = false;
    var settled = false;
    var parentApproved = false;
    var ending = false;
    var fatalAsr = false;
    var restartTimer = null;
    var deadlineTimer = null;
    var permissionTimer = null;
    var helpTimer = null;
    var helpButton = null;
    var micError = '';
    var tryNumber = 1;
    var listening = false;
    var speakingAppAudio = false;
    var silenceTimer = null;
    var vadGraceTimer = null;
    var bestOverall = { score: 0, transcript: '', via: 'none' };
    var currentTryBest = { score: 0, transcript: '', via: 'none' };
    var vadTriggeredAny = false;
    var vadBeforeTry = false;
    var rec = null;
    var vad = null;
    var resolvePromise = null;

    var SR = (typeof window !== 'undefined')
      ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
      : null;

    var parentMethod = null;
    var data = null;

    // The central analytics module filters vocabulary before queuing events.
    // Keep numeric aggregates only. Never retain an audio buffer, recognition
    // object, transcript history or device label in this instrumentation.
    function voiceEvent(name, values) {
      if (!data) return;
      trackAnalytics(name, Object.assign({ turn_id: data.id, target: target, try: tryNumber }, values));
    }
    function elapsed() { return Math.max(0, Date.now() - data.started); }
    function micEvent(source, state, error) {
      if (!data || settled || ending) return;
      if (source !== 'recognition') data.permission = state;
      var info = { source: source, permission: state, elapsed_ms: elapsed() };
      if (error) info.error = error;
      voiceEvent('voice_mic', info);
    }
    function startMetrics() {
      if (!fullAnalytics()) return;
      try {
        var choices = params.analyticsChoices || [];
        var words = choices.map(function (c) { return c.label; });
        var aliases = synonyms.slice();
        data = {
          id: ++nextTurnId, started: Date.now(), permission: useMic ? 'pending' : 'disabled',
          words: words, aliases: aliases, firstListen: null, firstSound: null,
          samples: 0, clipped: 0, sum: 0, peak: 0, floorSum: 0, min: Infinity, max: 0
        };
        voiceEvent('voice_start', {
          choices: words.length ? words.slice() : [target], synonyms: aliases.slice(),
          choice_synonyms: words.length ? choices.map(function (c) {
            return Array.isArray(c.synonyms) ? c.synonyms.slice() : [];
          }) : [aliases.slice()],
          max_tries: currentSettings().maxTries, mic_requested: useMic
        });
        // A permissions query does not prompt. Never await it in the game,
        // and never let a late, stale query overwrite an actual grant/denial.
        if (useMic && typeof navigator !== 'undefined' && navigator.permissions) {
          Promise.resolve(navigator.permissions.query({ name: 'microphone' })).then(function (p) {
            if (data.permission === 'pending' && p && ['granted','denied','prompt'].indexOf(p.state) >= 0) {
              micEvent('permissions', p.state);
            }
          }).catch(function () {});
        }
      } catch (_) { /* Optional APIs and settings may be blocked. */ }
    }
    function soundOnset() {
      if (data && listening && !speakingAppAudio && data.firstSound === null && data.firstListen !== null) {
        data.firstSound = Math.max(0, Date.now() - data.firstListen);
      }
    }
    function sampleLevel(l) {
      if (!listening || l.gated) return;
      if (l.speaking) soundOnset();
      data.samples++;
      if (l.clipped) data.clipped++;
      data.sum += l.rms;
      data.peak = Math.max(data.peak, l.rms);
      data.floorSum += l.noiseFloor;
      data.min = Math.min(data.min, l.noiseFloor);
      data.max = Math.max(data.max, l.noiseFloor);
    }
    // Emit the complete changed result list before routing. An early match
    // or a page-turn command can synchronously stop the recognizer.
    function resultMetrics(list, final, index, lang) {
      if (!data) return;
      try {
        var alternatives = [];
        for (var i = 0; i < list.length; i++) {
          var item = list[i] || {};
          var c = item.confidence;
          alternatives.push({
            transcript: typeof item === 'string' ? item : (typeof item.transcript === 'string' ? item.transcript : ''),
            confidence: typeof c === 'number' && isFinite(c) && c >= 0 && c <= 1 ? c : null
          });
        }
        voiceEvent('voice_result', {
          alternatives: alternatives, is_final: !!final, elapsed_ms: elapsed(), result_index: index,
          lang: ['en-US','zh-TW','zh-CN','en-GB'].indexOf(lang) >= 0 ? lang : 'other'
        });
      } catch (_) {}
    }
    function endMetrics(result) {
      if (!data) return;
      try {
        var via = result.matchedVia || 'none';
        if (via === 'story-word' && data.storyMatch) via = data.storyMatch;
        var values = {
          outcome: result.outcome, reason: result.reason, synonyms: data.aliases.slice(),
          match_type: via.split(':')[0], score: result.outcome === 'parent' ? bestOverall.score : result.bestScore,
          elapsed_ms: elapsed(), samples: data.samples, clipped_samples: data.clipped,
          mic_permission: data.permission, vad_triggered: vadTriggeredAny
        };
        if (result.chosen) values.chosen = data.words[result.choiceIndex] || result.chosen;
        if (data.firstSound !== null) values.first_sound_ms = data.firstSound;
        if (data.samples) {
          var round = function (n) { return Math.round(n * 100000) / 100000; };
          values.rms_mean = round(data.sum / data.samples);
          values.rms_peak = round(data.peak);
          values.noise_floor_mean = round(data.floorSum / data.samples);
          values.noise_floor_min = round(data.min);
          values.noise_floor_max = round(data.max);
        }
        voiceEvent('voice_turn', values);
      } catch (_) {}
    }
    function override(action, method) {
      parentMethod = method === 'tap' || method === 'key' ? method : null;
      var values = { action: action };
      if (parentMethod) values.method = parentMethod;
      voiceEvent('parent_override', values);
    }
    function gardenGrowth(word, outcome) {
      voiceEvent('garden_growth', { word: word, outcome: outcome });
    }

    var lastPhase = '';
    function emitState(phase, extra) {
      if (cancelled) return;
      lastPhase = phase;
      var s = currentSettings();
      var payload = Object.assign({
        phase: phase,
        target: target,
        tryNumber: tryNumber,
        maxTries: s.maxTries,
        threshold: getThresholdForTry(tryNumber, s)
      }, extra || {});
      if (typeof params.onState === 'function') params.onState(payload);
    }

    function trackAttempt(passed, score) {
      var value = typeof score === 'number' && isFinite(score) ? Math.max(0, Math.min(1, score)) : 0;
      var word = target.toLowerCase();
      trackAnalytics('retry_attempt', { word: word, try: tryNumber, passed: passed, score: Math.round(value * 100) / 100 });
      if (passed) trackAnalytics('retry_pass', { word: word, pass_try: tryNumber });
    }

    function emitDebug(entry) {
      if (typeof params.onDebug === 'function') {
        params.onDebug(Object.assign({ at: Date.now() }, entry));
      }
    }

    function clearTimers() {
      clearTimeout(langTimer); langTimer = null;
      clearTimeout(silenceTimer); silenceTimer = null;
      clearTimeout(vadGraceTimer); vadGraceTimer = null;
    }

    function clearPermission() {
      clearTimeout(permissionTimer);
      clearTimeout(helpTimer);
      if (helpButton) {
        helpButton.onclick = null;
        helpButton.hidden = true;
        if (helpButton.remove) helpButton.remove();
        helpButton = null;
      }
    }

    function offerSkip() {
      if (params.hasSkipButton || ending || settled || typeof document === 'undefined' || !document.body) return;
      helpButton = document.createElement('button');
      helpButton.type = 'button';
      helpButton.textContent = 'Skip this turn · 家長跳過這一題';
      helpButton.style.cssText = 'position:fixed;right:12px;bottom:max(16px,env(safe-area-inset-bottom));z-index:2147483647;min-height:44px;padding:8px 14px;border:1px solid #345;border-radius:14px;background:white;color:#234;font:16px system-ui';
      helpButton.onclick = function () { controller.skip('tap'); };
      document.body.appendChild(helpButton);
    }

    function stopRecognition() {
      clearTimeout(restartTimer);
      var r = rec;
      rec = null;
      if (r) {
        if (data) { try { r.onsoundstart = r.onspeechstart = null; } catch (_) {} }
        r.onstart = r.onend = r.onresult = r.onerror = r.onnomatch = null;
        try { r.abort(); } catch (_) { try { r.stop(); } catch (_2) {} }
      }
    }

    function stopInputs() {
      clearTimers();
      clearPermission();
      clearTimeout(deadlineTimer);
      listening = false;
      stopRecognition();
      if (vad) { vad.stop(); vad = null; }
    }

    function cleanup() {
      stopInputs();
      if (useTts && typeof window !== 'undefined' && window.speechSynthesis && (!params.storyMode || speakingAppAudio || !params.preserveOtherSpeech)) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
      if (activeSession === controller) activeSession = null;
    }

    function finish(result) {
      if (settled) return;
      settled = true;
      cleanup();
      result.outcome = { match: 'matched', 'voice-attempt-pass': 'sound-attempt',
        'parent-approved': 'parent', 'final-model': 'modeled', skipped: 'skipped' }[result.reason];
      if (parentMethod) result.parentMethod = parentMethod;
      endMetrics(result);
      // The story reader resolves choiceIndex to the actual label in onResult.
      try {
        if (typeof params.onResult === 'function') params.onResult(result);
      } finally {
        recordTurn(result, data && gardenGrowth);
        resolvePromise(result);
      }
    }

    var speakGen = 0;
    async function speak(text, opts) {
      if (cancelled || settled) return;
      var custom = typeof params.feedback === 'function' ? params.feedback : null;
      if (!useTts && !custom) return;
      var gen = ++speakGen;
      speakingAppAudio = true;
      listening = false;
      stopRecognition();
      if (vad) vad.setMuted(true);
      if (custom) {
        var played = await custom(lastPhase, text);
        if (played === false && gen === speakGen && !cancelled && !settled && useTts) await speakText(text, currentSettings(), opts);
      } else {
        await speakText(text, currentSettings(), opts);
      }
      if (gen !== speakGen) return;
      speakingAppAudio = false;
      if (vad) vad.setMuted(false, 350);
    }

    var langIndex = 0;
    var langTimer = null;
    var disabledLangs = {};
    function currentLang() {
      var langs = params.langs || (params.lang ? [params.lang] : ['en-US']);
      var l = langs[langIndex % langs.length];
      if (disabledLangs[l]) l = langs[0] && !disabledLangs[langs[0]] ? langs[0] : 'en-US';
      return l;
    }
    function recognitionError(er) {
      emitDebug({ type: 'asr-error', error: er });
      if (er === 'not-allowed' || er === 'service-not-allowed' || er === 'audio-capture' || er === 'language-not-supported') {
        fatalAsr = true;
        clearTimeout(langTimer);
        clearTimeout(restartTimer);
      }
      var hasVad = !!(vad && vad.isActive());
      if (typeof params.onRecognitionError === 'function') params.onRecognitionError(er, { vadActive: hasVad });
      // Speech recognition may be blocked separately from the raw mic.
      if (fatalAsr && !hasVad) completeTurn();
    }

    function startRecognitionForTurn() {
      stopRecognition();
      if (fatalAsr || !useMic || !SR || cancelled || !listening) return;
      try {
        rec = new SR();
        rec.lang = currentLang();
        rec.continuous = false;
        rec.interimResults = true;
        rec.maxAlternatives = 5;
        if (data) {
          try {
            rec.onsoundstart = rec.onspeechstart = function () { if (rec === mine) soundOnset(); };
          } catch (_) { /* VAD can still detect the first sound. */ }
        }
        rec.onresult = function (ev) {
          if (rec !== mine || fatalAsr || !listening || speakingAppAudio || cancelled) return;
          var results = ev.results;
          var from = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
          if (data) {
            for (var n = from; n < results.length; n++) {
              resultMetrics(results[n], results[n].isFinal, n, mine.lang);
            }
          }
          for (var i = from; i < results.length; i++) {
            var r = results[i];
            var alts = [];
            for (var j = 0; j < r.length; j++) {
              if (r[j] && r[j].transcript) {
                alts.push({ transcript: r[j].transcript, confidence: r[j].confidence });
              }
            }
            if (alts.length) {
              handleRecognitionAlts(alts, !!r.isFinal);
            }
          }
        };
        var mine = rec;
        rec.onerror = function (ev) {
          if (rec !== mine || fatalAsr) return;
          var er = ev && ev.error;
          micEvent('recognition', er === 'not-allowed' || er === 'service-not-allowed' ? 'denied' : 'unknown', er || 'other');
          if (er === 'language-not-supported' && params.langs && mine.lang !== 'en-US') {
            disabledLangs[mine.lang] = true;
            langIndex = 0;
            return;
          }
          recognitionError(er);
        };
        rec.onend = function () {
          // If we're still listening on this try, gently restart ASR
          if (fatalAsr) { if (rec === mine) rec = null; return; }
          if (listening && !speakingAppAudio && !cancelled && !settled) {
            restartTimer = setTimeout(function () {
              if (fatalAsr || rec !== mine) return;
              if (listening && !speakingAppAudio && !cancelled && !settled) {
                startRecognitionForTurn();
              }
            }, params.storyMode ? 250 : 180);
          }
        };
        rec.start();
      } catch (err) {
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        micEvent('recognition', denied ? 'denied' : 'unknown', (err && err.name) || 'other');
        if (denied) recognitionError('not-allowed');
        emitDebug({ type: 'asr-start-failed', error: String(err) });
      }
    }

    async function handleMatch(score, transcript, via, reason) {
      if (ending || settled || cancelled) return;
      ending = true;
      stopInputs();

      var said = chosenTarget || target;
      var praise = reason === 'voice-attempt-pass'
        ? ('Great trying! ' + said.charAt(0).toUpperCase() + said.slice(1) + '! You did it!')
        : ('Yes! ' + said.charAt(0).toUpperCase() + said.slice(1) + '! Great job!');

      emitState('success', {
        reason: reason,
        score: score,
        transcript: transcript,
        via: via,
        message: praise
      });
      if (reason !== 'parent-approved') trackAttempt(true, score);
      emitDebug({ type: 'pass', tryNumber: tryNumber, reason: reason, score: score, transcript: transcript, via: via });

      await speak(praise, { rate: Math.min(1.0, currentSettings().ttsRate + 0.08) });

      finish({
        passed: true,
        reason: reason,
        tries: tryNumber,
        bestScore: Math.max(bestOverall.score, score),
        bestTranscript: transcript || bestOverall.transcript,
        matchedVia: via || bestOverall.via,
        target: target,
        chosen: chosenTarget || target,
        choiceIndex: chosenIndex != null ? chosenIndex : currentChoice,
        vadTriggered: vadTriggeredAny
      });
    }

    // One terminal path for silence, an unanswered permission prompt and
    // externally bounded turns (songs). A real earlier effort still counts.
    async function completeTurn() {
      if (settled || ending || cancelled) return;
      if (vadTriggeredAny) {
        return handleMatch(bestOverall.score, bestOverall.transcript || '(voice attempt)', 'vad', 'voice-attempt-pass');
      }
      ending = true;
      stopInputs();
      var finalMsg = "It's " + target + '! ' + modelText + " Nice listening, let's keep going!";
      emitState('final-model', { reason: 'final-model', message: finalMsg });
      trackAttempt(false, currentTryBest.score);
      emitDebug({ type: 'final-model', tryNumber: tryNumber });
      await speak(finalMsg);
      finish({
        passed: true, reason: 'final-model', tries: tryNumber,
        bestScore: bestOverall.score, bestTranscript: bestOverall.transcript,
        matchedVia: bestOverall.via, target: target, vadTriggered: vadTriggeredAny
      });
    }

    async function handleMissAndEscalate(wasVoiceAttempt) {
      if (settled || cancelled || ending || parentApproved) return;
      clearTimers();
      listening = false;
      stopRecognition();

      var s = currentSettings();
      if (tryNumber >= s.maxTries) return completeTurn();

      // Miss on Try 1 .. N-1: warm praise + slow syllable model + invite next try
      var feedback = wasVoiceAttempt
        ? ('Great trying! Listen: ' + modelText + " Let's try again!")
        : ("I'm listening! " + modelText + ' Can you say ' + target + '?');

      emitState('modeling', {
        wasVoiceAttempt: wasVoiceAttempt,
        score: currentTryBest.score,
        transcript: currentTryBest.transcript,
        message: feedback
      });
      trackAttempt(false, currentTryBest.score);
      emitDebug({
        type: 'retry',
        fromTry: tryNumber,
        toTry: tryNumber + 1,
        wasVoiceAttempt: wasVoiceAttempt,
        score: currentTryBest.score
      });

      await speak(feedback);
      if (cancelled || settled || ending || parentApproved) return;

      tryNumber += 1;
      beginListeningTurn();
    }

    function handleRecognitionAlts(alts, isFinal) {
      if (!listening || speakingAppAudio || cancelled || settled || parentApproved) return;
      var s = currentSettings();
      var threshold = getThresholdForTry(tryNumber, s);
      var texts = alts.map(function (a) { return typeof a === 'string' ? a : String(a && a.transcript || ''); });
      // Navigation is a parent command, never a child's answer or a failed try.
      var nav = params.pageNavigation;
      if (nav && window.pageRequest) {
        var page = window.pageRequest(texts[0], nav.count, isFinal);
        if (page !== null) {
          // Discard only this pending sound, retaining effort on earlier tries.
          if (isFinal || /\bpages?\b/i.test(texts[0])) {
            clearTimeout(vadGraceTimer); vadGraceTimer = null;
            vadTriggeredAny = vadBeforeTry;
            if (vad && vad.isSpeaking()) vad.setMuted(false);
          }
          if (page) {
            controller.cancel();
            nav.go(page);
          }
          return;
        }
      }
      if (typeof params.routeRecognition === 'function') {
        var route = params.routeRecognition(texts, isFinal);
        if (route && route.wait) return;
        if (route && typeof route.run === 'function') {
          controller.cancel();
          route.run();
          return;
        }
        if (route && route.accept) {
          var t0 = texts.filter(function (t) { return route.acceptTest ? route.acceptTest(t) : true; });
          if (route.accept !== target) chosenTarget = route.accept;
          handleMatch(1, t0[0] || texts[0], 'story-word', 'match');
          return;
        }
      }
      var scored;
      if (typeof params.evaluate === 'function') {
        var evl = params.evaluate(texts, isFinal, tryNumber, threshold) || {};
        if (evl.wait) return;
        if (data) data.storyMatch = evl.matchType;
        if (evl.accept) {
          if (evl.accept !== target) chosenTarget = evl.accept; else chosenTarget = null;
          chosenIndex = evl.index;
          handleMatch(typeof evl.score === 'number' ? evl.score : 1, evl.transcript || texts[0], 'story-word', 'match');
          return;
        }
        var finalTranscript = texts.filter(Boolean)[0] || '';
        scored = { score: Math.max(0, Math.min(0.99, evl.score || 0)), bestTranscript: evl.ignore ? '' : finalTranscript, matchedVia: evl.reject ? 'rejected' : 'none', details: [] };
        if (evl.reject) scored.score = Math.min(scored.score, Math.max(0, threshold - 0.01));
        if (threshold === 0 && evl.finalChoice != null) currentChoice = evl.finalChoice;
      } else {
        scored = scoreAttempt(alts, target, synonyms);
      }

      emitDebug({
        type: 'asr-result',
        tryNumber: tryNumber,
        threshold: threshold,
        isFinal: isFinal,
        score: scored.score,
        bestTranscript: scored.bestTranscript,
        matchedVia: scored.matchedVia,
        details: scored.details
      });

      if (scored.score > currentTryBest.score) {
        currentTryBest = { score: scored.score, transcript: scored.bestTranscript, via: scored.matchedVia };
      }
      if (scored.score > bestOverall.score) {
        bestOverall = { score: scored.score, transcript: scored.bestTranscript, via: scored.matchedVia };
      }

      // Pass immediately if score meets threshold (even on interim results for snappy toddler response!)
      if (scored.score >= threshold && threshold > 0) {
        handleMatch(scored.score, scored.bestTranscript, scored.matchedVia, 'match');
        return;
      }

      // A zero threshold is for effort, not a text wildcard. Keep normal
      // word matches immediate. An unrelated transcript cannot turn steady
      // background audio into an attempt. Only a detector event qualifies.
      if (threshold === 0 && scored.bestTranscript) {
        var matchFloor = getThresholdForTry(Math.max(1, tryNumber - 1), Object.assign({}, s, { maxTries: Math.max(2, s.maxTries) }));
        // Story choices return a final index at threshold zero. Respect
        // their own vetoes and final-only mode before counting a word match.
        var eligible = !params.evaluate || (isFinal && evl && !evl.reject && evl.finalChoice != null);
        if (eligible && scored.score >= matchFloor) {
          handleMatch(scored.score, scored.bestTranscript, params.evaluate ? 'story-word' : scored.matchedVia, 'match');
        }
        return;
      }

      // If final result missed threshold, escalate after a tiny grace window (so we don't cut off)
      if (isFinal && scored.bestTranscript) {
        clearTimeout(vadGraceTimer);
        vadGraceTimer = setTimeout(function () {
          if (listening && !settled && !cancelled) {
            handleMissAndEscalate(true);
          }
        }, 350);
      }
    }

    async function handleVadAttempt(info) {
      if (!listening || speakingAppAudio || cancelled || settled || parentApproved) return;
      vadTriggeredAny = true;
      var attemptTry = tryNumber;
      var s = currentSettings();
      var threshold = getThresholdForTry(tryNumber, s);

      emitDebug({
        type: 'vad-attempt',
        tryNumber: tryNumber,
        threshold: threshold,
        durationMs: info.durationMs,
        peakRms: info.peakRms,
        synthetic: !!info.synthetic
      });

      // Future enrollment hook: if a provider is registered, blend its acoustic score
      if (enrollmentProvider && params.childId && typeof enrollmentProvider.hasTemplates === 'function') {
        try {
          if (enrollmentProvider.hasTemplates(params.childId, target)) {
            var enrollRes = await enrollmentProvider.scoreAudioFeatures(params.childId, target, info);
            if (!listening || tryNumber !== attemptTry || settled || ending) return;
            if (enrollRes && typeof enrollRes.score === 'number' && enrollRes.score >= threshold && threshold > 0) {
              handleMatch(enrollRes.score, '[voice-template]', 'enrollment', 'match');
              return;
            }
          }
        } catch (err) {
          emitDebug({ type: 'enrollment-error', error: String(err) });
        }
      }

      if (!listening || tryNumber !== attemptTry || settled || ending) return;
      // On paged stories allow the recognizer to distinguish a page request
      // from a final-try sound before counting it as a child's answer.
      if (threshold === 0 && !(params.pageNavigation && rec && !fatalAsr)) {
        handleMatch(currentTryBest.score, currentTryBest.transcript || '(voice attempt)', 'vad', 'voice-attempt-pass');
        return;
      }

      clearTimeout(vadGraceTimer);
      vadGraceTimer = setTimeout(function () {
        if (!listening || settled || cancelled || tryNumber !== attemptTry) return;
        if (threshold === 0) {
          handleMatch(currentTryBest.score, currentTryBest.transcript || '(voice attempt)', 'vad', 'voice-attempt-pass');
        } else {
          handleMissAndEscalate(true);
        }
      }, info.graceMs != null ? info.graceMs : 900);
    }

    function beginListeningTurn() {
      if (cancelled || settled || ending || parentApproved) return;
      clearTimers();
      vadBeforeTry = vadTriggeredAny;
      currentTryBest = { score: 0, transcript: '', via: 'none' };
      listening = true;
      if (data && data.firstListen === null) data.firstListen = Date.now();

      var s = currentSettings();
      var threshold = getThresholdForTry(tryNumber, s);
      emitState('listening', {
        message: tryNumber >= s.maxTries
          ? ('Give it one more try! Say "' + target + '"!')
          : ('Say "' + target + '"!')
      });
      emitDebug({ type: 'listen-start', tryNumber: tryNumber, maxTries: s.maxTries, threshold: threshold });

      startRecognitionForTurn();

      if (ending || settled) return;
      if (!fatalAsr && params.langs && params.langs.length > 1 && useMic) {
        var switchLang = function () {
          if (fatalAsr || !listening || cancelled || settled || speakingAppAudio) return;
          if (!((vad && vad.isSpeaking()) || vadGraceTimer)) {
            langIndex++;
            startRecognitionForTurn();
          }
          langTimer = setTimeout(switchLang, 3000);
        };
        langTimer = setTimeout(switchLang, 3000);
      }

      if (params.openEnded) return;
      var extended = 0;
      var onSilence = function () {
        if (listening && !settled && !cancelled) {
          if (extended < (params.storyMode ? 4000 : 1200) && ((vad && vad.isSpeaking()) || vadGraceTimer)) {
            extended += 400;
            silenceTimer = setTimeout(onSilence, 400);
            return;
          }
          handleMissAndEscalate(false);
        }
      };
      silenceTimer = setTimeout(onSilence, s.silenceTimeoutMs || 6500);
    }

    var promise = new Promise(function (resolve) {
      resolvePromise = resolve;
    });

    var controller = {
      promise: promise,
      cancel: function () {
        if (settled) return;
        cancelled = true;
        settled = true;
        cleanup();
        var result = {
          passed: false,
          reason: 'cancelled',
          outcome: 'skipped',
          tries: tryNumber,
          bestScore: bestOverall.score,
          bestTranscript: bestOverall.transcript,
          matchedVia: bestOverall.via,
          target: target,
          vadTriggered: vadTriggeredAny
        };
        endMetrics(result);
        resolvePromise(result);
      },
      skip: function (method) {
        if (settled) return;
        override('skip', method);
        finish({
          passed: true,
          reason: 'skipped',
          tries: tryNumber,
          bestScore: bestOverall.score,
          bestTranscript: bestOverall.transcript,
          matchedVia: bestOverall.via,
          target: target,
          vadTriggered: vadTriggeredAny
        });
      },
      approve: function (method) {
        if (settled || ending || parentApproved) return;
        override('approve', method);
        parentApproved = true;
        clearTimers();
        handleMatch(1, bestOverall.transcript, 'parent', 'parent-approved');
      },
      // Deterministic test hooks for headless Chrome & unit tests
      simulateRecognition: function (alternatives, isFinal) {
        if (data && listening && !speakingAppAudio && !settled) resultMetrics(alternatives, isFinal !== false, 0, currentLang());
        handleRecognitionAlts(alternatives, isFinal !== false);
      },
      simulateVad: function (info) {
        return handleVadAttempt(Object.assign({ durationMs: 350, peakRms: 0.08, synthetic: true, graceMs: 50 }, info || {}));
      },
      getState: function () {
        var s = currentSettings();
        return {
          target: target,
          tryNumber: tryNumber,
          maxTries: s.maxTries,
          threshold: getThresholdForTry(tryNumber, s),
          listening: listening,
          settled: settled
        };
      }
    };

    activeSession = controller;
    startMetrics();

    // Kick off session: init VAD (if useMic), speak initial prompt, then start Try 1
    (async function run() {
      emitState('prompting', { message: promptText });
      if (params.turnTimeoutMs > 0) deadlineTimer = setTimeout(completeTurn, params.turnTimeoutMs);
      if (useMic) {
        vad = createVadMonitor({
          getSettings: currentSettings,
          useUnlockedAudio: !!params.storyMode,
          tolerateShouting: !!params.storyMode,
          onLevel: function (l) {
            if (data) sampleLevel(l);
            if (!cancelled && !settled && typeof params.onVadLevel === 'function') params.onVadLevel(l);
          },
          onAttempt: handleVadAttempt,
          onError: function (err) {
            micError = err && err.name;
            emitDebug({ type: 'vad-error', error: String(err) });
          }
        });
        helpTimer = setTimeout(offerSkip, 800);
        permissionTimer = setTimeout(function () {
          if (settled || ending) return;
          micEvent('vad', 'timeout', 'timeout');
          emitDebug({ type: 'vad-timeout' });
          if (typeof params.onVadInit === 'function') params.onVadInit(false, 'timeout');
          completeTurn(); // stop() will also dispose any late permission grant
        }, params.micTimeoutMs || 6000);
        var vadOk = await vad.start();
        clearPermission();
        if (ending || cancelled || settled) return;
        var refused = micError === 'NotAllowedError' || micError === 'PermissionDeniedError' || micError === 'SecurityError';
        micEvent('vad', vadOk ? 'granted' : (refused ? 'denied' : 'unavailable'), vadOk ? null : micError || 'NotSupported');
        emitDebug({ type: 'vad-init', ok: vadOk });
        if (typeof params.onVadInit === 'function') params.onVadInit(vadOk, micError);
        if (!vadOk && refused) {
          recognitionError('not-allowed');
          return;
        }
      }
      if (cancelled || settled || ending || parentApproved) return;
      if (!params.skipPrompt) await speak(promptText);
      else if (useMic) await new Promise(function (r) { setTimeout(r, 200); });
      if (cancelled || settled) return;
      beginListeningTurn();
    })();

    return controller;
  }

  // =========================================================================
  // 7. Browser capability helper
  // =========================================================================

  function getCapabilities() {
    var hasWindow = typeof window !== 'undefined';
    var SR = hasWindow ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null;
    var hasGetUserMedia = !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    var hasTts = !!(hasWindow && 'speechSynthesis' in window);
    var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    var isIOS = /iP(hone|ad|od)/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isStandalone = hasWindow && (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);

    return {
      speechRecognition: !!SR && (!hasWindow || window.isSecureContext !== false),
      vad: hasGetUserMedia && hasWindow && !!(window.AudioContext || window.webkitAudioContext),
      tts: hasTts,
      isIOS: isIOS,
      isStandalone: isStandalone
    };
  }

  return {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    THRESHOLD_PROFILES: THRESHOLD_PROFILES,
    VAD_PROFILES: VAD_PROFILES,
    normalizeText: normalizeText,
    toddlerPhonetic: toddlerPhonetic,
    normalizedEditDistance: normalizedEditDistance,
    scoreSingleWord: scoreSingleWord,
    stripEpenthesis: stripEpenthesis,
    scoreAttempt: scoreAttempt,
    getThresholdForTry: getThresholdForTry,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    setEnrollmentProvider: setEnrollmentProvider,
    getEnrollmentProvider: getEnrollmentProvider,
    createVadMonitor: createVadMonitor,
    unlockAudio: unlockAudio,
    speakText: speakText,
    getCapabilities: getCapabilities,
    ask: ask
  };
}));
