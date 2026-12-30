// All readers keep playing and listening on the same page. The CSS view also
// works in browsers that cannot put an entire document into native fullscreen.
// Only the user's full-screen button enters this view.
export function installFullscreen(toolbar, before = null, layout = () => {}, options = {}) {
  const root = document.documentElement;
  const main = options.surface || document.querySelector('main');
  let button = options.button;
  if (!button) {
    button = document.createElement('button');
    button.id = 'fullscreenBtn';
    button.className = 'tool';
    button.type = 'button';
    button.title = 'Full screen · 全螢幕';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
    toolbar.insertBefore(button, before);
  }

  const nativeElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  let active = false, pending = false, down = null;
  const controls = 'button, a, input, select, textarea, label, summary, dialog, [role="button"], [role="group"], #choiceBar, #verbBar, #actions';

  function exitNative() {
    if (!nativeElement()) return;
    try {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(document)).catch(() => {});
    } catch (_) {}
  }

  function start() {
    if (active) return;
    active = true;
    down = null;
    document.body.classList.add('picture-mode');
    button.setAttribute('aria-pressed', 'true');
    if (!options.preserveSurface) {
      main.tabIndex = -1;
      main.setAttribute('aria-label', 'Full screen. Tap the middle of the picture or press Escape to show controls. 點一下圖片中間顯示按鈕。');
      main.focus({preventScroll: true});
    }
    layout(true);
    if (!nativeElement() && request) {
      try {
        pending = true;
        const result = request.call(root);
        if (result && typeof result.then === 'function') {
          Promise.resolve(result).then(() => {
            pending = false;
            // The user may have left picture mode before the browser finished entering.
            if (!active) exitNative();
          }, () => { pending = false; });
        } else pending = false;
      } catch (_) { pending = false; }
    }
  }

  function leaveFullscreen() {
    if (!active) return;
    active = false;
    down = null;
    document.body.classList.remove('picture-mode');
    button.setAttribute('aria-pressed', 'false');
    if (!options.preserveSurface) {
      main.removeAttribute('tabindex');
      main.removeAttribute('aria-label');
    }
    layout(false);
    exitNative();
    if (!options.preserveSurface) button.focus({preventScroll: true});
  }

  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    if (active) leaveFullscreen();
    else start();
  });

  function nativeChanged() {
    if (!nativeElement()) leaveFullscreen();
    else if (!active && pending) {
      pending = false;
      exitNative();
    }
  }
  document.addEventListener('fullscreenchange', nativeChanged);
  document.addEventListener('webkitfullscreenchange', nativeChanged);

  document.addEventListener('keydown', e => {
    if (!active || e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    leaveFullscreen();
    if (options.preserveSurface) e.stopImmediatePropagation();
  });

  // Capture presses before child controls handle them, including choice
  // buttons that stop propagation.
  document.addEventListener('pointerdown', e => {
    down = [e.clientX, e.clientY];
  }, true);
  document.addEventListener('pointercancel', () => { down = null; }, true);
  // Future page turning can hook into the left and right zones here.
  function handleFullscreenPictureTap(e) {
    const picture = options.picture || main;
    const rect = picture.getBoundingClientRect();
    let left = rect.left, width = rect.width;
    if (picture instanceof HTMLImageElement && picture.naturalWidth &&
        getComputedStyle(picture).objectFit === 'contain') {
      width = Math.min(rect.width, rect.height * picture.naturalWidth / picture.naturalHeight);
      left += (rect.width - width) / 2;
    }
    if (!width) { left = 0; width = root.clientWidth; }
    const position = (e.clientX - left) / width;
    if (position < 1 / 3) {
      // Left third: reserved for the previous page.
    } else if (position >= 2 / 3) {
      // Right third: reserved for the next page.
    } else {
      leaveFullscreen();
    }
  }

  document.addEventListener('click', e => {
    if (!active || !(e.target instanceof Element) || button.contains(e.target)) return;
    if (!main.contains(e.target) || e.target.closest(controls)) return;
    if (down && e.detail && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 16) return;
    if (options.ignoreClick && options.ignoreClick(e)) return;
    handleFullscreenPictureTap(e);
  }, true);
  return {start, showControls: leaveFullscreen, isActive: () => active};
}
