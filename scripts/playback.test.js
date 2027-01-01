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
      const art = { duration: 120, template: { $track: { offset: 1, track: { cues: [{}] } } } };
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

function playerFunction(name, scope = {}) {
  const src = read('public/js/player.js');
  const match = src.match(new RegExp('^( +)(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(match, name);
  const close = '\n' + match[1] + '}';
  return vm.runInNewContext('(' + src.slice(match.index, src.indexOf(close, match.index) + close.length) + ')', scope);
}

test('completion handles 90 percent, last 90 seconds and short episodes', () => {
  const done = playerFunction('finished');
  for (const [t, d, expected] of [[900,1000,true], [899,1000,false], [510,600,true],
    [509,600,false], [5,80,false], [72,80,true], [90,NaN,false]]) assert.equal(done(t,d), expected);
});

test('skip markers reject missing, reversed, negative and unknown intervals', () => {
  const valid = playerFunction('validMarker');
  for (const type of ['intro', 'outro', 'recap', 'preview']) assert.ok(valid({type,start:0,end:15}));
  for (const [type,start,end] of [['intro',-1,10],['intro',10,5],['other',0,10],['intro',null,4],['intro',0,Infinity]])
    assert.equal(valid({type,start,end}),false);
});

test('near-end preload asks once for the correct next episode', () => {
  const src = read('public/js/player.js');
  const calls = [];
  const scope = {window:{}, KARI_API_URL:'https://example.invalid', cfg:{tmdbId:123},
    step: () => ({s:2,e:1}), quickQuery, askQuick: async q => calls.push(q)};
  vm.runInNewContext(src.slice(src.indexOf("let prepared = ''"), src.indexOf('window._cinebaseStepNext = () =>')), scope);
  scope.window._cinebasePrepareNext();
  scope.window._cinebasePrepareNext();
  assert.deepEqual(calls,[quickQuery({mode:'tv',tmdbId:'123',season:2,episode:1})]);
});

test('UHD lookup supplements the menu without starting another player', async () => {
  const calls = [], added = [];
  const discover = playerFunction('earlyUhd', {
    soughtUhd:false, fromServer:false, KARI_API_URL:'https://example.invalid',
    wanted:{tmdbId:'123'}, links:[], navigator:{}, kariVideo:'full', cfg:{}, URLSearchParams,
    query:quickQuery({mode:'movies',tmdbId:'123'}), signal:new AbortController().signal, AbortSignal,
    fetch:async url=>{calls.push(new URL(url));return {ok:true,json:async()=>({sources:['2160p']})};},
    kariLinks:x=>x, complete:false, add:items=>added.push(...items), recordSubtitles(){}, film:{}
  });
  await discover();
  await discover();
  assert.equal(calls.length,1);
  assert.equal(calls[0].searchParams.get('quality'),'2160p');
  assert.deepEqual(added,['2160p']);
});

test('saved audio never blocks a quick snapshot or changes the full request', () => {
  const startup = playerFunction('startupExtras', {
    kariStreamExtras: () => ({audioLang:'en', subLang:'fr', openSubtitles:'1'}),
    savedQuality: () => '720p', parseQualityHeight: parseInt
  });
  const params = startup();
  assert.equal(params.audioLang, undefined);
  assert.equal(params.subLang, 'fr');
  assert.equal(params.quality, '720p');
});

test('quick starts respect a saved language and defer unknown audio to discovery', async () => {
  const source = { quality:'720p', language:'en' };
  const payload = { sources:[{quality:'1080p'}, source] };
  const quick = playerFunction('quick', {
    wanted:{tmdbId:'123'}, askQuick:async()=>payload, query:'movie', add(){}, recordSubtitles(){},
    straighten:async()=>{}, chosenLanguage:()=> 'en', reaches:(s,code)=>s.language===code,
    alive:()=>true, byPref:()=>0
  });
  assert.equal((await quick()).preferredStart,source);
  payload.sources.pop();
  assert.equal(await quick(),null);
});

test('disabled and detached subtitle tracks tolerate null cue lists and recover', () => {
  class Subtitle {
    get cues() { return Array.from(this.textTrack.cues); }
    get activeCues() { return Array.from(this.textTrack.activeCues); }
  }
  const sub = new Subtitle();
  playerFunction('guardCueLists')(sub);
  for (const track of [null, {cues:null,activeCues:null}]) {
    sub.textTrack = track;
    assert.equal(sub.cues.length,0);
    assert.equal(sub.activeCues.length,0);
  }
  sub.textTrack = { cues:['a','b'], activeCues:['b'] };
  assert.deepEqual(sub.cues,['a','b']);
  assert.deepEqual(sub.activeCues,['b']);
  assert.equal(Object.hasOwn(new Subtitle(), 'cues'),false);
});

test('caption recovery never crosses languages, retries duplicate URLs or substitutes a local file', () => {
  const choices = playerFunction('captionChoices', { languageCode: s => s, providerOrder: require('../public/js/stream-language').providerOrder });
  const a = { code: 'en', url: 'a' };
  const b = { code: 'en', url: 'b' };
  const local = { ...a, source: 'local', url: 'local' };
  const pool = [a, { ...a }, { code: 'fr', url: 'c' }, local, b];
  assert.deepEqual([...choices(a, pool)], [a, b]);
  assert.deepEqual([...choices(local, pool)], [local]);
});

test('CC verifies browser cues, cleans up failed loads and respects cancellation', async () => {
  const el = { track: { cues: [] }, remove() { this.removed = true; } };
  const video = { append(track) { queueMicrotask(() => track.onload()); } };
  const load = playerFunction('prepareCaption', {
    fetch: async url => ({ ok: url !== 'bad', text: async () => 'WEBVTT' }),
    srtToVtt: playerFunction('srtToVtt'), Blob, URL, document: { createElement: () => el },
    expectedSeconds: () => runtime
  });
  let runtime = 0;
  const ctrl = new AbortController();
  await assert.rejects(load(video, { url: 'bad' }, ctrl.signal), /request failed/);
  await assert.rejects(load(video, {}, ctrl.signal), /No caption cues/);
  assert.ok(el.removed);
  el.track.cues.push({ endTime: 101 });
  assert.equal(await load(video, {}, ctrl.signal), el);
  URL.revokeObjectURL(el.src);
  runtime = 8500; // a 2h22m film whose 'subtitles' end at 1:41 are a trailer's
  await assert.rejects(load(video, {}, ctrl.signal), /trailer/);
  assert.equal(await load(video, { source: 'local' }, ctrl.signal), el, 'a file the viewer chose is kept');
  URL.revokeObjectURL(el.src);
  el.track.cues.push({ endTime: 8300 });
  assert.equal(await load(video, {}, ctrl.signal), el);
  URL.revokeObjectURL(el.src);
  ctrl.abort();
  await assert.rejects(load(video, {}, ctrl.signal), { name: 'AbortError' });
});

test('CC only retimes cues when the offset changes and duration is known', () => {
  const style = playerFunction('applySubtitleStyleToEl');
  const track = { track: { cues: [{}] } };
  const art = { template: { $track: track }, duration: 0 };
  style(art, { delay: 1 });
  assert.equal(art.subtitleOffset, undefined);
  art.duration = 90;
  style(art, { delay: 0 });
  assert.equal(art.subtitleOffset, undefined);
  style(art, { delay: 1 });
  assert.equal(art.subtitleOffset, 1);
  track.offset = 1;
  style(art, { delay: 0 });
  assert.equal(art.subtitleOffset, 0);
});

test('Kari ranks Vidora last for automatic playback and same-language captions', () => {
  const { providerOrder, providerTier, languageCode } = require('../public/js/stream-language');
  const vidora = { resolver: 'Vidora', quality: '1080p', code: 'en', default: true };
  const other = { resolver: 'other', quality: '720p', code: 'en' };
  const pick = playerFunction('pickPreferredSource', {
    providerTier, languageTier: () => 0, kariVideo: 'full', throughKari: () => true,
    parseQualityHeight: () => 0, pickBySize: list => list[0]
  });
  assert.equal(pick([vidora, other]), other);
  assert.equal(pick([vidora]), vidora);
  const sub = playerFunction('pickBestSubTrack', { providerOrder, languageCode });
  assert.equal(sub([vidora, other]), other);
  assert.equal(sub([vidora, { ...other, code: 'fr' }], 'en'), vidora);
  assert.equal(providerTier({label:'English (Vidora)'}), 1);
});

test('source menu reorders late additions without changing playback or the active source', () => {
  const { providerOrder } = require('../public/js/stream-language');
  const links = [{ label: 'Vidora' }, { label: 'B' }, { label: 'A' }];
  const body = read('public/js/player.js').split('sourceItems() {')[1].split('qualityItems(hlsHeights)')[0];
  const items = vm.runInNewContext('({' + 'sourceItems() {' + body + '}).sourceItems()', {
    links, now: links[0], alive: () => true, languagesOf: () => [], moreItem: () => [], providerOrder
  });
  assert.deepEqual(Array.from(items, i => i.label), ['1. B','2. A','3. Vidora']);
  assert.equal(items[2].active, true);
  assert.equal(links[0].label, 'Vidora');
});

test('preferred verified episode can start while slow backups remain selectable', async () => {
  const first = { url:'one', quality:'1080p' }, backup = { url:'two', quality:'720p' };
  const never = () => new Promise(() => {});
  const quick = playerFunction('quick', {
    wanted:{tmdbId:1}, query:'tv', askQuick:async()=>({ sources:[first, backup] }),
    add(){}, recordSubtitles(){}, straighten:async()=>{}, chosenLanguage:()=>'', cfg:{language:'en'},
    languageCode:x=>x, alive:()=>true, rankOf:()=>0, heightOf:()=>1080, byPref:()=>0,
    savedQuality:()=>'', languageTier:()=>0, within:()=>null, providerTier:()=>0,
    look:url=>url==='one'?Promise.resolve({plays:true}):never(), learn:s=>{s.plays=true}, pause:never
  });
  const result = await quick();
  assert.equal(result.preferredStart, first);
  assert.equal(result.sources[1], backup);
});
