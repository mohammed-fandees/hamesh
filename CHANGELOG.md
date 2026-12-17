# Changelog

All notable changes to Hamesh are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.4.1] — 2026-12-17

### Fixed

- **An element note stayed on whatever a re-rendered slot now showed.** In an app that reuses one
  slot for another record (a list row, a detail panel, a tab), the positional selector kept
  matching and the note stayed on the new content. A selector hit is now trusted only while the
  element still reads like the signals captured with the note: tag, `aria-label`, `href` / `src` /
  `alt`, non-state `data-*`, and the text snippet (short text must match, longer text gets some
  slack). A slot that holds other content is `Unresolved`, never guessed back with the old x/y,
  and the lost-place check counts it as found, as before. The page observer now sees in-place text
  and attribute changes. Text comparison is Unicode-aware; the old one stripped every Arabic
  letter. An improvement, not a full fix: a counter that changes ("3 likes" to "4 likes") loses the
  note's place, and an image with no `src` / `alt` difference between states is still not told
  apart. A richer fingerprint needs an anchor field and a `V2` contract.
- **Video notes on Udemy.** Udemy draws its own player over the video, so the bare-video rail sat
  under its control bar and the markers hid whenever the pointer was on it. A Udemy adapter places
  markers on the player's own seek bar and follows its control bar fading, for the lecture player
  (`shaka-video-player`) and the course-page preview. The video id is the lecture id from the
  address: the video's own source is a blob that changes on every load. Notes written on Udemy
  before this were stored under the generic player with a blob id and do not reattach.
- **Video notes in fullscreen.** A fullscreen player draws only itself, so Hamesh's layer, the note
  box included, vanished. While something is fullscreen the host moves inside it and returns to
  `body` on exit. A bare `<video>` fullscreened by the page cannot hold it.

### Changed

- What's New can end a line with a link (always to Hamesh's own GitHub). 2.4.1 uses it to ask for a
  ticket when the same problem shows on another video player.

## [2.4.0] — 2026-11-29

A Teams-build release: everything here is behind `WXT_TEAMS_API_ORIGIN`, so the store package's
behaviour is unchanged from 2.3.2. **Needs the matching `hamesh-api` deployed first** — a build
that asks for `?v=2` of an API without it gets a 400 and opens no socket at all.

### Changed

- **One realtime connection for the account, not one per team.** Every socket's authorization
  lease rotates, and every rotation cost a ticket request, so a reader was charged for being in
  teams: twelve requests an hour for three teams, forty for ten. One connection makes it four
  however many teams there are. The ticket names no team; the server reads the account's teams
  when it is redeemed, and the first frame carries them all with where each one stands, so one
  message settles which teams moved while the socket was down. Measured on the load harness: a
  silent reader in three teams went from 38.9 to 22.4 requests an hour, and ten teams now cost
  the same as three.
- **Losing a team is no longer losing the connection.** A `left` frame names one team and the
  socket keeps the others. That team's notes leave the device at once — somebody removed from a
  team should not keep seeing its notes — and the ordinary "who am I" then rewrites the index and
  the people. `revoked` still means the whole connection; the two are deliberately separate
  frames.
- **A poke is read before it is paid for.** Both `/v1/me` and `/v1/teams/:id/changes` carry a
  change counter for a client that asks with `?v=2`, so a team that has not moved costs no
  request, and the poke a device's own write causes is recognised rather than pulled for twice.
  The five-minute timer no longer asks `/changes` per team on every wake; it still asks who the
  account is, because a team joined on another device, an entitlement that ran out and a seat
  taken away arrive on no socket.
- **A membership poke gathers its own team.** One role change used to have every member ask who
  their account is, pull each of their teams and list the members of each of their teams. It
  names its team now, so it costs one request. A cached person carries the teams they are in, so
  gathering one team on its own still forgets whoever left it; a directory saved before this is
  gathered in full once.
- **Pulls are spread out.** Every member of a team is poked in the same millisecond, so a poke
  now waits up to 400ms before pulling. A pull that follows this device's own write, or one a
  page is waiting to read, still never waits.

### Fixed

- **Realtime never opened for an account that signed in before making a team.** The first answer
  to "who am I" lists no teams, and an empty list was treated as the server having ended this
  account's authorization — a ten-minute stand-down, refreshed every time the list came back
  empty. The team made a moment later could not be heard, and nor could any after it. An account
  with nothing to follow now simply stands idle and starts the moment a team turns up.
- **A change announced while a pull was running could wait five minutes.** A poke arriving
  mid-pull took the running promise and left no trace, so what it announced waited for the next
  poke or the timer. It is remembered now and pulled for exactly once afterwards, however many
  arrive.
- **A team the open socket was never granted is heard at once.** The team list from `/v1/me`
  renews the socket as soon as it names a team the socket's own `hello` did not, instead of
  waiting for the lease to rotate. The gate that decided this used to compare a list against
  itself, which is why a device could sit for half an hour knowing nothing about two of its three
  teams.

