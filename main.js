'use strict';
// Muse Number Three Plus Three — Desktop Buddy grown up.
// Muse mode: all 6 Muse slots (3, 2, 1, 4, 5, 6), separate persistent
// logins, hidden
// slots stay loaded, switching is show/hide only.
// Surf Fed mode: real browser tabs inside the app. Every ordinary link
// opens here. Nothing ordinary escapes to the system browser.
// Voice: local offline dictation sidecar + text to speech in the chrome.
const { app, BrowserWindow, ipcMain, shell, session, Menu, Tray, nativeImage, globalShortcut, Notification, clipboard, dialog } = require('electron');
const ELECTRON_MAJOR = parseInt(process.versions.electron, 10);
const ViewClass = ELECTRON_MAJOR >= 30
  ? require('electron').WebContentsView
  : require('electron').BrowserView; // Electron 28 fallback for local smoke tests
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { SettingsStore } = require('./src/lib/settings');
const { classifyWindowOpen, classifySlotNavigation, isDangerousDownload } = require('./src/lib/policy');
const { normalizeInput } = require('./src/lib/url');
const { parseCommand, applyDictionary } = require('./src/lib/commands');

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
const ALL_SLOT = SLOTS.length; // last tab: all Muses, three at a time
const SURF_PARTITION = 'persist:surffed';
const TOP_H = 54;
let BOTTOM_H = 96;

// Preserve Desktop Buddy logins: if the old userData folder exists, keep
// using it. Renaming the app must never log him out of every Muse.
try {
  const oldDir = path.join(app.getPath('appData'), 'Muse Number 3');
  if (fs.existsSync(oldDir)) app.setPath('userData', oldDir);
} catch {}

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null, tray = null, store = null, settings = null;
let mode = 'muse', activeSlot = 0, allPage = 0, lastSingleSlot = 0;
let slotViews = [], surfTabs = [], activeSurf = -1, nextTabId = 1;
let downloads = [], adStats = { blocked: 0, byHost: {} };
let saveTimer = null, sidecar = null, sidecarWaiters = [], sidecarBuf = '';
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
      surfTabs: surfTabs.map((t) => ({ url: t.url, title: t.title })).filter((t) => /^https?:/.test(t.url)),
    });
    settings = store.data;
  }, 400);
}
function viewBounds() {
  const [w, h] = win.getContentSize();
  return { x: 0, y: TOP_H, width: w, height: Math.max(0, h - TOP_H - BOTTOM_H) };
}
function layout() {
  if (!win || win.isDestroyed()) return;
  const b = viewBounds(), hidden = { x: 0, y: TOP_H, width: 0, height: 0 };
  slotViews.forEach((v, i) => {
    let show = false, bounds = hidden;
    if (mode === 'muse' && activeSlot === ALL_SLOT) {
      // All Muses: three side by side, scroll pages by three.
      const start = allPage * 3;
      if (i >= start && i < start + 3) {
        const gap = 4, w = Math.floor((b.width - gap * 2) / 3);
        show = true;
        bounds = { x: b.x + (i - start) * (w + gap), y: b.y, width: w, height: b.height };
      }
    } else if (mode === 'muse' && i === activeSlot) { show = true; bounds = b; }
    v.setBounds(bounds);
    if (v.setVisible) v.setVisible(show);
  });
  surfTabs.forEach((t, i) => {
    const show = mode === 'surf' && i === activeSurf;
    t.view.setBounds(show ? b : hidden);
    if (t.view.setVisible) t.view.setVisible(show);
  });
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
    const i = activeSlot === ALL_SLOT ? lastSingleSlot : activeSlot;
    return slotViews[i] && slotViews[i].webContents;
  }
  const t = surfTabs[activeSurf]; return t && t.view.webContents;
}
function statePayload() {
  return {
    mode, activeSlot, allPage, allSlot: ALL_SLOT, slots: SLOTS.map((s) => ({ id: s.id, label: s.label })),
    surfTabs: surfTabs.map((t) => ({ id: t.id, title: t.title, url: t.url, loading: t.loading })),
    activeSurf, settings, downloads, adStats,
    version: app.getVersion(),
  };
}
function pushState() { send('state', statePayload()); persistSoon(); }

