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
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  let active = false, enteredNative = false;
  let down = null;

  function showControls() {
    if (!active) return;
    active = false;
    document.body.classList.remove('picture-mode');
    main.removeAttribute('tabindex');
    main.removeAttribute('aria-label');
    layout();
    button.focus({preventScroll: true});
    // The regular page reader may already have gone fullscreen at Start.
    if (enteredNative && nativeElement() === root && exit) {
      try { Promise.resolve(exit.call(document)).catch(() => {}); } catch (_) {}
    }
    enteredNative = false;
  }

  button.addEventListener('click', () => {
    active = true;
    down = null;
    document.body.classList.add('picture-mode');
    main.tabIndex = -1;
    main.setAttribute('aria-label', 'Full screen. Tap or press Escape to show controls. 點一下顯示按鈕。');
    main.focus({preventScroll: true});
    layout();
    if (!nativeElement() && request) {
      enteredNative = true;
      try {
        Promise.resolve(request.call(root)).catch(() => { enteredNative = false; });
      } catch (_) { enteredNative = false; }
    }
  });

  function nativeChanged() {
    if (!nativeElement()) showControls();
  }
  document.addEventListener('fullscreenchange', nativeChanged);
  document.addEventListener('webkitfullscreenchange', nativeChanged);
  document.addEventListener('keydown', e => {
    if (active && e.key === 'Escape') showControls();
  });

  // A page swipe should not also reveal the toolbar. A click (including a tap
  // in the letterbox area) restores it without activating a newly visible button.
  document.addEventListener('pointerdown', e => {
    if (active) down = [e.clientX, e.clientY];
  }, {passive: true});
  document.addEventListener('click', e => {
    if (!active || e.target === button || button.contains(e.target)) return;
    if (down && e.detail && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 16) return;
    showControls();
  }, true);
  return showControls;
}
