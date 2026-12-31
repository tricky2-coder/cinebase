# Log: CineBase for iPhone, iPad and Apple TV

Kept while building. Newest facts are at the bottom of each part.

## Decided with you (23 December 2026)

| Question | Answer |
| --- | --- |
| Where do the app's server routes come from? | Only the `/api/v1` files of `tv-and-android-app`, adapted to today's website. No Android code, no merge of that branch. |
| Where is it built and tested? | Pushed to `ios-ipad-and-apple-tv` only (never `main`), on GitHub's Macs. |
| Home | Full-screen artwork: swipe between titles, title logo, Play / + / i, dots. |
| Sections | Home, Movies, Shows, Anime, Search. My List, lists, calendar and settings are behind the profile picture. |

On 24 December 2026: polish the iPad app freely, and films should start within 10 seconds.

## What differs from plan.md, and why

`plan.md` was written for Android TV. Its iOS part is one line: "SwiftUI + AVPlayer on the same server routes". That is what this is, with these changes:

| plan.md | Here | Why |
| --- | --- | --- |
| Hidden web view that picks streams out of other sites' players | Left out | It breaks whenever those sites change, takes up to 5 s per start, gets round their protection, and Apple rejects it. |
| Jetpack/Coil picture settings | Own picture loader: asks for the size that is shown, shrinks and decodes away from the main thread, 300 MB disk cache | Decoding pictures while scrolling is the usual reason an iPad drops frames. |
| Room database | The last Home feed as one file on disk | Home shows at once at the next start and then updates quietly. |
| Left menu on the TV | Bar at the top on Apple TV and iPad, bar at the bottom on iPhone | What people know from Netflix and Apple TV on these devices; the system animates it. |
| Next episode after 10 s, prepared at 85 % | 5 s countdown | Same as the website. |

## How it stays smooth

- Cards have a fixed size, so nothing is measured again while scrolling.
- No blur, shadow or shimmer inside rows; glass only on the bars and round buttons, drawn by the system.
- 120 Hz is switched on for iPhones that have it; iPads use it by themselves. A frame then has 8.3 ms.
- Building all the posters of a row takes longer than that. So a new row on Home, Anime and title pages first shows still pictures that look the same, and the posters come on top of them, two with every frame.
- A poster is a plain button around its picture, without stacks and overlays it does not need: going through Home makes about 200 of them.
- Titles for the next ten rows of Home are asked for before anybody gets there, and they are drawn one row at a time.
- Rows are made when they come near the screen, and pictures that scrolled away stop loading.
- Snow is drawn by Core Animation, not by the app's own code.

## How a film starts and keeps going (24 December 2026)

The website's server asks Kari for one quick source instead of fourteen (`handoff.md` on `all-ui-fixes`, section 4a). The app adds:

- **Asked before Play is pressed** (`Shared/Player/Ahead.swift`): one second after a title's page has opened, it asks for the links of the film or episode that Play would start. The player asks for the next episode two and a half minutes before the end. Whoever presses Play while the answer is on its way waits for that answer; nothing is asked twice. Never more than two such questions at a time.
- **The film's own language** (`Sound`, `chooseSound`): a link can hold a dozen languages. The system would take the iPad's own or the link's first, and Squid Game would start in English. Kari's links only name their languages (`NAME="Hindi"`), without the code the system goes by, so the name counts as well.
- **Sound and Quality** in the player's menu. The system's own sound menu calls all of those languages "Unknown". A language chosen there or here is remembered for that title.
- **Straight from the host** (`Source.own`, `Link.headers`): some hosts only answer when they see a Referer. A browser can't send one of its choice, the app can. So nothing has to pass through Kari any more, whose free host sends only 5 GB a month (section 4a of the website's `handoff.md`). This is also how anime plays, in Japanese and English.
- **Titles the quick source doesn't know** (`further`): the web player opens at once, as before. Behind it the app asks all fourteen sources, which takes half a minute, and loads the first link that works. Then **App player is ready** appears, and a tap goes on at the same moment, about 3 seconds later. Whoever has chosen the app's player in the settings, or sits in a watch party, waits for that answer instead. A title that nobody has is not asked for again for 90 seconds.
- **No clips:** a few hosts have one minute standing in for a film. A link shorter than two minutes is skipped, unless the title itself is that short.
- **What was watched last is ready:** Home asks for the links of the first title in Continue Watching.
- **Links that stop** (`recover`): they last one to three hours, depending on the host. New ones are fetched every 50 minutes and kept aside, so nobody has to wait for them. A dead link is replaced at the same moment of the film, with new links when the old ones are older than ten minutes. A paused film stays paused. A film that stands still for 25 seconds without anything arriving counts as dead too, unless the device is offline.
- **Nothing is tried for ever:** 25 seconds for finding a link that starts, three replacements at the same place, then the web player.

