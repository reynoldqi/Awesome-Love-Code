(function () {
  'use strict';

  if (window.__alcDemoBackInit) {
    return;
  }
  window.__alcDemoBackInit = true;

  var scriptSrc = document.currentScript ? document.currentScript.src : '';
  var initialHistoryLength = window.history.length;
  var initialHash = window.location.hash;
  var hashChanged = false;

  window.addEventListener('hashchange', function () {
    hashChanged = true;
  });

  function getGalleryUrl() {
    var path = window.location.pathname || '';
    var match = path.match(/^(.*?)\/Web(?:\/|$)/i);
    if (match) {
      var basePath = (match[1] || '') + '/';
      if (window.location.origin && window.location.origin !== 'null') {
        return window.location.origin + basePath;
      }
      return basePath;
    }
    if (scriptSrc) {
      try {
        return new URL('../../', scriptSrc).href;
      } catch (e) {
        // Ignore URL parsing errors and fall through.
      }
    }
    return '../../';
  }

  function normalizeGalleryPath(pathname) {
    return pathname.replace(/\/index\.html?$/i, '/');
  }

  function canUseHistoryBack(galleryUrl) {
    if (window.history.length <= 1) {
      return false;
    }
    if (hashChanged || window.location.hash !== initialHash || window.location.hash !== '') {
      return false;
    }
    if (window.history.length !== initialHistoryLength) {
      return false;
    }
    if (!document.referrer) {
      return false;
    }
    try {
      var ref = new URL(document.referrer);
      var gal = new URL(galleryUrl, window.location.href);
      if (ref.origin !== gal.origin) {
        return false;
      }
      return normalizeGalleryPath(ref.pathname) === normalizeGalleryPath(gal.pathname);
    } catch (e) {
      return false;
    }
  }

  var DESKTOP_HIDE_DELAY = 2500;
  var TOUCH_HIDE_DELAY = 2800;
  var TOUCH_MOUSE_IGNORE_MS = 1000;
  var GHOST_CLICK_RESET_MS = 500;
  var GHOST_CLICK_RADIUS = 24;
  var VISIBLE_CLASS = 'alc-back-visible';

  var backBtn = null;
  var hideTimer = null;
  var ghostClickTimer = null;
  var isVisible = false;
  var isHovered = false;
  var isFocused = false;
  var lastTouchTime = -Infinity;
  var pendingGhostTouch = null;
  var globalListenersBound = false;
  var initialMobileRevealDone = false;

  function matchesMedia(query) {
    if (typeof window.matchMedia !== 'function') {
      return false;
    }
    try {
      return Boolean(window.matchMedia(query).matches);
    } catch (e) {
      return false;
    }
  }

  function isTouchDevice() {
    return matchesMedia('(hover: none)') || matchesMedia('(pointer: coarse)');
  }

  function canHover() {
    if (isTouchDevice()) {
      return false;
    }
    return (Date.now() - lastTouchTime) >= TOUCH_MOUSE_IGNORE_MS;
  }

  function getBackButton() {
    if (backBtn && backBtn.parentNode) {
      return backBtn;
    }
    backBtn = document.getElementById('alc-back-btn');
    return backBtn;
  }

  function isEventOnButton(e) {
    var btn = getBackButton();
    if (!btn || !e || !e.target) {
      return false;
    }
    return e.target === btn || (typeof btn.contains === 'function' && btn.contains(e.target));
  }

  function isElementHovered(el) {
    if (!el || !canHover()) {
      return false;
    }
    if (isHovered) {
      return true;
    }
    if (typeof el.matches === 'function') {
      try {
        return el.matches(':hover');
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  function isElementFocused(el) {
    if (!el) {
      return false;
    }
    if (isFocused || document.activeElement === el) {
      return true;
    }
    if (typeof el.matches === 'function') {
      try {
        return el.matches(':focus-visible') || el.matches(':focus');
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  function clearHideTimer() {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function getEventCoordinates(e) {
    if (!e) {
      return null;
    }
    if (e.touches && e.touches.length > 0) {
      var t = e.touches[0];
      if (typeof t.clientX === 'number' && typeof t.clientY === 'number') {
        return { x: t.clientX, y: t.clientY };
      }
    }
    if (e.changedTouches && e.changedTouches.length > 0) {
      var ct = e.changedTouches[0];
      if (typeof ct.clientX === 'number' && typeof ct.clientY === 'number') {
        return { x: ct.clientX, y: ct.clientY };
      }
    }
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      return { x: e.clientX, y: e.clientY };
    }
    return null;
  }

  function isPointNearButton(x, y) {
    var btn = getBackButton();
    if (!btn || typeof btn.getBoundingClientRect !== 'function') {
      return true;
    }
    var rect = btn.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      return true;
    }
    return (
      x >= (rect.left - GHOST_CLICK_RADIUS) &&
      x <= (rect.right + GHOST_CLICK_RADIUS) &&
      y >= (rect.top - GHOST_CLICK_RADIUS) &&
      y <= (rect.bottom + GHOST_CLICK_RADIUS)
    );
  }

  function clearGhostClickSuppression() {
    pendingGhostTouch = null;
    if (ghostClickTimer !== null) {
      clearTimeout(ghostClickTimer);
      ghostClickTimer = null;
    }
  }

  function scheduleGhostClickReset() {
    if (ghostClickTimer !== null) {
      clearTimeout(ghostClickTimer);
    }
    ghostClickTimer = setTimeout(function () {
      ghostClickTimer = null;
      pendingGhostTouch = null;
    }, GHOST_CLICK_RESET_MS);
  }

  function armGhostClickSuppression(coords) {
    clearGhostClickSuppression();
    pendingGhostTouch = {
      hasCoords: Boolean(coords),
      x: coords ? coords.x : 0,
      y: coords ? coords.y : 0,
      ended: false,
      endedAt: null
    };
    scheduleGhostClickReset();
  }

  function markGhostTouchEnded(e) {
    if (!pendingGhostTouch) {
      return;
    }
    var endCoords = getEventCoordinates(e);
    if (endCoords) {
      if (!isPointNearButton(endCoords.x, endCoords.y)) {
        clearGhostClickSuppression();
        return;
      }
      pendingGhostTouch.hasCoords = true;
      pendingGhostTouch.x = endCoords.x;
      pendingGhostTouch.y = endCoords.y;
    }
    pendingGhostTouch.ended = true;
    pendingGhostTouch.endedAt = Date.now();
    scheduleGhostClickReset();
  }

  function hasExplicitTouchProvenance(e) {
    if (!e) {
      return false;
    }
    if (e.pointerType === 'touch') {
      return true;
    }
    return Boolean(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents === true);
  }

  function isGhostClickFromPendingTouch(e) {
    if (!pendingGhostTouch || !e || !pendingGhostTouch.ended) {
      return false;
    }
    if (
      typeof pendingGhostTouch.endedAt !== 'number' ||
      (Date.now() - pendingGhostTouch.endedAt) > GHOST_CLICK_RESET_MS
    ) {
      return false;
    }
    if (typeof e.pointerType === 'string' && e.pointerType !== 'touch') {
      return false;
    }
    if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents === false) {
      return false;
    }
    if (!hasExplicitTouchProvenance(e)) {
      return false;
    }
    if (
      pendingGhostTouch.hasCoords &&
      typeof e.clientX === 'number' &&
      typeof e.clientY === 'number'
    ) {
      var dx = e.clientX - pendingGhostTouch.x;
      var dy = e.clientY - pendingGhostTouch.y;
      if ((dx * dx + dy * dy) > (GHOST_CLICK_RADIUS * GHOST_CLICK_RADIUS)) {
        return false;
      }
    }
    return true;
  }

  function syncButtonVisibility() {
    var btn = getBackButton();
    if (!btn) {
      return;
    }
    if (isVisible) {
      btn.classList.add(VISIBLE_CLASS);
    } else {
      btn.classList.remove(VISIBLE_CLASS);
    }
  }

  function hideButton() {
    clearHideTimer();
    var btn = getBackButton();
    if (isElementHovered(btn) || isElementFocused(btn)) {
      return;
    }
    isVisible = false;
    syncButtonVisibility();
  }

  function scheduleHide(delay) {
    clearHideTimer();
    var btn = getBackButton();
    if (isElementHovered(btn) || isElementFocused(btn)) {
      return;
    }
    hideTimer = setTimeout(function () {
      hideTimer = null;
      hideButton();
    }, delay);
  }

  function revealButton(delay, persist) {
    isVisible = true;
    syncButtonVisibility();
    if (persist) {
      clearHideTimer();
      return;
    }
    scheduleHide(delay);
  }

  function handleTouchActivity(e) {
    lastTouchTime = Date.now();
    isHovered = false;
    if (isEventOnButton(e)) {
      clearGhostClickSuppression();
    } else if (!isVisible) {
      var coords = getEventCoordinates(e);
      if (!coords || isPointNearButton(coords.x, coords.y)) {
        armGhostClickSuppression(coords);
      } else {
        clearGhostClickSuppression();
      }
    } else if (pendingGhostTouch) {
      if (pendingGhostTouch.ended) {
        clearGhostClickSuppression();
      } else if (!pendingGhostTouch.hasCoords) {
        var activeCoords = getEventCoordinates(e);
        if (activeCoords) {
          if (isPointNearButton(activeCoords.x, activeCoords.y)) {
            pendingGhostTouch.hasCoords = true;
            pendingGhostTouch.x = activeCoords.x;
            pendingGhostTouch.y = activeCoords.y;
          } else {
            clearGhostClickSuppression();
          }
        }
      }
    }
    revealButton(TOUCH_HIDE_DELAY, false);
  }

  function handlePointerMove(e) {
    if (e && e.pointerType === 'touch') {
      lastTouchTime = Date.now();
      isHovered = false;
      revealButton(TOUCH_HIDE_DELAY, false);
      return;
    }
    if ((Date.now() - lastTouchTime) < TOUCH_MOUSE_IGNORE_MS) {
      return;
    }
    revealButton(DESKTOP_HIDE_DELAY, false);
  }

  function handleMouseMove() {
    if ((Date.now() - lastTouchTime) < TOUCH_MOUSE_IGNORE_MS) {
      return;
    }
    revealButton(DESKTOP_HIDE_DELAY, false);
  }

  function handlePointerDown(e) {
    if (e && e.pointerType === 'touch') {
      handleTouchActivity(e);
      return;
    }
    clearGhostClickSuppression();
    revealButton(isTouchDevice() ? TOUCH_HIDE_DELAY : DESKTOP_HIDE_DELAY, false);
  }

  function handlePointerUp(e) {
    if (e && e.pointerType === 'touch') {
      markGhostTouchEnded(e);
    }
  }

  function handlePointerCancel(e) {
    if (e && e.pointerType === 'touch') {
      clearGhostClickSuppression();
    }
  }

  function handleTouchEnd(e) {
    lastTouchTime = Date.now();
    markGhostTouchEnded(e);
    if (isVisible) {
      scheduleHide(TOUCH_HIDE_DELAY);
    }
  }

  function handleTouchCancel() {
    clearGhostClickSuppression();
  }

  function handleMouseDown(e) {
    if (!pendingGhostTouch) {
      return;
    }
    if (e && e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents === true) {
      return;
    }
    clearGhostClickSuppression();
  }

  function handleKeyDown() {
    clearGhostClickSuppression();
  }

  function handleWindowClick(e) {
    if (pendingGhostTouch && !isEventOnButton(e)) {
      clearGhostClickSuppression();
    }
  }

  function bindGlobalListeners() {
    if (globalListenersBound) {
      return;
    }
    globalListenersBound = true;
    var passiveCapture = { capture: true, passive: true };
    window.addEventListener('pointermove', handlePointerMove, passiveCapture);
    window.addEventListener('mousemove', handleMouseMove, passiveCapture);
    window.addEventListener('pointerdown', handlePointerDown, passiveCapture);
    window.addEventListener('pointerup', handlePointerUp, passiveCapture);
    window.addEventListener('pointercancel', handlePointerCancel, passiveCapture);
    window.addEventListener('mousedown', handleMouseDown, passiveCapture);
    window.addEventListener('keydown', handleKeyDown, passiveCapture);
    window.addEventListener('click', handleWindowClick, passiveCapture);
    window.addEventListener('touchstart', handleTouchActivity, passiveCapture);
    window.addEventListener('touchend', handleTouchEnd, passiveCapture);
    window.addEventListener('touchcancel', handleTouchCancel, passiveCapture);
    window.addEventListener('pageshow', function (e) {
      if (e && e.persisted) {
        isHovered = false;
        isFocused = false;
        clearGhostClickSuppression();
        if (isTouchDevice()) {
          revealButton(TOUCH_HIDE_DELAY, false);
        } else {
          hideButton();
        }
      }
    });
  }

  function injectStyles() {
    if (document.getElementById('alc-back-style')) {
      return;
    }
    var style = document.createElement('style');
    style.id = 'alc-back-style';
    style.textContent = [
      '#alc-back-btn {',
      '  all: initial !important;',
      '  position: fixed !important;',
      '  top: 12px !important;',
      '  top: max(12px, env(safe-area-inset-top)) !important;',
      '  left: 12px !important;',
      '  left: max(12px, env(safe-area-inset-left)) !important;',
      '  z-index: 2147483647 !important;',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  justify-content: center !important;',
      '  width: 38px !important;',
      '  height: 38px !important;',
      '  box-sizing: border-box !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      '  border-radius: 9999px !important;',
      '  border: 1px solid rgba(255, 255, 255, 0.28) !important;',
      '  background-color: rgba(17, 24, 39, 0.72) !important;',
      '  color: #ffffff !important;',
      '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25) !important;',
      '  backdrop-filter: blur(8px) !important;',
      '  -webkit-backdrop-filter: blur(8px) !important;',
      '  text-decoration: none !important;',
      '  cursor: pointer !important;',
      '  opacity: 0 !important;',
      '  visibility: visible !important;',
      '  pointer-events: none !important;',
      '  user-select: none !important;',
      '  -webkit-user-select: none !important;',
      '  -webkit-tap-highlight-color: transparent !important;',
      '  line-height: 1 !important;',
      '  transform: translateZ(0) !important;',
      '  transition: opacity 0.25s ease, background-color 0.18s ease, border-color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease !important;',
      '}',
      '#alc-back-btn.alc-back-visible,',
      '#alc-back-btn:focus-visible {',
      '  opacity: 1 !important;',
      '  pointer-events: auto !important;',
      '}',
      '@media (hover: hover) {',
      '  #alc-back-btn:hover {',
      '    opacity: 1 !important;',
      '    pointer-events: auto !important;',
      '    background-color: rgba(17, 24, 39, 0.92) !important;',
      '    border-color: rgba(255, 255, 255, 0.5) !important;',
      '    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35) !important;',
      '    transform: translateY(-1px) !important;',
      '  }',
      '}',
      '#alc-back-btn:active {',
      '  transform: scale(0.95) !important;',
      '}',
      '#alc-back-btn:focus-visible {',
      '  outline: 2px solid #ffffff !important;',
      '  outline-offset: 2px !important;',
      '}',
      '#alc-back-btn svg {',
      '  display: block !important;',
      '  width: 20px !important;',
      '  height: 20px !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      '  position: static !important;',
      '  fill: none !important;',
      '  stroke: #ffffff !important;',
      '  stroke-width: 2.25 !important;',
      '  stroke-linecap: round !important;',
      '  stroke-linejoin: round !important;',
      '  pointer-events: none !important;',
      '  opacity: 1 !important;',
      '  visibility: visible !important;',
      '  transform: none !important;',
      '}',
      '#alc-back-btn path {',
      '  fill: none !important;',
      '  stroke: #ffffff !important;',
      '  stroke-width: 2.25 !important;',
      '  stroke-linecap: round !important;',
      '  stroke-linejoin: round !important;',
      '  pointer-events: none !important;',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  #alc-back-btn,',
      '  #alc-back-btn:hover,',
      '  #alc-back-btn:active {',
      '    transition: none !important;',
      '    transform: none !important;',
      '  }',
      '}'
    ].join('\n');

    (document.head || document.documentElement).appendChild(style);
  }

  function createBackButton() {
    var galleryUrl = getGalleryUrl();
    var link = document.createElement('a');
    link.id = 'alc-back-btn';
    link.className = 'alc-back-btn';
    link.href = galleryUrl;
    link.setAttribute('aria-label', 'Back to gallery');
    link.setAttribute('title', 'Back to gallery');

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    var path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M19 12H5M12 19l-7-7 7-7');
    svg.appendChild(path);
    link.appendChild(svg);

    function stopEvent(e) {
      e.stopPropagation();
    }

    function onHoverEnter(e) {
      if (e && e.pointerType === 'touch') {
        return;
      }
      if (!canHover()) {
        return;
      }
      isHovered = true;
      revealButton(DESKTOP_HIDE_DELAY, true);
    }

    function onHoverLeave(e) {
      if (e && e.pointerType === 'touch') {
        return;
      }
      var wasHovered = isHovered;
      isHovered = false;
      if (isVisible && (wasHovered || hideTimer === null)) {
        scheduleHide(DESKTOP_HIDE_DELAY);
      }
    }

    link.addEventListener('pointerenter', onHoverEnter);
    link.addEventListener('mouseenter', onHoverEnter);
    link.addEventListener('pointerleave', onHoverLeave);
    link.addEventListener('mouseleave', onHoverLeave);

    link.addEventListener('focus', function () {
      isFocused = true;
      revealButton(DESKTOP_HIDE_DELAY, true);
    });

    link.addEventListener('blur', function () {
      isFocused = false;
      scheduleHide(isTouchDevice() ? TOUCH_HIDE_DELAY : DESKTOP_HIDE_DELAY);
    });

    link.addEventListener('mousedown', stopEvent);
    link.addEventListener('pointerdown', stopEvent);
    link.addEventListener('touchstart', stopEvent, { passive: true });

    link.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isGhostClickFromPendingTouch(e)) {
        e.preventDefault();
        clearGhostClickSuppression();
        return;
      }
      clearGhostClickSuppression();
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      e.preventDefault();
      if (canUseHistoryBack(galleryUrl)) {
        window.history.back();
      } else {
        window.location.assign(galleryUrl);
      }
    });

    return link;
  }

  function mountBackButton() {
    if (!document.body) {
      return;
    }
    injectStyles();
    bindGlobalListeners();
    var existing = document.getElementById('alc-back-btn');
    if (existing) {
      backBtn = existing;
      if (document.body.lastElementChild !== existing) {
        document.body.appendChild(existing);
      }
    } else {
      backBtn = createBackButton();
      document.body.appendChild(backBtn);
    }
    syncButtonVisibility();
    if (!initialMobileRevealDone) {
      initialMobileRevealDone = true;
      if (isTouchDevice()) {
        revealButton(TOUCH_HIDE_DELAY, false);
      }
    }
  }

  if (document.body) {
    mountBackButton();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBackButton);
  }

  window.addEventListener('load', mountBackButton);
})();
