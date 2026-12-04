/* Doorbell pop-up for Orion in a web browser. Served by the doorbell service (port 3003) and loaded by
   Orion's page. A browser shows pictures only after it is chosen, like any TV. */
(function () {
  'use strict';
  var me = document.currentScript;
  if (!me || window.orionDoorbell) return;
  window.orionDoorbell = true;
  var base = me.src.replace(/\/doorbell\/web\.js.*$/, '');
  var STATE = base + '/doorbell/state?app=orion-web&v=2';          // v: which copy of this script a tab runs
  var alertNow = null, until = 0, asked = 0, busy = false;
  var box = null, picture, label, hint, loading = false;
  var held = null, heldSince = 0, heldFor = '';

  // The video being watched. Orion's trailers and previews are all "playsinline" or looping; players are not.
  function watched() {
    var all = document.querySelectorAll('video');
    for (var i = 0; i < all.length; i++) {
      var v = all[i];
      if (!v.paused && !v.ended && v.readyState >= 2 && !v.loop && !v.hasAttribute('playsinline')) return v;
    }
    return null;
  }

  function ask(url) {
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 3000);
    return fetch(url, { cache: 'no-store', signal: stop.signal })
      .then(function (reply) { if (!reply.ok) throw new Error(reply.status); return reply.json(); })
      .finally(function () { clearTimeout(timer); });
  }

  function build() {
    box = document.createElement('div');
    box.id = 'orion-doorbell';
    box.setAttribute('popover', 'manual');                             // can sit above anything full screen
    box.style.cssText = 'position:fixed;inset:auto 24px 96px auto;margin:0;border:0;overflow:hidden;' +
      'width:360px;max-width:42vw;z-index:2147483647;display:none;' +
      'background:rgba(17,19,21,.95);border-top:3px solid #e5a00d;border-radius:8px;padding:8px;color:#fff;' +
      'font:600 15px system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.6);text-align:left';
    picture = document.createElement('img');
    picture.alt = 'Doorbell camera';
    picture.style.cssText = 'display:none;width:100%;border-radius:4px;margin-bottom:6px';
    label = document.createElement('div');
    hint = document.createElement('div');
    hint.style.cssText = 'font-weight:400;font-size:13px;color:#b7c0cc;margin-top:2px';
    box.appendChild(picture); box.appendChild(label); box.appendChild(hint);
    box.addEventListener('click', function (e) { e.stopPropagation(); resume(); });
  }

  // Full screen, even of a bare video, covers the page. A popover goes into the same top layer; the one added
  // last is in front, so it is added again whenever full screen changes.
  function place(again) {
    var full = document.fullscreenElement;
    var home = full && full.tagName !== 'VIDEO' ? full : document.body;
    if (box.parentNode !== home) home.appendChild(box);
    if (!box.showPopover) return;
    try {
      if (again && box.matches(':popover-open')) box.hidePopover();
      if (!box.matches(':popover-open')) box.showPopover();
    } catch (e) {}
  }

  function hold(v) {
    held = v; heldSince = Date.now();
    v.pause();
  }

  function resume() {
    var v = held;
    held = null;
    if (!v || !v.isConnected || !v.paused) return;
    // A live stream with no fixed length keeps only a little: after a long hold, go to the live end.
    if (v.duration === Infinity && Date.now() - heldSince > 20000 && v.seekable.length) {
      v.currentTime = Math.max(0, v.seekable.end(v.seekable.length - 1) - 6);
    }
    var playing = v.play();
    if (playing) playing.catch(function () {});
    if (hint) hint.textContent = alertNow ? alertNow.name : '';
  }

  function hide() {
    alertNow = null;
    if (!box) return;
    try { if (box.hidePopover && box.matches(':popover-open')) box.hidePopover(); } catch (e) {}
    box.style.display = 'none'; picture.style.display = 'none'; picture.removeAttribute('src');
  }

  function refreshPicture(ident) {
    if (loading) return;
    loading = true;
    var next = new Image();
    next.onload = function () {
      loading = false;
      if (alertNow && alertNow.id === ident) { picture.src = next.src; picture.style.display = 'block'; }
    };
    next.onerror = function () { loading = false; };
    next.src = base + '/doorbell/snapshot?id=' + encodeURIComponent(ident) + '&t=' + Date.now();
  }

  function show(found, video) {
    if (!box) build();
    if (!alertNow || alertNow.id !== found.id) { picture.style.display = 'none'; picture.removeAttribute('src'); }
    alertNow = found;
    until = Date.now() + found.left * 1000;
    place();
    // Pause once for each alert, and only something that is playing.
    if (found.pause && heldFor !== found.id && video) { heldFor = found.id; hold(video); }
    label.textContent = found.label;
    hint.textContent = held ? 'Paused. Press Enter or click here to resume.' : found.name;
    box.style.display = 'block';
    if (found.picture) refreshPicture(found.id);
  }

  function over() { resume(); hide(); }

  function tick() {
    if (held && (!held.isConnected || !held.paused)) held = null;      // closed, or started again by hand
    var video = watched();
    if (!video && !held) { if (alertNow) hide(); return; }
    if (alertNow && Date.now() > until) over();                        // never stay paused past the alert
    if (busy || Date.now() - asked < (alertNow ? 900 : 1900)) return;
    busy = true; asked = Date.now();
    ask(STATE).then(function (reply) {
      var playing = watched();
      if (!playing && !held) hide();
      else if (reply.alert) show(reply.alert, playing);
      else if (alertNow) over();
    }).catch(function () {}).finally(function () { busy = false; });
  }

  document.addEventListener('keydown', function (e) {
    if (held && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); resume(); }
  }, true);
  document.addEventListener('fullscreenchange', function () { if (box && alertNow) place(true); });
  ask(STATE + '&idle=1').catch(function () {});                        // lets this browser appear in the list
  setInterval(tick, 500);
})();