How long after Play the picture moves, on the real iPad with the real Kari (one try each, the page had been open for 3 seconds):

| Film | Seconds |
| --- | --- |
| Money Heist (Spanish) | 1.5 |
| Dune | 2.2 |
| Parasite (Korean) | 2.6 |
| Game of Thrones | 2.7 |
| 3 Idiots (Hindi) | 3.3 |
| Jawan (Hindi) | 3.7 |
| Interstellar | 4.0 |
| Squid Game (Korean, 1080p) | 4.5 |
| Avengers: Infinity War, Game of Thrones S1 E3, 3 Idiots, all without waiting on the page | 3.8, 5.2, 3.0 |
| The Godfather | Kari's quick source had no link the app could play: the web player opened at once. Now it plays, see below. |

Later that night, straight from the hosts, on the same iPad and without waiting on the page first: The Godfather 5.6 seconds (English out of 12 languages), The Matrix 5.5, Avatar 4.2, Money Heist 4.0, One Piece and Demon Slayer 6.0 each (Japanese, English can be chosen), all but Money Heist in 1080p. Charade (1963), which the quick source doesn't know: web player after 2.7 seconds, App player is ready after 39, 4 seconds from the tap to the same moment. Of 50 popular titles 49 had a quick link, and none of them needed Kari to pass on the video.

**A whole film on the real iPad** (Night of the Living Dead, 1968, in the public domain): 1 hour 36 minutes and 42 seconds in one go, straight from its host in 1080p. The picture never stood still, no frame was dropped in 96 measurements a minute apart, sound was on throughout, the app used 43 MB of memory and the iPad stayed cool. The iPad's volume was at 0 %, so nobody has listened to it; the sound of the same film was measured at nine places, and it is there everywhere, in stereo.

The quick source is live on cinebase-ui since 24 December 2026 (`3862e08`), and the app uses that website. `main` (cinebase-tau) does not have it: there a film takes as long as Kari needs for all fourteen sources, up to 23 seconds.

## What it can do

| Website | App |
| --- | --- |
| Home with slideshow, Continue Watching, Top 10, services, themes | Yes, same rows from the same server |
| Movies, Shows, Anime with all filters; Search; Surprise me | Yes |
| Title page, seasons, cast, trailers, related titles | Yes |
| My List, own and ready-made lists, following people, notifications | Yes. On Apple TV lists can be opened, not edited, and following is left to the phone. |
| Calendar and anime schedule | Yes |
| Profiles, Kids, PIN, colours, Christmas snow with the admin's switch | Yes |
| Player with resume, skip intro, next episode, subtitles, language and quality | Yes, in the system's own player: also picture in picture, AirPlay and the lock screen |
| Other players (servers) | iPhone and iPad, inside the app. Apple TV has no web view, so it only plays direct streams. |
| Watch Party | Yes, together with people on the website. The app's own player is needed: other sites' players cannot be told what to do. |
| Admin pages | No, they stay on the website |
| The straw hat next to Anime | Yes, the same drawing (`services/icons.js`, `hat`) as a symbol in `iOS/iOS.xcassets`. The iPad's menu at the top shows words only, that is the system's rule; its sidebar has the hat. |
| - | Apple TV: sign in by scanning a code with a phone |

## Bugs found and fixed

