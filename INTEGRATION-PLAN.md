# MuseAi-Mail inside Muse Number Three Plus Three — integration plan

Ordered by Git-FED 2026-12-17 20:44 EST: check mail, social, Muses, and
surf the web all in one place. Prototype logic is built and tested;
main.js/renderer wiring is planned step by step below and NOT yet applied,
so v1.9.0 behavior is untouched.

## What already exists (prototype, this change)

- `src/lib/mail.js` — self-contained pure logic, no Electron imports:
  69-service catalog access, total human/botted separation, honesty
  badges (forwarding-only / sending-API-no-inbox / public inbox / botted),
  GM1/GM2 sub-account labels, rename, UUID partition naming, custom
  service validation, navigation policy with the audit fix (no reverse
  parent-domain match, no bare-TLD escape), notification permission rule,
  Chrome UA cleanup for Google sign-in, blue-tinted dark CSS, split pane
  geometry, standalone-settings import, mail settings sanitizer.
- `src/lib/mail-catalog.json` — copy of MuseAi-Mail desktop catalog,
  69 services (big-webmail, privacy, business, regional, isp, disposable,
  forwarding, ai-agents-botted). One source of truth going forward:
  regenerate from `~/workspace/museai-mail/services.json`, never hand-edit
  both copies.
- `tests/mail.test.js` — 10 tests, all passing 2026-12-17. Existing
  `npm test` still 18/18. Add `tests/mail.test.js` to the package.json
  test script in the same commit that wires main.js.

## Target layout

Top bar mode switch becomes four modes, same order every time:

`Muse | Mail | Surf Fed | Social`

- Muse: unchanged, 6 slots 3-2-1-4-5-6 plus All Muses.
- Mail: left rail (220px, collapsible to icons) with HUMAN MAIL /
  BOTTED MAIL swap at top, service groups, sub-account tiles under each
  service (GM1, + below for GM2, pencil upper right to rename, unread
  badge), search box, add custom service. Stage right of rail: Single /
  Split 2 / Split 3 / Stack-preview, pane header per pane showing label,
  live URL domain, dark toggle, reload, wipe session.
- Surf Fed: unchanged and SHARED. Mail links that leave the service
  allowlist open as Surf Fed tabs, never the system browser, matching
  the existing Surf Fed rule. No second browser, no second surf session.
- Social: unchanged, own `persist:social` session.

Bottom tab bar in Mail mode shows mail accounts of the current list only
(human or botted), never mixed. Ctrl+K gains commands: Mail mode, Human
mail, Botted mail, open HUN/TAT by label. Voice: "switch to mail",
"show botted mail", "show human mail".

## Sessions and partition naming

- Muse slots: `persist:muse1`..`persist:muse6` (unchanged).
- Surf Fed: `persist:surffed` (unchanged, shared with mail link routing).
- Social: `persist:social` (unchanged).
- Mail: `persist:mail:<account-uuid>` via `mail.partitionFor()`.
  UUID-keyed, so rename never logs out; delete account clears exactly
  that partition (`clearStorageData` + `clearCache`) and nothing else.
- Mail views: `WebContentsView`, `contextIsolation: true`,
  `nodeIntegration: false`, `sandbox: true`, background color `#07101f`
  (no white flash), `backgroundThrottling: false` only while visible or
  pinned; hidden mail views hibernate past the 3-live cap (LRU), cookies
  persist in partition. Keep-awake presence pulse stays Muse-only;
  mail gets unread polling via page-title only, no fake activity.
- Downloads from mail partitions go through the existing
  `handleDownload` quarantine path. Add mail partitions to the
  `will-download` registration list dynamically as accounts are created.
- Permissions: deny all except notifications on in-pane hosts
  (`mail.permissionDecision`), register both request and check handlers.

## Settings shape

Embed under existing settings as `settings.mail`, sanitized by
`mail.sanitizeMailSettings()` inside `src/lib/settings.js` sanitize():

```json
"mail": {
  "accounts": [{ "id": "uuid", "serviceId": "gmail", "label": "HUN", "darkMode": true }],
  "customServices": [],
  "mailList": "human",
  "mailMode": "single",
  "paneAccountIds": ["uuid"],
  "activePane": 0,
  "ratios": [0.5, 0.5],
  "darkMode": true,
  "expandedServiceIds": ["gmail", "outlook"]
}
```

`settings.mode` sanitize gains `'mail'`; `defaultMode` may gain `'mail'`
only if Git-FED asks. Themes: mail chrome uses the existing 13 app
themes; pane dark invert is per account (default on, native-dark
providers Proton/Tuta/Fastmail default off), global dark button sets all.

