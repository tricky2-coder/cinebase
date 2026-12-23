# CineBase for iPhone, iPad and Apple TV

A native SwiftUI app. It talks to the CineBase website's server through `/api/v1`.

## Open it

1. On a Mac with Xcode 26, open `apps/apple/CineBase.xcodeproj`.
2. Choose the scheme `CineBase` (iPhone and iPad) or `CineBaseTV` (Apple TV) and a simulator, then press Run.
3. For a real device, choose your own Apple account under *Signing & Capabilities* and change the bundle id `com.cinebase.app` if Xcode asks for it.

The app uses the server in the build setting `CINEBASE_SERVER` (`https://cinebase-ui.vercel.app`). The sign-in screen can
change it, for example to `http://192.168.1.20:3000`. **The server needs the `/api/v1` routes of this branch.**

## Where things are

| Folder | What |
| --- | --- |
| `Shared/` | Used by both apps: models, server calls, sign-in, pictures, player, colours |
| `iOS/` | iPhone and iPad screens |
| `tvOS/` | Apple TV screens |
| `Tests/`, `UITests/`, `UITestsTV/` | Tests |
| `ci/` | A stand-in catalogue and scripts for the tests; no keys needed |
| `Screenshots/` | Taken by the tests, refreshed by a commit with `[screenshots]` in its message |

New files in these folders belong to the project by themselves; the project file does not have to change.

## Test it

`bash apps/apple/ci/server.sh` starts CineBase with an empty database and made-up catalogue answers on port 3000. The
workflow `.github/workflows/apple.yml` does the same on GitHub's Macs for every push to `ios-ipad-and-apple-tv`.
What was tested and what was not is in [LOG.md](LOG.md).
