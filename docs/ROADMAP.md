# Roadmap

## First draft in order

1. P00 and K. Establish parity and protect existing playback. Take before screenshots, run verified baseline, record differences and isolate missing services. Implement fixture mode if production-equivalent data is unavailable.
2. A and E. Prioritize hero, authentic artwork, navigation, hover and touch cards, seasonal controls, placeholders, layout stability, responsiveness and measured loading bottlenecks. Recheck after each group of changes.
3. B and C. Prioritize search responsiveness, filter persistence, recommendation variety, title readability, resume, start over, next aired episode and episode progress. Handle unsupported data explicitly.
4. F. Test keyboard, touch equivalents, safe areas, menus and portrait and landscape flows. Document real versus simulated devices.
5. D. Start with preferences and safe existing controls. Keep schema proposals and external notification work separate. Do not run migrations on the original or production database.
6. T. Run regression and performance review. Keep the preview running. Record everything left and stop for review before any Git publication or commit.

Implement as much of these stages as feasible. Tasks outside the core scope stay open with their IDs. Every checkbox refers to an outcome, not an instruction to duplicate an existing feature. Prefer small measurable changes. No unverified claims about improved speed, licensing, coverage or data quality.

## Future features

Keep these deferred until the core website is stable. S, M and L estimate relative scope. Risk includes privacy, cost and availability.

| Done | ID | Feature | Size | Dependency | Benefit | Risk |
|---|---|---|---|---|---|---|
| [ ] | G01 | CineBase Wrapped | L | Opt-in statistics | Annual recap | Privacy |
| [ ] | G02 | Watch Roulette | S | List API | Easier choice | Low |
| [ ] | G03 | Cinema Mode | M | Fullscreen events | Fewer distractions | Mobile compatibility |
| [ ] | G04 | Mood recommendations | M | Genre mapping | Better exploration | Poor relevance |
| [ ] | G05 | Smart collections | M | Tags and preferences | Organized library | Duplication |
| [ ] | G06 | Tonight’s Picks | M | Runtime and preferences | Time-aware suggestions | Missing runtimes |
| [ ] | G07 | Release Radar | M | Followed titles | New releases | Stale dates |
| [ ] | G08 | Universal timeline | L | Calendar APIs | Cross-catalog discovery | Timezones |
| [ ] | G09 | Data Saver | M | Network preferences | Less traffic | Quality tradeoffs |
| [ ] | G10 | Offline lists | L | Profile-safe caching | Access without network | Shared-device leakage |
| [ ] | G11 | Installable PWA | L | Manifest, service worker | App-like launch | Stale assets |
| [ ] | G12 | Party reactions | M | Party events | Social feedback | Rate limits |
| [ ] | G13 | Party chat | L | Moderation and retention | Shared discussion | Abuse and privacy |
| [ ] | G14 | Party synchronization | L | Drift telemetry | Better co-viewing | Playback regressions |
| [ ] | G15 | Shared lists | L | Sharing permissions | Collaboration | Access control |
| [ ] | G16 | Friend recommendations | L | Consent and sharing | Discovery | Privacy |
| [ ] | G17 | Seasonal themes | M | Theme tokens | Personalization | Visual clutter |
| [ ] | G18 | Dynamic homepage | L | Persisted row order | Personal layout | Layout shifts |
| [ ] | G19 | Annual statistics | M | Opt-in history | Insights | Retention |
| [ ] | G20 | Playback analytics | M | Redacted timings | Detect regressions | Sensitive logs |
| [ ] | G21 | Notifications | L | Explicit opt-in | Reminders | Spam |
| [ ] | G22 | Accessibility preferences | M | Per-profile settings | Inclusivity | Conflicting settings |
| [ ] | G23 | Keyboard shortcuts | S | Focus handling | Faster control | Shortcut conflicts |
| [ ] | G24 | Leaving Soon | M | Reliable licensed data | Planning | Bad availability claims |
| [ ] | G25 | Trailer previews | M | Authorized official previews | Discovery | Bandwidth and autoplay |