| Bug | Found by | Fixed |
| --- | --- | --- |
| A new account that signs in through the app first had no profile and could not add one (the website makes "Me", the app API did not) | API checks on an empty database | Both use the same function now (`services/library.js`) |
| Six dead streams in a row could keep somebody waiting 84 seconds | Reading the code | At most 25 seconds, then the next option |
| Apple TV: after choosing another season the old episodes stayed for a moment and would have started in the wrong season | Reading the code | They go away at once |
| The sign-in screen promised that an email address works; the server only knows usernames | Reading the code | It says "Username" |
| An invite link to a watch party cancelled its own opening, so joining would have failed | Reading the code | Opening it no longer depends on the link that is being cleared; tested with two viewers |
| Apple TV: every button that was not selected was a green shape without readable text | First screenshots | Own button style: white text on glass, all white when pointed at |
| Apple TV: "down" from the menu landed on "next title" instead of Play, and the artwork could change while somebody was about to press Play | First screenshots | Play comes first; the artwork waits while a button is selected |
| Apple TV: the player test passed without ever opening the player | First screenshots | The test checks that the player opens and closes |
| iPad and iPhone: two close buttons on top of each other in the player | First screenshots | Only the system's; subtitles, episodes and watch party share one button below the volume |
| Picture in picture would have closed the player, and with it the film | Reading the code | The player stays open behind it |
| iPad on its side opened with the sidebar, so the artwork was not full-screen | First screenshots | The menu is on top; the sidebar opens with one tap |
| iPhone: the poster behind the title logo showed the title a second time | First screenshots | The server also sends posters without lettering |
| iPhone: "PG-13" was cut off to "PG-…"; a single profile stood on the left | First screenshots | Both fixed |
| iPad: a film's page stopped answering near its end | iPad test | Likely the self-measuring "Details" grid inside a page that measures itself too. The page is a plain stack now, and the test goes to the end and back several times. |
| iPad: on the Search page the system shrank the search field to an icon, because the menu is in the middle of the bar | iPad test | A field of its own on the page |
| Scrolling Home quickly ran into rows that were still empty | iPad screenshots | The next four rows are asked for in the same request |
| Test robot: a cancelled run deleted all saved screenshots | Looking at the branch | Only devices with new pictures are replaced |
| Now and then a poster stayed grey for good | Apple TV screenshots: two grey ones, others in each run | It had arrived between drawing the card and starting its download, and nobody drew it again. The card now checks what it has drawn, and a failed download is tried two more times. Has its own test. |
| Apple TV: down from the menu landed on "i" instead of Play | Apple TV test | The row of buttons catches "down" over the whole width, and until somebody is at the buttons only Play can be chosen |
| iPad: the film's name floated over the page below the menu | iPad screenshots | Shown on iPhones only |
| iPhone tests: iOS offers to save the password, on top of the app | iPhone test | The test says "Not Now" |
| iPad tests: a swipe took the app's window and made it small | iPad screenshots | The test scrolls in the middle of the page. The small window itself looks right. |
| The player's own button hid while somebody was still going through the buttons with VoiceOver | Reading the code | It stays as long as VoiceOver or Switch Control is on |
| The stream helper refused internal addresses, but not when written as `::ffff:127.0.0.1` (the website had the same gap) | Trying every address of the app API without permission | Refused now, for the website and the app |
| The report said the iPad was busy the whole time while scrolling | Checking an odd number | The report had read the wrong number; it now finds the main thread even without a name |
| iPad: the player's own button kept changing between dark and white with the film. The test never got its menu open | iPad test and screenshots | It was made of glass, which adapts to what is behind it: on an iPhone a black bar, on an iPad the film. It has a calm, dark look now. The test robot waits until nothing moves, which was only when the button had hidden itself, so its taps always came too late. The menu itself works. The button also lies above the system's player now, where the player's gestures cannot come first. |
| The player's button hid while its menu was open, and stayed for good once a film had been paused | Reading the code | It waits for the menu and for the film to go on. Has its own test. |
| Tests: a pause of 43 seconds while scrolling on the iPhone | Checking an odd number | The sampling tool had halted the app. Frames are counted without it now. |
| Tests: a Mac started without its simulators, so the iPad was not tested | iPad test | The simulator service is started again and the build repeated |
| Going back from a title threw away the list and loaded its first page again: the place was lost, and after scrolling far the page was blank. Movies, Shows, Anime lists and Search; the Calendar emptied itself as well | Using the iPad app by hand | A page that comes back keeps what it has; pulling down still loads it again. Has its own test. |
| iPad: turning it left artwork grey for good. A picture taken from memory was only fetched again for another address, not for another size | Using the iPad app by hand | The picture that was there stays until a sharper one has arrived. Has its own test. |
| Opening a title stuttered in the middle of the zoom, when the rows below the artwork were built | Measuring on the iPad | They wait until the page has opened |
| The wheel at the end of a list turned for ever when a page had only titles that were there already | Using the iPad app by hand | It looks up to five pages further, then it is the end |
| iOS 27: a dark strip with a hard edge across the artwork of Home, Anime and title pages | First run on iOS 27 | The strip is off until somebody scrolls. iOS 26 is untouched. |
| iOS 27, iPhone: the search field was hidden until the page was pulled down | First run on iOS 27 | It is always there. iOS 26 is untouched. |
| The player's own button could be there without the system's buttons, and the other way round, after its menu had been open | Using the player by hand | It follows the system's buttons, which can be seen to fade, instead of a clock. Has its own test. |
| iPhone tests on iOS 27: the small bar at the bottom has no names while scrolling, so "Home" was not found | iPhone test | The test scrolls up a little first |
| A link that ran out in the middle of a film: only the other old links were tried, then the web player opened | Reading the code | New links at the same moment of the film. Tried with links that expire, links that hang, and a paused film. |
| "Try again" got the same links for five minutes, also when none of them worked | Reading the code | It really asks again |
| Films with several languages started in the iPad's language, and the sound menu said "Unknown" for each | A real film from Kari | See above |
| Without a connection the app opened an empty web player | Reading the code | It should say that you are offline. Not tried: a simulator is only offline when the whole Mac is. |
| A message about something that failed in the player, like a watch party that could not start, stayed hidden behind it | Reading the code | The player shows it too |
| iPhone: a film stayed upright, as a narrow strip, unless the phone was turned with the rotation lock off | Old and new screenshots | The system refused to turn while the player was still sliding in. The app now asks until the player is in front. Has its own test; not tried with the rotation lock on, simulators have none. |
| iPhone on its side: the player's own button would have covered the volume | iPhone test | Below it |
| iPad: a black band cut hard across the artwork after scrolling. With Reduce Transparency switched on, iPadOS draws it solid | Pictures from the real iPad | A fade of our own there; the system's soft edge otherwise |
| "Movies on" was at the left edge, its "Netflix" at the right | Pictures from the real iPad | One heading, as on the website |
| The web player started from the beginning instead of where you were, and then overwrote the saved place. Vidy's address says `progress=0` already, and the app added a second one | A second look at the code, then in a browser | The number is replaced. Has its own test. |
| A film server that was still waking up counted as "has nothing" for 90 seconds, also when somebody pressed Play in the meantime | A second look, tried with a slow stand-in | Only a quick no is remembered |
| After "App player is ready" nothing seemed to happen for 3 to 12 seconds, and a dead link replaced the running web player with a standing picture | A second look, with real and with dead links | The button says "One moment…", the web player goes on until the same moment is loaded, and stays if that doesn't work |
| Links on their way while somebody went on to the next episode could later start the old one | A second look | They are thrown away |
| The test for rows that stop at a card failed, depending on the day: today's anime covers are not quite 2:3, and the cropped rest counted | iPhone test, also GitHub's iPad test | The test compares with the right edge now |
| Settings: four colours in a row and one alone below | Pictures from the real iPad | Five in a row; on an iPhone three and two |
| The player showed a black screen and "Use the web player" for the second until a film starts | Trying it | The film's artwork, darker. The button comes after six seconds. |
| Tests played their sample film out loud, also on the headphones of a real iPad | Picture of the player's volume | The player is silent in tests |

