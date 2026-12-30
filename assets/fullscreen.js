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
  let lastSideTap = -Infinity;
  const controls = 'button, a, input, select, textarea, label, summary, dialog, video[controls], audio[controls], [role="button"], [role="group"], #choiceBar, #verbBar, #actions';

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
    lastSideTap = -Infinity;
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

  function canTap(e) {
    return e.target instanceof Element && main.contains(e.target) && !button.contains(e.target) &&
      !e.target.closest(controls) && !options.ignoreClick?.(e);
  }

  // Only click activates a zone. Track the entire press in capture phase so a
  // drag back to its starting point or a second finger invalidates that click.
  function beginPress(e) {
    if (!active) return;
    const multi = e.isPrimary === false || (down && !down.ended && down.id !== e.pointerId);
    down = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      blocked: multi || e.button > 0 || !canTap(e)
    };
  }
  function moved(e) {
    return Math.hypot(e.clientX - down.x, e.clientY - down.y) > 16;
  }
  function trackPress(e) {
    if (!down || down.ended || down.blocked) return;
    if (e.pointerId !== down.id || moved(e)) down.blocked = true;
  }
  function endPress(e) {
    if (!down || down.ended) return;
    trackPress(e);
    if (!canTap(e)) down.blocked = true;
    down.ended = true;
  }
  function cancelPress() {
    if (active) down = { blocked: true, ended: true };
  }
  document.addEventListener('pointerdown', beginPress, true);
  document.addEventListener('pointermove', trackPress, true);
  document.addEventListener('pointerup', endPress, true);
  document.addEventListener('pointercancel', cancelPress, true);
  if (typeof PointerEvent === 'undefined') {
    const passive = { capture: true, passive: true };
    document.addEventListener('touchstart', e => {
      if (e.touches.length === 1) beginPress(e.touches[0]);
      else cancelPress();
    }, passive);
    document.addEventListener('touchmove', e => trackPress(e.touches[0]), passive);
    document.addEventListener('touchend', e => endPress(e.changedTouches[0]), passive);
    document.addEventListener('touchcancel', cancelPress, passive);
  }

  function handleFullscreenPictureTap(e) {
    const picture = options.picture || main;
    const rect = picture.getBoundingClientRect();
    let {left, top, width, height} = rect;
    // The image element can include letterboxing, especially in portrait.
    const style = picture instanceof HTMLImageElement ? getComputedStyle(picture) : null;
    if (style?.objectFit === 'contain' && picture.naturalWidth && picture.naturalHeight) {
      const ratio = picture.naturalWidth / picture.naturalHeight;
      width = Math.min(rect.width, rect.height * ratio);
      height = Math.min(rect.height, rect.width / ratio);
      left += (rect.width - width) / 2;
      // Woodland uses a lower vertical alignment on portrait screens.
      const y = style.objectPosition?.split(' ')[1];
      top += (rect.height - height) * (y?.endsWith('%') ? parseFloat(y) / 100 : 0.5);
    }
    if (!width) { left = 0; width = root.clientWidth; }
    const position = (e.clientX - left) / width;
    if (position >= 1 / 3 && position < 2 / 3) {
      leaveFullscreen();
      return;
    }
    if (!Number.isFinite(position) || position < 0 || position > 1 ||
        e.clientY < top || e.clientY > top + height) return;
    const turn = position < 1 / 3 ? options.onPrev : options.onNext;
    const now = Date.now();
    if (!turn || now - lastSideTap < 300) return;
    lastSideTap = now;
    turn();
  }

  document.addEventListener('click', e => {
    if (!active || e.button > 0 || !canTap(e)) return;
    if (down && (down.blocked || moved(e))) return;
    down = null;
    handleFullscreenPictureTap(e);
  }, true);
  return {start, showControls: leaveFullscreen, isActive: () => active};
}
