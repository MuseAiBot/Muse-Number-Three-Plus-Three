# Build tracker

Every version, what was added, proof, and known issues. If a version has
issues, they get written here so the next build fixes the right thing.

## v1.0.0 (2026-12-15)
- Added: 3 Muse slots 3-2-1, Surf Fed, dictation, read aloud, tray, quarantine downloads.
- Proof: build run 49637128533 success, tests 6/6.
- Issues found later: dictation broken in packaged sidecar (numpy mismatch). Fixed v1.1.0.
- Issues found later: Settings/Downloads/Bookmarks panels opened under the page view, invisible. Fixed v1.2.0.

## v1.1.0 (2026-12-15)
- Added: all 6 Muses 3-2-1-4-5-6, All Muses last tab scroll by three, Ctrl+1..6.
- Fixed: dictation proven in CI, packaged sidecar must transcribe real speech before packaging.
- Proof: run 49661807215 success, transcript "Git-FED, dictate test. Switch to Muse6."
- Issues: panels invisible (above). Reader had no undo. Links could prompt to open another program.

## v1.2.0 (2026-12-15)
- Added: Reader toggle with Undo/Esc, slide bars, left/right toggle side bars,
  notepad tabs shared across modes (20 tabs, 50k chars), save notes txt/md/pdf,
  import txt/md/pdf, slim top bar, interchangeable animated tabs,
  strict in-app links with zero external handoff, zoom percent/reset, real update check.
- Fixed: panels visible and live, bookmarks delete, downloads persist/cancel/remove,
  dead settings toggles wired.
- Proof: tests 10/10, run 49693657945 success including dictation gate.
- Known unverified: his real microphone, live Muse sign-ins 4/5/6, SmartScreen/antivirus,
  tray/hotkey on his Windows, PDF import on complex PDFs, auto-read reply detection.

## v1.3.0 Batch 1 (2026-12-15)
- Added: split view, screenshot to notepad, Ctrl+K command palette, this tracker.
- Proof: tests 10/10, run 49694682117 success including dictation gate.
- Setup 162,670,711 bytes SHA-256 c171f0ed4a2947cc0182cd828b7165e442772bd69a5523cd815ed2b0dc00b842
- Portable 162,424,427 bytes SHA-256 4f0810dff1ea602073a3f8a22a9f10d4ea6ebe0b0ae4922fcdba96a5b1fd3f40
- Issues: none reported yet.

## v1.4.0 Batch 2 (2026-12-15)
- Added: MuseAi Social mode with own session, access health board.
- Proof: tests 10/10, run 49696040145 success including dictation gate.
- Setup 162,671,398 bytes SHA-256 0acac7fc9bce872cc81b22ae44e85bbb6c501624ee93c12546b98fdf73dabb1a
- Portable 162,425,124 bytes SHA-256 c61b9cfe4ac15e16697aa31a7cdc919479e2df2bd39b94cf3cc64b98087aaaa8
- Issues: none reported yet.

## v1.5.0 Batch 3 (2026-12-15)
- Added: Poster approval panel, private relay inbox.
- Proof: run 49697258337 success including dictation gate.
- Setup 162,672,401 bytes beaed92caeda29808cd8b67fd1275dc84c86d281255e7885b418dd90eeac86fe
- Portable 162,426,168 bytes 3841afae85c5b755aa2b01442fd34fa1ddb0714f62a002af212646112a3c807e
- Note: publish upload was interrupted by a runtime restart, recovered by re-running publish against the existing release, assets read back verified.
- Issues: none reported yet.

## v1.6.0 Batch 4 (2026-12-15)
- Added: agent/job control board, EMERGENCY STOP, authenticator vault (OS-encrypted secrets, TOTP codes only).
- Proof: tests 11/11 including RFC 4226 vector, run 49698439172 success including dictation gate.
- Setup 162,673,969 bytes b18a5f0dabf600ab5588dccc20498063799c944fea21e3cc4916ce73e96f3b18
- Portable 162,427,755 bytes 688aca1ffdd8424e67bdb35ef27c3b1334bf496c86de1960ec5f4ec3a41150a1
- Issues: none reported yet. All four batches shipped.

