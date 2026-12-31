// Keep one recorder track across book navigations. Never monitor the microphone
// through the speakers, or reroute the reader's own playback through this mix.
const site = new URL('../', import.meta.url);
const stop = stream => stream?.getTracks().forEach(track => track.stop());

export function createMix(micStream) {
  let ctx, output, stories;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    ctx = new Context();
    // A suspended context would silently lose the microphone recording.
    if (ctx.state !== 'running') throw new Error('No active audio context');
    output = ctx.createMediaStreamDestination();
    ctx.createMediaStreamSource(micStream).connect(output);
    stories = ctx.createGain();
    stories.gain.value = 0.35; // Keep spoken feedback in the foreground.
    stories.connect(output);
  } catch (_) {
    stop(output?.stream);
    ctx?.close().catch(() => {});
    return {stream: micStream, attach() {}, close() {}};
  }

  let detach = () => {};
  let closed = false;
  function attach(frame) {
    detach();
    if (closed) return;
    let doc;
    try { doc = frame.document; } catch (_) { return; }
    if (!doc || !['books/', 'episodes/'].some(path => doc.URL.startsWith(site.href + path))) return;

    function isStoryAsset(url) {
      if (!url) return false;
      const src = new URL(url, doc.baseURI);
      if (!src.href.startsWith(site.href)) return false;
      return /^(?:(?:books|episodes)\/[\w-]+\/(?:audio|video)|assets\/talk\/audio)\//.test(
        src.pathname.slice(site.pathname.length));
    }

    const inputs = new Map();
    function add(key, stream) {
      try {
        const node = ctx.createMediaStreamSource(stream);
        node.connect(stories);
        inputs.set(key, {node, stream});
      } catch (_) { stop(stream); }
    }
    function remove(key) {
      const input = inputs.get(key);
      if (!input) return;
      input.node.disconnect();
      stop(input.stream);
      inputs.delete(key);
    }

    // The story's Web Audio nodes live in a different AudioContext. Bridge
    // them through a stream, connecting only the built-in narration sources.
    let bridge;
    function narration(source, url) {
      if (!isStoryAsset(url)) return;
      if (!bridge) {
        bridge = source.context.createMediaStreamDestination();
        add(bridge, bridge.stream);
      }
      source.connect(bridge);
    }
    frame.__feedbackNarration = narration;

    // HTML capture is optional. Ignore muted looping illustrations and
    // immediately discard video tracks. Only audio reaches the recorder.
    function media({type, target: el}) {
      if (!el.matches?.('#player, #pageVideo, #v0, #v1')) return;
      if ((type !== 'playing' && type !== 'volumechange') || el.paused || el.muted ||
          !el.volume || el.srcObject || !isStoryAsset(el.currentSrc)) return remove(el);
      if (inputs.has(el)) return;
      try {
        const captured = el.captureStream();
        captured.getVideoTracks().forEach(track => track.stop());
        add(el, captured);
      } catch (_) { /* Browser does not support capturing this element. */ }
    }
    const events = ['playing', 'volumechange', 'pause', 'ended', 'emptied', 'error'];
    events.forEach(type => doc.addEventListener(type, media, true));
    detach = () => {
      events.forEach(type => doc.removeEventListener(type, media, true));
      inputs.forEach((_, key) => remove(key));
      try {
        frame.removeEventListener('pagehide', detach);
        if (frame.__feedbackNarration === narration) delete frame.__feedbackNarration;
      } catch (_) { /* The frame has already navigated away. */ }
      detach = () => {};
    };
    frame.addEventListener('pagehide', detach, {once: true});
  }

  return {
    stream: output.stream,
    attach,
    close() {
      if (closed) return;
      closed = true;
      detach();
      stop(output.stream);
      ctx.close().catch(() => {});
    }
  };
}
