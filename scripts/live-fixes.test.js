// Problems found on cinebase-ui.vercel.app on 31 December 2026 and fixed: silent Bingr variants, a provider's default
// subtitle in the wrong language, and servers that can't play inside the ad shield ranked as working.
// Run: node --test scripts/live-fixes.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const k of Object.keys(process.env)) if (/^(TURSO|KARI_|TMDB_)/i.test(k)) delete process.env[k];
const { withMaster, providerOrder, languageCode } = require('../public/js/stream-language');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

const bingr = q => ({
  resolver: 'bingr', type: 'hls', quality: q,
  url: `https://cdn.example/v/main/video/${q}/index.m3u8`,
  manifestUrl: 'https://cdn.example/v/main/master.m3u8',
  headers: { Referer: 'https://bingr.st/' },
  proxyUrl: `https://kari.example/api/proxy?headers=%7B%22Referer%22%3A%22https%3A%2F%2Fbingr.st%2F%22%7D&url=${encodeURIComponent(`https://cdn.example/v/main/video/${q}/index.m3u8`)}`
});

test('a video-only variant is played from its master, through the same proxy', () => {
  const s = withMaster(bingr('1080p'));
  assert.equal(s.url, 'https://cdn.example/v/main/master.m3u8');
  assert.equal(new URL(s.proxyUrl).searchParams.get('url'), 'https://cdn.example/v/main/master.m3u8');
  assert.equal(new URL(s.proxyUrl).searchParams.get('headers'), '{"Referer":"https://bingr.st/"}');
  const plain = { type: 'hls', url: 'https://a.example/master.m3u8', proxyUrl: 'https://k.example/api/proxy?url=x' };
  assert.equal(withMaster(plain), plain, 'nothing to change without a manifestUrl');
  assert.equal(withMaster({ ...plain, type: 'mp4', manifestUrl: 'https://a.example/m.m3u8' }).url, plain.url);
  assert.equal(withMaster({ ...plain, manifestUrl: 'javascript:alert(1)' }).url, plain.url);
});

test("Kari's own link to the master wins, and a sealed ticket is never rewritten", () => {
  const named = withMaster({ ...bingr('720p'), manifestProxyUrl: 'https://kari.example/api/proxy?url=SEALEDMASTER.m3u8' });
  assert.equal(named.proxyUrl, 'https://kari.example/api/proxy?url=SEALEDMASTER.m3u8');
  assert.equal(named.url, 'https://cdn.example/v/main/master.m3u8');
  const ticket = { ...bingr('720p'), proxyUrl: '/api/proxy?url=SEALEDVARIANT.m3u8' };
  assert.equal(withMaster(ticket), ticket, 'no plain address to swap: the variant stays as it was');
});

test('the server gives the apps the master too, once for all its variants', () => {
  const kari = require('../services/kari-client');
  const out = kari.normalizeStreamPayload({ sources: [bingr('1080p'), bingr('720p'), { resolver: 'cno', type: 'hls', quality: '720p', url: 'https://other.example/x.m3u8', proxyUrl: 'https://kari.example/api/proxy?url=https%3A%2F%2Fother.example%2Fx.m3u8' }] }, { base: 'https://kari.example', audio: 'sub', isAnime: false, preferredQuality: '', language: 'en' });
  const bingrs = out.sources.filter(s => s.resolver === 'bingr');
  assert.equal(bingrs.length, 1, 'the two variants of one master are one stream');
  assert.match(decodeURIComponent(bingrs[0].url), /url=https:\/\/cdn\.example\/v\/main\/master\.m3u8/);
  assert.equal(bingrs[0].withHeaders.url, 'https://cdn.example/v/main/master.m3u8');
});

test('with no subtitle language chosen, English comes before a provider default in another language', () => {
  const src = read('public/js/player.js');
  const start = src.indexOf('    function pickBestSubTrack(');
  const code = src.slice(start, src.indexOf('\n    }', start) + 6);
  const pick = vm.runInNewContext('(' + code + ')', { providerOrder, languageCode });
  const zh = { code: 'zh', label: 'Chinese (Miruro)', default: true };
  const en = { code: 'en', label: 'English (Miruro)' };
  assert.equal(pick([zh, en]), en);
  assert.equal(pick([zh, en], 'zh'), zh, 'a language the viewer chose still wins');
  assert.equal(pick([zh]), zh, 'the provider default when nothing else is there');
});

