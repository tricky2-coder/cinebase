# CineBase for iPad and iPhone

**[Download CineBase-ipad.ipa](https://github.com/tricky2-coder/cinebase/raw/ipad-download/CineBase-ipad.ipa)** (under 3 MB, for iPadOS and iOS 18 or newer)

Built on 24 December 2026 from `ios-ipad-and-apple-tv` at `551830b`.

New since 23 December:

- Films start within seconds, in their own language
- Menus for Sound and Quality in the player
- When a link stops in the middle of a film, the app finds a new one and goes on at the same moment

Already have CineBase? Install the new file over it, the same way and with the same Apple account.

The file is not signed. Apple only lets you install it with your own Apple account; a free one is enough.

## With a Mac (most reliable)

You do not need the file. Install Xcode from the App Store, then:

    git clone -b ios-ipad-and-apple-tv https://github.com/tricky2-coder/cinebase.git

Open `apps/apple/CineBase.xcodeproj` and follow "Put it on your iPad" in `apps/apple/README.md`. To get a newer version later, run `git pull` in that folder and press Run again.

## Without a Mac

Install the file with a tool that signs it with your Apple account, such as Sideloadly or AltStore. They are not made by Apple, and this file was not tested with them.

## On the iPad, the first time

1. Settings > Privacy & Security > Developer Mode: turn it on. The iPad restarts.
2. Settings > General > VPN & Device Management: choose your account and trust it.
3. Open CineBase and sign in with your account of the CineBase website.

With a free Apple account the app works for 7 days; then install it again.

SHA-256: `d4753df75c30c32b90e550a9194656fa6c0107eca0e330ef3688bd7e1680d6e7`
