// Both readers keep playing and listening on the same page. The CSS view also
// works in browsers that cannot put an entire document into native fullscreen.
export function installFullscreen(toolbar, before = null, layout = () => {}) {
  const root = document.documentElement;
  const main = document.querySelector('main');
  const button = document.createElement('button');
  button.id = 'fullscreenBtn';
  button.className = 'tool';
  button.type = 'button';
  button.title = 'Full screen · 全螢幕';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
  toolbar.insertBefore(button, before);

  const nativeElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  const hideDelay = 4000;
  let active = false, autoHide = false;
  let timer, down = null;

  function hideControls() {
    clearTimeout(timer);
    if (active) return;
    active = true;
    down = null;
    document.body.classList.add('picture-mode');
    main.tabIndex = -1;
    main.setAttribute('aria-label', 'Full screen. Tap or press Escape to show controls. 點一下顯示按鈕。');
    main.focus({preventScroll: true});
    layout();
  }

  // Only Start and the expand button ask for browser fullscreen. A tap
  // temporarily changes the layout without interrupting audio or recognition.
  function start() {
    autoHide = true;
    hideControls();
    if (!nativeElement() && request) {
      try { Promise.resolve(request.call(root)).catch(() => {}); } catch (_) {}
    }
  }
  button.addEventListener('click', start);

  function showControls() {
    clearTimeout(timer);
    if (!active) return;
    active = false;
    document.body.classList.remove('picture-mode');
    main.removeAttribute('tabindex');
    main.removeAttribute('aria-label');
    layout();
    button.focus({preventScroll: true});
  }

  function scheduleHide() {
    clearTimeout(timer);
    if (active || !autoHide || document.hidden) return;
    timer = setTimeout(() => {
      // Leave help and microphone recovery controls available until resolved.
      if (!document.querySelector('dialog[open], #resumeBtn:not([hidden]), #status:enabled')) hideControls();
    }, hideDelay);
  }

  function leaveFullscreen() {
    autoHide = false;
    showControls();
  }
  function nativeChanged() {
    if (!nativeElement()) leaveFullscreen();
  }
  document.addEventListener('fullscreenchange', nativeChanged);
  document.addEventListener('webkitfullscreenchange', nativeChanged);
  document.addEventListener('visibilitychange', scheduleHide);
  document.addEventListener('close', scheduleHide, true);
  document.addEventListener('keydown', e => {
    if (!autoHide || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') leaveFullscreen();
    else if (e.key === 'Tab') clearTimeout(timer);
    else scheduleHide();
  });

  // Capture presses before child controls handle them, including choice
  // buttons that stop propagation. Never hide the toolbar under a held finger.
  document.addEventListener('pointerdown', e => {
    clearTimeout(timer);
    down = [e.clientX, e.clientY];
  }, true);
  document.addEventListener('pointerup', scheduleHide, true);
  document.addEventListener('pointercancel', scheduleHide, true);
  document.addEventListener('click', e => {
    if (!autoHide || button.contains(e.target)) return;
    if (active) {
      if (down && e.detail && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 16) return;
      showControls();
    }
    scheduleHide();
  }, true);
  return {start, showControls};
}