test('servers that refuse the ad shield sandbox count as unreliable while it is on', () => {
  const T = require('../public/js/server-tiers');
  const run = (local = {}, session = {}) => {
    const window = { cbTiers: T };
    vm.runInNewContext(read('public/js/server-picks.js'), {
      window, fetch: () => Promise.resolve(), document: {}, JSON, Date, Math, Set, Map, Object, Number, String,
      localStorage: { getItem: k => local[k] ?? null, setItem() {}, removeItem() {} },
      sessionStorage: { getItem: k => session[k] ?? null }
    });
    return window.cbServerPicks;
  };
  assert.equal(run().tierOf('vidrock.net'), 'unreliable');
  assert.equal(run().tierOf('vidsrc.me'), 'working', 'only the sandbox-sensitive ones');
  assert.equal(run({ 'cinebase.showAds': 'true' }).tierOf('vidrock.net'), 'working', 'ads allowed everywhere');
  assert.equal(run({}, { 'cinebase.allowAdsHosts': '["vidrock.net"]' }).tierOf('vidrock.net'), 'working', 'ads allowed for it');
});

test("a stream's master and sizes are one stream; a token address is only itself", () => {
  const src = read('public/js/player.js');
  const start = src.indexOf('    function streamFamily(');
  const family = vm.runInNewContext('(' + src.slice(start, src.indexOf('\n    }', start) + 6) + ')', { URL });
  const proxied = u => `https://kari.example/api/proxy?headers=%7B%7D&url=${encodeURIComponent(u)}`;
  const master = 'https://nebula.example/hls/fdcd767c-6c3d-46b6-adb3-5e8636e8d8c0/master.m3u8';
  const size = 'https://nebula.example/hls/fdcd767c-6c3d-46b6-adb3-5e8636e8d8c0/1080p/playlist.jpg';
  assert.equal(family(proxied(master)), family(size));
  assert.equal(family(master), 'nebula.example/hls/fdcd767c-6c3d-46b6-adb3-5e8636e8d8c0');
  assert.notEqual(family('https://nebula.example/hls/0b3d767c-6c3d-46b6-adb3-5e8636e8aaaa/master.m3u8'), family(master), 'another film on the same host');
  assert.equal(family('https://pengu.example/play/h2UkICS0iqJcby-sM8eyOyXH1Sqjzb0Z8tGzpm'), '', 'one address per stream: nothing to group');
  assert.equal(family('/api/proxy?url=SEALEDTICKET0123456789.m3u8'), '', 'a sealed ticket hides the address');
  assert.equal(family('not a url %%'), '');
});

test("a subtitle for another film, or a video playlist named as a subtitle, is left out", () => {
  const { foreignSubtitle } = require('../public/js/stream-language');
  const doomsday = { title: 'Avengers: Doomsday', year: 2026 };
  const sub = url => ({ url });
  assert.equal(foreignSubtitle(sub('https://api.playhq.example/sub?url=https://sub.ourmovie.example/sub/movies/Good.Boys.2019.srt'), doomsday), true);
  assert.equal(foreignSubtitle(sub('https://late-water.example.workers.dev/video.m3u8?q=UXN0a21X'), doomsday), true);
  assert.equal(foreignSubtitle(sub('https://kari.example/api/proxy?headers=%7B%7D&url=' + encodeURIComponent('https://api.playhq.example/sub?url=https://sub.ourmovie.example/sub/movies/Good.Boys.2019.srt')), doomsday), true, 'through two proxies');
  assert.equal(foreignSubtitle(sub('https://late-water.example.workers.dev/video.m3u8?q=UXN0a21X')), true, 'a playlist is never a subtitle');
  for (const ok of [
    'https://cno.example/api/subs/file/movie/1003596/os-1962833515.vtt', // long numbers are not years
    'https://subs.example/en/download/src-api/file/1962849391',
    'https://subs.example/Avengers.Doomsday.2025.WEBRip.srt', // a year off by one
    'https://subs.example/Avengers.Doomsday.1920x1080.srt', // the title is there
    'https://cache.example/v1/vtt/movie/1003596/English.vtt'
  ]) assert.equal(foreignSubtitle(sub(ok), doomsday), false, ok);
  assert.equal(foreignSubtitle(sub('https://subs.example/Good.Boys.2019.srt')), false, 'without a title and year nothing is judged by name');
  assert.equal(foreignSubtitle(sub('https://subs.example/Up.2009.srt'), { title: 'Up', year: 2009 }), false);
  assert.equal(foreignSubtitle(sub('https://subs.example/Cars.2.2011.srt'), { title: 'Up', year: 2009 }), true);
  assert.equal(foreignSubtitle(sub('not a url'), doomsday), false);
});

