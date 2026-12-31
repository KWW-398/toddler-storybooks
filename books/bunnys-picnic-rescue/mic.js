// Recognition is scoped to a page or a reply window.
(() => {
  'use strict';
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!Recognition && window.isSecureContext !== false;

  const commands = {
    next: /^(?:(?:go (?:to (?:the )?)?)?next(?: page)?|(?:go )?forward|turn (?:the )?page|下一[頁页張张]|往後翻)$/,
    back: /^(?:(?:go )?back(?: a page)?|(?:go to (?:the )?)?(?:previous|prior)(?: page)?|上一[頁页張张]|回上一[頁页]|往前翻)$/,
    again: /^(?:again|replay|read(?: it)? again|repeat(?: (?:that|it))?|one more time|再(?:來|来|念|唸|讀|读|聽|听)?一[次遍]|重[讀读播])$/,
    home: /^(?:(?:go )?home|(?:go (?:back )?to (?:the )?)?bookshelf|back to (?:the )?(?:bookshelf|home)|回(?:到)?(?:[書书]架|首[頁页]|家)|[書书]架|首[頁页])$/,
    start: /^(?:start(?: over| again)?|restart|from the beginning|[開开]始|重(?:新[開开]始|來|来)|[從从][頭头][開开]始)$/,
    pause: /^(?:pause(?: (?:it|reading))?|[暫暂]停)$/,
    off: /^(?:(?:turn (?:the )?)?(?:mic|microphone|voice) off|turn off (?:the )?(?:mic|microphone|voice)|stop listening|[關关](?:掉|閉|闭)?[麥麦]克[風风]|停止[聆收]?[聽听])$/
  };

  function clean(text) {
    return typeof text === 'string' ? text.toLowerCase()
      .replace(/['’]/g, '').replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').trim()
      .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, '$1')
      .replace(/^please | please$|^[請请]|[呀啊喔哦啦吧]$/g, '').trim() : '';
  }

  // Only accept a full reply, not a keyword inside a question or a refusal.
  function match(text, turn) {
    const t = clean(text);
    if (!t) return '';
    const aliases = turn ? [turn.answer, turn.zh, ...(turn.words || [])].map(clean).filter(Boolean) : [];
    if (aliases.includes(t)) return 'answer';
    for (const key in commands) if (commands[key].test(t)) return key;
    if (!aliases.length) return '';
    const phrase = t.replace(/\b([a-z]+)(?: \1\b)+/g, '$1');
    if (aliases.some(a => phrase === a || [2, 3, 4].some(n =>
      t === Array(n).fill(a).join(' ') || t === a.repeat(n)))) return 'answer';
    if (aliases.includes('water') && /^(?:i (?:want|need|want to drink)|can i have|can i get|give me) (?:some |my )?water$/.test(phrase)) return 'answer';
    if (aliases.includes('help') && /^(?:(?:can|could|will) you help(?: me)?|i need (?:some |your )?help|help me)$/.test(phrase)) return 'answer';
    return '';
  }

  // Keep each native recognition instance separate. Aborted mobile sessions can
  // dispatch delayed events, even after a new page has started listening.
  let active;
  function release(session) {
    clearTimeout(session.timer);
    clearTimeout(session.partial);
    const r = session.rec;
    session.rec = null;
    if (r) {
      r.onstart = r.onaudiostart = r.onresult = r.onerror = r.onend = r.onnomatch = null;
      try { r.abort(); } catch (_) { try { r.stop(); } catch (_) {} }
    }
  }
  let flow = null;
  function stop() {
    const f = flow; flow = null;
    if (f) f.cancel();
    if (window.StoryVoice) window.StoryVoice.stopMonitor();
    const old = active;
    active = null;
    if (old) release(old);
  }

  function start({lang = 'en-US', onReady, onInput, onError, forgiving, pageNavigation, showIndicator, position}) {
    stop();
    if (!supported) return onError('Voice unavailable');
    if (forgiving && window.StoryVoice) {
      let mine = null;
      let notified = false;
      const ready = () => { if (!notified && flow === mine) { notified = true; onReady(); } };
      mine = window.StoryVoice.ask({
        ...forgiving,
        pageNavigation,
        lang,
        position,
        onReady: ready,
        onRecognitionError(err, info) {
          if (!info.vadActive && ['not-allowed','service-not-allowed','audio-capture'].includes(err)) {
            setTimeout(() => {
              if (flow === mine) {
                flow = null; mine.cancel();
                onError(err === 'not-allowed' ? 'Mic permission needed' : 'Voice unavailable');
              }
            }, 0);
          }
        },
        onResult(res) {
          if (flow !== mine) return;
          flow = null;
          if (res.passed) forgiving.choose(res);
        }
      });
      flow = mine;
      // The listener is starting. Keep the original ready callback tied to microphone readiness,
      // but don't wait forever if recognition alone is unavailable.
      setTimeout(ready, 300);
      return;
    }

    const s = active = {rec: null, failures: 0};
    function visible() {
      if (active !== s) return false;
      if (window.document && window.document.hidden) { stop(); return false; }
      return true;
    }
    function fail(reason) {
      if (visible()) { stop(); onError(reason); }
    }
    function begin() {
      if (!visible()) return;
      let r, opened = 0, partial = [], delivered = [], finalIndex = -1;
      const live = () => visible() && r === s.rec;
      function retry() {
        if (!live()) return;
        // Normal no-speech endings are harmless. Bound rapid loops if a
        // browser refuses to start, or closes sessions immediately.
        s.failures = opened && Date.now() - opened >= 1000 ? 0 : s.failures + 1;
        release(s);
        if (s.failures >= 4) return fail('Tap the mic to retry');
        s.timer = setTimeout(begin, 300 + 250 * s.failures);
      }
      function ready() {
        if (!live() || opened) return;
        opened = Date.now();
        clearTimeout(s.timer);
        s.timer = setTimeout(retry, 45000);
        onReady();
      }
      function deliver(values, final = true) {
        if (!live() || !values.length) return;
        if (pageNavigation && window.pageRequest) {
          const page = window.pageRequest(values[0], pageNavigation.count, final);
          if (page !== null) {
            if (page) pageNavigation.go(page);
            return;
          }
        }
        const fresh = values.filter(v => !delivered.includes(v));
        if (!fresh.length) return;
        delivered = values;
        const accepted = onInput(fresh);
        if (accepted && live()) stop();
      }
      try {
        r = s.rec = new Recognition();
        r.lang = lang;
        r.continuous = false;
        r.interimResults = true;
        r.maxAlternatives = 3;
        r.onstart = r.onaudiostart = ready;
        r.onresult = event => {
          if (live()) { try { window.Analytics?.recognition(event, 'commands'); } catch (_) {} }
          ready();
          for (let i = event.resultIndex || 0; live() && i < event.results.length; i++) {
            if (i <= finalIndex) continue;
            const row = event.results[i];
            const values = [...new Set(Array.from(row, alt => alt.transcript.trim()).filter(Boolean))];
            clearTimeout(s.partial);
            partial = [];
            if (row.isFinal) {
              finalIndex = i;
              deliver(values);
            } else {
              partial = values.slice(0, 1);
              s.partial = setTimeout(() => deliver(partial, false), 900);
            }
          }
        };
        r.onend = () => { deliver(partial); retry(); };
        r.onnomatch = retry;
        r.onerror = event => {
          if (!live()) return;
          try { window.Analytics?.micError(event.error, 'commands'); } catch (_) {}
          if (event.error === 'aborted' || event.error === 'no-speech') return retry();
          const reason = {
            'not-allowed': 'Mic permission needed',
            'service-not-allowed': 'Voice unavailable',
            'audio-capture': 'Mic unavailable',
            'language-not-supported': 'Listening language unavailable',
            network: 'Voice connection lost'
          };
          fail(reason[event.error] || 'Voice paused');
        };
        s.timer = setTimeout(() => { if (live()) fail('Tap the mic to retry'); }, 12000);
        r.start();
      } catch (error) {
        try { window.Analytics?.micError(error.name, 'commands'); } catch (_) {}
        if (r && live()) retry();
        else if (!r) fail('Voice unavailable');
      }
    }
    begin();
    if (showIndicator && window.StoryVoice) {
      window.StoryVoice.showCommands({label: languageLabel(lang), position});
    }
  }
  function languageLabel(lang) { return lang === 'zh-TW' ? '下一頁 / 上一頁' : 'Next / Back'; }
  window.PicnicMic = {supported, start, stop, match};
})();

