// Embedded players: Vidy (default) plus VidSrc & multi-mirror servers for Movies & Series.
//   VIDSRC_DOMAINS=vidsrc.pm,vidsrc.cc,vidlink.pro,vidfast.pro,vidnest.fun
//     Prefix a domain with ! or - to exclude it from defaults (e.g. -vidsrc.cc).
//     Set VIDSRC_REPLACE_DEFAULTS=1 to use only the listed VIDSRC_DOMAINS.
//   VIDY=0   hide the Vidy player
const DEFAULT_DOMAINS = ['embed.pstream.cfd', 'vidrock.net', 'vidsrc.me', 'vidlink.pro', 'vidfast.pro', 'vidnest.fun', 'vidsrc.pm', 'www.2embed.cc'];
const VIDY = 'www.vidy.st';
const PSTREAM = 'embed.pstream.cfd';

const SERIES_FLAGS = 'color=F5B301&autoplay=true&nextEpisode=true&episodeSelector=true&autoplayNextEpisode=true&progress=0';
const MOVIE_FLAGS = 'color=F5B301&autoplay=true&progress=0';
const PSTREAM_ANIME_SERIES = '/anime/{id}/{e}?autoplay=1&autonext=1&episodes=1&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en';
const PSTREAM_ANIME_MOVIE = '/anime/{id}/1?autoplay=1&autonext=0&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en';

const PLAYERS = {
  [VIDY]: {
    label: 'Vidy (Default)',
    id: 'tmdb',
    movie: `/movie/{id}?${MOVIE_FLAGS}`,
    tv: `/tv/{id}/{s}/{e}?${SERIES_FLAGS}`,
    startParam: 'progress'
  },
  'embed.pstream.cfd': {
    label: 'P-Stream',
    id: 'tmdb',
    movie: '/movie/{id}?autoplay=1&autonext=0&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en',
    tv: '/tv/{id}/{s}/{e}?autoplay=1&autonext=1&episodes=1&title=0&logo=0&overlay=1&markers=1&boost=1&seek=1&fill=1&cast=1&party=1&lang=en',
    startParam: 't'
  },
  'vidsrc.pm': {
    label: 'VidSrc (vidsrc.pm)',
    id: 'any',
    movie: '/embed/movie/{id}',
    tv: '/embed/tv/{id}/{s}/{e}'
  },
  'vidsrc.cc': {
    label: 'VidSrc (vidsrc.cc)',
    id: 'any',
    movie: '/v2/embed/movie/{id}',
    tv: '/v2/embed/tv/{id}/{s}/{e}'
  },
  'vidsrc.me': {
    label: 'VidSrc (vidsrc.me)',
    id: 'tmdb',
    movie: '/embed/movie?tmdb={id}',
    tv: '/embed/tv?tmdb={id}&season={s}&episode={e}',
    movieImdb: '/embed/movie?imdb={id}',
    tvImdb: '/embed/tv?imdb={id}&season={s}&episode={e}'
  },
  'vidrock.net': {
    label: 'VidRock',
    id: 'tmdb',
    movie: '/movie/{id}?autoplay=true&theme=F5B301',
    tv: '/tv/{id}/{s}/{e}?autoplay=true&theme=F5B301'
  },
  'www.2embed.cc': {
    label: '2Embed',
    id: 'tmdb',
    movie: '/embed/{id}',
    tv: '/embedtv/{id}&s={s}&e={e}'
  },
  'vidlink.pro': {
    label: 'VidLink',
    id: 'tmdb',
    movie: '/movie/{id}?primaryColor=f5b301&autoplay=true',
    tv: '/tv/{id}/{s}/{e}?primaryColor=f5b301&autoplay=true',
    startParam: 'startAt'
  },
  'vidfast.pro': {
    label: 'VidFast',
    id: 'tmdb',
    movie: '/movie/{id}?theme=F5B301&autoPlay=true',
    tv: '/tv/{id}/{s}/{e}?theme=F5B301&autoPlay=true',
    startParam: 'startAt'
  },
  'vidnest.fun': {
    label: 'VidNest',
    id: 'tmdb',
    movie: '/movie/{id}',
    tv: '/tv/{id}/{s}/{e}'
  },
  '*': {
    id: 'any',
    movie: '/embed/movie/{id}',
    tv: '/embed/tv/{id}/{s}-{e}'
  }
};

function domains() {
  const norm = d => (d === 'vidy.st' ? VIDY : d);
  const isHost = d => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d);
  const raw = (process.env.VIDSRC_DOMAINS || '')
    .split(',')
    .map(d => d.trim().toLowerCase())
    .filter(Boolean);
  const excluded = new Set(
    raw
      .filter(d => d.startsWith('-') || d.startsWith('!'))
      .map(d => norm(d.slice(1).trim()))
      .filter(isHost)
  );
  const included = raw
    .filter(d => !d.startsWith('-') && !d.startsWith('!'))
    .map(norm)
    .filter(isHost);
  const replace = process.env.VIDSRC_REPLACE_DEFAULTS === '1';
  const base = included.length
    ? (replace ? [...new Set(included)] : [...new Set([...included, ...DEFAULT_DOMAINS])])
    : [...DEFAULT_DOMAINS];
  const out = base.filter(d => !excluded.has(d));
  if (process.env.VIDY === '0' || excluded.has(VIDY)) return out.filter(d => d !== VIDY);
  return out.includes(VIDY) ? out : [VIDY, ...out];
}

