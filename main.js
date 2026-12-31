'use strict';
// Muse Number Three Plus Three — Desktop Buddy grown up.
// Muse mode: all 6 Muse slots (3, 2, 1, 4, 5, 6), separate persistent
// logins, hidden
// slots stay loaded, switching is show/hide only.
// Surf Fed mode: real browser tabs inside the app. Every ordinary link
// opens here. Nothing ordinary escapes to the system browser.
// Voice: local offline dictation sidecar + text to speech in the chrome.
const { app, BrowserWindow, ipcMain, shell, session, Menu, Tray, nativeImage, globalShortcut, Notification, clipboard, dialog, safeStorage, powerSaveBlocker, nativeTheme } = require('electron');
const ELECTRON_MAJOR = parseInt(process.versions.electron, 10);
const ViewClass = ELECTRON_MAJOR >= 30
  ? require('electron').WebContentsView
  : require('electron').BrowserView; // Electron 28 fallback for local smoke tests
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { SettingsStore } = require('./src/lib/settings');
const { classifyWindowOpen, classifySlotNavigation, isDangerousDownload, uniqueDownloadName } = require('./src/lib/policy');
const { normalizeInput } = require('./src/lib/url');
const { parseCommand, applyDictionary } = require('./src/lib/commands');
const { extractPdfText } = require('./src/lib/pdftext');
const { totp } = require('./src/lib/totp');
const { initMail } = require('./mail/main');

const MUSE_URL = 'https://muse.ai';
// Muse Number 3 stays first, the daily driver. The original Desktop Buddy
// partitions are unchanged so existing logins survive; 4, 5, and 6 are new
// separate persistent sessions.
const SLOTS = [
  { id: 3, label: 'Muse Number 3', partition: 'persist:muse3' },
  { id: 2, label: 'Muse Number 2', partition: 'persist:muse2' },
  { id: 1, label: 'Muse Number 1', partition: 'persist:muse1' },
  { id: 4, label: 'Muse Number 4', partition: 'persist:muse4' },
  { id: 5, label: 'Muse Number 5', partition: 'persist:muse5' },
  { id: 6, label: 'Muse Number 6', partition: 'persist:muse6' },
];
const ALL_SLOT = SLOTS.length; // All Muses, three at a time
const SLIDE_SLOT = SLOTS.length + 1; // Slide: all 6 in one line, slide horizontally
const SURF_PARTITION = 'persist:surffed';
const TOP_H = 40;
let BOTTOM_H = 40;

// Preserve Desktop Buddy logins: if the old userData folder exists, keep
// using it. Renaming the app must never log him out of every Muse.
try {
  const oldDir = path.join(app.getPath('appData'), 'Muse Number 3');
  if (fs.existsSync(oldDir)) app.setPath('userData', oldDir);
} catch {}

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null, tray = null, store = null, settings = null;
let mode = 'muse', activeSlot = 0, allPage = 0, lastSingleSlot = 0;
let userActivated = true;
let slotViews = [], slotLoaded = [], surfTabs = [], activeSurf = -1, nextTabId = 1, socialView = null, gitfedView = null, mailApi = null, mailUnread = 0;
let instanceTabs = [[], [], [], [], [], []], instanceActiveTab = [0, 0, 0, 0, 0, 0]; // per Muse: 0 = Muse itself, 1.. = extra tabs in that instance
const GITFED_URL = 'https://git-fed-embed.fedos.workers.dev/';
let lastActiveAt = [0,0,0,0,0,0].map(() => Date.now());
let downloads = [], adStats = { blocked: 0, byHost: {} }, panelW = 0, leftW = 0, rightW = 0;
const downloadItems = new Map(); const darkCssKeys = new WeakMap();
let saveTimer = null, sidecar = null, sidecarWaiters = [], sidecarBuf = '';
let awakeBlockerId = null, displayBlockerId = null, presenceTimer = null, presenceFlip = false, lastPresencePulse = 0;
const permissionWaiters = new Map();

function userFile(name) { return path.join(app.getPath('userData'), name); }
function logLine(msg) {
  try {
    const f = userFile('app.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 512 * 1024) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, `${new Date().toISOString()} ${String(msg).slice(0, 300)}\n`); // no transcripts, no secrets, no query strings
  } catch {}
}
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function notify(title, body) {
  if (settings && settings.notifications && Notification.isSupported()) new Notification({ title, body }).show();
}
function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!store || !win || win.isDestroyed()) return;
    store.save({
      mode, activeSlot, allPage, activeSurfTab: Math.max(0, activeSurf),
      window: win.getBounds(),
      surfTabs: surfTabs.map((t) => ({ url: t.url, title: t.title, pinned: !!t.pinned })).filter((t) => /^https?:/.test(t.url)),
    });
    settings = { ...store.data, slideOffset: settings ? settings.slideOffset : store.data.slideOffset };
  }, 400);
}
function viewBounds() {
  const [w, h] = win.getContentSize();
  return { x: leftW, y: TOP_H, width: Math.max(320, w - leftW - rightW - panelW), height: Math.max(240, h - TOP_H - BOTTOM_H) };
}
function ensureLoaded(i) {
  if (!userActivated) return;
  if (slotLoaded[i] || !slotViews[i]) return;
  if (settings && settings.sleepSlots && settings.sleepSlots.includes(i)) {
    const vis = activeSlot === 6 ? (settings.allSet||[]).includes(i) : activeSlot === 7 ? (settings.slideOrder||[]).slice(Math.floor(settings.slideOffset||0),Math.floor(settings.slideOffset||0)+3).includes(i) : i===activeSlot;
    if (!vis) return;
    settings = store.save({ sleepSlots: settings.sleepSlots.filter((x)=>x!==i) });
  }
  slotLoaded[i] = true;
  slotViews[i].webContents.loadURL(MUSE_URL).catch(()=>{ slotLoaded[i]=false; });
}
setInterval(() => {
  if (!settings || !settings.autoSleepMinutes) return;
  const limit = settings.autoSleepMinutes * 60000;
  slotViews.forEach((v, i) => {
    const visible = mode !== 'muse' ? [] : activeSlot === 6 ? (settings.allSet || []) : activeSlot === 7 ? (settings.slideOrder || []).slice(Math.floor(settings.slideOffset||0), Math.floor(settings.slideOffset||0)+3) : [activeSlot];
    if (!slotLoaded[i] || visible.includes(i)) { lastActiveAt[i] = Date.now(); return; }
    if ((settings.sleepSlots || []).includes(i)) return;
    if (Date.now() - lastActiveAt[i] > limit) {
      settings = store.save({ sleepSlots: [...(settings.sleepSlots || []), i] });
      slotLoaded[i] = false;
      try { v.webContents.loadURL('about:blank'); } catch {}
      layout(); pushState();
    }
  });
}, 60000);
function layout() {
  if (!win || win.isDestroyed()) return;
  const b = viewBounds(), hidden = { x: 0, y: TOP_H, width: 0, height: 0 };
  slotViews.forEach((v, i) => {
    let show = false, bounds = hidden;
    if (mode === 'muse' && activeSlot === SLIDE_SLOT) {
      const order = settings && Array.isArray(settings.slideOrder) ? settings.slideOrder : [0,1,2,3,4,5];
      const position = order.indexOf(i);
      const offset = settings ? Number(settings.slideOffset) || 0 : 0;
      if (position >= 0) {
        const gap = 4, w = Math.max(0, Math.floor((b.width - gap * 2) / 3));
        const x0 = Math.round(b.x + (position - offset) * (w + gap));
        const cx = Math.max(b.x, x0), cw = Math.min(b.x + b.width, x0 + w) - cx;
        if (cw > 0) { show = true; bounds = { x: cx, y: b.y, width: cw, height: b.height }; }
      }
    } else if (mode === 'muse' && activeSlot === ALL_SLOT) {
      // All Muses: any three side by side, in his chosen order.
      const position = settings && Array.isArray(settings.allSet) ? settings.allSet.indexOf(i) : -1;
      if (position >= 0) {
        const gap = 4, w = Math.max(0, Math.floor((b.width - gap * 2) / 3));
        show = true;
        bounds = { x: b.x + position * (w + gap), y: b.y, width: w, height: b.height };
      }
    } else if (mode === 'muse' && i === activeSlot) { show = true; bounds = b; }
    if (show && !(mode === 'muse' && activeSlot === SLIDE_SLOT && (bounds.x + bounds.width <= b.x || bounds.x >= b.x + b.width))) ensureLoaded(i);
    const extraActive = mode === 'muse' && activeSlot === i && instanceActiveTab[i] > 0;
    v.setBounds(extraActive ? hidden : bounds);
    if (v.setVisible) v.setVisible(show && !extraActive);
  });
  instanceTabs.forEach((tabs, i) => tabs.forEach((t, j) => {
    const show = mode === 'muse' && activeSlot === i && instanceActiveTab[i] === j + 1;
    t.view.setBounds(show ? b : hidden);
    if (t.view.setVisible) t.view.setVisible(show);
  }));
  surfTabs.forEach((t, i) => {
    let show = mode === 'surf' && i === activeSurf;
    let bounds = show ? b : hidden;
      t.view.setBounds(bounds);
    if (t.view.setVisible) t.view.setVisible(show);
  });
  if (socialView) {
    const show = mode === 'social';
    socialView.setBounds(show ? b : hidden);
    if (socialView.setVisible) socialView.setVisible(show);
  }
  if (gitfedView) {
    const show = mode === 'gitfed';
    gitfedView.setBounds(show ? b : hidden);
    if (gitfedView.setVisible) gitfedView.setVisible(show);
  }
  if (mailApi) mailApi.layoutMail(b, mode === 'mail');
}
const USE_WEB_CONTENTS_VIEW = ELECTRON_MAJOR >= 30;
function addView(view) {
  if (USE_WEB_CONTENTS_VIEW) win.contentView.addChildView(view);
  else win.addBrowserView(view);
}
function removeView(view) {
  try { if (USE_WEB_CONTENTS_VIEW) win.contentView.removeChildView(view); else win.removeBrowserView(view); } catch {}
  try { view.webContents.close(); } catch {}
}
function activeWebContents() {
  if (mode === 'muse') {
    const i = activeSlot >= ALL_SLOT ? lastSingleSlot : activeSlot;
    return slotViews[i] && slotViews[i].webContents;
  }
  if (mode === 'social') return socialView && socialView.webContents;
  if (mode === 'gitfed') return gitfedView && gitfedView.webContents;
  if (mode === 'mail') return mailApi && mailApi.activeWebContents();
  const t = surfTabs[activeSurf]; return t && t.view.webContents;
}
function statePayload() {
  return {
    mode, activeSlot, allPage, allSlot: ALL_SLOT, slideSlot: SLIDE_SLOT, slots: SLOTS.map((s) => ({ id: s.id, label: s.label })),
    surfTabs: surfTabs.map((t) => ({ id: t.id, title: t.title, url: t.url, loading: t.loading, reader: !!t.readerFrom, pinned: !!t.pinned })),
    activeSurf, settings, downloads, adStats, mailUnread,
    instanceTabs: instanceTabs.map((tabs) => tabs.map((t) => ({ id: t.id, title: t.title, url: t.url }))), instanceActiveTab,
    awake: {
      on: !!(settings && settings.keepAwake),
      pulse: !!(settings && settings.keepAwake && settings.presencePulse),
      display: !!(settings && settings.keepAwake && settings.keepDisplayAwake),
      blocker: awakeBlockerId !== null && powerSaveBlocker.isStarted(awakeBlockerId),
      lastPulse: lastPresencePulse,
    },
    version: app.getVersion(), ramMB: Math.round(app.getAppMetrics().reduce((a, m) => a + (m.memory ? m.memory.workingSetSize : 0), 0) / 1024), loadedSlots: slotLoaded.filter(Boolean).length,
  };
}
function pushState() { send('state', statePayload()); persistSoon(); }
// Anything that should show must show without closing and reopening the app.
// Every return to the window re-runs layout and re-pushes full state.
function refreshAllInstances() {
  userActivated = true;
  let count = 0;
  settings = store.save({ sleepSlots: [] });
  slotViews.forEach((v, i) => { if (true) { try { slotLoaded[i] = true; const u = v.webContents.getURL(); if (!u || u === 'about:blank') v.webContents.loadURL(MUSE_URL); else v.webContents.reloadIgnoringCache(); count++; } catch {} } });
  layout(); pushState();
  send('notice', 'Refreshed ' + count + ' Muse instances.');
  return count;
}
function forceSpellcheck(webContents) {
  const js = "(()=>{const fix=()=>{document.querySelectorAll('textarea,input,[contenteditable]').forEach(el=>{el.spellcheck=true;el.setAttribute('spellcheck','true');el.lang='en-US';});};fix();new MutationObserver(fix).observe(document.documentElement,{childList:true,subtree:true});})()";
  webContents.on('dom-ready', () => { webContents.executeJavaScript(js).catch(() => {}); });
}
function refreshChrome() { if (win && !win.isDestroyed()) { layout(); pushState(); } }

