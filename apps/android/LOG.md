# Phone app log

## 1 January 2027: merged into main

- The phone and TV apps share one `:core:*` again. Where both had changed the same thing, the TV app's newer version stayed; the phone's profile editing, offline start and resume sit beside it (`SessionRepository`, `opensOffline`).
- It talks to the live website (`cinebase.baseUrl`; `cinebase.mobileBaseUrl` is gone), has the CB logo with the play button, and is signed with the release key. Version 0.2.0. Older builds have another key and must be uninstalled once.

## 23 December 2026: second round

**Fixed**
- When Android had closed the app in the background, coming back asked "Who's watching?" first. It now goes straight back to the same page, or the same episode and moment, also offline. A profile with a PIN is still asked for.
- "More" showed under short texts that were not cut off (person and title pages).

**Tested for the first time** on an emulator with made-up data
- Skip recap and Skip intro, person pages, dubbed and subtitled anime (an episode without a dub plays with subtitles), Android closing the app in the middle of an episode.
- Names for screen readers on the main pages, the player and its panel. Not listened to with TalkBack itself.
- Resuming in the middle: the picture appears after about 1.5 seconds. The four seconds seen earlier came from a busy emulator.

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
- TalkBack.

**Known limits**
- The server's anime week runs Monday to Sunday in UTC, so far from UTC the first or last day can miss some hours.
- The release build is signed with the debug key; publishing needs a signing key of its own.

## UI polish (2026-12-23)

- **Look:** the website's Inter font, one set of text sizes, colours and corners; main buttons take the theme's colour like the website; website easing for pages, sheets and controls; cards and buttons give way when pressed; rows rest at a card's edge.
- **Every screen:** loading shapes match the page, content fades in, empty and error pages are centred.
- **Smoother:** the release build is signed with the debug key so it can be installed. App work over 16 ms, scrolling Home and Movies on the emulator: 45 of 394 frames (debug), 3 of 393 (release).
- **Player and server:** falls back from a stream's direct address to the server's own; finding and opening have a time limit each; "No stream" only when the server says so, with the trailer; other failures have their own text.
- **Fixed:** "Read more" lost after scrolling, the year slider changing while scrolling the filters, switches that were off looking on in the coloured themes, a picked subtitle language lost at the next episode.
- **Not tried:** a real phone, TalkBack, 320 dp, tablets, a real stream. The picture can turn pink or green on the emulator after a while (the old player too).