function player(item, { seasons = null, tvId = null, initialEpisodes = null } = {}) {
  const isSeries = item.type === 'Series';
  const isAnime = Boolean(item.anilist_id);
  const rawId = isAnime ? item.anilist_id : (item.tmdb_id || item.imdb_id);
  if (!rawId) return null;
  const id = String(rawId);

  const fallbackSeasons = Array.from({ length: item.seasons || 1 }, (_, i) => ({ n: i + 1, name: `Season ${i + 1}`, episodes: null }));
  const seasonList = isSeries ? (seasons?.length ? seasons : fallbackSeasons) : null;

  if (isAnime) {
    const path = isSeries ? `/anime/{id}/{e}?${SERIES_FLAGS}` : `/anime/{id}/1?${MOVIE_FLAGS}`;
    const pstreamPath = isSeries ? PSTREAM_ANIME_SERIES : PSTREAM_ANIME_MOVIE;
    const initialSrc = `https://${VIDY}` + path.replace('{id}', encodeURIComponent(id)).replace('{e}', '1');
    const options = [
      { domain: VIDY, label: 'Vidy', id, path, events: true, startParam: 'progress' },
      { domain: PSTREAM, label: 'Server 1', id, path: pstreamPath, startParam: 't' }
    ];
    return {
      src: initialSrc,
      isSeries,
      isAnime: true,
      options,
      seasons: seasonList,
      cfg: {
        isSeries,
        anime: true,
        title: item.title || '',
        year: item.release_year || '',
        tmdbId: item.tmdb_id || null,
        tvId: null,
        key: `a${id}`,
        epBase: `/episodes/anime/${id}/`,
        path,
        id,
        domain: VIDY,
        players: {
          [VIDY]: { id, path, events: true, startParam: 'progress' },
          [PSTREAM]: { id, path: pstreamPath, startParam: 't' }
        },
        seasons: seasonList,
        initialEpisodes: initialEpisodes || null
      }
    };
  }

  const hasTmdb = Boolean(item.tmdb_id) && !/^tt\d+$/i.test(String(item.tmdb_id));
  const imdbId = item.imdb_id ? String(item.imdb_id) : '';
  let serverIdx = 0;
  const options = domains().map(domain => {
    const p = PLAYERS[domain] || PLAYERS['*'];
    let pid;
    let pathTpl = p[isSeries ? 'tv' : 'movie'];
    if (p.id === 'tmdb') {
      if (hasTmdb) {
        pid = item.tmdb_id;
      } else if (imdbId && p[isSeries ? 'tvImdb' : 'movieImdb']) {
        pid = imdbId;
        pathTpl = p[isSeries ? 'tvImdb' : 'movieImdb'];
      } else {
        return null; // never send an IMDb tt... id into a TMDB-only player
      }
    } else {
      pid = imdbId || item.tmdb_id;
    }
    if (!pid) return null;
    const label = domain === VIDY ? 'Vidy' : `Server ${++serverIdx}`;
    return {
      domain,
      label,
      id: String(pid),
      path: pathTpl,
      startParam: p.startParam || null
    };
  }).filter(Boolean);

  if (!options.length) return null;

  // Order: Vidy (Default) -> Server 1 (P-Stream) -> Artplayer (Auto) -> Server 2..N
  const pstreamIdx = options.findIndex(o => o.domain === PSTREAM);
  const vidyIdx = options.findIndex(o => o.domain === VIDY);
  const artOpt = { domain: 'artplayer', label: 'Artplayer (Auto)', id, path: '', startParam: null };
  if (pstreamIdx >= 0) options.splice(pstreamIdx + 1, 0, artOpt);
  else if (vidyIdx >= 0) options.splice(vidyIdx + 1, 0, artOpt);
  else options.unshift(artOpt);

  const first = options.find(o => o.domain !== 'artplayer') || options[0];
  const initialSrc = first.domain !== 'artplayer'
    ? `https://${first.domain}` + first.path
      .replace('{id}', encodeURIComponent(first.id))
      .replace('{s}', '1')
      .replace('{e}', '1')
    : '';

  return {
    src: initialSrc,
    isSeries,
    isAnime: false,
    options,
    seasons: seasonList,
    cfg: {
      isSeries,
      anime: false,
      title: item.title || '',
      year: item.release_year || '',
      language: item.language || '',
      tmdbId: item.tmdb_id || null,
      tvId: tvId || item.tmdb_id || null,
      key: String(tvId || item.tmdb_id || item.imdb_id),
      epBase: tvId ? `/episodes/${tvId}/` : null,
      path: first.path,
      id: first.id,
      domain: first.domain,
      players: Object.fromEntries(options.map(o => [o.domain, { id: o.id, path: o.path, startParam: o.startParam }])),
      seasons: seasonList,
      initialEpisodes: initialEpisodes || null
    }
  };
}

// A title page address -> its player page, at an episode when one is given.
// Anime pages number episodes straight through, everything else has season and episode.
function watchHref(href, season, episode) {
  const path = String(href || '/').split(/[?#]/)[0];
  if (!/^\/(m|tv|a|t)\/\d+$/.test(path)) return path;
  if (!episode) return `/watch${path}`;
  return `/watch${path}/${path.startsWith('/a/') ? '' : `${season || 1}/`}${episode}`;
}

module.exports = { domains, player, watchHref, VIDY };