## Migration from standalone MuseAi-Mail

- Import button in Mail settings: pick standalone `settings.json`,
  `mail.importStandaloneSettings()` carries accounts, labels (HUN/TAT),
  custom services, human/botted list, layout mode. Catalog-id collisions
  and duplicate/invalid UUIDs are rejected or regenerated.
- Sessions do NOT migrate. Standalone partitions
  (`persist:museai-mail:<uuid>`) live in a different userData folder;
  copying Chromium session folders across apps is fragile and unsafe.
  First open of each account in 3+3 is a fresh sign-in. Say so in the
  import dialog before he clicks, never after.
- Standalone MuseAi-Mail stays installed and working; integration does
  not delete or alter it. Android MuseAi-Mail is unaffected.

## Exact wiring steps (next build, in order)

1. `src/lib/settings.js`: require mail sanitizer, add `mail` default,
   allow `mode: 'mail'`. Test: sanitize round-trip.
2. `main.js`: `mailViews` Map (uuid -> view), `ensureMailView(account)`,
   `layout()` mail branch (rail offset 220 when mode mail, pane bounds
   from `mail.paneBounds`), `setMode('mail')`, `activeWebContents()`
   mail branch, state payload `mail` block, IPC handlers
   `mail-add-account`, `mail-rename`, `mail-delete` (wipe partition),
   `mail-set-list`, `mail-set-mode`, `mail-open-pane`, `mail-dark`,
   `mail-import`. Every handler behind existing `guard(e)`.
3. Navigation: `will-navigate`, `will-redirect`, `will-frame-navigate`
   (main frame) and window-open all consult
   `mail.classifyMailNavigation`: in-pane stays, surf-tab opens Surf Fed
   tab, block stops, mailto opens compose in active pane. Auth popups
   inherit the account partition (same pattern as Muse auth popups).
4. UA: `wc.setUserAgent(mail.cleanUserAgent(wc.getUserAgent()))` per
   mail view before first load.
5. Dark: insert `mail.DARK_CSS` on dom-ready when account darkMode on,
   remove on toggle, clear key on error. `nativeTheme.themeSource =
   'dark'` so prefers-color-scheme providers serve real dark.
6. `preload.js`: expose the mail IPC calls on `window.buddy`.
7. `renderer/index.html` + `renderer.js` + `styles.css`: Mail mode
   button, mail tools row (list swap, Single/Split2/Split3/Stack, dark,
   add service), rail render, pane headers, bottom tab bar mail branch,
   Ctrl+K and voice commands. Generated service icons: copy
   `museai-mail/repo/desktop/assets/icons/` into `assets/mail-icons/`
   and add to package.json build files; initials fallback on error via
   delegated listener (inline onerror is blocked by CSP).
8. package.json: test script adds `tests/mail.test.js`; build files add
   `assets/mail-icons/**/*` (src/** already included, catalog rides).
9. Version bump, CHANGELOG + BUILD-TRACKER entry, CI, release read-back.
   Screenshot proof: Muse, Mail human, Mail botted banner, Surf Fed,
   Social, split 2 mail, dark on/off per account.

## Risks, stated plainly

- Gmail sign-in: Google can refuse embedded-webview sign-in
  ("browser or app may not be secure"). UA cleanup helps, guarantees
  nothing. HUN sign-in on his Windows is the gate; fallback is a clear
  blocked-page overlay with open-in-Surf-Fed and copy-link, never a
  blank pane. Still unverified as of 2026-12-17.
- Session sharing: none by design. Mail, Muse, Social, Surf partitions
  are separate; a Surf Fed Google login does not sign mail in, and mail
  cookies never leak into Muse slots. The only shared surface is link
  routing into Surf Fed tabs.
- RAM: 6 Muse views + surf tabs + social + up to 3 live mail views.
  Mail hibernation past 3 and hidden-view suspension are required, not
  optional, on his hardware.
- Phishing: mail panes show live domain in the pane header at all
  times; off-allowlist navigation cannot replace the inbox in-pane.
- Botted honesty: public disposable inboxes and API dashboards keep
  their warning badges inside 3+3 exactly as standalone.
- Update/signing: inherits 3+3 unsigned-build reality; no new risk,
  no fix claimed here.

## Not in this prototype

No main.js, renderer, preload, settings, or package.json edits. No push,
no commit, no release. Standalone MuseAi-Mail repo untouched.