## v1.6.1 revision (2026-12-15 night)
- Git-FED ordered a revision before installing. Five-worker audit plus main launch check found real bugs in v1.4.0-v1.6.0: socialView undeclared (layout threw every launch, tray/hotkey/resize registration aborted), emergency stop stopped nothing, split view needed a resize, side bars covered bottom bar ends, right bar re-render ate typing, notices invisible with bars down, panel double-reserve, hold-to-talk race, auth popup granted to any host with auth path, malformed mailto crash, empty vault secret accepted.
- All fixed in v1.6.1. Do not install v1.6.0, install v1.6.1.
- Proof: tests 12/12, launch check clean (no JS errors, v1.6.0 threw socialView on startup), Windows run 49722618381 every step green incl dictation gate, release v1.6.1 read back, Setup 162,660,021 SHA 6b2e16d4, Portable 162,413,797 SHA 3a1ec2cd. Checksum guard needed three fixes (missing-glob, sha256sum glob, spaced filenames) before green.

## v1.6.2 Muse login fix (2026-12-16)
- Git-FED reported Muse login forced to Surf Fed at https://auth.meta.com/hatch/session/bootstrap/ and rendered blank there. Cause: auth.meta.com was missing from known identity hosts, so slot navigation and window-open routing treated Muse sign-in as an ordinary external link and opened it in Surf Fed's separate session.
- Fix: auth.meta.com, accounts.meta.com, login.meta.com, Accounts Center, Facebook login/OAuth, and Instagram login/OAuth stay in the originating Muse instance. Ordinary Meta/Facebook pages still go to Surf Fed. Regression test covers the exact bootstrap URL.
- Also added on his report: visible Back, Reload Muse, and Muse home on the Muse side; Ctrl+R/F5 reload the exact instance; All Muses reloads the three showing.
- Proof: tests 14/14 including exact auth.meta.com bootstrap regression, Windows run 49821641424 every step green including dictation gate, release v1.6.2 read back, Setup 162,653,052 SHA 502e40d2, Portable 162,406,828 SHA 04c9e081. First login-only build 49821122931 was superseded before release by the reload-controls build.

## v2.2.1 connector connect routing

- His report Dec 18: connecting a Muse tries to connect on Surf Fed, not in the Muse instance. Old version, asked if solved. Login was solved v1.6.2, connect was not: provider OAuth hosts were not recognized.
- Fix: role-aware routing, connect/OAuth/SSO paths from a Muse slot stay in that slot, muse.ai links from a slot stay in session, ordinary links still Surf Fed. Tests cover GitHub/Discord/Slack/Spotify/muse.ai connect.
- Proof: recorded after build.

## v2.2.0 Git-fed tab

- His order Dec 18 01:35 EST: new tab next to Surf Fed, Git-fed permanent worker.
- Verified live in app: mode tabs render Muse | Surf Fed | Git-fed with slide arrow, bottom tab Git-fed repository catalog, upgrade insert test passes.
- Proof: recorded after build.

## v2.1.0 Surf Fed Sites dropdown

- His order Dec 18: add them all; corrected himself, every site opens a new tab because one site wanting a new tab becomes an issue immediately.
- 226 sites, 11 groups, search, favorites, recents, screenshot verified, panel shrinks page instead of covering it.
- Includes TTS SAPI rework after v2.0.2 CI gate caught speechSynthesis synthesis-failed on Windows.
- Proof: run 50236393940 green every step, dictation gate pass, TTS gate pass (SAPI voices David/Zira Desktop, 291,484 byte WAV, RMS 2789.0, peak 30547, not silence), artifact 17199931864, release v2.1.0 read back, Setup 163,474,852 SHA cce7d600, Portable 163,228,622 SHA 9fa47a85. Screenshot m3p3-sites.png verified 230 rows rendered.

## v2.0.2 text to speech proof

- His question Dec 18: ever tested TTS actually works. Answer was no, never end to end.
- VM test: speechSynthesis present, 0 voices, synthesis-failed, and app reported nothing.
- Fix: Test voice button, onerror notice, no-voices guidance, onstart/onend state, Windows CI gate scripts/tts-smoke.js must reach utterance end before packaging.
- Proof: recorded after build.

## v2.0.1 clean UI, Mail after Surf Fed, slideable 3

- His verdict Dec 17: UI terrible. Mail after Surf Fed. Slideable, only 3 showing at a time.
- Top bar one line nowrap, icon tools, compact mail chrome, default Muse/Surf Fed/Mail/Social, 3-tab slide window arrows+wheel, drag swap kept.
- Screenshot verified: Muse, Surf Fed, Mail showing, Social behind slide arrow.
- Proof: run 50213124304 green every step incl dictation gate, tests 37/37, release v2.0.1 read back, Setup 163,469,200 SHA a320465a, Portable 163,222,973 SHA db81d034.

## v2.0.0 Mail mode + swappable mode tabs