// ---- Link routing: the Surf Fed rule -------------------------------------
function attachRouting(webContents, role, slotIndex) {
  forceSpellcheck(webContents);
  let pendingAuthPopup = false;
  webContents.setWindowOpenHandler((details) => {
    const decision = classifyWindowOpen(details.url, details.disposition, role);
    if (decision.action === 'auth-popup') {
      pendingAuthPopup = true;
      // Allow, preserving window.opener and POST body. No partition set:
      // the popup inherits the opener session, which is the correct one.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: win, modal: false, autoHideMenuBar: true, width: 680, height: 780,
          title: 'Sign in — Muse Number Three Plus Three',
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    if (decision.action === 'surf-tab') { if (role === 'muse-slot' && Number.isInteger(slotIndex)) openInstanceTab(slotIndex, decision.url); else openSurfTab(decision.url, true); }
    else send('notice', decision.reason || 'Link blocked.');
    return { action: 'deny' };
  });
  webContents.on('did-create-window', (child) => {
    // Auth popup children keep their own role: everything inside the
    // popup navigates inside the popup. Routing it like a Muse slot
    // opened a duplicate Surf Fed tab and left the popup blank, his
    // Dec 18 screenshot.
    attachRouting(child.webContents, pendingAuthPopup ? 'auth-popup' : role, slotIndex);
    pendingAuthPopup = false;
  });
  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    if (key === 'f5' || ((input.control || input.meta) && key === 'r')) {
      event.preventDefault();
      if (input.shift && role === 'muse-slot') refreshAllInstances(); else if (input.shift) webContents.reloadIgnoringCache(); else webContents.reload();
    }
  });
  webContents.on('will-navigate', (event, url) => {
    // Strict in-app redirection, no exceptions: nothing ever hands off
    // to a default browser or another program.
    let scheme = ''; try { scheme = new URL(url).protocol; } catch {}
    if (scheme === 'about:' || scheme === 'data:') return;
    if ((role === 'surf-tab' || role === 'auth-popup') && (scheme === 'http:' || scheme === 'https:')) return;
    const d = classifySlotNavigation(url);
    if (role === 'muse-slot' && d.action === 'allow') return;
    event.preventDefault();
    if (d.action === 'surf-tab') { if (role === 'muse-slot' && Number.isInteger(slotIndex)) openInstanceTab(slotIndex, d.url); else openSurfTab(d.url, true); }
    else send('notice', 'Kept inside the app. That link tried to open another program, so it was stopped.');
  });
  webContents.on('context-menu', (_e, params) => {
    const items = [];
    if (params.misspelledWord && params.dictionarySuggestions && params.dictionarySuggestions.length) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
        items.push({ label: suggestion, click: () => webContents.replaceMisspelling(suggestion) });
      }
      items.push({ type: 'separator' });
    }
    if (params.isEditable) {
      items.push({ label: 'Cut', role: 'cut' }, { label: 'Copy', role: 'copy' }, { label: 'Paste', role: 'paste' }, { label: 'Select all', role: 'selectAll' }, { type: 'separator' });
    }
    if (params.linkURL) {
      items.push({ label: role === 'muse-slot' ? 'Open link in new tab in this Muse' : 'Open link in Surf Fed tab', click: () => { if (role === 'muse-slot' && Number.isInteger(slotIndex)) openInstanceTab(slotIndex, params.linkURL); else openSurfTab(params.linkURL, true); } });
      items.push({ label: 'Copy link', click: () => clipboard.writeText(params.linkURL) });
      items.push({ label: 'Bookmark link', click: () => addBookmark(params.linkURL, params.linkText || params.linkURL) });
      items.push({ type: 'separator' });
    }
    if (params.selectionText) {
      items.push({ label: 'Read selection aloud', click: () => send('read-text', params.selectionText) });
      items.push({ label: 'Copy', role: 'copy' });
    }
    items.push({ label: 'Back', enabled: webContents.canGoBack(), click: () => webContents.goBack() });
    items.push({ label: 'Forward', enabled: webContents.canGoForward(), click: () => webContents.goForward() });
    items.push({ label: 'Reload', click: () => webContents.reload() });
    items.push({ label: 'Refresh all instances', click: () => refreshAllInstances() });
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  webContents.on('render-process-gone', (_e, details) => {
    logLine(`renderer gone: ${details.reason}`);
    if (!webContents.isDestroyed()) webContents.reload(); // only this view reloads
  });
}
function addBookmark(url, title) {
  if (settings.bookmarks.some((b) => b.url === url)) { send('notice', 'Already bookmarked.'); return; }
  settings = store.save({ bookmarks: [...settings.bookmarks, { url, title: String(title || url).slice(0, 120) }] });
  send('notice', 'Bookmarked.'); pushState();
}
// ---- Per-instance tabs ------------------------------------------------------
// Links opened inside a Muse open as tabs inside that same instance, same
// session, shown in an auto-hiding dropdown tab bar at the top. Surf Fed is
// no longer where Muse links land.
function openInstanceTab(i, url, lazy) {
  const view = new ViewClass({
    webPreferences: { partition: SLOTS[i].partition, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const tab = { id: nextTabId++, view, title: 'New tab', url: url || 'about:blank', lazy: !!lazy };
  instanceTabs[i].push(tab);
  addView(view);
  attachRouting(view.webContents, 'muse-slot', i);
  const wc = view.webContents;
  wc.on('page-title-updated', (_e, title) => { tab.title = title; pushState(); });
  wc.on('did-navigate', (_e, u) => { tab.url = u; pushState(); });
  wc.on('did-navigate-in-page', (_e, u) => { tab.url = u; pushState(); });
  instanceActiveTab[i] = instanceTabs[i].length;
  activeSlot = i; lastSingleSlot = i; mode = 'muse';
  if (url && !lazy) wc.loadURL(url);
  layout(); pushState(); persistInstanceTabs();
  send('instance-tabs-show', i);
  return tab;
}
let restoringTabs = false;
function persistInstanceTabs() {
  if (!settings || restoringTabs) return;
  settings = store.save({ instanceTabsSaved: instanceTabs.map((tabs) => tabs.map((t) => ({ url: t.url, title: t.title }))) });
}
function closeInstanceTab(i, index) {
  const tabs = instanceTabs[i];
  if (!tabs || index < 1 || index > tabs.length) return;
  const [tab] = tabs.splice(index - 1, 1);
  removeView(tab.view);
  if (instanceActiveTab[i] >= index) instanceActiveTab[i] = Math.max(0, instanceActiveTab[i] - 1);
  layout(); pushState(); persistInstanceTabs();
}
// ---- Surf Fed tabs --------------------------------------------------------
function openSurfTab(url, switchMode, pinned) {
  const view = new ViewClass({
    webPreferences: { partition: SURF_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const tab = { id: nextTabId++, view, title: 'New tab', url: url || 'about:blank', loading: true, pinned: !!pinned };
  surfTabs.push(tab);
  addView(view);
  attachRouting(view.webContents, 'surf-tab');
  const wc = view.webContents;
  wc.on('page-title-updated', (_e, title) => { tab.title = title; pushState(); });
  wc.on('did-start-loading', () => { tab.loading = true; pushState(); });
  wc.on('did-stop-loading', () => {
    tab.loading = false; tab.url = wc.getURL();
    if (/^https?:/.test(tab.url)) {
      const entry = { url: tab.url, title: tab.title, at: Date.now() };
      settings = store.save({ history: [entry, ...settings.history.filter((h) => h.url !== tab.url)].slice(0, 1000) });
    }
    injectSurfExtras(wc); pushState();
  });
  wc.on('did-navigate', (_e, u) => { tab.url = u; pushState(); });
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && tab.readerFrom) {
      const back = tab.readerFrom; tab.readerFrom = null; wc.loadURL(back);
      send('notice', 'Reader off. Back to the original page.'); pushState();
    }
  });
  wc.on('did-navigate-in-page', (_e, u) => { tab.url = u; pushState(); });
  if (switchMode || surfTabs.length===1) activeSurf = surfTabs.length - 1;
  if (url) wc.loadURL(url);
  if (switchMode) setMode('surf'); else { layout(); pushState(); }
  return tab;
}
function togglePinSurfTab(index) {
  const tab = surfTabs[index];
  if (!tab) return;
  tab.pinned = !tab.pinned;
  // Pinned tabs live at the front, in pin order.
  const active = surfTabs[activeSurf];
  surfTabs = [...surfTabs.filter((t) => t.pinned), ...surfTabs.filter((t) => !t.pinned)];
  activeSurf = Math.max(0, surfTabs.indexOf(active));
  send('notice', tab.pinned ? 'Tab pinned. It stays at the front and cannot close until unpinned.' : 'Tab unpinned.');
  layout(); pushState();
}
function closeSurfTab(index) {
  if (index < 0 || index >= surfTabs.length) return;
  if (surfTabs[index].pinned) { send('notice', 'That tab is pinned. Unpin it first to close it.'); return; }
  const [tab] = surfTabs.splice(index, 1);
  removeView(tab.view);
  if (!surfTabs.length) { openSurfTab('https://www.google.com', false); return; }
  if (index < activeSurf) activeSurf--; else activeSurf = Math.min(activeSurf, surfTabs.length - 1);
  layout(); pushState();
}
const DARK_CSS = 'html{filter:invert(0.92) hue-rotate(180deg);background:#111} img,video{filter:invert(1) hue-rotate(180deg)}';
async function applyDarkReader(wc) {
  try {
    if (settings.darkReader && !darkCssKeys.has(wc)) darkCssKeys.set(wc, await wc.insertCSS(DARK_CSS));
    if (!settings.darkReader && darkCssKeys.has(wc)) { await wc.removeInsertedCSS(darkCssKeys.get(wc)); darkCssKeys.delete(wc); }
  } catch {}
}
function injectSurfExtras(wc) {
  applyDarkReader(wc);
  if (settings.cookieDismiss) {
    wc.executeJavaScript(`(() => { const sels=['#onetrust-accept-btn-handler','.cookie-accept','[data-testid="cookie-accept"]'];
      for (const s of sels) { const el=document.querySelector(s); if (el) { el.click(); return; } }
      const btn=[...document.querySelectorAll('button')].find(b=>/^(accept|agree|got it|ok)$/i.test(b.textContent.trim()));
      if (btn) btn.click(); })()`).catch(() => {});
  }
}
function ensureSocialView() {
  if (socialView) return;
  socialView = new ViewClass({
    webPreferences: { partition: 'persist:social', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  addView(socialView);
  attachRouting(socialView.webContents, 'surf-tab');
  socialView.webContents.loadURL('https://museai-social.pages.dev/');
}
function ensureGitfedView() {
  if (gitfedView) return;
  gitfedView = new ViewClass({
    webPreferences: { partition: 'persist:gitfed', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  addView(gitfedView);
  attachRouting(gitfedView.webContents, 'surf-tab');
  gitfedView.webContents.loadURL(GITFED_URL);
}
function setMode(next) {
  mode = ['surf', 'gitfed', 'social', 'mail'].includes(next) ? next : 'muse';
  if (mode === 'social') ensureSocialView();
  if (mode === 'gitfed') ensureGitfedView();
  if (mode === 'surf' && !surfTabs.length) openSurfTab('https://www.google.com', false);
  layout(); pushState();
}

// ---- Sessions: permissions, adblock, downloads ----------------------------
function setupSessions() {
  for (const part of [...SLOTS.map((x) => x.partition), SURF_PARTITION, 'persist:social', 'persist:gitfed']) {
    try { const ses = session.fromPartition(part); ses.setSpellCheckerEnabled(true); ses.setSpellCheckerLanguages(['en-US']); } catch {}
  }
  const chrome = session.defaultSession;
  chrome.setPermissionRequestHandler((_wc, permission, callback, details) => {
    // App chrome only: microphone for dictation. No camera, no location.
    callback(permission === 'media' && (!details.mediaTypes || details.mediaTypes.includes('audio')));
  });
  const surf = session.fromPartition(SURF_PARTITION);
  surf.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    if (!['media', 'notifications', 'geolocation'].includes(permission)) return false;
    const saved = (settings.sitePermissions || {})[requestingOrigin + '|' + permission];
    return saved !== undefined ? !!saved : permission === 'media';
  });
  for (const part of ['persist:social','persist:gitfed']) { try { const ses=session.fromPartition(part); ses.setPermissionCheckHandler(()=>false); ses.setPermissionRequestHandler((_wc,_p,cb)=>cb(false)); } catch {} }
  for (const part of SLOTS.map((x) => x.partition)) {
    try {
      const ses = session.fromPartition(part);
      ses.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'notifications');
      ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'media' || permission === 'notifications'));
    } catch {}
  }
  surf.setPermissionRequestHandler((wc, permission, callback) => {
    if (!['media', 'notifications', 'geolocation'].includes(permission)) return callback(false);
    const origin = (() => { try { return new URL(wc.getURL()).origin; } catch { return 'This site'; } })();
    const key = origin + '|' + permission;
    const saved = (settings.sitePermissions || {})[key];
    if (saved !== undefined) return callback(!!saved);
    const id = crypto.randomUUID();
    permissionWaiters.set(id, (allow, remember) => {
      if (remember) settings = store.save({ sitePermissions: { ...(settings.sitePermissions || {}), [key]: allow } });
      callback(allow);
    });
    send('permission-ask', { id, origin, permission });
    setTimeout(() => { if (permissionWaiters.delete(id)) callback(false); }, 30000);
  });
  // Adblock: curated domain list ported from Noble Spark, stats counted.
  let domains = new Set();
  try {
    domains = new Set(fs.readFileSync(path.join(__dirname, 'src/lib/blocklist.txt'), 'utf8')
      .split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#')));
  } catch {}
  const patterns = ['doubleclick', 'googlesyndication', '/ads/', '/pixel', 'fbevents.js', 'gtag/js', 'hotjar', '/beacon', 'outbrain', 'taboola', 'popads'];
  surf.webRequest.onBeforeRequest((details, callback) => {
    if (!settings.adBlock) return callback({});
    let host = ''; try { host = new URL(details.url).hostname.toLowerCase(); } catch {}
    const hit = domains.has(host) || [...domains].some((d) => host.endsWith('.' + d))
      || patterns.some((p) => details.url.toLowerCase().includes(p));
    if (hit) { adStats.blocked++; adStats.byHost[host] = (adStats.byHost[host] || 0) + 1; }
    callback({ cancel: hit });
  });
  for (const partition of [...SLOTS.map((s) => s.partition), SURF_PARTITION, 'persist:social']) {
    session.fromPartition(partition).on('will-download', (_e, item) => handleDownload(item));
  }
}
function persistDownloads() {
  if (!store) return;
  settings = store.save({ downloads: downloads.map((d) => ({ id: d.id, name: d.name, path: d.path, state: d.state, received: d.received, total: d.total, dangerous: d.dangerous, sha256: d.sha256 })) });
}
function handleDownload(item) {
  const quarantine = userFile('quarantine');
  fs.mkdirSync(quarantine, { recursive: true });
  const name = uniqueDownloadName(item.getFilename(), (n) => fs.existsSync(path.join(quarantine, n)) || downloads.some((d) => d.name === n));
  const savePath = path.join(quarantine, name);
  item.setSavePath(savePath);
  const rec = { id: crypto.randomUUID(), name, path: savePath, state: 'downloading', received: 0, total: item.getTotalBytes(), dangerous: isDangerousDownload(name), sha256: '' };
  downloads = [rec, ...downloads].slice(0, 50);
  downloadItems.set(rec.id, item);
  persistDownloads();
  item.on('updated', () => { rec.received = item.getReceivedBytes(); pushState(); });
  item.once('done', (_e, state) => {
    downloadItems.delete(rec.id);
    rec.state = state === 'completed' ? 'quarantined' : state;
    persistDownloads();
    if (state === 'completed') {
      try { rec.sha256 = crypto.createHash('sha256').update(fs.readFileSync(savePath)).digest('hex'); persistDownloads(); } catch {}
      notify('Download finished', rec.dangerous ? `${name} is a program file. It is quarantined until you approve it.` : `${name} is in quarantine, ready to open.`);
    }
    pushState();
  });
  pushState();
}
// ---- Voice sidecar ---------------------------------------------------------
function sidecarCommand() {
  if (process.env.M3P3_VOICE_PYTHON) return { cmd: process.env.M3P3_VOICE_PYTHON, args: [path.join(__dirname, 'voice/sidecar.py')] };
  if (app.isPackaged) {
    const name = process.platform === 'win32' ? 'voice-sidecar.exe' : 'voice-sidecar';
    for (const exe of [path.join(process.resourcesPath, 'voice', name), path.join(process.resourcesPath, 'voice', 'voice-sidecar', name)]) {
      if (fs.existsSync(exe)) return { cmd: exe, args: [] };
    }
  }
  return { cmd: process.platform === 'win32' ? 'python' : 'python3', args: [path.join(__dirname, 'voice/sidecar.py')] };
}
function ensureSidecar() {
  if (sidecar && !sidecar.killed) return sidecar;
  const { cmd, args } = sidecarCommand();
  sidecar = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  sidecarBuf = '';
  sidecar.stdout.on('data', (chunk) => {
    sidecarBuf += chunk.toString();
    let i;
    while ((i = sidecarBuf.indexOf('\n')) >= 0) {
      const line = sidecarBuf.slice(0, i); sidecarBuf = sidecarBuf.slice(i + 1);
      if (!line.trim()) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const waiter = sidecarWaiters.shift();
      if (waiter) waiter(msg);
    }
  });
  sidecar.stderr.on('data', (d) => logLine('voice: ' + d.toString().trim().slice(0, 200)));
  sidecar.on('exit', () => {
    sidecar = null;
    while (sidecarWaiters.length) sidecarWaiters.shift()({ error: 'Voice engine stopped. Try again.' });
  });
  return sidecar;
}
function transcribe(audioB64, mime) {
  return new Promise((resolve) => {
    const proc = ensureSidecar();
    const timer = setTimeout(() => resolve({ error: 'Voice engine timed out.' }), 180000);
    sidecarWaiters.push((msg) => { clearTimeout(timer); resolve(msg); });
    proc.stdin.write(JSON.stringify({
      type: 'transcribe', audio_b64: audioB64, mime: mime || 'audio/webm',
      model: settings.voiceModel, model_dir: userFile('models'),
    }) + '\n');
  });
}
async function insertText(text) {
  const wc = activeWebContents();
  if (!wc || !text) return false;
  const inserted = await wc.executeJavaScript(`(() => {
    const el = document.activeElement;
    const editable = el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable);
    if (!editable) return false;
    el.focus();
    return document.execCommand('insertText', false, ${JSON.stringify(text)});
  })()`).catch(() => false);
  if (inserted) return true;
  const before = clipboard.readText();
  clipboard.writeText(text);
  wc.focus();
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  setTimeout(() => clipboard.writeText(before), 600);
  return true;
}


// ---- Keep Muses Awake ------------------------------------------------------
// Three layers, because idling has three causes:
// 1. Muse views already run with backgroundThrottling:false, so hidden
//    Muses keep their timers and network alive instead of being frozen.
// 2. powerSaveBlocker stops Windows/Electron suspending the app, and can
//    optionally keep the display itself awake.
// 3. A tiny presence pulse every 20 seconds: a 1px mouse move inside each
//    Muse page, no click, no typing, nothing sent. It gives the Muse web
//    app real activity so its own away/idle timer keeps resetting.
// Honest limit: Muse's server can still mark presence away by its own
// rules. This removes every local cause and keeps feeding activity.
function setBlocker(currentId, type, on) {
  try {
    if (on && (currentId === null || !powerSaveBlocker.isStarted(currentId))) return powerSaveBlocker.start(type);
    if (!on && currentId !== null && powerSaveBlocker.isStarted(currentId)) powerSaveBlocker.stop(currentId);
  } catch (e) { logLine('power blocker failed: ' + e.message); }
  return on ? currentId : null;
}
function pulsePresence() {
  if (!settings || !settings.keepAwake || !settings.presencePulse) return;
  presenceFlip = !presenceFlip;
  const x = presenceFlip ? 3 : 2;
  slotViews.forEach((view, i) => { if (!slotLoaded[i] || (settings.sleepSlots || []).includes(i)) return;
    const wc = view && view.webContents;
    if (!wc || wc.isDestroyed()) return;
    try { wc.sendInputEvent({ type: 'mouseMove', x, y: 2 }); } catch {}
    try {
      wc.executeJavaScript("window.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));", true).catch(() => {});
    } catch {}
  });
  lastPresencePulse = Date.now();
}
function applyKeepAwake() {
  const on = !!(settings && settings.keepAwake);
  awakeBlockerId = setBlocker(awakeBlockerId, 'prevent-app-suspension', on);
  displayBlockerId = setBlocker(displayBlockerId, 'prevent-display-sleep', on && settings.keepDisplayAwake);
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
  if (on && settings.presencePulse) {
    presenceTimer = setInterval(pulsePresence, 20000);
    setTimeout(pulsePresence, 3000);
  }
}
function stopKeepAwake() {
  awakeBlockerId = setBlocker(awakeBlockerId, 'prevent-app-suspension', false);
  displayBlockerId = setBlocker(displayBlockerId, 'prevent-display-sleep', false);
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
}

// ---- Window ----------------------------------------------------------------
function createWindow() {
  store = new SettingsStore(userFile('settings.json'));
  settings = store.load();
  downloads = (settings.downloads || []).map((d) => ({
    ...d,
    state: d.state === 'downloading' ? 'interrupted' : d.state,
    missing: !fs.existsSync(d.path),
  }));
  mode = settings.mode; activeSlot = settings.activeSlot; allPage = settings.allPage || 0;
  lastSingleSlot = activeSlot >= ALL_SLOT ? settings.allSet[0] : activeSlot;
  const saved = settings.window;
  win = new BrowserWindow({
    width: Math.max(1280,(saved && saved.width) || 1920), height: Math.max(720,(saved && saved.height) || 1080),
    x: saved && saved.x, y: saved && saved.y,
    minWidth: 1280, minHeight: 720,
    title: 'Muse Number Three Plus Three',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true, backgroundColor: '#0b0b10',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  // Off-screen saved position (monitor unplugged) opens centered instead.
  const { screen } = require('electron');
  const b = win.getBounds();
  if (!screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width && b.x + b.width > d.bounds.x && b.y < d.bounds.y + d.bounds.height && b.y + b.height > d.bounds.y)) win.center();
  win.maximize();
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // chrome never navigates
  setupSessions();
  mailApi = initMail({
    app, BrowserWindow, ViewClass, ipcMain, session, nativeTheme, dialog,
    getWin: () => win, addView,
    openSurf: (url) => openSurfTab(url, true),
    userDataDir: app.getPath('userData'), downloadsDir: app.getPath('downloads'),
    onUnread: (total) => {
      if (total !== mailUnread) { mailUnread = total; pushState(); }
      if (tray) tray.setToolTip(total ? `Muse Number Three Plus Three — ${total} unread mail` : 'Muse Number Three Plus Three');
    },
  });
  const savedInstanceTabsSnapshot = structuredClone(settings.instanceTabsSaved || [[],[],[],[],[],[]]);
  const savedMode = mode, savedActiveSlot = activeSlot;
  restoringTabs = true;
  slotViews = SLOTS.map((slot, i) => {
    const view = new ViewClass({
      webPreferences: { partition: slot.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    addView(view);
    attachRouting(view.webContents, 'muse-slot', i);
    const savedTabs = (savedInstanceTabsSnapshot[i]) || [];
    savedTabs.forEach((t) => { const tab = openInstanceTab(i, t.url, true); tab.title = t.title || tab.title; });
    if (savedTabs.length) instanceActiveTab[i] = 0;
    view.webContents.on('did-finish-load', refreshChrome);
    view.webContents.on('did-fail-load', (_e,code)=>{ if(code!==-3) slotLoaded[i]=false; refreshChrome(); });
    const needed = !settings.lazyLoad ? true
      : mode !== 'muse' ? false
      : activeSlot === ALL_SLOT ? settings.allSet.includes(i)
      : activeSlot === SLIDE_SLOT ? settings.slideOrder.slice(Math.floor(settings.slideOffset || 0), Math.ceil(settings.slideOffset || 0) + 3).includes(i)
      : i === activeSlot;
    slotLoaded[i] = needed && !settings.sleepSlots.includes(i);
    if (slotLoaded[i]) view.webContents.loadURL(MUSE_URL);
    return view;
  });
  restoringTabs = false;
  mode = savedMode; activeSlot = savedActiveSlot;
  persistInstanceTabs();
  // Crash restore: reopen Surf Fed tabs from last session.
  settings.surfTabs.slice(0, 50).forEach((t,idx)=>{ const tab=openSurfTab(idx===(settings.activeSurfTab||0)?t.url:null,false,t.pinned); tab.url=t.url; tab.title=t.title||tab.title; });
  activeSurf = Math.min(settings.activeSurfTab || 0, Math.max(0, surfTabs.length - 1));
  if (mode === 'social') ensureSocialView();
  if (mode === 'gitfed') ensureGitfedView();
  layout();
  win.on('resize', () => { layout(); persistSoon(); });
  win.on('show', refreshChrome);
  win.on('focus', refreshChrome);
  win.on('restore', refreshChrome);
  win.on('maximize', refreshChrome);
  win.on('unmaximize', refreshChrome);
  win.on('move', persistSoon);
  win.on('close', (e) => {
    if (settings.minimizeToTray && !app.isQuitting) { e.preventDefault(); win.hide(); }
  });
  win.webContents.once('did-finish-load', pushState);
  setupTray();
  try {
    globalShortcut.register('CommandOrControl+Alt+R', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); BOTTOM_H = 40; panelW = 0; leftW = 0; rightW = 0; send('ui-reset'); layout(); } });
    globalShortcut.register('CommandOrControl+Alt+Space', () => {
      if (win.isMinimized() || !win.isVisible()) win.show();
      win.focus(); send('toggle-dictation');
    });
  } catch { logLine('global shortcut unavailable'); }
  if (settings.startOnLogin) app.setLoginItemSettings({ openAtLogin: true });
  applyKeepAwake();
}
function setupTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'assets/tray.png'));
    tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets/icon.png')).resize({ width: 16, height: 16 }) : img);
    tray.setToolTip('Muse Number Three Plus Three');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show', click: () => { win.show(); win.focus(); } },
      { label: 'Reset UI (Ctrl+Alt+R)', click: () => { BOTTOM_H = 40; panelW = 0; leftW = 0; rightW = 0; win.show(); win.focus(); send('ui-reset'); layout(); } },
      { label: 'Dictate (Ctrl+Alt+Space)', click: () => { win.show(); win.focus(); send('toggle-dictation'); } },
      { type: 'separator' },
      ...SLOTS.map((slot, i) => ({
        label: slot.label,
        click: () => { activeSlot = i; lastSingleSlot = i; mode = 'muse'; win.show(); win.focus(); layout(); pushState(); },
      })),
      { label: 'All Muses (three at a time)', click: () => { activeSlot = ALL_SLOT; mode = 'muse'; win.show(); win.focus(); layout(); pushState(); } },
      { type: 'separator' },
      { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
    ]));
    tray.on('click', () => { win.isVisible() ? win.hide() : (win.show(), win.focus()); });
  } catch (e) { logLine('tray failed: ' + e.message); }
}
app.on('second-instance', () => { if (win) { win.show(); win.focus(); refreshChrome(); } });
app.whenReady().then(createWindow);
app.on('before-quit', () => {
  app.isQuitting = true;
  if (settings && settings.historyRetention === 'clear-on-close') store.save({ history: [] });
  if (sidecar) { try { sidecar.stdin.end(); sidecar.kill(); } catch {} }
  stopKeepAwake();
  globalShortcut.unregisterAll();
});
app.on('before-quit', () => { if (ttsProc) { try { ttsProc.kill(); } catch {} ttsProc = null; } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else if (win) win.show(); });


