const {test} = require('node:test');
const assert = require('node:assert/strict');
const kari = require('../services/kari-tv');

test('TV keeps usable tickets, puts Vidora last and never returns upstream headers', async t => {
  t.mock.method(global, 'fetch', async () => ({
    ok: true, json: async () => ({
      sources: [
        {type:'hls', resolver:'vidora', proxyUrl:'/api/proxy?url=a'},
        {type:'mp4', resolver:'other', headers:{Cookie:'private'}, proxyUrl:'/api/proxy?url=b'},
        {type:'hls', proxyUrl:'https://untrusted.example/api/proxy?url=c'}
      ],
      subtitles: [
        {lang:'en', providerName:'Vidora', proxyUrl:'/api/proxy?url=cc'},
        {lang:'en', providerName:'Other', proxyUrl:'/api/proxy?url=cc2'}
      ]
    })
  }));
  const result = await kari.media({tmdbId:'123',type:'Movie'}, {});
  assert.deepEqual(result.sources.map(s => s.resolver), ['other','vidora']);
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.equal(result.subtitles[0].providerName, 'Other');
  assert.equal(result.subtitles[0].default, true);
  assert.equal((await kari.subtitles({lang:'en'})).subtitles.length, 2);
});

test('TV skips Kari when there is no TMDB ID and accepts a sole Vidora source', async t => {
  assert.equal(await kari.media({tmdbId:''}, {}), null);
  t.mock.method(global, 'fetch', async () => ({ok:true,json:async()=>({
    sources:[{type:'hls',resolver:'vidora',proxyUrl:'/api/proxy?url=v'}]
  })}));
  assert.equal((await kari.media({tmdbId:'123'}, {})).sources[0].resolver,'vidora');
});

test('apps get the Kari address only while Kari needs no key', () => {
  const saved = process.env.KARI_API_KEY;
  try {
    delete process.env.KARI_API_KEY;
    assert.match(kari.appUrl(), /^https?:\/\/[^/]+/);
    assert.ok(!kari.appUrl().endsWith('/'));
    process.env.KARI_API_KEY = 'a-key';
    assert.equal(kari.appUrl(), null);
  } finally {
    if (saved === undefined) delete process.env.KARI_API_KEY; else process.env.KARI_API_KEY = saved;
  }
});