## [2.3.2] — 2026-11-27

### Changed

- **Teams asks for mentions only when it was named.** The Library's Mentions dot used to request
  `GET /v1/me/mentions` on every comment anywhere in a team. It now waits for the server's
  `mentioned` frame, and asks once more whenever a socket opens. Needs the matching `hamesh-api`
  deployed first; until then the dot catches up only when a socket reopens or the page is opened.

### Fixed

- **Teams: the Mentions dot no longer comes back for a mention already seen.** Deleting the newest
  mention left an older one at the top of the list, which differed from the last one looked at and
  lit the dot again. The dot now lights only for a newer one.
- **Save stays in the window.** A card over a page was placed when it opened, scrolled or resized,
  never when it grew. For an element low in the window, the composer's "Where it goes" section
  (and choosing "In a team") pushed "Save and share" below the viewport, out of the mouse's
  reach. `useFloating` now places a card again whenever its own size changes.

## [2.3.1] — 2026-11-24

### Added

- **Notes that lost their place.** A note whose words or element are gone from its page is no
  longer silent about it. Each visit ends with one verdict per note, taken only after the page
  settled (a check whenever it has been quiet for 3 s; the verdict after 10 s and a quiet check,
  or at 30 s on a page that never stops moving). A note is lost only after two visits miss it, and
  any visit that finds it clears it. Kept per device in `hamesh:anchor-health`, apart from the
  note: never in a backup, never moving `updatedAt`.
- **On the page**: a pill in the inline-end corner opens the list of lost notes, each with **Put
  it back** (select new words, or click an element; the note keeps its id, words, folder, pin and
  `createdAt`) and **Keep without a place**. Opening a lost note from the Library opens this list.
- **A note kept without a place stays on its page**: when nothing is lost, the corner pill says
  quietly that the page has notes without a place, and its list shows them whole, with Put it
  back.
- **Team notes too**: every member sees that a team's note lost its place; only its author can
  put it back. That goes through the worker's page channel (a new `reanchor` op, validated by
  hand, author only) as a `notes.update` carrying the new `anchor`, which the contract now allows.
  It needs `hamesh-api` to accept `anchor` on that `PATCH`; until it does, the author is told it
  couldn't be saved. Keeping a team note without a place is not offered yet (see Changed).
- **In the Library**: a "Lost their place" filter and a mark on each lost note's row.
- **In the Markdown export**: a lost or kept note says "No longer found on the page" under its
  quote or element (rule 17 in the export's FORMAT.md).
- Counted for readers who share usage counts: `lost.reattached.text`, `lost.reattached.element`,
  `lost.kept`, and the Library filter turned on, `lost.filtered`.
- **Asking for usage counts from the Library.** A reader who never answered finds a side bubble
  in the Library's corner each time it opens (one soft pulse, then still); it opens into the same
  question, with Share and "Don't show this again" (the same answer as No thanks). Turning sharing
  on sends `usage.enabled` at once as that day's first report, so it is known the same day; no day
  still sends more than one report. Not in What's New: it is for us, not the reader.

### Changed

- An element note that lost its place is no longer drawn on whatever sits at its old x/y.
- **A team note from the server is read leniently.** `TeamNote` was a `strictObject`, so any
  field the server added would make the extension refuse every team note it pulls. Unknown fields
  are now dropped (requests stay strict). Once most readers run 2.3.1, the server can add a
  shared "kept without a place" flag, and Keep can be offered for team notes.

### Notes

- Video notes are never checked: an unloaded video is not a changed page. No new permission.
- Released as a patch at the owner's request, though it adds a feature (engineering rules §11
  would make it 2.4.0).

## [2.3.0] — 2026-11-20

### Added

- **Markdown export for Obsidian and Notion.** Export one page (from any note's menu, as a file or
  straight to the clipboard), a folder (from its menu, sub-folders included) or everything
  (Settings → Backup and export). Each page becomes a Markdown file with its notes in page order,
  grouped by the heading or video chapter they were written under; Obsidian also gets a mind map
  or timeline (Mermaid), a JSON Canvas, a Base and full-path wikilinks that draw the graph view,
  and Notion gets a properties table, relative links and a CSV that imports as a database.
- **Four layouts, suggested per folder or site.** Notes (quote, then the thought), Glossary (word
  and meaning, for vocabulary), Timeline (moments in order, each time a link to that second) and
  Checklist. Hamesh suggests one from the shape of the notes and the reader can change it from a
  picker with a live preview of their own first page; the choice is remembered.
- **Every exported file ends with an "Exported from Hamesh" line.**
- **New notes remember where they were written**: the nearest heading above the words or element,
  or the YouTube chapter playing. Read once when the note is saved, kept in `Note.capture`.
- **Exports are counted for readers who share usage counts**: the tool, the scope, each layout
  drawn and whether it was copied (`export.*` in `src/domain/usage.ts`), only once the file is
  saved or the text copied. The privacy policy now describes the counts by kind and points to that
  list, and the server keeps any name in the `area.thing[.detail]` shape, so the next feature's
  count needs neither changed. Engineering rules §12: every new feature ships with its count.