// ---- Link routing: the Surf Fed rule -------------------------------------
function promptExternal(url) {
  dialog.showMessageBox(win, {
    type: 'question', buttons: ['Open in other program', 'Cancel'], defaultId: 1,
    message: 'This link opens another program.', detail: url.slice(0, 200),
  }).then(({ response }) => { if (response === 0) shell.openExternal(url); });
}
function attachRouting(webContents, role) {
  webContents.setWindowOpenHandler((details) => {
    const decision = classifyWindowOpen(details.url, details.disposition);
    if (decision.action === 'auth-popup') {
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
    if (decision.action === 'surf-tab') openSurfTab(decision.url, true);
    else if (decision.action === 'prompt-external') promptExternal(decision.url);
    else send('notice', decision.reason || 'Link blocked.');
    return { action: 'deny' };
  });
  webContents.on('did-create-window', (child) => attachRouting(child.webContents, role));
  if (role === 'muse-slot') {
    webContents.on('will-navigate', (event, url) => {
      const d = classifySlotNavigation(url);
      if (d.action === 'allow') return;
      event.preventDefault();
      if (d.action === 'surf-tab') openSurfTab(d.url, true);
      else if (d.action === 'prompt-external') promptExternal(d.url);
      else send('notice', 'Link blocked.');
    });
  }
  webContents.on('context-menu', (_e, params) => {
    const items = [];
    if (params.linkURL) {
      items.push({ label: 'Open link in Surf Fed tab', click: () => openSurfTab(params.linkURL, true) });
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
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  webContents.on('render-process-gone', (_e, details) => {
    logLine(`renderer gone: ${details.reason}`);
    if (!webContents.isDestroyed()) webContents.reload(); // only this view reloads
  });
}
function addBookmark(url, title) {
  if (!settings.bookmarks.some((b) => b.url === url)) {
    settings = store.save({ bookmarks: [...settings.bookmarks, { url, title: String(title).slice(0, 120) }] });
  }
  send('notice', 'Bookmarked.'); pushState();
}
// ---- Surf Fed tabs --------------------------------------------------------
function openSurfTab(url, switchMode) {
  const view = new ViewClass({
    webPreferences: { partition: SURF_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const tab = { id: nextTabId++, view, title: 'New tab', url: url || 'about:blank', loading: true };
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
  wc.on('did-navigate-in-page', (_e, u) => { tab.url = u; pushState(); });
  activeSurf = surfTabs.length - 1;
  if (url) wc.loadURL(url);
  if (switchMode) setMode('surf'); else { layout(); pushState(); }
  return tab;
}
function closeSurfTab(index) {
  if (index < 0 || index >= surfTabs.length) return;
  const [tab] = surfTabs.splice(index, 1);
  removeView(tab.view);
  if (!surfTabs.length) { openSurfTab('https://www.google.com', false); return; }
  activeSurf = Math.min(activeSurf, surfTabs.length - 1);
  layout(); pushState();
}
function injectSurfExtras(wc) {
  if (settings.darkReader) {
    wc.insertCSS('html{filter:invert(0.92) hue-rotate(180deg);background:#111} img,video{filter:invert(1) hue-rotate(180deg)}').catch(() => {});
  }
  if (settings.cookieDismiss) {
    wc.executeJavaScript(`(() => { const sels=['#onetrust-accept-btn-handler','.cookie-accept','[data-testid="cookie-accept"]'];
      for (const s of sels) { const el=document.querySelector(s); if (el) { el.click(); return; } }
      const btn=[...document.querySelectorAll('button')].find(b=>/^(accept|agree|got it|ok)$/i.test(b.textContent.trim()));
      if (btn) btn.click(); })()`).catch(() => {});
  }
}
function setMode(next) {
  mode = next === 'surf' ? 'surf' : 'muse';
  if (mode === 'surf' && !surfTabs.length) openSurfTab('https://www.google.com', false);
  layout(); pushState();
}

// ---- Sessions: permissions, adblock, downloads ----------------------------
function setupSessions() {
  const chrome = session.defaultSession;
  chrome.setPermissionRequestHandler((_wc, permission, callback, details) => {
    // App chrome only: microphone for dictation. No camera, no location.
    callback(permission === 'media' && (!details.mediaTypes || details.mediaTypes.includes('audio')));
  });
  const surf = session.fromPartition(SURF_PARTITION);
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
  for (const partition of [...SLOTS.map((s) => s.partition), SURF_PARTITION]) {
    session.fromPartition(partition).on('will-download', (_e, item) => handleDownload(item));
  }
}
function handleDownload(item) {
  const quarantine = userFile('quarantine');
  fs.mkdirSync(quarantine, { recursive: true });
  const name = item.getFilename().replace(/[\\/:*?"<>|]/g, '_');
  const savePath = path.join(quarantine, name);
  item.setSavePath(savePath);
  const rec = { id: crypto.randomUUID(), name, path: savePath, state: 'downloading', received: 0, total: item.getTotalBytes(), dangerous: isDangerousDownload(name), sha256: '' };
  downloads = [rec, ...downloads].slice(0, 50);
  item.on('updated', () => { rec.received = item.getReceivedBytes(); pushState(); });
  item.once('done', (_e, state) => {
    rec.state = state === 'completed' ? 'quarantined' : state;
    if (state === 'completed') {
      try { rec.sha256 = crypto.createHash('sha256').update(fs.readFileSync(savePath)).digest('hex'); } catch {}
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

// ---- Window ----------------------------------------------------------------
function createWindow() {
  store = new SettingsStore(userFile('settings.json'));
  settings = store.load();
  mode = settings.mode; activeSlot = settings.activeSlot; allPage = settings.allPage || 0;
  lastSingleSlot = activeSlot === ALL_SLOT ? allPage * 3 : activeSlot;
  const saved = settings.window;
  win = new BrowserWindow({
    width: (saved && saved.width) || 1400, height: (saved && saved.height) || 900,
    x: saved && saved.x, y: saved && saved.y,
    minWidth: 900, minHeight: 620,
    title: 'Muse Number Three Plus Three',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true, backgroundColor: '#0b0b10',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Off-screen saved position (monitor unplugged) opens centered instead.
  const { screen } = require('electron');
  const b = win.getBounds();
  if (!screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width && b.x + b.width > d.bounds.x && b.y < d.bounds.y + d.bounds.height && b.y + b.height > d.bounds.y)) win.center();
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // chrome never navigates
  setupSessions();
  slotViews = SLOTS.map((slot) => {
    const view = new ViewClass({
      webPreferences: { partition: slot.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    addView(view);
    attachRouting(view.webContents, 'muse-slot');
    view.webContents.loadURL(MUSE_URL);
    return view;
  });
  // Crash restore: reopen Surf Fed tabs from last session.
  for (const t of settings.surfTabs.slice(0, 20)) openSurfTab(t.url, false);
  activeSurf = Math.min(settings.activeSurfTab || 0, Math.max(0, surfTabs.length - 1));
  layout();
  win.on('resize', () => { layout(); persistSoon(); });
  win.on('move', persistSoon);
  win.on('close', (e) => {
    if (settings.minimizeToTray && !app.isQuitting) { e.preventDefault(); win.hide(); }
  });
  win.webContents.once('did-finish-load', pushState);
  setupTray();
  try {
    globalShortcut.register('CommandOrControl+Alt+Space', () => {
      if (win.isMinimized() || !win.isVisible()) win.show();
      win.focus(); send('toggle-dictation');
    });
  } catch { logLine('global shortcut unavailable'); }
  if (settings.startOnLogin) app.setLoginItemSettings({ openAtLogin: true });
}
function setupTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'assets/tray.png'));
    tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets/icon.png')).resize({ width: 16, height: 16 }) : img);
    tray.setToolTip('Muse Number Three Plus Three');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show', click: () => { win.show(); win.focus(); } },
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
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('before-quit', () => {
  app.isQuitting = true;
  if (settings && settings.historyRetention === 'clear-on-close') store.save({ history: [] });
  if (sidecar) { try { sidecar.stdin.end(); sidecar.kill(); } catch {} }
  globalShortcut.unregisterAll();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else if (win) win.show(); });

// ---- IPC (sender validated: app chrome only) --------------------------------
function guard(event) { return win && event.sender === win.webContents; }
ipcMain.handle('get-state', (e) => guard(e) ? statePayload() : null);
ipcMain.on('set-mode', (e, m) => { if (guard(e)) setMode(m); });
ipcMain.on('switch-slot', (e, i) => {
  if (guard(e) && Number.isInteger(i) && i >= 0 && i <= ALL_SLOT) {
    activeSlot = i; if (i < ALL_SLOT) lastSingleSlot = i;
    mode = 'muse'; layout(); pushState();
  }
});
ipcMain.on('all-page', (e, delta) => {
  if (!guard(e)) return;
  allPage = Math.max(0, Math.min(1, allPage + (delta > 0 ? 1 : -1)));
  activeSlot = ALL_SLOT; mode = 'muse';
  if (lastSingleSlot < allPage * 3 || lastSingleSlot >= allPage * 3 + 3) lastSingleSlot = allPage * 3;
  layout(); pushState();
});
ipcMain.on('surf-new', (e, url) => { if (guard(e)) openSurfTab(url || 'https://www.google.com', true); });
ipcMain.on('surf-activate', (e, i) => { if (guard(e) && surfTabs[i]) { activeSurf = i; mode = 'surf'; layout(); pushState(); } });
ipcMain.on('surf-close', (e, i) => { if (guard(e)) closeSurfTab(i); });
ipcMain.on('surf-nav', (e, action) => {
  if (!guard(e)) return; const wc = activeWebContents(); if (!wc) return;
  if (action === 'back' && wc.canGoBack()) wc.goBack();
  if (action === 'forward' && wc.canGoForward()) wc.goForward();
  if (action === 'reload') wc.reload();
  if (action === 'home') openSurfTab('https://www.google.com', true);
});
ipcMain.handle('surf-go', (e, raw) => {
  if (!guard(e)) return { error: 'denied' };
  const r = normalizeInput(raw);
  if (!r) return {};
  if (r.blocked) return { error: r.reason };
  const t = surfTabs[activeSurf];
  if (mode === 'surf' && t) t.view.webContents.loadURL(r.url); else openSurfTab(r.url, true);
  return { url: r.url };
});
ipcMain.on('chrome-height', (e, h) => { if (guard(e)) { BOTTOM_H = Math.max(60, Math.min(320, Number(h) || 96)); layout(); } });
ipcMain.handle('save-settings', (e, patch) => {
  if (!guard(e)) return null;
  settings = store.save(patch || {});
  if ('startOnLogin' in (patch || {})) app.setLoginItemSettings({ openAtLogin: !!settings.startOnLogin });
  pushState(); return settings;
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
ipcMain.on('zoom', (e, delta) => { const wc = activeWebContents(); if (guard(e) && wc) wc.setZoomLevel(Math.max(-3, Math.min(3, wc.getZoomLevel() + delta))); });
ipcMain.on('reader', async (e) => {
  if (!guard(e)) return; const wc = activeWebContents(); if (!wc) return;
  const html = await wc.executeJavaScript(`(() => {
    const clone = document.cloneNode(true);
    clone.querySelectorAll('script,style,nav,header,footer,aside,iframe,form').forEach(n => n.remove());
    const paras = [...clone.querySelectorAll('p')].map(p => p.innerText.trim()).filter(t => t.length > 80);
    const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
    return '<title>' + esc(document.title) + '</title><h1>' + esc(document.title) + '</h1>' + paras.map(p => '<p>' + esc(p) + '</p>').join('');
  })()`).catch(() => '');
  if (!html) return send('notice', 'Reader view found no article text on this page.');
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>body{background:#101016;color:#e8e6df;font:19px/1.65 Georgia,serif;max-width:720px;margin:40px auto;padding:0 20px}h1{font-size:30px}</style></head><body>${html}</body></html>`;
  openSurfTab('data:text/html;charset=utf-8,' + encodeURIComponent(page), true);
});
ipcMain.on('download-open', (e, id) => {
  if (!guard(e)) return; const rec = downloads.find((d) => d.id === id);
  if (!rec || rec.state !== 'quarantined') return;
  if (rec.dangerous) {
    dialog.showMessageBox(win, { type: 'warning', buttons: ['Open anyway', 'Cancel'], defaultId: 1,
      message: `${rec.name} is a program file.`, detail: `SHA-256: ${rec.sha256}\nOnly open it if you trust where it came from.` })
      .then(({ response }) => { if (response === 0) shell.openPath(rec.path); });
  } else shell.openPath(rec.path);
});
ipcMain.on('download-folder', (e, id) => {
  if (!guard(e)) return; const rec = downloads.find((d) => d.id === id);
  if (rec) shell.showItemInFolder(rec.path);
});
ipcMain.handle('check-update', async (e) => {
  if (!guard(e)) return null;
  // Update feed is set once the repository exists. Until then, say so plainly.
  return { configured: false, version: app.getVersion(), message: 'Update check turns on when the release repository is live. This build updates by installing the newer version over it; logins and settings survive.' };
});