- His order Dec 17: Muse/Surf Fed/Social tabs swappable, new tab says Mail, and it is the MuseAi-Mail application he built.
- Vendored MuseAi-Mail desktop (renderer, libs, catalog, icons) as mail/ module; mail chrome view inside main window, account panes layered above, separate museai-mail-settings.json, partitions persist:museai-mail:<id>, external links to Surf Fed, unread badge on Mail tab and tray.
- Mode order setting, drag to swap, saved; voice check mail.
- Proof: run 50211684893 green every step incl dictation gate, tests 37/37, release v2.0.0 read back, Setup 163,468,475 SHA 702275e3, Portable 163,222,245 SHA 2735389b. Superseded same night by v2.0.1 clean UI.

## v1.9.1 show-refresh hardening

- His report Dec 17: older version needed close-and-reopen for things to show; asked whether already fixed.
- Known older causes already fixed: panels under page view (v1.2.0), startup layout throw (v1.6.1), blank Muse login with no reload (v1.6.2).
- Added anyway: refreshChrome on show/focus/restore/maximize/second-instance, slot load/fail refresh, renderer focus/visibility re-render, launch update notice.
- Proof: run 50210960448 green every step incl dictation gate, artifact 17188917006, release v1.9.1 read back, Setup 162,676,244 SHA c7bd3f26, Portable 162,430,029 SHA 071c72a5.

## v1.9.0 Keep Muses Awake

- His order Dec 17: stepping away idles the Muses almost immediately; browser should keep them awake or longer from idling.
- Awake ON pill, default on. Unthrottled Muse/Surf/Social/chrome views, powerSaveBlocker prevent-app-suspension, optional prevent-display-sleep, 20s presence pulse (1px mouse move per Muse page, no click/type/send), Settings toggles, voice keep muses awake / let muses sleep.
- Honest limit recorded: server-side presence rules are Muse's, local causes removed.
- Proof: tests 18/18, Awake ON pill screenshot-checked, Windows run 50097243695 green including dictation gate, release v1.9.0 read back. Setup 162,667,941 bytes SHA-256 193ba31e, Portable 162,421,713 SHA-256 0bf52275.

## v1.8.0 dynamic multi-color themes + UI effects

- His orders Dec 16: themes more dynamic and multi-colored, everything cannot be one color, improve UI, add UI effects.
- Six-color palette per theme, flowing bars, per-Muse tab colors, distinct mode buttons, layered panel glow, palette-colored commands, gradient scrollbar.
- New themes: Rainbow Riot, Sunset Drive, Candy Arcade. Thirteen total.
- Effects: hover lift/glow, click ripple, focus rings, panel slide-in, notice pop, animated Theme button/cards, Settings toggle, reduced-motion respected.
- Proof: tests 17/17, screenshot-checked Rainbow Riot/Cyberpunk/Sunset Drive/Candy Arcade with per-tab colors visible, Windows run 49835686214 green including dictation gate, release v1.8.0 read back. Setup 162,658,833 bytes SHA-256 6b87adcf, Portable 162,412,600 SHA-256 df5b1736.

## v1.7.0 cool themes (2026-12-16)
- Git-FED asked to add cool themes. Added ten persistent themes with Theme button cycling, Settings swatch picker, Ctrl+K commands, and voice commands. Whole chrome recolors, Matrix also switches to monospace with scanlines, Cyberpunk gets uppercase neon chrome.
- Also added on his order: custom All Muses set, any three in any order (3-5-6, 1-5-3, 2-6-1), Showing dropdowns swap duplicates, next/previous swaps to the other three, voice set/swap commands, saved across restarts.
- Proof: tests 16/16, themes screenshot-checked (FED Red, Cyberpunk, Matrix, Vaporwave), custom Showing 3-5-6 screenshot-checked, Windows run 49826085340 green including dictation gate, release v1.7.0 read back. Setup 162,656,464 bytes SHA-256 5f4864a6, Portable 162,410,223 SHA-256 5811731a.

## Batches ordered 2026-12-15, all of the list, in batches
- Batch 1 v1.3.0: split view, screenshot to notepad, command palette. SHIPPED.
- Batch 2 v1.4.0: MuseAi Social mode, access health board. SHIPPED.
- Batch 3: Muse AI Poster approval panel, private relay inbox.
- Batch 4 v1.6.0: agent/job control with emergency stop, authenticator vault. SHIPPED.

## Parity rule (Git-FED, 2026-12-24)
Important edits land in BOTH versions: this heavier Electron app and Lite.
Exception: lightweight-only edits (hibernate, no-bundled-Chromium work) stay in Lite.
Synced 2026-12-24: Slide tab (all 6 in one line, switchable order), Refresh all instances, spellcheck forced on with right-click suggestions plus cut/copy/paste.
