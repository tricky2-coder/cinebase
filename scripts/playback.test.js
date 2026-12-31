const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ejs = require('ejs');
const { quickQuery } = require('../public/js/stream-language');
const { player } = require('../services/vidsrc');
const read = name => fs.readFileSync(require.resolve('../' + name), 'utf8');
const template = read('views/site/watch.ejs').replace(/^.*include.*$/gm, '');

for (const mode of ['movies', 'tv']) {
  test(mode + ' requests a verified snapshot without pinning one source', () => {
    const q = new URLSearchParams(quickQuery({ mode, tmdbId: '123', season: 3, episode: 7 }));
    for (const key of ['id', 'mediaId', 'tmdbId']) assert.equal(q.get(key), '123');
    assert.equal(q.get('startup'), 'quick');
    assert.equal(q.has('only'), false);
    assert.equal(q.get('season'), mode === 'tv' ? '3' : null);
    assert.equal(q.get('episode'), mode === 'tv' ? '7' : null);
  });
}
for (const item of [
  { title: 'Movie', tmdb_id: 123, type: 'Movie' },
  { title: 'Show', tmdb_id: 456, type: 'Series' },
  { title: 'Anime', anilist_id: 789, type: 'Series' }
]) {
  const model = player(item);
  test(item.title + ' defaults to Kari and retains mirrors', () => {
    const html = ejs.render(template, { player: model, icon: () => '', item, v: 1, back: '/', animeServers: [] });
    const select = html.match(/<select id="(?:p-mirror|anime-server)"[^>]*>([\s\S]*?)<\/select>/)[1];
    assert.match(select.trim(), /^<option value="(?:auto|artplayer)">Kari \(Auto\)/);
    for (const o of model.options) {
      if (!model.cfg.anime) assert.ok(select.includes('value="' + o.domain + '"'));
    }
    if (model.cfg.anime) assert.match(select, /value="vidy"/);
  });
  test(item.title + ' never starts an unsolicited iframe', () => {
    const iframe = {};
    const elem = { dataset: { cfg: JSON.stringify(model.cfg) }, querySelector: () => iframe };
    vm.runInNewContext(read('public/js/player-init.js'), {
      window: { __cbShieldInstalled: true, location: { search: '' } },
      document: { getElementById: () => elem }, localStorage: { getItem: () => null }, URL, URLSearchParams
    });
    assert.equal(iframe.src, undefined);
  });
}

test('Artplayer uses a Boolean constructor flag and applies numeric subtitle delay at runtime', () => {
  const source = read('public/js/player.js');
  const run = (name, context = {}) => {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1);
    const end = source.indexOf('\n    }', start);
    return vm.runInNewContext('(' + source.slice(start, end + 6) + ')', context);
  };
  const apply = run('applySubtitleStyleToEl');
  for (const delay of [0, -1.5, 2]) {
    const build = run('buildArtBaseOptions', {
      readSubPrefs: () => ({ delay }),
      createArtSeekControls: () => [],
      createArtWrapperFullscreenControl: () => ({}),
      createHlsM3u8Handler: () => () => {}
    });
    for (const isM3U8 of [true, false]) {
      const opts = build({ primary: { isM3U8 }, sources: [] });
      assert.equal(typeof opts.subtitleOffset, 'boolean');
      const art = {};
      apply(art, { delay });
      assert.equal(art.subtitleOffset, delay);
    }
  }
});

test('startup guard recovers stalled media but leaves working or retired players alone', () => {
  const src = read('public/js/player.js');
  const pos = src.indexOf('    function guardFirstFrame(');
  assert.notEqual(pos, -1);
  const code = src.slice(pos, src.indexOf('\n    }', pos) + 6);
  for (const event of ['stalled', 'playing', 'destroy', 'abort', 'decoded', 'audio-only']) {
    let timeout, destroy, failures = 0;
    const guard = vm.runInNewContext('(' + code + ')', {
      setTimeout(fn, ms) { assert.ok(ms <= 6500); timeout = fn; return 1; },
      clearTimeout() { timeout = null; }
    });
    const controller = new AbortController();
    const video = new EventTarget();
    const player = { video, once(name, fn) { assert.equal(name, 'destroy'); destroy = fn; } };
    guard(player, controller.signal, () => failures++);
    if (event === 'playing') video.dispatchEvent(new Event('playing'));
    if (event === 'abort') controller.abort();
    if (event === 'destroy') destroy();
    if (event === 'decoded' || event === 'audio-only') {
      video.readyState = 4;
      video.videoWidth = event === 'decoded' ? 1920 : 0;
    }
    timeout?.();
    assert.equal(failures, Number(event === 'stalled' || event === 'audio-only'), event);
    assert.equal(timeout, null);
  }
});