### Notes

- Personal notes only; a team's notes are not exported in this release. No new permission: the
  download goes through a link, the zip is written by `fflate` and loaded only when a zip is made.

## [2.2.1] — 2026-11-17

### Security

- **Build and test tooling patched.** vitest 4.1.12 (GHSA-qxg6-89mg-rqv8, GHSA-xp26-3454-mjgp),
  vite 8.3.8 through wxt and vitest (GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22 and the
  launch-editor advisories), and minimatch 11.0.8 through eslint (GHSA-g3hv-75wg-m249). All are
  dev and build dependencies; the extension package was never exposed to them, and no permission
  or behaviour changes.

## [2.2.0] — 2026-11-17

### Added

- **Opening an invitation link opens it in Hamesh.** The website's join page hands the link to the
  extension, which opens the Teams page on that team, ready to join. Nothing to paste.
- **Invitations are emailed.** Inviting someone by address sends them the invitation in Arabic and
  English. The invite list says whether it was sent, and why not when it wasn't; the link is kept
  to copy either way.
- **Usage counts, only with a yes.** Settings → Help improve Hamesh shares, once a day, how many
  times each feature was used, and nothing else: no notes, pages, times of day or device id. Off
  until the reader turns it on; asked once, in What's New and at the end of Getting started, with
  two answers of the same weight. "See what's shared" shows today's report from this device's real
  counts, and turning it off deletes them at once. On Firefox it also needs Firefox's own
  "Technical and interaction data" permission. Only in builds with a server (the Teams build).

## [2.1.0] — 2026-11-03

### Added

- **The Teams page lists a team's notes.** Search them, filter by folder, edit, move, stop sharing
  and delete from the row, and share one of this device's notes without leaving the page.
- **Getting into Teams happens on the Teams page.** Turning it on, signing in, founding a team and
  joining from a link are all there, not only in Settings.
- **A first-run guide.** A fresh install opens it, and each step ticks itself from what the reader
  actually did. There is a card in the Library until the basics are done, a tip in the popup on a
  page with no notes, and an entry in the sidebar. Updates don't open it.
- **News about Hamesh.** One notice at a time at the top of the Library, with up to three waiting,
  written in the admin panel. The "×" hides one for a week, "Don't show again" for good, and a
  switch in Settings stops the request altogether. This is a new network request: at most every
  six hours, with no session, cookie, notes or page addresses (`GET /v1/announcements`).
- **The panel beside the page on Firefox.** Firefox builds use its sidebar (`sidebarAction`), and
  the popup can open the page's shared notes beside it on any browser with a panel. Every other
  case opens a tab. Firefox builds aren't released yet.
- **`/join` on the website**, the page invite links have always pointed at.
- **Names can be told apart.** A team or a folder named like another beside it gets a warning and
  the next free `Name (N)`, in one click.
- **The Library remembers** by-site or by-folder and the sort, and keeps its filter for the tab.

### Changed

- **Nothing needs a reload.** Teams pages follow `TEAMS_EVENT` (now also `notes` and `account`), the
  Library and open web pages watch storage, and the socket pings every 20s rather than 45s, under
  the 30s after which Chrome stops an idle worker. A worker that wakes reopens its sockets.
- **A reload stays where the reader is.** The address follows every move in `notes.html`, and back
  walks them. It used to open the Library.
- **The browser's icons are the store's clay tile**, at every size. The website's are unchanged.

### Fixed

- Opening a team note from the Library went to the Teams overview rather than the note.
- A retried create after a dropped connection could found a second team.
- A note deleted in the Library stayed on a page already open until a reload.
- Arabic counts said "3 ملاحظة" and "2 أعضاء".
- Copy named `Alt+H` even when the reader had changed or removed the shortcut.
- `terms.html` carried the privacy page's description and canonical address.

### Internal

- The wire contract gains `AnnouncementsResponse`.
- `PRIVACY.md` and `landing/privacy.html` describe the news request.

## [2.0.3] — 2026-10-19

### Added

- **Teams starts on a free plan.** Everyone who signs in to Teams is put on the free plan by the
  server, and it renews by itself each period; no payment and no button. The Plan panel now lists
  it ("Free · renews every month"), says until when the account is on it, and shows no payment
  form for it. Choosing a paid plan says it starts once the payment is approved and that the free
  plan comes back when it ends. The extension asks for `GET /v1/plans?v=3`, the only list that
  includes free plans.
- **The landing page lists the plans.** A new Plans section draws each plan's name, description,
  price, discount and limits from `GET /v1/plans?v=3`, so no price is written into the site. It
  shows outlines while loading and points to Settings → Plan if the server can't be reached.

### Security

- Dependency advisories patched: `source-map-js`, `vitest`, `@vitest/mocker` (dev only).

## [2.0.2] — 2026-10-10

