# CineBase Provider Sidecar (Option B — Optional Go Service)

An optional, always-on Go HTTP sidecar that mirrors CineBase's Node.js resolver (`services/provider-resolver.js`) with long-lived in-memory caches, persistent provider health tracking, and goroutine fan-out with a 1s grace window.

If `PROVIDER_SERVICE_URL` is unset or this service is unreachable/sleeping, CineBase **automatically falls back** to the built-in Node.js services (Option A).

## Endpoints
- `GET /v1/health` — provider latency, failure counts, and cooldown status
- `GET /v1/streams?mode=movie|series|anime&...` — ranked direct streams (Stremio addons, Jellyfin, Anivexa)
- `GET /v1/skip?type=anime|series&...` — AniSkip, AnimeSkip (optional key), and IntroDB timestamps

## Environment Variables
| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port (default `8080`) |
| `PROVIDER_SERVICE_KEY` | Shared secret checked via `X-CineBase-Key` |
| `STREAM_API_URL` | Comma-separated Stremio-compatible addon URLs |
| `ANIVEXA_URL` | Optional Anivexa-API instance base URL |
| `JELLYFIN_URL` / `JELLYFIN_API_KEY` | Optional self-hosted Jellyfin server |
| `ANIME_SKIP_CLIENT_ID` | Optional AnimeSkip GraphQL client ID |
| `CINEBASE_PUBLIC_URL` | Optional CineBase base URL (used if building proxy links; defaults to relative `/api/...`) |

## Run Locally or Deploy
```bash
# Local Go build
go build -o sidecar .
PROVIDER_SERVICE_KEY=dev-secret STREAM_API_URL=https://... ./sidecar

# Docker (Render / Railway / Fly.io / VPS)
docker build -t cinebase-sidecar .
docker run -p 8080:8080 -e PROVIDER_SERVICE_KEY=... -e STREAM_API_URL=... cinebase-sidecar
```

Then set on CineBase (Vercel / Node):
```env
PROVIDER_SERVICE_URL=https://your-sidecar.onrender.com
PROVIDER_SERVICE_KEY=your-matching-secret
```
