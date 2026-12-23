# Phone app log

## 23 December 2026: first complete version

**Decided with the owner**
- Built on `apps/android` from `tv-and-android-app` (shared `:core:*`), on its own branch `android-app`. Nothing is merged between the two.
- Home opens with a full-screen slideshow you swipe. Five tabs: Home, Movies, Shows, Anime, Search. My List, lists, calendar and settings are behind the profile picture.

**Decided while building**
- The app talks to the site with the newest pages (`cinebase.mobileBaseUrl`), the TV app keeps its own address.
- It plays only the server's direct streams. The TV app's mirror pages and hidden browser are not carried over.
- A series page has tabs (Episodes, More like this, Details), so a hundred episodes don't bury the rest.
- The player stays in landscape on phones; an upright layout is used on wide screens and in split screen.
- Without a connection the app opens the profile it was last on, but only if that has no PIN. Everything else waits for the server.

**Bugs found and fixed**
- Large answers were read on the main thread, so some pages said "Something went wrong" (`ApiClient`).
- A title opened from another title stayed on the first one (`Navigator`).
- Leaving "Who's watching?" could stop the loading of saved titles halfway, so they showed + instead of a check mark (`SessionRepository`).
- Offline there was no way past "Who's watching?", although Home had a saved copy (`SessionRepository`).
- Text without a colour was black on black; short messages were lavender (`Theme`).
- The pull-to-refresh spinner stayed for good when a refresh failed at once.
- Tapping the current tab did not reliably scroll to the top, and the end of each page was under the bottom bar.
- "Movies" in the bottom bar was cut to "Movie" on a small phone with large text.
- Subtitles overlapped the player's buttons; the seek bar was too thin to touch.
- Wrong-PIN messages were hidden by the keyboard in landscape.

**Tested** on an Android emulator against a local server with a made-up catalogue and a test video
- Sign in and out; choosing, creating, editing and deleting profiles; setting, changing and removing a PIN; Kids.
- All tabs, filters, search, schedule, calendar, My List (filter, sort), lists (rename, privacy, reorder, delete), Continue Watching (remove, clear, undo).
- Title to title and back, share, add to list; play, seek, resume, next episode, picture-in-picture, lost connection, watch party with a scripted second viewer.
- Offline start and reconnecting; 320 dp phone with text at 130 %; landscape; tablet size.
- The minified release build: main pages and playback, no crashes.

**Not tested**
- A real phone: smooth scrolling (the emulator could not tell: Android's own Settings stuttered as much), brightness, calls, headphones.
- The hosted site with a real account, and which titles there have a direct stream.
- Skip intro/recap/credits, anime sub/dub playback, TMDB person pages (the test server has no data for them).
- TalkBack, and Android closing the app in the background.

**Known limits**
- On the emulator the picture took about four seconds to appear when resuming in the middle of a video; to be checked on a phone.
- The server's anime week runs Monday to Sunday in UTC, so far from UTC the first or last day can miss some hours.
- The release build is not signed; publishing needs a signing key.
