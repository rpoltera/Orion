/* What a Fire TV does differently from a Google TV. Loaded after platform.js and before app.js. */
'use strict';
(function () {
  window.orionPlatform.name = 'Fire TV';
  window.orionPlatform.app = 'firetv';

  function press(key) {
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
  }
  /** The channel keys turn a page in a list. In the player any key only brings up the controls. */
  function turnPage(arrow) {
    for (var rows = document.querySelector('.player') ? 1 : 4; rows > 0; rows--) press(arrow);
  }
  window.orionFireTV = {
    channelUp: function () { turnPage('ArrowUp'); },
    channelDown: function () { turnPage('ArrowDown'); },
    menu: function () {
      var tab = document.querySelector('.nav [aria-current="page"]') || document.querySelector('.nav button');
      if (!tab) { press('ContextMenu'); return; }
      window.scrollTo(0, 0);
      tab.focus({ preventScroll: true });
    }
  };

  // An old Fire TV that never got its updates cannot read the pages; say so instead of showing nothing.
  try {
    new Function('class A { b({ c = 1 }, ...d) { return `${c}${[...d]}`; } }');
  } catch (_) {
    document.getElementById('app').textContent = 'This Fire TV is too old for Orion. Install its updates in Settings, My Fire TV, About, and try again.';
    document.getElementById('startup').remove();
  }
})();