### Changed

- **Choosing a folder or a team has a list of Hamesh's own.** The browser's plain list is replaced
  by one drawn like the rest of Hamesh: it follows the dark theme instead of opening white, shows a
  folder inside a folder set in, and is never cut off by the card it opens from — on any web page,
  in English or Arabic. It works from the keyboard (arrows, Home and End, typing to jump, Enter to
  choose, Escape to close) and, in a short window, opens on the side with more room and scrolls.

### Internal

- The wire contract gains the schemas for starting a free plan (`GET /v1/plans?v=3`,
  `POST /v1/billing/free-plan`). Nothing in the extension uses them yet.

## [2.0.1] — 2026-10-03

### Added

- **A choice of plan.** Settings → Teams → Plan lists every plan on offer, each with its name,
  what it is for and what it allows; the plan you are on is marked and chosen first. A discount
  running on a plan shows the old price struck through, how much is off and until when, and the
  total you send is the discounted one. Plans, prices and discounts all come from the Teams
  server; the extension holds none of them.
- **Mobile wallets beside InstaPay.** Vodafone Cash, Etisalat Cash, Orange Cash and WE Pay all
  pay to the one wallet number the server gives, so the method is now called "Mobile wallet"
  (it was "Vodafone Cash"), with a line saying which wallets can send to it.

## [2.0.0] — 2026-10-01

Hamesh Teams arrives in the store build. Personal notes are unchanged and still never leave the
device; Teams is optional, off until turned on, and its permissions are optional too.

### Added

- **Hamesh Teams** (optional, a paid plan): sign in with Google from Settings → Teams, then
  create a team, invite members by email or link, and manage roles and the plan. Payment is by
  InstaPay with the instructions served by the Teams server, confirmed by the owner; the Terms of
  Use and the Privacy Policy are agreed to on the first payment.
- **Share a note with a team** — from the Library's note menu, by dropping it on a team's folder,
  or by writing it on the page straight into a team. A shared note moves to the team, and its
  author's face marks it on the page; several on one element are one pin with their faces.
- **Discuss a shared note**: the latest of its discussion and a quick reply in its popup on the
  page, and the whole of it — replies, @ mentions — in Chrome's side panel beside the page or in
  the Library. Where you were named is in **Mentions**.
- **One space per owner in the Library**: your notes and each team's, by site or by folder.
- **People are told apart**: their Google picture, or their initial in a tone of their own.
- **Every note has a menu.** The ⋮ on a note's card on the page opens it in the Notes Library,
  copies its words, or deletes it (asked first). Opened from the menu, the Library goes straight to
  the note: its site's card opens and the note is brought into view and marked for a moment.
- **Permissions (Teams build):** `sidePanel` (required, no install warning) for the discussion
  beside the page; `identity` and the Teams server's origin stay **optional**, requested only when
  Teams is turned on and given back when it is turned off.

### Fixed

- **A menu over a web page could not be used.** Pressing one of its items closed it before the
  item took the click: a listener on the document saw every press inside Hamesh's shadow root as
  a press outside the menu. Menus now read the event's path.

### Changed

- **Times in Arabic read as they are said** — «منذ ساعتين», «منذ 5 ساعات», «منذ 11 يومًا» —
  instead of «قبل 5 ساعة».
- **One visual standard across the extension.** Hover, focus and pressed states are now one
  consistent wash of the clay accent on every control, and the current page in the sidebar is
  finally told apart from one you are pointing at. Text sizes, shadows and motion follow a single
  named scale, so the popup, the Notes Library, Settings and the on-page note cards read as one
  thing. Small controls are easier to hit: the folder chevrons and the close, pin and icon buttons
  grow an invisible target, and nothing that sits over a web page changes size under a mouse.
- **Settings is a stack of cards.** Backup stays shut until you want it, instead of everything
  being open in one long column.
- **What’s New opens on what you have not read.** The two newest releases, or every one you have
  not read, are open; the rest wait under Earlier releases.
- **The popup says what to do** on a page Hamesh cannot work on, instead of a greyed-out button
  and a bare line, and shows a placeholder while it finds out.
- **Buttons that are working keep their label.** A spinner appears beside it rather than the label
  being swapped for “Working…”.

## [1.4.0] — 2026-09-26

### Added

- **Choose a note's folder while writing it.** The composer now has a folder selector under the
  text, so a note can be filed as it's written rather than moved later from the Notes Library. The
  star beside it makes the chosen folder the default **for this page** or **for all pages** (or
  both); a new note starts in the page's default, else the global default, else no folder. Each
  page's default is independent of every other page's and of the global one, and unchecking clears
  it. With no folders yet, the selector becomes a one-line empty state with a **Create folder**
  button that names one inline, without leaving the note — and a folder is never required. Video
  quick notes have no selector, but follow the same defaults.
