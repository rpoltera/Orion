/* What an Android TV does differently from an LG TV. Loaded before app.js. */
'use strict';
(function () {
  var bridge = window.OrionTV;
  var players = new WeakMap();
  function stop(media) {
    var player = players.get(media);
    if (player) player.destroy();
    players.delete(media);
  }
  window.orionPlatform = {
    name: bridge ? bridge.name() : 'Android TV',
    app: 'googletv',
    // Android's own player knows no HLS in a web page that can be trusted everywhere, so hls.js feeds it.
    play: function (media, address) {
      stop(media);
      if (address.indexOf('.m3u8') === -1 || !window.Hls || !Hls.isSupported()) {
        media.src = address;
        return;
      }
      var tries = 0;
      var player = new Hls({ maxBufferLength: 60, backBufferLength: 60, manifestLoadingMaxRetry: 6, fragLoadingMaxRetry: 8, startPosition: address.indexOf('/sf/') === -1 ? 0 : -1 });
      players.set(media, player);
      player.on(Hls.Events.ERROR, function (_, problem) {
        if (!problem.fatal) return;
        if (problem.type === Hls.ErrorTypes.MEDIA_ERROR && tries++ < 2) {
          player.recoverMediaError();
          return;
        }
        stop(media);
        media.dispatchEvent(new Event('error'));
      });
      player.loadSource(address);
      player.attachMedia(media);
    },
    stop: stop
  };
  window.webOS = { platformBack: function () { if (bridge) bridge.leave(); } };
})();
