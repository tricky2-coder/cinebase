// HLS / subtitle proxy shared by the website (/api/anime/proxy, session cookie) and the TV app
// (/api/v1/streams/proxy, Bearer token): attaches Referer/Origin headers the stream hosts require,
// decrypts FlixCloud manifests, unwraps disguised segments and works around CORS.
// Playlists are rewritten so every nested URL goes back through the same proxy prefix.

const FLIX_SEG_XOR = Uint8Array.from([157, 42, 241, 71, 179, 142, 92, 112, 166, 25, 228, 59, 216, 98, 15, 197]);

function decryptFlixManifest(buf, playlistKey) {
  const trimmed = buf.toString('utf8').trim();
  if (trimmed.startsWith('#EXTM3U')) return trimmed;
  if (!playlistKey) return null;
  const key = Buffer.from(playlistKey, 'base64');
  const payload = Buffer.from(trimmed, 'base64');
  const out = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ key[i % key.length];
  const text = out.toString('utf8').trim();
  return text.startsWith('#EXTM3U') ? text : null;
}

function unwrapFlixSegment(body) {
  let offset = 0;
  let needsXor = false;
  if (body.length > 12 && body[0] === 0x52 && body[1] === 0x49 && body[2] === 0x46 && body[3] === 0x46 &&
      body[8] === 0x57 && body[9] === 0x45 && body[10] === 0x42 && body[11] === 0x50) {
    offset = 12;
    needsXor = body[offset] !== 0x47;
  } else if (body.length > 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47 &&
             body[4] === 0x0d && body[5] === 0x0a && body[6] === 0x1a && body[7] === 0x0a) {
    offset = 8;
    needsXor = body[offset] !== 0x47;
  }
  if (!offset) return { body, unwrapped: false };
  const out = Buffer.from(body.subarray(offset));
  if (needsXor) {
    for (let i = 0; i < out.length; i++) out[i] ^= FLIX_SEG_XOR[i % FLIX_SEG_XOR.length];
  }
  return { body: out, unwrapped: true };
}

function isSafeProxyUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h)) return false;
    const m172 = h.match(/^172\.(\d+)\./);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return false;
    const m100 = h.match(/^100\.(\d+)\./);
    if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return false;
    // IPv6: this machine, private networks, and IPv4 addresses written as IPv6 (::ffff:127.0.0.1)
    if (h.includes(':') && /^(::|f[cd]|fe[89ab]|64:ff9b:)/.test(h)) return false;
    return true;
  } catch { return false; }
}

/**
 * @param {string} prefix  path the rewritten playlist URLs point back to (e.g. '/api/anime/proxy')
 * @param {object} [opts]
 * @param {boolean} [opts.hideUpstreamAuthErrors]  report upstream 401/403 as 502, so an app's
 *        HTTP client never mistakes a stream host's refusal for its own expired token
 * @param {boolean} [opts.ticket]  carry the request's own ?st= ticket over to every nested URL
 */
function createProxyHandler(prefix, { hideUpstreamAuthErrors = false, ticket = false } = {}) {
  return async function proxyHandler(req, res) {
    const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const referer = typeof req.query.referer === 'string' ? req.query.referer.trim() : '';
    const playlistKey = typeof req.query.key === 'string' ? req.query.key.trim() : '';
    const pass = ticket && typeof req.query.st === 'string' ? `&st=${encodeURIComponent(req.query.st)}` : '';
    if (!isSafeProxyUrl(targetUrl)) {
      return res.status(400).send('Invalid URL');
    }

    try {
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      };
      if (referer) {
        headers['Referer'] = referer;
        try { headers['Origin'] = new URL(referer).origin; } catch {}
      }

      let curUrl = targetUrl;
      let upstream = null;
      for (let hop = 0; hop < 4; hop++) {
        upstream = await fetch(curUrl, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
        if (upstream.status >= 300 && upstream.status < 400) {
          const loc = upstream.headers.get('location');
          if (!loc) break;
          const nextUrl = new URL(loc, curUrl).href;
          if (!isSafeProxyUrl(nextUrl)) return res.status(403).send('Blocked redirect target');
          curUrl = nextUrl;
          continue;
        }
        break;
      }
      if (!upstream || !upstream.ok) {
        const st = upstream ? upstream.status : 502;
        const out = hideUpstreamAuthErrors && (st === 401 || st === 403) ? 502 : st;
        return res.status(out).send(`Upstream error ${st}`);
      }
      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > 50 * 1024 * 1024) {
        return res.status(413).send('Payload too large');
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      res.set('Access-Control-Allow-Origin', '*');

      const buf = Buffer.from(await upstream.arrayBuffer());
      const looksM3u8 = targetUrl.includes('.m3u8') || /mpegurl/i.test(contentType) || buf.subarray(0, 16).toString('utf8').trimStart().startsWith('#EXTM3U');
      const decryptedText = (looksM3u8 || playlistKey) ? decryptFlixManifest(buf, playlistKey) : null;

      if (decryptedText) {
        const base = new URL(targetUrl);
        const wrap = u => {
          const abs = new URL(u, base).href;
          return `${prefix}?url=${encodeURIComponent(abs)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}${playlistKey ? `&key=${encodeURIComponent(playlistKey)}` : ''}${pass}`;
        };
        const rewritten = decryptedText
          .split(/\r?\n/)
          .map(line => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${wrap(uri)}"`);
            }
            return wrap(trimmed);
          })
          .join('\n');
        res.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        return res.send(rewritten);
      }

      if (looksM3u8) {
        return res.status(502).send('Upstream did not return a valid M3U8 playlist');
      }

      const seg = unwrapFlixSegment(buf);
      res.set('Cache-Control', 'private, max-age=300');
      res.set('Content-Type', seg.unwrapped ? 'video/mp2t' : contentType);
      return res.send(seg.body);
    } catch (e) {
      console.error('Anime proxy error:', e.message);
      return res.status(502).send('Proxy error');
    }
  };
}

module.exports = { createProxyHandler, isSafeProxyUrl };