- **The video waits while you write about it.** Opening a video quick note pauses the video, and
  saving or closing the note plays it again — on YouTube and on any HTML5 player alike, with the
  player's own controls following along. A video that was already paused stays paused, and if you
  start it yourself while writing, Hamesh leaves it however you left it. The note is now stamped
  with the moment it was opened on, rather than wherever the video had played on to by the time it
  was saved.
- **Long notes can be read in full in the Notes Library.** A note cut off by its two-line preview
  gets a **Show more** toggle — only when the text is actually cut off at the current width — that
  expands it in place with its line breaks kept, capped in height so the rest of the list stays
  within reach. The rest of the card still opens the note.

### Changed

- **Clicking outside the composer no longer throws the note away.** A single click on the page
  leaves the composer (and the video quick note) open with the draft intact — so it's also possible
  to click around the page, or copy from it, mid-note. **Cancel**, **Escape**, or a **double-click**
  outside close it. The note viewer and the video cluster list still close on a single click.

- **The landing page loads behind its own loading screen, and has a favicon.** The page used to
  paint the finished hero, then snatch every element back to the start of its entrance and play it —
  a flash followed by a jump. It now opens hidden, builds its timelines behind a Hamesh-marked
  loader, and hands over in one continuous movement with the hero already arriving as the loader
  leaves. If the animation engine never loads, an inline failsafe reveals the page anyway; without
  JavaScript at all, a `<noscript>` rule does. The favicon is generated from the same brand glyph as
  the extension's icons — `index.html` previously linked none at all, which is why no icon appeared.

- **The landing page shows the product instead of describing it.** A user reported having to read
  and scroll before they could find the install link. The first screen is now one line, the install
  link, and Hamesh already working. Below it, each feature gets its own section with a live demo
  beside it: a note on selected text, a note on a whole element, a note on a moment in a video, the
  Notes Library, and filing a note into a folder. Every demo is built from real elements and driven
  by GSAP — an animated cursor selects, clicks and types through the actual UI — so the site cannot
  show something the extension does not do. Rebuilt as separate HTML, CSS and JS modules under
  `landing/`, with GSAP vendored locally rather than fetched from a CDN, every scene paused while
  off screen, and the whole thing reduced to still, finished states under `prefers-reduced-motion`.

## [1.3.0] — 2026-08-21

### Added

- **Hawamesh — notes attached to exact text on a page.** Select any text, click the small Hamesh
  mark that appears beside it, and write an ordinary note: the selected words are highlighted in the
  brand accent, and hovering them brings the note back. Selecting text on its own still does nothing
  but select text — the mark is only an offer, and nothing opens until it's clicked. Contextual notes
  are ordinary Hamesh notes throughout: same storage, same viewer, same edit/delete/pin/folders, same
  Notes Library rows (now showing the attached text), same search (which also matches that text), and
  the same Open Note flow, which scrolls to the anchored words and flashes them. Hovering highlighted
  text shows the very same pill a video marker shows — a dot and the note's first line, without the
  timestamp — and the pointer turns into a hand over it; clicking opens the full note.

- **Text anchors survive page changes, and refuse to guess.** An anchor stores the exact text, the
  words either side of it, its original position, and DOM paths for instant restoration. On a later
  visit Hamesh tries the fast path first, then recovers by context. When it can't tell two candidate
  occurrences apart, it highlights neither: the note keeps its text and simply reports that its
  location couldn't be found this time. Highlights are painted with the CSS Custom Highlight API, so
  nothing on the page is wrapped, moved, or modified.

- **Settings → Text notes**, with the feature and its automatic selection mark switchable
  independently. Turning either off never touches stored notes or anchors — highlights come straight
  back when it's switched on again. With the mark off, the new **Alt+T** shortcut (rebindable in
  Chrome's own shortcuts page, alongside Alt+H and Alt+V) creates a contextual note from the current
  selection, and does nothing when there is no valid selection.

- **What's New.** A page of Hamesh's own history, in English and Arabic, at the foot of the Notes
  Library's sidebar. Every version gets a couple of lines about what changed for you — not the
  developer changelog. Hamesh opens it once, in a background tab, the first time it runs after
  updating itself; a dot marks it in the sidebar until it's read. It never opens itself on a fresh
  install, on a browser update, or on a reload of the same version.

- **Local backup.** Settings → Backup exports every note and folder to a dated JSON file on your
  own device, and imports one back. Importing **never deletes anything**: it adds what's missing,
  refreshes anything the file has a newer copy of, and leaves everything else alone — so restoring
  an old backup can't undo newer notes, and importing the same file twice does nothing the second
  time. A file that isn't a Hamesh backup, or one written by a newer version, is refused with a
  reason instead of half-imported. Nothing leaves your device; the file is yours to keep wherever
  you like.

### Changed

- **Settings rows are now marked with icons.** Language, Appearance, both Text notes toggles, and
  each shortcut carry a small glyph before the label — and a shortcut's glyph is the mark of what it
  creates (the margin mark, the play triangle, the text-note lines), so the rows are tellable apart
  at a glance rather than by reading each one. Appearance now shows the same three icon choices in
  the Notes Library's Settings page that the popup's Settings pane already used.