// ---- Text to speech: Windows SAPI direct, not speechSynthesis --------------
// CI proof Dec 18: Electron speechSynthesis listed 3 Microsoft voices on the
// Windows build machine but synthesis-failed. SAPI itself synthesized fine
// (the dictation gate uses it). So on Windows the app speaks through SAPI in
// a PowerShell host process: text arrives on stdin as JSON lines, never in a
// command line. Pause, resume, stop are stdin commands to the same host.
let ttsProc = null;
function ttsSend(obj) {
  if (ttsProc && ttsProc.stdin.writable) ttsProc.stdin.write(JSON.stringify(obj) + '\n');
}
function startTtsHost() {
  if (process.platform !== 'win32' || ttsProc) return ttsProc;
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    '$synth.SetOutputToDefaultAudioDevice()',
    'Register-ObjectEvent -InputObject $synth -EventName SpeakCompleted -Action { [Console]::Out.WriteLine("{\\"state\\":\\"done\\"}"); [Console]::Out.Flush() } | Out-Null',
    '[Console]::Out.WriteLine("{\\"state\\":\\"ready\\"}"); [Console]::Out.Flush()',
    'while (($line = [Console]::In.ReadLine()) -ne $null) {',
    '  try { $cmd = $line | ConvertFrom-Json } catch { continue }',
    '  switch ($cmd.action) {',
    '    "speak" {',
    '      $synth.SpeakAsyncCancelAll()',
    '      if ($cmd.voice) { try { $synth.SelectVoice([string]$cmd.voice) } catch {} }',
    '      if ($null -ne $cmd.rate) { $synth.Rate = [Math]::Max(-10, [Math]::Min(10, [int]$cmd.rate)) }',
    '      if ($null -ne $cmd.volume) { $synth.Volume = [Math]::Max(0, [Math]::Min(100, [int]$cmd.volume)) }',
    '      $synth.SpeakAsync([string]$cmd.text) | Out-Null',
    '      [Console]::Out.WriteLine("{\\"state\\":\\"speaking\\"}"); [Console]::Out.Flush()',
    '    }',
    '    "pause" { $synth.Pause() }',
    '    "resume" { $synth.Resume() }',
    '    "stop" { $synth.SpeakAsyncCancelAll(); $synth.Resume() }',
    '    "voices" {',
    '      $names = @($synth.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name })',
    '      [Console]::Out.WriteLine((@{state="voices"; voices=$names} | ConvertTo-Json -Compress)); [Console]::Out.Flush()',
    '    }',
    '  }',
    '}',
  ].join('\n');
  ttsProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  ttsProc.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.state === 'voices' && ttsVoicesWaiter) { ttsVoicesWaiter(msg.voices || []); ttsVoicesWaiter = null; }
        else if (win && !win.isDestroyed()) win.webContents.send('tts-state', msg.state);
      } catch { /* host noise */ }
    }
  });
  ttsProc.on('exit', () => { ttsProc = null; });
  ttsProc.on('error', () => { ttsProc = null; });
  return ttsProc;
}
let ttsVoicesWaiter = null;

