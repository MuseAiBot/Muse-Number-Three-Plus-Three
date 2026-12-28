# Muse Number Three Plus Three

Desktop Buddy grown up. All six Muse sessions in one window, a Surf Fed
browser mode inside the same app, local voice dictation, and text to speech.

![App icon](assets/icon.png)

## What it does

- **Muse mode.** All six Muses in one window, order 3-2-1-4-5-6,
  Muse Number 3 first. Switch by tab, by voice (switch to Muse Four),
  or Ctrl+1 through Ctrl+6 for that Muse number. The last tab, **All
  Muses**, shows three side by side and scrolls by three: 3-2-1, then
  4-5-6. Pick any three in any order with the Showing dropdowns, like 3-5-6, 1-5-3, or 2-6-1. Scroll on the tab bar, use the arrow buttons, or say next three to swap to the other three. Each Muse has its own persistent login. Hidden
  Muses stay loaded. Switching never reloads and never signs you out.
  Upgrading from Desktop Buddy keeps your existing logins.
- **Surf Fed mode.** A real browser inside the app: tabs, address bar with
  search, back, forward, reload, bookmarks, history, reader view, find in
  page, zoom, built in ad and tracker blocker, optional dark reader.
  Every ordinary link clicked in Muse mode opens as a Surf Fed tab inside
  the app. Nothing ordinary kicks you out to another browser. Sign in
  popups open inside the app with the right session so connecting accounts
  completes.
- **Voice dictation.** Press Dictate or Ctrl+Alt+Space, talk, words land in
  the voice bar. Transcription runs on your computer with a local Whisper
  model. No account, no cloud, no rate limit. The model downloads once on
  first use, after that it is fully offline. Say **send it**, **new line**,
  **scratch that**, **switch to Surf Fed**, **switch to Muse**,
  **read that**, **stop reading**, **scroll down**, **go back**,
  **new tab**, **bookmark this**. A command must be the whole utterance,
  and send, clear, and close tab wait through a cancel window first.
- **Text to speech.** Read that reads the latest reply or selected text
  aloud, with voice picker, speed, pause, resume, and stop. Code blocks
  and raw links are skipped.
- **Dynamic multi-color themes.** Thirteen saved themes, each with a
  six-color palette: Midnight, FED Red, Cyberpunk, Matrix, Vaporwave,
  Ocean Abyss, Royal Gold, Toxic Slime, Blood Moon, Arctic Ice, Rainbow
  Riot, Sunset Drive, and Candy Arcade. Bars flow through the palette,
  each Muse tab owns a color, mode buttons differ, and UI effects add
  hover lift, glow, click ripple, panel slide-in, and notice pop.
  Use the Theme button, Settings swatches, Ctrl+K, or say next theme.
  Dynamic effects can be turned off in Settings.
- **Mail mode.** MuseAi-Mail inside the app as the Mail tab: service catalog, GM1/GM2 sub-accounts renamed HUN/TAT, Single/Split 2/Split 3/Stack, botted mail, dark instances, unread badge. Muse, Surf Fed, Social, and Mail tabs drag into any order and save.
- **Keep Muses Awake.** On by default with an Awake pill in the top bar: Muse pages stay unthrottled, Windows cannot suspend the app, and a tiny presence pulse every 20 seconds keeps activity flowing so stepping away does not idle the Muses. It never clicks, types, or sends. Settings can disable it or also keep the display awake.
- **Proper desktop behavior.** Settings, window and tab memory, crash
  restore, tray icon, notifications, single instance, downloads quarantine
  with SHA-256 and a hard warning on program files, per site permission
  prompts in Surf Fed, microphone only when you start dictation.

## Install (Windows)

Download the Setup file from Releases and run it. This build is
**unsigned**, so Windows SmartScreen will warn. Choose **More info**, then
**Run anyway**. A Portable file is also provided for no-install use.
Installing a newer version over the old one keeps logins and settings.

First dictation downloads the voice model once (small.en, about 486 MB).
Smaller and bigger models are in Settings.

## Build from source

```
npm install
npm test
npm run check-icons
npm start
npm run dist:win
```

The voice sidecar is built in CI with PyInstaller and shipped through
electron-builder extraResources. For local development, point
`M3P3_VOICE_PYTHON` at a Python with faster-whisper installed.

## Privacy

Muse logins, Surf Fed browsing, bookmarks, history, and settings stay on
your computer in separate session partitions. Dictation audio is
transcribed locally and deleted. Logs are local, capped, and contain no
transcripts or secrets. No third party extensions, nobody uploads anything.

## License

MIT. Built by Git-FED.


## Current version v2.11.0

Bulk version. Category emoji dropdowns at the bottom above the Muse tabs, custom categories with custom emojis, clean dropdowns with edit controls behind Edit, icon-only mode, search, open all and close all, drag sites between categories, export and import categories file, auto-sleep idle Muses after 30 minutes, category bar auto-hide with toggle. Per-instance tabs inside each Muse, auto-hiding tab bar, tabs restored on launch. Social tab loads the worker site directly. Refresh all bypasses cache. Themes kept. Lite is the stripped version, edit and remove only.
