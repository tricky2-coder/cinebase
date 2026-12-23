# Log: CineBase for iPhone, iPad and Apple TV

Kept while building. Newest facts are at the bottom of each part.

## Decided with you (23 December 2026)

| Question | Answer |
| --- | --- |
| Where do the app's server routes come from? | Only the `/api/v1` files of `tv-and-android-app`, adapted to today's website. No Android code, no merge of that branch. |
| Where is it built and tested? | Pushed to `ios-ipad-and-apple-tv` only (never `main`), on GitHub's Macs. |
| Home | Full-screen artwork: swipe between titles, title logo, Play / + / i, dots. |
| Sections | Home, Movies, Shows, Anime, Search. My List, lists, calendar and settings are behind the profile picture. |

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
- 120 Hz is switched on for iPhones that have it; iPads use it by themselves.
- Rows are made when they come near the screen, and pictures that scrolled away stop loading.
- Snow is drawn by Core Animation, not by the app's own code.

## What it can do

| Website | App |
| --- | --- |
| Home with slideshow, Continue Watching, Top 10, services, themes | Yes, same rows from the same server |
| Movies, Shows, Anime with all filters; Search; Surprise me | Yes |
| Title page, seasons, cast, trailers, related titles | Yes |
| My List, own and ready-made lists, following people, notifications | Yes. On Apple TV lists can be opened, not edited, and following is left to the phone. |
| Calendar and anime schedule | Yes |
| Profiles, Kids, PIN, colours, Christmas snow with the admin's switch | Yes |
| Player with resume, skip intro, next episode, subtitles | Yes, in the system's own player: also picture in picture, AirPlay and the lock screen |
| Other players (servers) | iPhone and iPad, inside the app. Apple TV has no web view, so it only plays direct streams. |
| Watch Party | Yes, together with people on the website. The app's own player is needed: other sites' players cannot be told what to do. |
| Admin pages | No, they stay on the website |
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

## How it is tested

Every push to `ios-ipad-and-apple-tv` starts CineBase with an empty database and made-up catalogue answers, and on GitHub's Macs:

- **Without screens:** reading the server's answers, addresses, subtitles, picture sizes, invites, and two viewers of one watch party who have to stay together.
- **iPhone 17 Pro and iPad Pro 11" (simulators):** sign in, Home, film, series, filters, anime, search, lists, calendar, settings, player, watch party, profiles, sign out; the iPad also upright.
- **Apple TV 4K (simulator):** all sections with the remote, Play from the menu, player opens and closes.
- **Server:** 44 checks of the app API and the website's pages. Before the server part went to the website, 98 pages and answers were compared with the version before: no differences for visitors.

### Results (23 December 2026)

| | Version | Result |
| --- | --- | --- |
| iPhone | `47c1c91` | All 9 screen tests and all 22 tests without screens passed |
| Apple TV | `47c1c91` | Both tests passed |
| iPad | `47c1c91` | 9 of 10 passed. The player's menu opened; the test then could not close the player, because its taps waited for the film. |
| Server | `47c1c91` | Passed |

Scrolling Home quickly in the simulators: 160 to 200 of about 2000 frames late. The longest pause differed from run to run: 0.2 to 0.4 seconds, once 2.3 on the iPhone.

## Paused (23 December 2026)

The app will be built by hand once there is a Mac; see "Put it on your iPad" in [README.md](README.md). To know when going on:

- **`9453739` is newer than the results above and was neither built nor tested when the work was paused.** It gives the player's button its calm look and lets the tests pause the film. If it does not build, `47c1c91` is the last version that did.
- Still to do: see the iPad's player test pass to the end, then try the app on a real iPad (scrolling, a film with sound, the player's menu, closing the player).

## What is not proven, and limits

- **No real device yet.** Simulators run on a computer's processor, so they cannot prove 60 or 120 pictures a second. That needs an iPad in the hand.
- Real streams on Apple TV were not tried; the tests play a sample film. Apple TV only plays direct streams, because it has no web view.
- The app draws its own subtitles, so they are missing in picture in picture and over AirPlay.
- An invite link opens the website. It opens the app only as `cinebase://` or when the code is pasted, because links that open an app need a paid Apple developer account.
- Without a paid account an installed app has to be renewed every 7 days.
- The app files (`.github/workflows/apple-files.yml`): `CineBase-ipad.ipa` for a real iPhone or iPad, not signed; `CineBase-browser.zip` for simulators in the browser.