// ---- IPC (sender validated: app chrome only) --------------------------------
function guard(event) { return win && event.sender === win.webContents; }
ipcMain.handle('get-state', (e) => guard(e) ? statePayload() : null);
ipcMain.on('set-mode', (e, m) => { if (guard(e)) { userActivated = true; setMode(m); } });
ipcMain.on('switch-slot', (e, i) => { userActivated = true; if (Number.isInteger(i) && i < 6) lastActiveAt[i] = Date.now();
  if (guard(e) && Number.isInteger(i) && i >= 0 && i <= SLIDE_SLOT) {
    activeSlot = i; if (i < ALL_SLOT) lastSingleSlot = i;
    if (i < ALL_SLOT && (settings.sleepSlots || []).includes(i)) {
      settings = store.save({ sleepSlots: settings.sleepSlots.filter((n) => n !== i) });
      slotLoaded[i] = false; ensureLoaded(i);
    }
    mode = 'muse'; layout(); pushState();
  }
});
ipcMain.on('all-page', (e, delta) => {
  if (!guard(e)) return;
  // Next/previous three swaps to the other three Muses, whatever custom
  // set is showing now. 3-5-6 becomes the remaining three.
  const current = settings.allSet;
  const other = [0, 1, 2, 3, 4, 5].filter((i) => !current.includes(i));
  settings = store.save({ allSet: other });
  allPage = allPage ? 0 : 1;
  activeSlot = ALL_SLOT; mode = 'muse';
  if (!settings.allSet.includes(lastSingleSlot)) lastSingleSlot = settings.allSet[0];
  layout(); pushState();
});
ipcMain.on('sleep-slot', (e, i) => {
  if (!guard(e) || !slotViews[i]) return;
  const sleeping = settings.sleepSlots.includes(i);
  settings = store.save({ sleepSlots: sleeping ? settings.sleepSlots.filter((n) => n !== i) : [...settings.sleepSlots, i] });
  if (sleeping) { slotLoaded[i] = false; ensureLoaded(i); }
  else { slotLoaded[i] = false; slotViews[i].webContents.loadURL('about:blank'); }
  layout(); pushState();
});
ipcMain.on('slide-offset', (e, offset, persist) => {
  if (!guard(e)) return;
  const value = Math.max(0, Math.min(3, Number(offset) || 0));
  if (persist) settings = store.save({ slideOffset: value });
  else settings = { ...settings, slideOffset: value };
  layout();
});
ipcMain.on('instance-tab', (e, i, index) => {
  if (!guard(e) || !instanceTabs[i]) return;
  userActivated = true;
  instanceActiveTab[i] = Math.max(0, Math.min(instanceTabs[i].length, Number(index) || 0));
  const lt = instanceTabs[i][instanceActiveTab[i] - 1];
  if (lt && lt.lazy) { lt.lazy = false; lt.view.webContents.loadURL(lt.url); }
  activeSlot = i; lastSingleSlot = i; mode = 'muse'; layout(); pushState();
});
ipcMain.on('instance-tab-close', (e, i, index) => { if (guard(e)) closeInstanceTab(i, Number(index)); });
ipcMain.on('instance-tab-new', (e, i, url) => { if (guard(e) && instanceTabs[i]) openInstanceTab(i, url || 'https://www.google.com'); });
ipcMain.on('instance-tabs-close-all', (e, i) => {
  if (!guard(e) || !instanceTabs[i]) return;
  instanceTabs[i].forEach((t) => removeView(t.view));
  instanceTabs[i] = []; instanceActiveTab[i] = 0;
  layout(); pushState(); persistInstanceTabs();
});
ipcMain.on('refresh-all', (e) => { if (guard(e)) refreshAllInstances(); });
ipcMain.on('surf-new', (e, url) => { if (guard(e)) openSurfTab(url || 'https://www.google.com', true); });
ipcMain.on('surf-activate', (e, i) => { if (guard(e) && surfTabs[i]) { activeSurf = i; mode = 'surf'; layout(); pushState(); } });
ipcMain.on('surf-close', (e, i) => { if (guard(e)) closeSurfTab(i); });
ipcMain.on('surf-pin', (e, i) => { if (guard(e)) togglePinSurfTab(i); });
function pageNav(action) {
  if (mode === 'muse') {
    const indexes = activeSlot === ALL_SLOT ? settings.allSet : activeSlot === SLIDE_SLOT ? settings.slideOrder : [activeSlot];
    for (const i of indexes) {
      const wc = slotViews[i] && slotViews[i].webContents;
      if (!wc || wc.isDestroyed() || !slotLoaded[i] || (settings.sleepSlots || []).includes(i)) continue;
      if (action === 'back' && wc.canGoBack()) wc.goBack();
      if (action === 'forward' && wc.canGoForward()) wc.goForward();
      if (action === 'reload') {
        const url = wc.getURL();
        if (!url || url === 'about:blank') wc.loadURL(MUSE_URL); else wc.reload();
      }
      if (action === 'reload-hard') wc.reloadIgnoringCache();
      if (action === 'home') wc.loadURL(MUSE_URL);
      if (action === 'stop') wc.stop();
    }
    return;
  }
  const wc = activeWebContents(); if (!wc) return;
  if (action === 'back' && wc.canGoBack()) wc.goBack();
  if (action === 'forward' && wc.canGoForward()) wc.goForward();
  if (action === 'reload') wc.reload();
  if (action === 'reload-hard') wc.reloadIgnoringCache();
  if (action === 'stop') wc.stop();
  if (action === 'home') {
    if (mode === 'social') wc.loadURL('https://museai-social.pages.dev/');
    else if (mode === 'gitfed') wc.loadURL(GITFED_URL);
    else if (mode === 'mail') wc.reload();
    else { const t = surfTabs[activeSurf]; if (t) t.view.webContents.loadURL('https://www.google.com'); else openSurfTab('https://www.google.com', true); }
  }
}
ipcMain.on('surf-nav', (e, action) => { if (guard(e)) pageNav(action); });
ipcMain.on('page-nav', (e, action) => { if (guard(e)) pageNav(action); });
ipcMain.handle('surf-go', (e, raw) => {
  if (!guard(e)) return { error: 'denied' };
  const r = normalizeInput(raw);
  if (!r) return {};
  if (r.blocked) return { error: r.reason };
  const t = surfTabs[activeSurf];
  if (t) { t.view.webContents.loadURL(r.url); setMode('surf'); } else openSurfTab(r.url, true);
  return { url: r.url };
});
ipcMain.on('chrome-height', (e, h) => { if (guard(e)) { BOTTOM_H = Math.max(40, Math.min(160, Number(h) || 40)); layout(); } });
ipcMain.handle('save-settings', (e, patch) => {
  if (!guard(e)) return null;
  settings = store.save(patch || {});
  if ('startOnLogin' in (patch || {})) app.setLoginItemSettings({ openAtLogin: !!settings.startOnLogin });
  if ('darkReader' in (patch || {})) surfTabs.forEach((tab) => applyDarkReader(tab.view.webContents));
  if ('cookieDismiss' in (patch || {}) && settings.cookieDismiss) surfTabs.forEach((tab) => injectSurfExtras(tab.view.webContents));
  if (['keepAwake', 'presencePulse', 'keepDisplayAwake'].some((k) => k in (patch || {}))) applyKeepAwake();
  layout(); pushState(); return settings;
});
ipcMain.on('sidebar-open', (e, left, right) => {
  if (!guard(e)) return;
  leftW = Math.max(0, Math.min(360, Number(left) || 0));
  rightW = Math.max(0, Math.min(760, Number(right) || 0));
  layout();
});
ipcMain.on('panel-open', (e, width) => {
  if (!guard(e)) return;
  panelW = Math.max(0, Math.min(560, Number(width) || 0));
  layout();
});
ipcMain.on('bookmark-remove', (e, url) => {
  if (!guard(e)) return;
  settings = store.save({ bookmarks: settings.bookmarks.filter((b) => b.url !== url) });
  send('notice', 'Bookmark removed.'); pushState();
});
ipcMain.on('bookmark-current', (e) => { const t = surfTabs[activeSurf]; if (guard(e) && t) addBookmark(t.url, t.title); });
ipcMain.on('clear-history', (e) => { if (guard(e)) { settings = store.save({ history: [] }); pushState(); } });
ipcMain.on('clear-surf-data', async (e) => {
  if (!guard(e)) return;
  await session.fromPartition(SURF_PARTITION).clearStorageData();
  send('notice', 'Surf Fed cookies and site data cleared. Muse logins untouched.');
});
ipcMain.on('permission-answer', (e, { id, allow, remember }) => {
  if (!guard(e)) return; const w = permissionWaiters.get(id);
  if (w) { permissionWaiters.delete(id); w(!!allow, !!remember); }
});
ipcMain.handle('parse-command', (e, text) => guard(e) ? parseCommand(text) : null);
ipcMain.handle('transcribe', async (e, { audioB64, mime }) => {
  if (!guard(e)) return { error: 'denied' };
  const r = await transcribe(audioB64, mime);
  if (r && r.text) r.text = applyDictionary(r.text);
  return r;
});
ipcMain.handle('insert-text', async (e, text) => guard(e) ? insertText(String(text || '')) : false);
ipcMain.on('send-enter', (e) => {
  if (!guard(e)) return; const wc = activeWebContents(); if (!wc) return;
  wc.focus();
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
});
ipcMain.on('scroll', (e, dir) => {
  if (!guard(e)) return; const wc = activeWebContents(); if (!wc) return;
  wc.executeJavaScript(`window.scrollBy(0, ${dir > 0 ? 600 : -600})`).catch(() => {});
});

