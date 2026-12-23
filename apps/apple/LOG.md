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
