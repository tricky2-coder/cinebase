// What language is a stream in, and does it play? One set of rules for the player (window.cbStreams) and for the
// server (services/kari-client.js requires this file).
(root => {
  const CODES = 'ar bg bn ca cs da de el en es et fa fi fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl no pa pl pt ro ru sk sl sr sv ta te th tr uk ur vi zh'.split(' ');
  const BY_NAME = new Map([['mandarin', 'zh'], ['cantonese', 'zh'], ['cn', 'zh'], ['bengali', 'bn'], ['farsi', 'fa']]);
  let languageName = code => code.toUpperCase();
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'language' });
    CODES.forEach(c => BY_NAME.set(names.of(c).toLowerCase(), c));
    languageName = code => names.of(code);
  } catch {}

  // "Hindi", "hi", "hin" and "hi-IN" are all "hi". Anything that is no language ("Default", "Original") is "".
  function languageCode(text) {
    const word = String(text || '').toLowerCase().replace(/\(.*?\)/g, '').trim();
    if (BY_NAME.has(word)) return BY_NAME.get(word);
    if (!/^[a-z]{2,3}([-_][a-z0-9]+)*$/.test(word)) return '';
    let code = '';
    try { code = Intl.getCanonicalLocales(word.split(/[-_]/)[0])[0]; } catch {}
    return CODES.includes(code) ? code : '';
  }

  // Kari marks languages in several ways, and most streams not at all. `marks` has its fields: preferredAudio (with
  // several languages, the one it starts in), language ("hi"), audioLabel ("French · Korean"), audio.languages.
  const wordsOf = marks => [
    ...(Array.isArray(marks?.audio?.languages) ? marks.audio.languages : []),
    marks?.language,
    ...String(marks?.audioLabel || '').split(/[·,/|+&]/)
  ];
  // Every language it has, the one it starts in first
  const languagesOf = marks => [...new Set([marks?.preferredAudio, ...wordsOf(marks)].map(languageCode).filter(Boolean))];
  // "Original" is the title's own language or English: these files are tagged as English inside, whatever the title
  const isOriginal = marks => wordsOf(marks).some(word => /^\s*original\s*$/i.test(word || ''));

  // 0: surely the title's own language, 1: English, 2: nobody knows, 3: another language
  function languageRank(marks, ownLanguage) {
    const starts = languageCode(marks?.preferredAudio);
    const list = starts ? [starts] : languagesOf(marks);
    if (!list.length) return isOriginal(marks) ? 1 : 2;
    const own = languageCode(ownLanguage);
    if (list.every(c => c === own)) return 0;
    if (list.every(c => c === 'en')) return 1;
    if (!ownLanguage) return 2; // it may well be the right one
    return list.some(c => c === own || c === 'en') ? 2 : 3;
  }

  // Numeric handles let Kari race the registry and return a verified startup snapshot.
  function quickQuery({ mode, tmdbId, season, episode }) {
    return new URLSearchParams({ id: tmdbId, mediaId: tmdbId, tmdbId, provider: 'vidrift', mode, startup: 'quick', ...(mode === 'tv' && { season, episode }) }).toString();
  }

  // The language of the first sound track in a piece of video (an MPEG transport stream): that is the one that is heard
  function soundLanguage(bytes) {
    let table = -1; // the packets with the list of tracks
    for (let at = 0; at + 188 <= bytes.length && bytes[at] === 0x47; at += 188) {
      const pid = (bytes[at + 1] & 31) << 8 | bytes[at + 2];
      if (!(bytes[at + 1] & 64) || (pid !== 0 && pid !== table)) continue;
      let i = at + 4 + (bytes[at + 3] & 32 ? 1 + bytes[at + 4] : 0);
      i += 1 + bytes[i];
      if (pid === 0) { table = (bytes[i + 10] & 31) << 8 | bytes[i + 11]; continue; }
      const end = Math.min(at + 188, i + 3 + ((bytes[i + 1] & 15) << 8 | bytes[i + 2]) - 4);
      for (let track = i + 12 + ((bytes[i + 10] & 15) << 8 | bytes[i + 11]); track < end;) {
        const size = (bytes[track + 3] & 15) << 8 | bytes[track + 4];
        if ([3, 4, 15, 17, 129, 135].includes(bytes[track])) {
          for (let d = track + 5; d < track + 5 + size; d += 2 + bytes[d + 1]) {
            if (bytes[d] === 10) return languageCode(String.fromCharCode(bytes[d + 2], bytes[d + 3], bytes[d + 4]));
          }
          return '';
        }
        track += 5 + size;
      }
      return '';
    }
    return '';
  }

  // Does this piece start with video (MPEG transport stream or MP4)? A few streams hide behind the first bytes of a
  // picture. They seem to play, but some of their pieces can't be read, and then the film stops.
  const isVideo = bytes => (bytes[0] === 0x47 && bytes[188] === 0x47)
    || /^(ftyp|styp|moov|moof|sidx|emsg|prft|free)$/.test(String.fromCharCode(...bytes.subarray(4, 8)));

  // The usual size a picture comes nearest to, by its height or by its width: 1920x800 and 2538x1080 are 1080p, 858x364 is 480p
  const usualHeight = (width, height) => [height, width * 9 / 16]
    .flatMap(lines => [2160, 1440, 1080, 720, 480, 360, 240].map(h => [Math.abs(lines - h) / h, h]))
    .filter(([off]) => off <= 0.03).sort((a, b) => a[0] - b[0])[0]?.[1] || height;

  // Is all that this playlist has shorter than two minutes?
  const isClip = text => /^#EXT-X-ENDLIST/m.test(text) && /^#EXTINF:[\d.]/m.test(text)
    && [...text.matchAll(/^#EXTINF:([\d.]+)/gm)].reduce((sum, m) => sum + Number(m[1]), 0) < 120;

  // Looks at the start of a stream. Its playlists open more often than the video they lead to.
  // allowed: where the server may go. A playlist can name any address, and any address can send it on to another.
  // headers: what some hosts want to see. Only the server can send them. height: the biggest size its playlist names.
  async function look(url, signal, allowed, headers) {
    const no = { plays: false, language: '', height: 0 };
    let encrypted = false, height = 0;
    try {
      for (let step = 0; step < 6; step++) {
        if (allowed && !allowed(url)) return no;
        const res = await fetch(url, { signal, redirect: allowed ? 'manual' : 'follow', ...(headers && { headers }) });
        if (allowed && res.status >= 300 && res.status < 400) {
          res.body?.cancel().catch(() => {});
          const next = res.headers.get('location');
          if (!next) return no;
          url = new URL(next, url).href;
          continue;
        }
        if (!res.ok) { res.body?.cancel().catch(() => {}); return no; }

        // Of a playlist only the beginning is needed, up to the first address in it; of the video a small piece. But a
        // short playlist is read to its end: a few hosts have a clip of one minute standing in for a film.
        const reader = res.body.getReader();
        let bytes = new Uint8Array(0), text = '', next = '', done = false;
        while (!done && !(next && bytes.length > 80000) && bytes.length < (text ? 1000000 : 50000)) {
          const part = await reader.read();
          done = part.done;
          if (!done) {
            const both = new Uint8Array(bytes.length + part.value.length);
            both.set(bytes);
            both.set(part.value, bytes.length);
            bytes = both;
          }
          if (String.fromCharCode(...bytes.subarray(0, 7)) !== '#EXTM3U') continue;
          text = new TextDecoder().decode(bytes);
          const lines = text.split('\n');
          if (!done) lines.pop(); // perhaps only half of it is here
          next = lines.map(line => line.trim()).find(line => line && !line.startsWith('#')) || '';
        }
        reader.cancel().catch(() => {});

        if (!text) return bytes.length && (encrypted || isVideo(bytes)) ? { plays: true, language: soundLanguage(bytes), height } : no;
        if (!next) return no;
        if (done && isClip(text)) return { ...no, clip: true };
        encrypted = /#EXT-X-KEY:(?!METHOD=NONE)/.test(text);
        height = Math.max(height, ...[...text.matchAll(/^#EXT-X-STREAM-INF:.*RESOLUTION=(\d+)x(\d+)/gm)].map(m => usualHeight(+m[1], +m[2])));
        url = new URL(next, res.url || url).href;
      }
    } catch {}
    return no;
  }

  // Kari splits some HLS masters into their video variants (Bingr does, for Kari's own player, which adds the sound
  // from manifestUrl). Played alone such a variant has no sound at all, so a source that names its master is played
  // from the master, through the same proxy (Kari's /api/proxy takes the address in ?url=). Found 31 Dec 2026.
  function withMaster(s) {
    const master = String(s?.manifestUrl || '').trim();
    if (!master || master === s.url || !/^https?:\/\//i.test(master) || /[\r\n\0]/.test(master) || s.type === 'mp4' || s.type === 'dash') return s;
    // Kari names the master's own proxy link (manifestProxyUrl); older Kari only the master, so its link is made from the
    // variant's, which holds the address in plain sight. A sealed ticket (url=<token>) can't be rewritten: keep the variant.
    let proxyUrl = typeof s.manifestProxyUrl === 'string' ? s.manifestProxyUrl.trim() : '';
    if (!proxyUrl && s.proxyUrl) {
      try {
        const absolute = /^https?:\/\//i.test(s.proxyUrl);
        const u = new URL(s.proxyUrl, 'http://relative.invalid');
        if (/^https?:\/\//i.test(u.searchParams.get('url') || '')) {
          u.searchParams.set('url', master);
          proxyUrl = absolute ? u.href : u.pathname + u.search;
        }
      } catch {}
      if (!proxyUrl) return s;
    }
    return { ...s, url: master, proxyUrl, variantUrl: s.url };
  }

  // Stable tie-break across browser-direct and server-side Kari responses.
  function providerTier(s) {
    return /\bvidora\b/i.test([s?.resolver, s?.resolverDisplayName, s?.providerName, s?.label].join(' ')) ? 1 : 0;
  }
  const providerOrder = (a, b) => providerTier(a) - providerTier(b);

  // A subtitle that can't be this title's: a video playlist under a subtitle's name, or a file named for another film
  // and another year (Movy.sx gave "Good.Boys.2019.srt" as English for Avengers: Doomsday, 2026, and it didn't load).
  // Without a title and year only the first is known.
  function foreignSubtitle(sub, { title = '', year = 0 } = {}) {
    let file = '';
    try {
      // A proxy's address holds the file's, sometimes twice over (Kari's proxy, then the provider's /sub?url=)
      let u = new URL(String(sub?.url || ''));
      for (let i = 0; i < 3 && /^https?:\/\//i.test(u.searchParams.get('url') || ''); i++) u = new URL(u.searchParams.get('url'));
      file = decodeURIComponent(u.pathname.split('/').pop() || '');
    } catch {
      return false;
    }
    if (/\.(?:m3u8|mpd|mp4|mkv|ts)$/i.test(file)) return true;
    const born = Number(year) || 0;
    const named = file.replace(/\.[a-z0-9]{2,4}$/i, '').match(/(?<!\d)(19[2-9]\d|20[0-4]\d)(?!\d)/);
    if (!born || !named || Math.abs(Number(named[1]) - born) <= 1) return false;
    const words = String(title).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || [];
    const telling = words.filter(w => w.length >= 4);
    const keys = telling.length ? telling : words;
    const plain = file.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return keys.length > 0 && !keys.some(w => plain.includes(w));
  }

  // An anime stream often holds the Japanese and the English sound, with Japanese first. `want`: a language code, 'dub'
  // (English) or 'sub' (the original: Japanese, else what is no English). Of one language the default track leads, as
  // another can be the description for the blind. null: nothing to choose, or that language isn't there.
  function animeTrack(tracks, want) {
    const list = (tracks || []).map(t => ({ t, code: languageCode(t.lang) || languageCode(t.name) }));
    if (list.length < 2) return null;
    const best = test => { const all = list.filter(x => test(x.code)); return (all.find(x => x.t.default) || all[0])?.t || null; };
    if (want === 'dub') return best(c => c === 'en');
    if (want === 'sub') return best(c => c === 'ja') || best(c => c && c !== 'en');
    return best(c => c === want);
  }

  // A subtitle line without its markup: <b>, <i>, <font …>, <c.yellow>, <v Name>, karaoke times and {\an8} are
  // instructions, not words. Anything else in angle brackets ("I <3 you") stays. The player escapes what it draws.
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };
  const plainCaption = text => String(text ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|i|u|s|c|v|em|strong|font|span|lang|ruby|rt)(?=[\s.>/])[^<>]*>/gi, '')
    .replace(/<\d{1,3}:\d{2}(?::\d{2})?\.\d{3}>/g, '')
    .replace(/\{\\[^{}]*\}/g, '')
    .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]+));/gi, (all, dec, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });

  const api = { plainCaption, animeTrack, foreignSubtitle, withMaster, providerTier, providerOrder, languageCode, languageName, languagesOf, isOriginal, languageRank, quickQuery, soundLanguage, isVideo, usualHeight, isClip, look };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.cbStreams = api;
})(this);