### Fixed

- **The note actions menu ("⋮") could open and vanish immediately.** It closed on _any_ scroll
  outside itself — and clicking the trigger focuses it, which makes the browser scroll whichever
  ancestor it must to reveal it, including the hidden-overflow containers the folder tree's collapse
  animation relies on. Whether the menu stayed open came down to whether that scroll landed before
  or after the panel rendered, so it intermittently looked like clicking "⋮" did nothing. The menu
  now follows its trigger when the page moves instead of closing, and only closes when the trigger
  actually leaves the viewport.

- **Hovering a Hamesh mark on a page made it see-through.** Markers are drawn as an opaque chip
  precisely so they stay legible over any host content, but the hover state filled them with
  `--hm-accent-tint` — a token that is opaque in light appearance and a 16%-alpha overlay in dark, so
  in dark appearance hovering dissolved the chip and the page showed straight through it. Hover now
  uses a fill that is opaque in both appearances, and does more than recolor: the hairline turns
  accent and the chip lifts 1px onto a deeper shadow, so it reads as something pressable. Pressing it
  collapses the lift and fills solid.

## [1.2.3] — 2026-08-13

### Added

- **Video-note markers can align to a custom video player's own timeline.** Until now only the
  built-in YouTube integration placed markers on the player's real scrubber; every other site fell
  back to Hamesh's own rail. A site with its own HTML5 player can now opt in — by marking a container
  with `data-hamesh-player` that holds the `<video>` and a `data-hamesh-timeline` element on its
  scrubber, and setting `data-hamesh-controls="hidden"` while its controls fade — and get the same
  on-timeline placement and controls-synced visibility as YouTube. Matching is strictly opt-in via
  those attributes and never a host allowlist or bare markup, so no site's behavior changes unless it
  adds them.

### Fixed

- On a custom HTML5 player with its own scrubber and no native `<video controls>`, video-note markers
  were drawn on the fallback rail **below** the video and only appeared while the video was paused or
  directly hovered — such a player fell through to the generic HTML5 adapter, which has no native
  timeline to align to. Players adopting the opt-in convention above now get their markers on the
  timeline itself, shown whenever the player's own controls are.
- Marker visibility didn't keep up with a player whose controls fade via a data attribute: the
  visibility observer watched only the player container's `class` (YouTube's `.ytp-autohide`), so a
  player signalling through `data-hamesh-controls` — whose overlays also sit over the `<video>`,
  keeping pointer events from reaching it — left its markers out of sync. The observer now watches
  that attribute alongside `class`.

## [1.2.1] — 2026-08-01

### Fixed

- The note composer and video quick-note textareas weren't actually receiving focus on open, despite having
  `autoFocus` — typing required clicking into the textarea first. Root cause: their floating card mounts
  `visibility: hidden` to measure its size before positioning, and React's `autoFocus` only fires once, on that
  very first (still hidden, so unfocusable) commit. Fixed at the shared positioning hook level so both cards
  focus correctly once actually visible.
- Every website with no cached favicon showed Chrome's own generic gray placeholder image instead of Hamesh's
  intended fallback — Chrome's `_favicon` endpoint returns that placeholder as a normal HTTP 200, not an error,
  so it could never be distinguished from a real favicon. Now detected by comparing the response bytes against
  a live probe, and replaced with a globe icon in Hamesh's own accent color.
- The Alt+H / Alt+V keyboard shortcuts could silently stop working, regardless of which key combination was
  bound — root-caused to a Chromium reliability gap in `chrome.commands.onCommand` event delivery to a Manifest
  V3 background service worker. Shortcut handling now lives in a `keydown` listener in the content script
  itself, which needs no delivery from the background worker at all. The `chrome.commands`-based path is kept
  as a secondary fallback for pages with no content script.

## [1.2.0] — 2026-08-01

Note actions menu for the Notes Library, plus a round of bug fixes to the 1.1.0 Folders feature, delivered across two PRs.

### Added

- **Note actions menu** — pin/unpin, edit, and delete a note directly from the Notes Library, without opening
  it on its original page. A "⋮" menu on every note row now covers all four actions (the fourth, moving a note
  to a folder, was already there):
  - Available in the domain-grouped ("By site") view, the folder-tree ("By folder") view, and the Pinned
    section — previously only the on-page note viewer could pin, edit, or delete.
  - "Move to folder" stays folder-tree-only; the other two views keep a quicker, flatter action list.
  - The folder-tree menu's "Move to folder" list now marks the note's currently-assigned folder with a
    checkmark, so it's clear at a glance where a note already lives.
  - The menu repositions itself to stay fully on-screen — flips above its trigger when there's no room below,
    and nudges back in bounds horizontally — instead of rendering partly off-screen near a viewport edge.

### Fixed