## How it is tested

Every push to `ios-ipad-and-apple-tv` starts CineBase with an empty database and made-up catalogue answers, and on GitHub's Macs:

- **Without screens:** reading the server's answers, addresses, subtitles, picture sizes, invites, and two viewers of one watch party who have to stay together.
- **iPhone 17 Pro and iPad Pro 11" (simulators):** sign in, Home, film, series, filters, anime, search, lists, calendar, settings, player, watch party, profiles, sign out; the iPad also upright.
- **Apple TV 4K (simulator):** all sections with the remote, Play from the menu, player opens and closes.
- **Server:** 44 checks of the app API and the website's pages. Before the server part went to the website, 98 pages and answers were compared with the version before: no differences for visitors.

### Results (23 December 2026)

On a Mac with Xcode 27.3, in the iOS 27.3 simulators, with the version that adds this text:

| | Result |
| --- | --- |
| iPad Pro 11" (M5) | All 11 screen tests, all 7 poster tests and all 25 tests without screens passed |
| iPhone 18 Pro | All 10 screen tests, all 6 poster tests and all 25 tests without screens passed. Holding the device upright and the pointer are tested on the iPad only. |
| Apple TV | Builds. The version before this one, `cfbd255`, passed both tests on GitHub. |

GitHub's Macs test on iOS 26. The last version that got a Mac there for the iPhone and the iPad was `9453739`; both passed. For `cfbd255` none was free.

Scrolling Home quickly, built as for the App Store, right after the start and with nothing else running:

| | Late frames at 60 Hz | Longest pause |
| --- | --- | --- |
| iPad, no pictures stored yet | 3 of 115 | 46 ms |
| iPhone | 2 of 135 | 66 ms |

That was before rows were built in steps. What this changed, on the iPad, going through all of Home at 3500 points a second:

| Frames that need more than the 8.3 ms of 120 Hz | Before | Now |
| --- | --- | --- |
| Down | 28 of 142 | 2 of 144 |
| Back up | 27 of 137 | 4 of 148 |

These count the work of the app's main thread on a Mac with an M4 Pro. Leaving out a poster's pointer effect, rounded corners or zoom saves next to nothing, and its menu costs 4 %, so all of them stayed.

