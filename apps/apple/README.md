# CineBase for iPhone, iPad and Apple TV

A native SwiftUI app. It talks to the CineBase website's server through `/api/v1`.

## Open it

1. On a Mac with Xcode 26 or newer, open `apps/apple/CineBase.xcodeproj`.
2. Choose the scheme `CineBase` (iPhone and iPad) or `CineBaseTV` (Apple TV) and a simulator, then press Run.
3. For a real device, choose your own Apple account under *Signing & Capabilities* and change the bundle id `com.cinebase.app` if Xcode asks for it.

The app uses the server in the build setting `CINEBASE_SERVER` (`https://cinebase-ui.vercel.app`). The sign-in screen can
change it, for example to `http://192.168.1.20:3000`. **The server needs the `/api/v1` routes of this branch.**

### Put it on your iPad

1. Get this branch: `git clone -b ios-ipad-and-apple-tv https://github.com/tricky2-coder/cinebase.git`, then open the project as above.
2. Xcode > Settings > Accounts: add your Apple account. A free one is enough.
3. Click the project `CineBase` on the left, then the target `CineBase` > *Signing & Capabilities* > *Team*: choose your name. If Xcode says that the bundle id is taken, change `com.cinebase.app` to something of your own.
4. Connect the iPad with a cable, unlock it and tap *Trust*. Turn on Settings > Privacy & Security > Developer Mode on the iPad; it restarts.
5. Choose the iPad at the top of Xcode and press Run. The first time, allow yourself on the iPad under Settings > General > VPN & Device Management.
6. For a fair look at how smoothly it runs, choose Product > Scheme > Edit Scheme > Run > Build Configuration: *Release*.

With a free Apple account the app opens for 7 days; press Run again after that.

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
