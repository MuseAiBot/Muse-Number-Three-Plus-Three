# Changelog

## 1.7.0
- Cool themes. Ten saved app themes: Midnight, FED Red, Cyberpunk, Matrix, Vaporwave, Ocean Abyss, Royal Gold, Toxic Slime, Blood Moon, and Arctic Ice. Pick one from the Theme button, Settings swatch cards, Ctrl+K, or voice with next theme / theme matrix. Themes change the whole app chrome: top bar, bottom bar, Muse tabs, side bars, panels, notepad, buttons, and animated tab glow. All Muses is now fully yours: pick any three Muses in any order with the Showing dropdowns, like 3-5-6, 1-5-3, or 2-6-1. Next/previous three swaps to the other three. Voice: show muses 3 5 6, or swap muse three and muse four.

## 1.6.2
- Fixed Muse login being forced into Surf Fed and showing a blank screen. Meta auth bootstrap at auth.meta.com now stays in the Muse slot that started sign-in, using that Muse instance's own persistent session. Ordinary Meta and Facebook links still open in Surf Fed. Muse mode now has visible Back, Reload Muse, and Muse home controls, Ctrl+R and F5 reload the exact Muse instance, and All Muses reloads the three showing, so a stuck Muse is never trapped.

## 1.6.1
- Revision pass before first install, five-worker audit plus launch check. Fixed: Social mode crash (socialView never declared, layout threw on every launch since v1.4.0), emergency stop now really stops dictation, reading, and downloads, split view applies immediately, side bars no longer cover Dictate or tabs, extensions bar no longer eats typing or resets scroll, notices and permission prompts visible with bars slid down, panel sits beside the extensions bar instead of covering it, hold-to-talk race, audio context leak, Social tab bar, palette actions open what they need, shortcuts ignore typing, malformed mailto crash, auth popup restricted to known identity hosts, empty authenticator secret rejected, PDF import hex text and inflate cap, Windows reserved download names and wider dangerous-file list, settings sanitize clamps, Social voice command, health check parallel.

## 1.6.0
- Batch 4: agent and job control board (mode, active Muse, tabs, downloads, blocked trackers) with EMERGENCY STOP for dictation, reading, and downloads. Authenticator vault: TOTP codes in the extensions bar, secrets encrypted by the OS and never shown again.

## 1.5.0
- Batch 3: Poster approval panel in the extensions bar (queue, approve, reject, delete; approving marks status, posting still runs through the Poster pipeline) and private relay inbox (keep relay messages in the app, mark read, insert into Muse).

## 1.4.0
- Batch 2: MuseAi Social mode, third mode beside Muse and Surf Fed, own saved session. Access health board in the extensions bar: Muse, FedPromptly, MuseAi Social, Gmail, YouTube, status and response time.

## 1.3.0
- Batch 1: split view in Surf Fed (two pages side by side, toggle), screenshot to notepad (page shot saved, note tab created with title, link, and file), command palette on Ctrl+K.
- BUILD-TRACKER.md tracks every version, additions, proof, and known issues.

## 1.2.0
- Settings, Downloads, and Bookmarks panels actually show: they were opening underneath the page view, invisible. The page now shrinks to make room, panels update live, and Esc or Close puts them away.
- Notices and site permission prompts moved into the bottom bar where they can be seen.
- Bookmarks: delete per bookmark, duplicate star says already bookmarked, list updates live.
- Downloads: list survives restart, cancel while downloading, remove from list, clear finished, duplicate filenames never overwrite, size and SHA-256 shown.
- Settings toggles wired for real: auto send off inserts only, hold to talk, auto-read new replies, dark reader applies and removes right away, microphone picker, reading pitch and volume.
- Reader is a toggle: click Reader again, press Esc, or use the Undo bar inside the reader page to go back to the original page. Button shows Undo reader while reader is on.
- Left and right side bars, both toggleable. They pop out as their own slot beside the Muse, never over it; in Surf Fed they are plain side bars. Left bar: Muses, Surf Fed tabs, bookmarks, history. Right bar: built-in extensions.
- Notepad built-in extension for the entire application, Muse mode and Surf Fed alike. One shared notepad with tabs, every extension and mode sees the same notes: a note taken in Muse mode is saved in Surf Fed too. Rename, delete, and switch note tabs, limit 20 tabs at 50,000 characters each. Saves itself, word count, insert into Muse, copy, clear, and save to your computer as text, Markdown, or PDF, one tab or all tabs as text. Import text, Markdown, or PDF files into a new note tab.
- Slimmer top bar: the 3+3 address bar row takes less room.
- Animated tabs, interchangeable in Settings: Glow, Slide, Wave, Pulse, or None. Lightweight transform and shadow only.
- Strict in-app redirection, no exceptions: every link and redirect stays in Surf Fed. Email links open Gmail compose in a Surf Fed tab, links that try to launch another program are stopped inside the app, and nothing hands off to a default browser. Sign-in popups stay inside the app in the same session so logins complete.
- Slide bars down button: bottom voice and tab bars slide away for a fuller browser, click Slide bars up to bring them back.
- Zoom shows its percent and resets with one click. Update check really checks the release page now.

## 1.1.0
- Muse mode now holds all six Muses, order 3-2-1-4-5-6, Muse Number 3 first. Original Desktop Buddy logins unchanged, Muse 4, 5, and 6 get their own persistent sessions.
- Switch by tab, tray menu, voice (switch to Muse Four, Five, or Six), or Ctrl+1 through Ctrl+6 by Muse number.
- Last tab All Muses: three side by side, scroll by three (3-2-1 then 4-5-6) by tab bar scroll, arrow buttons, or voice next three / previous three.

## 1.0.0
- Muse mode: three Muse sessions, order 3-2-1, persistent separate logins, Desktop Buddy logins preserved on upgrade.
- Surf Fed mode: tabs, address bar with search, bookmarks, history, reader view, find, zoom, ad and tracker blocker, optional dark reader and cookie banner dismissal.
- Every ordinary link opens inside the app as a Surf Fed tab. Sign in popups keep the correct session.
- Local offline voice dictation with voice commands and a cancel window before send, clear, or close tab.
- Text to speech read aloud with voice picker, speed, pause, resume, stop.
- Settings, window and tab memory, crash restore, tray, Ctrl+Alt+Space dictation hotkey, notifications.
- Downloads quarantine with SHA-256 and program file warnings. Per site permission prompts.
- Windows NSIS installer plus portable, macOS DMG, Linux AppImage. Unsigned.