ipcMain.handle('tts-speak', (e, { text, voice, rate, volume } = {}) => {
  if (!guard(e)) return { ok: false, error: 'blocked' };
  if (process.platform !== 'win32') return { ok: false, error: 'not-windows' };
  const clean = String(text || '').slice(0, 20000);
  if (!clean.trim()) return { ok: false, error: 'nothing-to-read' };
  if (!startTtsHost()) return { ok: false, error: 'sapi-host-failed' };
  const sapiRate = Math.round(((Number(rate) || 1) - 1) * 5);
  ttsSend({ action: 'speak', text: clean, voice: String(voice || ''), rate: sapiRate, volume: Math.round((Number(volume) ?? 1) * 100) });
  return { ok: true, engine: 'windows-sapi' };
});
ipcMain.handle('tts-control', (e, action) => {
  if (!guard(e)) return false;
  if (['pause', 'resume', 'stop'].includes(action)) ttsSend({ action });
  return true;
});
ipcMain.handle('tts-voices', async (e) => {
  if (!guard(e) || process.platform !== 'win32') return [];
  if (!startTtsHost()) return [];
  return new Promise((resolve) => {
    const timer = setTimeout(() => { ttsVoicesWaiter = null; resolve([]); }, 5000);
    ttsVoicesWaiter = (voices) => { clearTimeout(timer); resolve(voices); };
    ttsSend({ action: 'voices' });
  });
});
ipcMain.handle('read-target', async (e) => {
  if (!guard(e)) return '';
  const wc = activeWebContents(); if (!wc) return '';
  return wc.executeJavaScript(`(() => {
    const sel = window.getSelection && window.getSelection().toString().trim();
    if (sel) return sel.slice(0, 8000);
    const blocks = [...document.querySelectorAll('article, [class*="message"], [class*="Message"], main p')];
    const texts = blocks.map(b => b.innerText && b.innerText.trim()).filter(t => t && t.length > 40);
    if (texts.length) return texts[texts.length - 1].slice(0, 8000);
    return (document.body.innerText || '').slice(-4000);
  })()`).catch(() => '');
});
ipcMain.on('find', (e, text) => { const wc = activeWebContents(); if (guard(e) && wc && text) wc.findInPage(text); });
ipcMain.on('find-stop', (e) => { const wc = activeWebContents(); if (guard(e) && wc) wc.stopFindInPage('clearSelection'); });
ipcMain.handle('zoom', (e, delta) => {
  const wc = activeWebContents(); if (!guard(e) || !wc) return 100;
  wc.setZoomLevel(delta === 0 ? 0 : Math.max(-3, Math.min(3, wc.getZoomLevel() + delta)));
  return Math.round(wc.getZoomFactor() * 100);
});
ipcMain.on('reader', async (e) => {
  if (!guard(e)) return; const wc = activeWebContents(); if (!wc) return;
  const activeTab = surfTabs[activeSurf];
  if (mode === 'surf' && activeTab && activeTab.readerFrom) {
    // Reader is a toggle: clicking it again undoes it, back to the real page.
    const back = activeTab.readerFrom;
    activeTab.readerFrom = null;
    activeTab.view.webContents.loadURL(back);
    send('notice', 'Reader off. Back to the original page.');
    pushState();
    return;
  }
  const html = await wc.executeJavaScript(`(() => {
    const clone = document.cloneNode(true);
    clone.querySelectorAll('script,style,nav,header,footer,aside,iframe,form').forEach(n => n.remove());
    const paras = [...clone.querySelectorAll('p')].map(p => p.innerText.trim()).filter(t => t.length > 80);
    const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
    return '<title>' + esc(document.title) + '</title><h1>' + esc(document.title) + '</h1>' + paras.map(p => '<p>' + esc(p) + '</p>').join('');
  })()`).catch(() => '');
  if (!html) return send('notice', 'Reader view found no article text on this page.');
  const original = wc.getURL();
  const undoBar = `<div style="position:sticky;top:0;background:#15151f;border:1px solid #2a2a3a;border-radius:12px;padding:10px 14px;margin-bottom:24px;font:14px system-ui"><a href="${original.replace(/"/g, '&quot;')}" style="color:#22d3ee;font-weight:800;text-decoration:none">Undo reader, back to the original page</a><span style="color:#a7a5b8"> or click Reader again, or press Esc</span></div>`;
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>body{background:#101016;color:#e8e6df;font:19px/1.65 Georgia,serif;max-width:720px;margin:24px auto;padding:0 20px}h1{font-size:30px}</style></head><body>${undoBar}${html}</body></html>`;
  const readerTab = openSurfTab('data:text/html;charset=utf-8,' + encodeURIComponent(page), true);
  readerTab.readerFrom = wc.getURL();
  readerTab.title = 'Reader: ' + (activeTab ? activeTab.title : 'page');
  send('notice', 'Reader on. Click Reader again to undo.');
  pushState();
});
ipcMain.on('download-cancel', (e, id) => {
  if (!guard(e)) return; const item = downloadItems.get(id);
  if (item) { try { item.cancel(); } catch {} }
});
ipcMain.on('download-remove', (e, id) => {
  if (!guard(e)) return; const rec = downloads.find((d) => d.id === id);
  if (!rec) return;
  if (rec.state === 'downloading') { const item = downloadItems.get(id); if (item) { try { item.cancel(); } catch {} } }
  downloads = downloads.filter((d) => d.id !== id);
  persistDownloads(); pushState();
});
ipcMain.on('downloads-clear-finished', (e) => {
  if (!guard(e)) return;
  downloads = downloads.filter((d) => d.state === 'downloading');
  persistDownloads(); pushState();
});
ipcMain.on('download-open', (e, id) => {
  if (!guard(e)) return; const rec = downloads.find((d) => d.id === id);
  if (!rec || rec.state !== 'quarantined') return;
  if (rec.dangerous) {
    dialog.showMessageBox(win, { type: 'warning', buttons: ['Open anyway', 'Cancel'], defaultId: 1,
      message: `${rec.name} is a program file.`, detail: `SHA-256: ${rec.sha256}\nOnly open it if you trust where it came from.` })
      .then(({ response }) => { if (response === 0) shell.openPath(rec.path); });
  } else shell.openPath(rec.path).then((err) => { if (err) send('notice', 'Could not open: ' + err); });
});
ipcMain.on('download-folder', (e, id) => {
  if (!guard(e)) return; const rec = downloads.find((d) => d.id === id);
  if (rec && fs.existsSync(rec.path)) shell.showItemInFolder(rec.path);
  else shell.openPath(userFile('quarantine'));
});
ipcMain.handle('notes-export', async (e, { format, title, body }) => {
  if (!guard(e)) return { error: 'denied' };
  const safeTitle = String(title || 'notes').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'notes';
  const ext = format === 'pdf' ? 'pdf' : format === 'md' ? 'md' : 'txt';
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Save notes',
    defaultPath: path.join(app.getPath('documents'), `${safeTitle}.${ext}`),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (canceled || !filePath) return { cancelled: true };
  try {
    if (ext === 'pdf') {
      const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font:14px/1.6 system-ui;margin:48px;color:#111}h1{font-size:22px}pre{white-space:pre-wrap;font:inherit}</style></head><body><h1>${esc(title)}</h1><pre>${esc(body)}</pre></body></html>`;
      const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      const pdf = await pdfWin.webContents.printToPDF({ printBackground: false });
      pdfWin.close();
      fs.writeFileSync(filePath, pdf);
    } else {
      const text = ext === 'md' ? `# ${title}\n\n${body}\n` : `${title}\n\n${body}\n`;
      fs.writeFileSync(filePath, text, 'utf8');
    }
    return { path: filePath };
  } catch (err) {
    return { error: 'Could not save: ' + err.message };
  }
});
// Authenticator vault: secrets encrypted with the OS keychain
// (safeStorage / Windows DPAPI), never in settings.json, never sent
// back to the renderer. Only codes cross IPC.
function vaultFile() { return userFile('authenticator.json'); }
function readVault() {
  try { const v = JSON.parse(fs.readFileSync(vaultFile(), 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeVault(entries) { fs.writeFileSync(vaultFile(), JSON.stringify(entries), { mode: 0o600 }); }
ipcMain.handle('vault-list', (e) => {
  if (!guard(e)) return [];
  return readVault().map((entry) => {
    let code = '------';
    try { code = totp(safeStorage.decryptString(Buffer.from(entry.secret, 'base64'))); } catch {}
    return { id: entry.id, label: entry.label, code, secondsLeft: 30 - (Math.floor(Date.now() / 1000) % 30) };
  });
});
ipcMain.handle('vault-add', (e, { label, secret }) => {
  if (!guard(e)) return { error: 'denied' };
  if (!safeStorage.isEncryptionAvailable()) return { error: 'OS encryption is not available, refusing to store the secret unencrypted.' };
  try { totp(secret); } catch { return { error: 'That secret is not a valid authenticator key.' }; }
  const entries = readVault();
  entries.push({
    id: 'vault-' + Date.now(),
    label: String(label || 'Account').slice(0, 80),
    secret: safeStorage.encryptString(String(secret).replace(/\s/g, '')).toString('base64'),
  });
  writeVault(entries);
  return { ok: true };
});
ipcMain.handle('vault-delete', (e, id) => {
  if (!guard(e)) return { error: 'denied' };
  writeVault(readVault().filter((entry) => entry.id !== id));
  return { ok: true };
});
ipcMain.on('emergency-stop', (e) => {
  if (!guard(e)) return;
  for (const item of downloadItems.values()) { try { item.cancel(); } catch {} }
  send('emergency-stop');
  send('notice', 'Emergency stop: dictation, reading, and downloads stopped.');
  pushState();
});
ipcMain.handle('health-check', async (e) => {
  if (!guard(e)) return [];
  const targets = [
    ['Muse', 'https://muse.ai'],
    ['FedPromptly', 'https://www.fedpromptly.com'],
    ['MuseAi Social', 'https://museai-social.pages.dev/'],
    ['Gmail', 'https://mail.google.com'],
    ['YouTube', 'https://www.youtube.com'],
  ];
  return Promise.all(targets.map(async ([name, url]) => {
    const started = Date.now();
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10000) });
      return { name, url, ok: res.status < 500, status: res.status, ms: Date.now() - started };
    } catch (err) {
      return { name, url, ok: false, status: 0, ms: Date.now() - started, error: String(err.message || err).slice(0, 80) };
    }
  }));
});
ipcMain.handle('screenshot', async (e) => {
  if (!guard(e)) return { error: 'denied' };
  const wc = activeWebContents();
  if (!wc) return { error: 'Nothing to screenshot.' };
  try {
    const image = await wc.capturePage();
    const dir = userFile('screenshots');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = path.join(dir, `shot-${stamp}.png`);
    fs.writeFileSync(file, image.toPNG());
    clipboard.writeImage(image);
    const tab = surfTabs[activeSurf];
    return {
      path: file,
      title: 'Shot ' + stamp.slice(0, 16).replace('T', ' '),
      body: `${mode === 'surf' && tab ? tab.title + '\n' + tab.url : mode === 'social' ? 'MuseAi Social mode' : mode === 'gitfed' ? 'Git-fed mode' : mode === 'mail' ? 'Mail mode' : 'Muse mode'}\nScreenshot saved: ${file}\nImage also copied to clipboard, paste it anywhere.\n\n`,
    };
  } catch (err) {
    return { error: 'Screenshot failed: ' + err.message };
  }
});
ipcMain.handle('notes-import', async (e) => {
  if (!guard(e)) return { error: 'denied' };
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import into notepad',
    properties: ['openFile'],
    filters: [{ name: 'Notes', extensions: ['txt', 'md', 'pdf', 'log', 'csv', 'json'] }],
  });
  if (canceled || !filePaths.length) return { cancelled: true };
  const file = filePaths[0];
  try {
    const title = path.basename(file).replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported note';
    let body = '';
    if (/\.pdf$/i.test(file)) {
      body = extractPdfText(fs.readFileSync(file));
      if (!body) return { error: 'That PDF has no text layer to import. Scanned image PDFs cannot be read as notes.' };
    } else {
      body = fs.readFileSync(file, 'utf8');
    }
    return { title, body: body.slice(0, 50000), truncated: body.length > 50000 };
  } catch (err) {
    return { error: 'Could not import: ' + err.message };
  }
});
ipcMain.handle('update-install', async (e) => {
  if (!guard(e)) return null;
  const https = require('node:https');
  const getJson = (url) => new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Muse-Number-Three-Plus-Three', Accept: 'application/vnd.github+json' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(getJson(res.headers.location));
      let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (err) { reject(err); } });
    }).on('error', reject);
  });
  const download = (url, dest) => new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Muse-Number-Three-Plus-Three' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(download(res.headers.location, dest));
      if (res.statusCode !== 200) return reject(new Error('download HTTP ' + res.statusCode));
      const out = fs.createWriteStream(dest);
      res.pipe(out); out.on('finish', () => out.close(resolve)); out.on('error', reject);
    }).on('error', reject);
  });
  try {
    const latest = await getJson('https://api.github.com/repos/MuseAiBot/Muse-Number-Three-Plus-Three/releases/latest');
    const setup = (latest.assets || []).find((a) => /Setup-.*\.exe$/.test(a.name));
    const sums = (latest.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
    if (!setup) return { ok: false, message: 'No installer in the latest release.' };
    const tag = String(latest.tag_name || '').replace(/^v/, '');
    if (!tag || tag.localeCompare(app.getVersion(), undefined, { numeric: true }) <= 0) return { ok: false, message: 'Already on the latest version.' };
    if (!sums) return { ok: false, message: 'No checksum file in the latest release, installer not run.' };
    const dest = path.join(app.getPath('downloads'), setup.name);
    await download(setup.browser_download_url, dest);
    const sumsPath = dest + '.sums.txt';
    await download(sums.browser_download_url, sumsPath);
    const line = fs.readFileSync(sumsPath, 'utf8').split('\n').find((l) => l.includes('Setup'));
    const expected = line && line.trim().split(/\s+/)[0].toLowerCase();
    const actual = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
    if (!expected || expected !== actual) return { ok: false, message: 'Checksum mismatch, installer not run.' };
    send('notice', 'Update downloaded and verified. Installer opening, app will close.');
    require('node:child_process').spawn(dest, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 1500);
    return { ok: true, message: 'Installer opening.' };
  } catch (err) {
    return { ok: false, message: 'Update failed: ' + err.message };
  }
});
ipcMain.handle('check-update', async (e) => {
  if (!guard(e)) return null;
  const current = app.getVersion();
  try {
    const https = require('node:https');
    const latest = await new Promise((resolve, reject) => {
      https.get('https://api.github.com/repos/MuseAiBot/Muse-Number-Three-Plus-Three/releases/latest',
        { headers: { 'User-Agent': 'Muse-Number-Three-Plus-Three', Accept: 'application/vnd.github+json' } },
        (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (err) { reject(err); } }); }
      ).on('error', reject);
    });
    const tag = String(latest.tag_name || '').replace(/^v/, '');
    const newer = tag && tag.split('.').map(Number).join('.') !== current
      && tag.localeCompare(current, undefined, { numeric: true }) > 0;
    return newer
      ? { configured: true, version: current, latest: tag, url: latest.html_url, message: `Version ${tag} is out. You have ${current}. Downloading and installing it now.` }
      : { configured: true, version: current, latest: tag || current, message: `You are on the latest version, ${current}.` };
  } catch {
    return { configured: false, version: current, message: 'Update check could not reach GitHub. You have version ' + current + '.' };
  }
});