The test robot reports longer pauses (up to a second), because it stops the app to read the screen.

### On a real iPad (23 December 2026)

iPad Pro 11-inch (2nd generation, 120 Hz) with iPadOS 27.2.1, signed in to the real website, snow switched on. A test build scrolled through all of Home by itself at 3500 points a second and looked at when each picture came. Three runs each:

| | Before rows were built in steps (`cfbd255`) | Now (`5562fcc`) |
| --- | --- | --- |
| Pictures a second, down | 111 to 113 | 118 to 119 |
| Late pictures, down | 7 to 9 of about 285 | 1 to 3 of about 300 |
| Longest pause, down | 40 to 75 ms | 20 to 25 ms |
| Late pictures, back up | 31 to 44 of about 260 | 2 to 4 of about 306 |
| Longest pause, back up | 30 to 43 ms | 17 to 18 ms |

This is how punctually the app hands its pictures over; the graphics chip was not measured on its own. Signing in, Home and its pictures work there, without crashes.

### Results (24 December 2026)

| | Result |
| --- | --- |
| The same iPad Pro, with a separate test app | All 11 screen tests passed; after the last changes to the top edge again the ones for Home and titles, and the 20 tests of the app's logic that an iPad can run |
| iPad Pro 11" (M5) simulator | All 11 screen tests, all 7 poster tests and all 30 tests without screens passed |
| iPhone 18 Pro simulator | All 10 screen tests, all 6 poster tests and all 21 tests of the app's logic passed |
| Links that expire, links that hang, a paused film, another quality, another language for the next episode | Passed in the iPad simulator, with a stand-in for Kari. These tests are not part of the project. |
| Apple TV | Not built and not tested |

### Results (night of 24 December 2026, after films came straight from their hosts)

| | Result |
| --- | --- |
| The same iPad Pro, with a separate test app | All 18 screen and poster tests, and the 32 tests without screens that an iPad can run, passed |
| iPad Pro 11" (M5) simulator | All 18 screen and poster tests and all 32 tests without screens passed, six of them only after the test robot had learned to tap "Sign in" a second time |
| iPhone 18 Pro simulator | All 10 screen tests, all 6 poster tests and all 32 tests without screens passed, before the last fixes in the player |
| A link that dies in mid-film, with fresh ones in reserve | The film stood still for 1.2 seconds, in the iPad simulator |
| The switch from the web player, a dead link, a second tap, the next episode meanwhile | Passed in an iPhone simulator, with a stand-in for Kari. These tests are not part of the project. |

Scrolling Home on the real iPad, debug build, with the test robot: 98 of 3291 frames late before these changes, 101 of 3299 after.

## Next

On the real iPad: listen to a film, picture in picture, AirPlay. AirPlay with streams that need headers was never tried.

## What is not proven, and limits

- **One real device so far**, the iPad above. An iPhone was only tried in simulators.
- Real streams on Apple TV were not tried; the tests play a sample film. Apple TV only plays direct streams, because it has no web view.
- The app draws its own subtitles, so they are missing in picture in picture and over AirPlay.
- An invite link opens the website. It opens the app only as `cinebase://` or when the code is pasted, because links that open an app need a paid Apple developer account.
- Without a paid account an installed app has to be renewed every 7 days.
- The app files (`.github/workflows/apple-files.yml`): `CineBase-ipad.ipa` for a real iPhone or iPad, not signed; `CineBase-browser.zip` for simulators in the browser.

## Fixes after trying the new player menus (31 December 2026)

Found in `e1f50d6` and `abf6506`, in the simulators and on the owner's iPad Pro:

- **Web players:** with `no-referrer` Vidy, the first one, stays black, and VidRock, VidLink and VidFast say "Sandbox Not Allowed" in a sandbox. So the frame says where it is shown (`origin`) and has no sandbox. The ad blocker stays; pop-ups and redirects are stopped by the web view's delegates. `testWebPlayersAreAllowedToPlay` watches over it.
- **Another size changed the language:** 720p took the first 720p link, whatever its language. Links known to be in another language are left out now.
- **Links fetched ahead were not used** once a size or a language had been chosen, because the page asked without them and the player with them. Both ask the same now.
- **"Try all sources" with nothing found** ended the film. It goes on as it was.

Tried on the iPad with The Matrix: Vidy, VidRock, VidFast and P-Stream play. VidLink plays in the simulator but not on the iPad, and didn't there before these changes either. Web players don't start on an iPad when the app's server is a computer in the same network (`http://….local`), only with a real `https` address.
