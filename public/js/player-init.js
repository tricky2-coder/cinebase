(function () {
  var player = document.getElementById('player');
  if (!player || !player.dataset.cfg) return;
  var iframe = player.querySelector('iframe');
  if (!iframe) return;

  var cfg;
  try { cfg = JSON.parse(player.dataset.cfg); } catch (e) { return; }

  var showAds = false;
  try { showAds = localStorage.getItem('cinebase.showAds') === 'true'; } catch (e) {}
  var SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation';

  var targetUrl = '';
  if (cfg.anime) {
    var animeProv = 'vidy';
    try { animeProv = localStorage.getItem('cinebase.animeServer.' + cfg.key) || 'vidy'; } catch (e) {}
    if (animeProv === 'pstream') {
      var audio = 'ja';
      try { if (localStorage.getItem('cinebase.animeAudio') === 'dub') audio = 'en'; } catch (e) {}
      targetUrl = 'https://embed.pstream.cfd/anime/' + encodeURIComponent(cfg.id) + '/1?autoplay=1&autonext=' + (cfg.isSeries ? '1' : '0') + (cfg.isSeries ? '&episodes=1' : '') + '&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en&audio=' + audio;
    } else if (animeProv === 'vidy') {
      targetUrl = iframe.dataset.src || '';
    } else {
      return; // Artplayer server: leave iframe unloaded
    }
  } else {
    var savedMirror = '';
    try { savedMirror = localStorage.getItem('cinebase.player.' + cfg.key) || ''; } catch (e) {}
    if (savedMirror === 'artplayer') return;
    if (savedMirror && cfg.players && cfg.players[savedMirror]) {
      var pCfg = cfg.players[savedMirror];
      var path = pCfg.path.replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', '1').replace('{e}', '1');
      if (savedMirror === 'embed.pstream.cfd') {
        path = path.split('?')[0];
        targetUrl = 'https://embed.pstream.cfd' + path + '?autoplay=1&autonext=' + (cfg.isSeries ? '1' : '0') + (cfg.isSeries ? '&episodes=1' : '') + '&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en';
      } else {
        targetUrl = 'https://' + savedMirror + path;
      }
    } else {
      targetUrl = iframe.dataset.src || '';
    }
  }

  if (!targetUrl) return;
  var isVidy = false;
  try {
    var host = new URL(targetUrl, window.location.href).hostname.toLowerCase();
    isVidy = host === 'vidy.st' || host.endsWith('.vidy.st');
  } catch (e) {
    isVidy = targetUrl.toLowerCase().indexOf('vidy.st') !== -1;
  }

  if (!showAds && !isVidy) iframe.setAttribute('sandbox', SANDBOX);
  else iframe.removeAttribute('sandbox');

  iframe.referrerPolicy = targetUrl.indexOf('embed.pstream.cfd') !== -1 ? 'no-referrer-when-downgrade' : 'no-referrer';
  iframe.src = targetUrl;
})();
