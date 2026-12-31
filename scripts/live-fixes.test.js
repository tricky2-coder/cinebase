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