test('search puts people above the titles only when they are known or named in full', () => {
  const { leadingPeople } = require('../services/search');
  const who = (name, votes, photo = 'x.jpg', source = 'TMDB') => ({ name, votes, photo, source });
  const names = (q, people) => leadingPeople(q, people).map(p => p.name);
  assert.deepEqual(names('batman', [who('batman', 0, null), who('Batman Hung', 40), who('Gary Batman', 3)]), []);
  assert.deepEqual(names('spielberg', [who('Steven Spielberg', 90000), who('Max Spielberg', 12)]), ['Steven Spielberg']);
  assert.deepEqual(names('jane small', [who('Jane Small', 5), who('Jane Smallwood', 5)]), ['Jane Small']);
  assert.deepEqual(names('nair', [who('Mira Nair', undefined, null, 'Library')]), ['Mira Nair']);
});

test('search finds the title behind one stray letter', () => {
  const { nearMisses, correction } = require('../services/search');
  assert.ok(nearMisses('sthe night of').includes('the night of'));
  assert.ok(nearMisses('batmanx').includes('batman'));
  assert.ok(nearMisses('battman').includes('batman'));
  assert.deepEqual(nearMisses('up'), []);
  assert.equal(correction('sthe night of', ['Night of the Living Dead', 'The Night Of']), 'The Night Of');
  assert.equal(correction('batmanx', ['Batman: The Animated Series', 'Batman']), 'Batman', 'the shorter of two equally close names');
});

test('Dub plays the English sound of an anime stream that holds both, Sub the original', () => {
  const { animeTrack } = require('../public/js/stream-language');
  const both = [{ id: 0, name: 'Japanese', lang: 'jpn', default: true }, { id: 1, name: 'English', lang: 'eng' }];
  assert.equal(animeTrack(both, 'dub').id, 1);
  assert.equal(animeTrack(both, 'sub').id, 0);
  assert.equal(animeTrack([{ id: 0, name: 'English', lang: 'en', default: true }, { id: 1, name: 'Chinese', lang: 'zh' }], 'sub').id, 1);
  assert.equal(animeTrack([both[0], { id: 1, name: 'German', lang: 'de' }], 'dub'), null);
  assert.equal(animeTrack([both[0]], 'dub'), null);
});

test('only Continue Watching has a pop-up for the mouse', () => {
  const cards = read('public/js/cards.js');
  assert.doesNotMatch(cards, /pv-title/);
  assert.match(cards, /\[data-cw/);
});

test('subtitle markup is not shown as text', () => {
  const { plainCaption } = require('../public/js/stream-language');
  assert.equal(plainCaption('<b>The Third Plate</b>\n<b>Two</b>'), 'The Third Plate\nTwo');
  assert.equal(plainCaption('<font color="#fff">Hi</font> <i>there</i><br/><v Erina>Soma!</v>'), 'Hi there\nSoma!');
  assert.equal(plainCaption('{\\an8}<c.yellow>Up</c> <00:01.500>top'), 'Up top');
  assert.equal(plainCaption('I <3 you, 5 < 6 & 7 > 2 {really}'), 'I <3 you, 5 < 6 & 7 > 2 {really}');
  assert.equal(plainCaption('Salt &amp; pepper &#39;now&#39; &amp;lt;'), "Salt & pepper 'now' &lt;");
});
