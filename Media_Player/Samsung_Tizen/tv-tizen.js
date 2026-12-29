/* What a Samsung TV does differently from an LG TV. Loaded before app.js, which knows LG's names for keys and for leaving the app. */
'use strict';
(function () {
  const BACK = 10009, PLAY_PAUSE = 10252, CHANNEL_UP = 427, CHANNEL_DOWN = 428, KEYBOARD_DONE = 65376, KEYBOARD_CANCEL = 65385;
  // A TV keeps these keys to itself until the app asks for them. The other media keys have LG's numbers already.
  const WANTED = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown'];

  window.orionPlatform = { name: 'Samsung TV', app: 'samsung' };
  window.webOS = { platformBack: function () { tizen.application.getCurrentApplication().exit(); } };
  WANTED.forEach(function (name) {
    try { tizen.tvinputdevice.registerKey(name); } catch (_) { /* This remote has no such key. */ }
  });

  function press(key) {
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
  }
  /** The channel keys turn a page in a list. In the player any key only brings up the controls. */
  function turnPage(arrow) {
    for (let rows = document.querySelector('.player') ? 1 : 4; rows > 0; rows--) press(arrow);
  }
  function isTyping() {
    const active = document.activeElement;
    return active.tagName === 'INPUT' && active.type !== 'range';
  }
  /** The TV's keyboard goes away only when its box is left, so go on to the button that belongs to the box. */
  function closeKeyboard(send) {
    if (!isTyping()) return;
    const box = document.activeElement;
    const next = box.form && box.form.querySelector('[type="submit"]');
    box.blur();
    if (!next) return;
    next.focus();
    if (send) next.click();
  }

  const actions = {
    [BACK]: function () { if (isTyping()) closeKeyboard(false); else press('Back'); },
    [PLAY_PAUSE]: function () { press('MediaPlayPause'); },
    [CHANNEL_UP]: function () { turnPage('ArrowUp'); },
    [CHANNEL_DOWN]: function () { turnPage('ArrowDown'); },
    [KEYBOARD_DONE]: function () { closeKeyboard(true); },
    [KEYBOARD_CANCEL]: function () { closeKeyboard(false); }
  };
  window.addEventListener('keydown', function (event) {
    const action = actions[event.keyCode];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }, true);

  // No screen saver over a video.
  setInterval(function () {
    const saver = window.webapis && window.webapis.appcommon;
    if (!saver) return;
    const playing = Array.from(document.querySelectorAll('video')).some(function (video) { return !video.paused; });
    saver.setScreenSaver(playing ? saver.AppCommonScreenSaverState.SCREEN_SAVER_OFF : saver.AppCommonScreenSaverState.SCREEN_SAVER_ON);
  }, 30000);
})();