- A folder containing both notes of its own **and** a sub-folder didn't fully collapse — only the notes hid,
  the sub-folder stayed visible. Same underlying issue also let a collapsed row's own padding show through as
  a thin visible sliver. Both were the same root cause (a CSS grid collapse trick that only fully clips a
  single, padding-less child) and are now fixed for both the folder tree and the domain-grouped view.
- The "Move to…" folder menu could be clipped by the folder tree's own collapse-animation containers.
- Clicking a folder row only worked on the tiny chevron/name, despite the whole row's hover highlight
  suggesting otherwise — the whole row is clickable now.
- Each note now has a visible border for easier at-a-glance separation, and the hairline separators between
  website groups and top-level folders no longer sit flush against their neighbors.
- Patched five dependency vulnerabilities in dev-only build tooling (`shell-quote`, `adm-zip`, `tmp`, `uuid`,
  `esbuild` — none shipped in the extension bundle) and a flaky video-notes E2E assertion.

## [1.1.0] — 2026-08-01

Video Notes, Folders, and shortcut/settings improvements, delivered incrementally across nine PRs.

### Added

- **Video Notes** — press **Alt+V** to leave a note at the current moment in a video (a dedicated
  shortcut, independent of Alt+H — see "Changed" below).
  - A small quick-note popup appears above the video: autofocus textarea, Enter saves,
    Shift+Enter for a newline, Escape cancels — never pauses or otherwise interrupts playback.
  - Saved notes show as small timeline markers. On YouTube, markers align to YouTube's own
    progress bar; on any other HTML5 `<video>`, Hamesh draws its own marker rail docked to the
    video (native `<video controls>` render in an internal browser UI Hamesh can't draw on).
  - Markers fade with the surrounding player controls and reappear on hover or while paused, and
    stay out of the way of the player's own hover/click handling.
  - Hovering a marker shows a quick preview (first line of the note + timestamp). Notes close
    together in time cluster into a single marker; clicking a cluster opens a small list to jump
    to any of them.
  - Clicking a marker jumps the video to that moment and opens the note for viewing, editing,
    deleting, or pinning — without affecting playback (a playing video keeps playing, a paused
    one stays paused, and it's never auto-played).
  - Video notes appear in the Notes Library exactly like page notes, with a timestamp badge.
    Opening one from the Library seeks to that moment and opens its viewer, same as clicking its
    on-page marker.
  - Currently supports YouTube (a first-class adapter reading its own timeline UI) and any other
    page with a plain HTML5 `<video>` element, via a generic adapter. Architecture supports adding
    more site-specific adapters later without touching storage or the rest of the UI.
- **Folders** — organize notes into user-defined, arbitrarily nested folders in the Notes Library,
  independent of the automatic by-website grouping. A "By site / By folder" switch at the top of
  the list toggles between the two views; search works in either.
  - Any note can be filed into exactly one folder, regardless of which site it came from.
  - File a note into a folder from a "⋮ Move to…" menu on its row, or by dragging it directly
    onto a folder.
  - Create nested sub-folders, rename, and delete a folder — deleting one unfiles its notes (and
    its sub-folders' notes) rather than deleting them.
  - Each note shows a small favicon in folder view, since a folder can mix notes from different
    sites (unlike a website group, which by definition can't).
- **Settings** moved out of the popup's slide-in pane into a permanent page in the Notes Library
  (Sidebar → Settings), alongside the existing Language/Appearance controls. A new Shortcuts
  section shows the current Alt+H/Alt+V bindings and links to Chrome's own
  `chrome://extensions/shortcuts` page to change them — the only place Chrome allows a shortcut to
  be rebound. The popup's own Settings pane keeps Language/Appearance for quick access, plus a new
  "Open full settings" link to the rest.

### Changed

- **Alt+H** now always opens element selection; it no longer tries to detect whether you're
  hovering a video first. That earlier "one shortcut, context-aware" heuristic was unreliable on
  real sites — overlay UI on custom video players (play buttons, ad chrome, custom controls)
  defeated the hover detection often enough to cause real confusion between an element note and a
  video note — so video notes now use their own dedicated shortcut, **Alt+V**, instead.

## [1.0.0] — 2026-07-14

Notes Library: a dedicated page for browsing, finding, and returning to every note across every
site, delivered incrementally across three PRs.

### Added

- **Notes Library**, opened from the popup ("Notes Library →") as a new extension page listing
  every saved note, grouped by website.
  - Each website group shows the site's favicon (read from Chrome's own local favicon cache, no
    network request; falls back to a generated monogram), a note count, and expands/collapses to
    reveal its individual notes.
  - A **Continue** section surfaces the most recently active pages with notes for quick
    resumption.
  - **Search** filters notes by content or page (press `/` to focus the search box, `Escape` to
    clear it).
  - **Sort** website groups by most recent activity or alphabetically.
  - **Pin** a note to keep it at the top of its group, toggled from the note viewer.
  - Clicking a note or Continue card opens its page in a (new or existing) tab and automatically
    scrolls to and highlights the noted element — coordinated with the content script via a
    cross-tab messaging handshake, with no polling and no fixed waits.
  - A first-run empty state, a loading skeleton, and keyboard shortcuts round out the page.
- Foundation for automated Chrome Web Store release submission: architecture decision record,
  API research, a validated `docs/chrome-web-store/listing.yaml` source of truth for store
  listing copy, and unit-tested release-validation tooling (`pnpm release:validate`). No
  workflow automates uploads or submissions yet — see `docs/releases/CHROME_WEB_STORE_AUTOMATION.md`.

### Fixed

- The note viewer's pin toggle and close buttons rendered directly on top of the note's own
  text instead of clearing it, making the pin control very easy to miss. The card now reserves
  enough top padding for both corner buttons.
- Anchor resolution's `elementFromPoint` fallback path is now wrapped in the same defensive
  error handling as every other resolution strategy, preventing a possible uncaught exception in
  edge cases while restoring a note's position.

### Security & privacy

- New `favicon` permission, used only by the Notes Library page to read a website's favicon from
  Chrome's own local favicon cache — no network request is made, and it is never used from the
  content script. See `docs/chrome-web-store/PERMISSION_JUSTIFICATIONS.md`.

## [0.2.0] — 2026-07-10

Settings for Hamesh: a Settings screen in the popup with functional
language and appearance preferences, delivered incrementally across three
PRs.

### Added

- **Settings screen** in the popup, reachable from a new gear button next to
  the brand header, with a polished RTL-aware horizontal slide transition
  (respects `prefers-reduced-motion`, manages focus on navigation, closes on
  Escape).
- **Language preference:** choose English or Arabic from Settings. Persists
  across sessions and applies live — no reload — to the popup and every
  already-open tab, via `chrome.storage.onChanged`. Users with no saved
  preference keep today's behavior (follow the browser's UI language).
- **Appearance preference:** Match website (default — the original adaptive
  light/dark behavior, unchanged), Light, or Dark. A forced choice overrides
  the host page across every Hamesh-owned surface (popup, markers,
  composer, viewer); the host page itself is never modified. Persists and
  applies live across every open tab, same mechanism as language.
- Hamesh is now available on the **Chrome Web Store**; the landing page's
  install CTA links there (manual GitHub-release install is still available
  as a secondary option for developers).

### Changed

- `detectHostTheme` now also walks down single-child DOM chains to find a
  background set on a nested app-shell wrapper element (common in
  SPA-built sites whose `<body>`/`<html>` stay transparent), and — while
  "Match website" is active — reacts live to a host page's own dark-mode
  toggle or an asynchronously loaded theme, instead of only detecting once
  at load.

### Fixed

- The popup could render narrower than its intended width under Chrome's
  own popup auto-sizing, which can measure the document before the bundled
  stylesheet has applied. The width is now pinned explicitly through every
  layer, including an inline style present on the very first paint.

## [0.1.0] — 2026-07-08

First functional MVP of the Hamesh browser extension (Chrome, Manifest V3).

### Added

- **Contextual notes core flow:** activate (toolbar icon or **Alt+H**) → select a
  page element → write a note → it persists locally → a margin marker restores it
  in context on return, where it can be opened, edited, and deleted.
- **Precise selection mode** with an accent element outline and cursor hint, over
  any host background, without mutating host-page styles.
- **Multi-signal anchoring** with deterministic resolution (data-testid → id →
  aria-label → generated selector → text snippet → document position) and graceful
  fallback when the page changes.
- **Isolated UI:** a single React app mounted in one Shadow DOM root, isolated from
  host-page CSS and reliably layered above host stacking contexts.
- **Design system integration:** the approved Hamesh identity (margin-mark glyph,
  paper/ink/clay palette, IBM Plex type) as CSS tokens, with light/dark host
  adaptation.
- **Bilingual + RTL:** English (LTR) and Arabic (RTL) UI driven by the extension
  locale; note content uses `dir="auto"` for mixed scripts.
- **SPA awareness:** notes re-evaluate on `pushState`/`replaceState`/`popstate`
  and effective-URL changes.
- **Accessibility:** keyboard operation, visible focus rings, ARIA roles,
  non-color state cues, and reduced-motion support.
- **Bilingual landing page** (`landing/`) using the same identity.
- **Tests:** unit/integration (Vitest) for domain, storage, i18n, and theme; E2E
  (Playwright) driving the real extension UI through persistence, edit/delete, and
  SPA flows.

### Security & privacy

- Local-only: notes live in `chrome.storage.local`. No backend, accounts,
  analytics, telemetry, or network requests. Least-privilege permissions
  (`storage`, `activeTab`); no input/password values are ever read or stored.

[Unreleased]: https://github.com/mohammed-fandees/hamesh/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/mohammed-fandees/hamesh/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/mohammed-fandees/hamesh/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/mohammed-fandees/hamesh/compare/v0.2.0...v1.0.0
[0.2.0]: https://github.com/mohammed-fandees/hamesh/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/mohammed-fandees/hamesh/releases/tag/v0.1.0
