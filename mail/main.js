'use strict';
// MuseAi-Mail inside Muse Number Three Plus Three (Mail mode).
// Vendored from MuseAiBot/MuseAi-Mail desktop, adapted: mail chrome is a
// view inside the main window, account panes layer above it, external
// links open in Surf Fed (strict in-app rule), settings live beside the
// main app settings. Standalone MuseAi-Mail remains its own app.
let app, BrowserWindow, ViewClass, ipcMain, session, nativeTheme, dialog;
let getWin, addView, openSurf, userDataDir, downloadsDir, onUnread;
const path = require('path'); const fs = require('fs'); const crypto = require('crypto');
const catalogLib = require('./src/lib/catalog');
const accountsLib = require('./src/lib/accounts');
const settingsLib = require('./src/lib/settings');
const policy = require('./src/lib/policy');
const layoutLib = require('./src/lib/layout');
const unreadLib = require('./src/lib/unread');

// src/catalog.json is a copy of ../services.json — re-copy when the catalog changes.
// tests/core.test.js asserts the copy is identical and every service has an icon.
const catalogServices = catalogLib.validateCatalog(JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'catalog.json'), 'utf8')));
const catalogIds = new Set(catalogServices.map((s) => s.id));

let chromeView = null; let settings = null; let chromeBounds = { x: 0, y: 0, width: 0, height: 0 }; let mailVisible = false;
const views = new Map(); // accountId -> {view, lastUsed, hideTimer, reloadTried}
const unreadByAccount = {};
const paneErrors = {}; const liveUrls = {}; // accountId -> {code, description, url, at}
const recentDownloads = []; // newest first, capped
const SURF_ID = 'surf-fed-instance';
const surfAccount = { id: SURF_ID, serviceId: 'surf-fed', label: 'Surf Fed' };
const surfService = { id: 'surf-fed', name: 'Surf Fed', webmailUrl: 'https://www.fedpromptly.com/', color: '#2563eb', initials: 'SF', domains: [] };
const HIDE_GRACE_MS = 60000;
// Dark mode for every instance: invert the white webmail, flip media back.
// Blue-tinted so it matches the app instead of a flat grey invert.
const DARK_CSS = `
html { background: #07101f !important; filter: invert(0.92) hue-rotate(185deg) saturate(0.82) brightness(0.94) !important; }
img, video, canvas, picture, svg image { filter: invert(1) hue-rotate(180deg) !important; }
`;
const darkCssKeys = new Map();
function accountById(id) {
  if (id === SURF_ID) return surfAccount;
  return settings ? settings.accounts.find((a) => a.id === id) : null;
}
function darkFor(accountId) {
  return accountsLib.effectiveDarkMode(accountById(accountId), settings && settings.darkMode);
}
async function applyDark(accountId, wc) {
  try {
    const old = darkCssKeys.get(accountId);
    if (old) { await wc.removeInsertedCSS(old); darkCssKeys.delete(accountId); }
    if (darkFor(accountId)) darkCssKeys.set(accountId, await wc.insertCSS(DARK_CSS));
  } catch { darkCssKeys.delete(accountId); /* page navigating; dom-ready reapplies */ }
}
const sessionsReady = new Set();

function settingsFile() { return path.join(userDataDir, 'museai-mail-settings.json'); }
function allServices() { return [...catalogServices, ...settings.customServices]; }
function serviceOf(account) { if (account.id === SURF_ID) return surfService; return catalogLib.byId(allServices()).get(account.serviceId); }
function publicState() {
  return {
    version: app.getVersion(), services: allServices(), accounts: settings.accounts,
    mode: settings.mode, paneAccountIds: settings.paneAccountIds, activePane: settings.activePane,
    ratios: settings.ratios, expandedServiceIds: settings.expandedServiceIds,
    unread: { ...unreadByAccount }, liveAccountIds: [...views.keys()],
    darkMode: settings.darkMode, theme: settings.theme, mailList: settings.mailList, surfUrl: settings.surfUrl, surfId: SURF_ID,
    paneErrors: { ...paneErrors }, errors: { ...paneErrors }, liveUrls: { ...liveUrls }, recentDownloads: recentDownloads.slice(0, 10),
  };
}
function pushState() {
  if (chromeView && !chromeView.webContents.isDestroyed()) chromeView.webContents.send('mail:state:changed', publicState());
  updateTray();
}
function persistAndPush() {
  settingsLib.saveSettings(settingsFile(), settings);
  pushState();
}
function updateTray() {
  const total = unreadLib.totalUnread(unreadByAccount);
  if (onUnread) onUnread(total);
  try { if (app.setBadgeCount) app.setBadgeCount(total); } catch { /* unsupported */ }
}
// Plain Chrome UA: strip the Electron and app-name tokens Google's embedded
// sign-in refusal keys on. Derived from the real Chromium version at runtime.
function chromeUserAgent() {
  return app.userAgentFallback
    .replace(/\sElectron\/[\d.]+/i, '')
    .replace(new RegExp(`\\s${app.getName().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/[\\d.]+`, 'i'), '')
    .replace(/\s{2,}/g, ' ').trim();
}
function openExternalHttps(url) {
  // Strict in-app rule: mail links open in Surf Fed, never the system browser.
  if (policy.isHttpsExternalUrl(url)) { openSurf(url); return true; }
  return false;
}

function prepareSession(account) {
  const partition = accountsLib.partitionFor(account.id);
  const ses = session.fromPartition(partition);
  if (sessionsReady.has(partition)) return ses;
  sessionsReady.add(partition);
  const accountId = account.id;
  const svcNow = () => { const a = accountById(accountId); return a ? serviceOf(a) : null; };
  ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(policy.permissionDecision(permission, details && details.requestingUrl, svcNow()));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return policy.permissionDecision(permission, requestingOrigin, svcNow());
  });
  ses.on('will-download', async (_e, item) => {
    const filename = policy.sanitizeDownloadName(item.getFilename());
    if (policy.isExecutableDownload(filename)) {
      try { item.pause(); } catch { /* noop */ }
      const mainWin = getWin();
      const choice = mainWin && !mainWin.isDestroyed()
        ? await dialog.showMessageBox(mainWin, {
          type: 'warning', buttons: ['Cancel download', 'Save anyway'], defaultId: 0, cancelId: 0,
          title: 'Executable download', message: `Save executable file "${filename}"?`,
          detail: 'Mail attachments that run programs are a common malware route. Only save this if you expected it.',
        })
        : { response: 0 };
      if (choice.response !== 1) { item.cancel(); return; }
      try { item.resume(); } catch { /* noop */ }
    }
    const dir = path.join(downloadsDir, 'MuseAi-Mail');
    fs.mkdirSync(dir, { recursive: true });
    const savePath = path.join(dir, policy.uniqueDownloadName(dir, filename, (p) => fs.existsSync(p)));
    item.setSavePath(savePath);
    item.once('done', (_ev, state) => {
      const record = { accountId, filename: path.basename(savePath), path: savePath, state, at: new Date().toISOString() };
      recentDownloads.unshift(record); recentDownloads.length = Math.min(recentDownloads.length, 20);
      if (chromeView && !chromeView.webContents.isDestroyed()) chromeView.webContents.send('mail:download:done', record);
      pushState();
    });
  });
  return ses;
}

function setPaneError(accountId, error) {
  if (error) paneErrors[accountId] = error; else delete paneErrors[accountId];
  if (chromeView && !chromeView.webContents.isDestroyed()) chromeView.webContents.send('mail:pane:error', { accountId, error: error || null });
  pushState();
}
function guardNavigation(wc, account) {
  const svc = () => serviceOf(account);
  const allowed = (url) => account.id === SURF_ID ? policy.isHttpsExternalUrl(url) || url === 'about:blank' : policy.isAllowedNavigation(url, svc());
  const block = (e, url) => { e.preventDefault(); openExternalHttps(url); };
  wc.on('will-navigate', (e, url) => { if (!allowed(url)) block(e, url); });
  wc.on('will-redirect', (e, url) => { if (!allowed(url)) block(e, url); });
  wc.on('will-frame-navigate', (e, url, isMainFrame) => {
    if (isMainFrame) { if (!allowed(url)) block(e, url); }
    else if (!policy.isHttpsExternalUrl(url) && url !== 'about:blank') e.preventDefault();
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (allowed(url)) openPopupWindow(account, url); // auth popups keep opener flow, inbox stays put
    else openExternalHttps(url);
    return { action: 'deny' };
  });
  wc.on('dom-ready', () => applyDark(account.id, wc));
  const onNavigate = (_e, url) => {
    if (url && liveUrls[account.id] !== url) { liveUrls[account.id] = url; pushState(); }
    if (paneErrors[account.id]) setPaneError(account.id, null);
    if (account.id === SURF_ID) {
      const clean = policy.persistableUrl(url); // never persist query strings
      if (clean && clean !== settings.surfUrl) { settings.surfUrl = clean; persistAndPush(); }
    }
  };
  wc.on('did-navigate', onNavigate);
  wc.on('did-navigate-in-page', onNavigate);
  wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = aborted, normal on redirects
    setPaneError(account.id, { code: errorCode, description: errorDescription, url: validatedURL, at: new Date().toISOString() });
  });
  wc.on('render-process-gone', (_e, details) => {
    setPaneError(account.id, { code: 'renderer-gone', description: `Pane crashed (${details && details.reason || 'unknown'})`, url: wc.getURL(), at: new Date().toISOString() });
    const entry = views.get(account.id);
    if (entry && !entry.reloadTried) { entry.reloadTried = true; setTimeout(() => { try { wc.reload(); } catch { /* gone */ } }, 1000); }
  });
  wc.on('page-title-updated', (_e, title) => {
    const n = unreadLib.parseUnread(title);
    if (unreadByAccount[account.id] !== n) { unreadByAccount[account.id] = n; pushState(); }
  });
  attachShortcuts(wc);
}
function openPopupWindow(account, url) {
  prepareSession(account);
  const popup = new BrowserWindow({
    width: 900, height: 700, parent: getWin() || undefined, backgroundColor: '#07101f',
    title: `${account.label || 'MuseAi-Mail'} — sign-in`, autoHideMenuBar: true,
    webPreferences: {
      partition: accountsLib.partitionFor(account.id),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
    },
  });
  popup.webContents.setUserAgent(chromeUserAgent());
  guardNavigation(popup.webContents, account);
  popup.loadURL(url);
  return popup;
}
function attachShortcuts(wc) {
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return;
    const key = String(input.key || '').toLowerCase();
    let payload = null;
    if (/^[1-9]$/.test(key)) payload = { action: 'switch-account', index: Number(key) - 1 };
    else if (key === 'k') payload = { action: 'command-palette' };
    else if (key === 'tab') payload = { action: input.shift ? 'cycle-pane-back' : 'cycle-pane' };
    else if (key === 'b') payload = { action: 'toggle-botted' };
    else if (key === 'd') payload = { action: 'toggle-dark' };
    else if (key === 't') payload = { action: 'surf-fed' };
    if (payload) {
      e.preventDefault();
      if (chromeView && !chromeView.webContents.isDestroyed()) chromeView.webContents.send('mail:shortcut', payload);
    }
  });
}

function ensureView(account) {
  const existing = views.get(account.id);
  if (existing) {
    existing.lastUsed = Date.now();
    if (existing.hideTimer) { clearTimeout(existing.hideTimer); existing.hideTimer = null; }
    try { existing.view.webContents.setAudioMuted(false); } catch { /* gone */ }
    return existing.view;
  }
  prepareSession(account);
  const view = new ViewClass({
    webPreferences: {
      partition: accountsLib.partitionFor(account.id),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
    },
  });
  view.webContents.setUserAgent(chromeUserAgent());
  guardNavigation(view.webContents, account);
  const svc = serviceOf(account);
  view.webContents.setBackgroundColor('#07101f');
  view.webContents.loadURL(account.id === SURF_ID ? settings.surfUrl : (svc ? svc.webmailUrl : 'about:blank'));
  views.set(account.id, { view, lastUsed: Date.now(), hideTimer: null, reloadTried: false });
  return view;
}
function hibernate(accountId) {
  const entry = views.get(accountId);
  if (!entry) return;
  if (entry.hideTimer) clearTimeout(entry.hideTimer);
  try { const w = getWin(); if (w) w.contentView.removeChildView(entry.view); } catch { /* already removed */ }
  try { entry.view.webContents.close(); } catch { /* gone */ }
  darkCssKeys.delete(accountId);
  views.delete(accountId);
}
// rects: [{accountId,x,y,width,height}] from renderer pane placeholders, max 3 live (LRU).
function applyLayout(rects) {
  const win = getWin();
  if (!win || win.isDestroyed() || !mailVisible) return;
  const wanted = rects.slice(0, layoutLib.MAX_LIVE_VIEWS);
  const keep = wanted.map((r) => r.accountId);
  const oldestFirst = [...views.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed).map(([id]) => id);
  for (const id of layoutLib.evictions(oldestFirst, keep)) hibernate(id);
  for (const [id, entry] of [...views.entries()]) if (!keep.includes(id)) {
    try { win.contentView.removeChildView(entry.view); } catch { /* noop */ } if (entry.view.setVisible) entry.view.setVisible(false);
    try { entry.view.webContents.setAudioMuted(true); } catch { /* gone */ }
    if (!entry.hideTimer) entry.hideTimer = setTimeout(() => hibernate(id), HIDE_GRACE_MS);
  }
  for (const rect of wanted) {
    const account = accountById(rect.accountId);
    if (!account) continue;
    const view = ensureView(account);
    if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
    view.setBounds({ x: chromeBounds.x + Math.round(rect.x), y: chromeBounds.y + Math.round(rect.y), width: Math.max(0, Math.round(rect.width)), height: Math.max(0, Math.round(rect.height)) }); if (view.setVisible) view.setVisible(true);
    views.get(account.id).lastUsed = Date.now();
  }
}

// --- IPC: sender must be our chrome window; args validated per handler. ---
function guardSender(e) { if (!chromeView || e.sender.id !== chromeView.webContents.id) throw new Error('untrusted sender'); }
function str(v, max = 200) { if (typeof v !== 'string' || v.length > max) throw new Error('bad string arg'); return v; }
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function registerIpc() {
  ipcMain.handle('mail:state:get', (e) => { guardSender(e); return publicState(); });
  ipcMain.handle('mail:account:add', (e, serviceId) => {
    guardSender(e); str(serviceId, 80);
    const svc = catalogLib.byId(allServices()).get(serviceId);
    if (!svc) throw new Error('unknown service');
    const account = accountsLib.createAccount(svc, settings.accounts, crypto.randomUUID());
    settings.accounts.push(account);
    if (!settings.expandedServiceIds.includes(serviceId)) settings.expandedServiceIds.push(serviceId);
    settings.paneAccountIds[settings.activePane] = account.id;
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:account:rename', (e, id, label) => {
    guardSender(e); str(id, 80); str(label, 100);
    settings.accounts = accountsLib.renameAccount(settings.accounts, id, label);
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:account:setDarkMode', (e, id, value) => {
    guardSender(e); str(id, 80);
    if (value !== true && value !== false && value !== null) throw new Error('bad darkMode value');
    settings.accounts = accountsLib.setAccountDarkMode(settings.accounts, id, value);
    const entry = views.get(id);
    if (entry) applyDark(id, entry.view.webContents);
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:account:delete', async (e, id) => {
    guardSender(e); str(id, 80);
    const account = settings.accounts.find((a) => a.id === id);
    if (!account) throw new Error('account not found');
    hibernate(id);
    settings.accounts = settings.accounts.filter((a) => a.id !== id);
    settings.paneAccountIds = settings.paneAccountIds.filter((x) => x !== id);
    if (!settings.paneAccountIds.length && settings.accounts.length) settings.paneAccountIds = [settings.accounts[0].id];
    delete unreadByAccount[id]; delete paneErrors[id];
    const partition = accountsLib.partitionFor(id);
    const ses = session.fromPartition(partition); // wipe its isolated session
    await ses.clearStorageData(); await ses.clearCache();
    try { await ses.clearAuthCache(); } catch { /* unsupported */ }
    sessionsReady.delete(partition);
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:service:addCustom', (e, name, url) => {
    guardSender(e); str(name, 100); str(url, 500);
    const svc = accountsLib.makeCustomService(name, url, crypto.randomUUID().slice(0, 8));
    settings.customServices.push(svc);
    const account = accountsLib.createAccount(svc, settings.accounts, crypto.randomUUID());
    settings.accounts.push(account); settings.expandedServiceIds.push(svc.id);
    settings.paneAccountIds[settings.activePane] = account.id;
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:ui:set', (e, patch) => {
    guardSender(e);
    if (!patch || typeof patch !== 'object') throw new Error('bad patch');
    if (patch.mode !== undefined) {
      if (!settingsLib.MODES.includes(patch.mode)) throw new Error('bad mode');
      settings.mode = patch.mode;
    }
    if (patch.paneAccountIds !== undefined) {
      if (!Array.isArray(patch.paneAccountIds) || patch.paneAccountIds.length > 3) throw new Error('bad panes');
      const ids = new Set(settings.accounts.map((a) => a.id));
      settings.paneAccountIds = [...new Set(patch.paneAccountIds.filter((id) => ids.has(id)))];
    }
    if (patch.activePane !== undefined) settings.activePane = Math.min(2, Math.max(0, Number(patch.activePane) || 0));
    if (patch.ratios !== undefined) {
      if (!Array.isArray(patch.ratios) || patch.ratios.length !== 2) throw new Error('bad ratios');
      settings.ratios = patch.ratios.map((r) => layoutLib.clampRatio(r));
    }
    if (patch.expandedServiceIds !== undefined) {
      if (!Array.isArray(patch.expandedServiceIds)) throw new Error('bad expanded');
      settings.expandedServiceIds = [...new Set(patch.expandedServiceIds.filter((x) => typeof x === 'string'))].slice(0, 200);
    }
    if (patch.darkMode !== undefined) {
      settings.darkMode = patch.darkMode === true;
      nativeTheme.themeSource = settings.darkMode ? 'dark' : 'system';
      for (const [id, entry] of views) applyDark(id, entry.view.webContents);
    }
    if (patch.mailList !== undefined) {
      if (!['human', 'botted'].includes(patch.mailList)) throw new Error('bad mailList');
      settings.mailList = patch.mailList;
    }
    if (patch.theme !== undefined) {
      if (!settingsLib.THEMES.includes(patch.theme)) throw new Error('bad theme');
      settings.theme = patch.theme;
    }
    if (patch.surfUrl !== undefined) {
      const url = policy.normalizeSurfInput(str(patch.surfUrl, 2000)); // https-only
      settings.surfUrl = policy.persistableUrl(url) || settings.surfUrl; // no query persisted
      const entry = views.get(SURF_ID);
      if (entry) entry.view.webContents.loadURL(url);
    }
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:view:layout', (e, rects) => {
    guardSender(e);
    if (!Array.isArray(rects) || rects.length > 3) throw new Error('bad layout');
    for (const r of rects) {
      str(r.accountId, 80);
      for (const k of ['x', 'y', 'width', 'height']) if (!Number.isFinite(r[k]) || r[k] < 0 || r[k] > 10000) throw new Error('bad rect');
    }
    applyLayout(rects); return true;
  });
  ipcMain.handle('mail:view:action', (e, accountId, action) => {
    guardSender(e); str(accountId, 80); str(action, 20);
    const entry = views.get(accountId);
    const account = accountById(accountId);
    if (!account) throw new Error('account not found');
    if (action === 'external') {
      if (entry) return openExternalHttps(entry.view.webContents.getURL());
      const s = serviceOf(account); return s ? openExternalHttps(s.webmailUrl) : false;
    }
    if (!entry) return false;
    const wc = entry.view.webContents;
    if (action === 'reload') { entry.reloadTried = false; wc.reload(); }
    else if (action === 'back' && wc.canGoBack()) wc.goBack();
    else if (action === 'forward' && wc.canGoForward()) wc.goForward();
    else if (action === 'home') { const s = serviceOf(account); if (s) wc.loadURL(accountId === SURF_ID ? 'https://www.fedpromptly.com/' : s.webmailUrl); }
    else return false;
    return true;
  });
  ipcMain.handle('mail:surf:clearSession', async (e) => {
    guardSender(e);
    hibernate(SURF_ID);
    const partition = accountsLib.partitionFor(SURF_ID);
    const ses = session.fromPartition(partition);
    await ses.clearStorageData(); await ses.clearCache();
    try { await ses.clearAuthCache(); } catch { /* unsupported */ }
    sessionsReady.delete(partition);
    settings.surfUrl = 'https://www.fedpromptly.com/';
    persistAndPush(); return publicState();
  });
  ipcMain.handle('mail:app:openExternal', (e, url) => {
    guardSender(e); str(url, 2000);
    return openExternalHttps(url);
  });
  // Update check only: report the latest GitHub release, never auto-install.
  ipcMain.handle('mail:update:check', async (e) => {
    guardSender(e);
    const current = app.getVersion();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch('https://api.github.com/repos/MuseAiBot/MuseAi-Mail/releases/latest', {
        headers: { 'User-Agent': 'MuseAi-Mail', Accept: 'application/vnd.github+json' },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`update check failed: HTTP ${res.status}`);
      const rel = await res.json();
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      return {
        current, latest, updateAvailable: !!latest && compareVersions(latest, current) > 0,
        name: rel.name || rel.tag_name || '', url: rel.html_url || '',
        publishedAt: rel.published_at || null,
        assets: Array.isArray(rel.assets) ? rel.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size })) : [],
      };
    } catch (err) { return { current, latest: '', updateAvailable: false, error: String(err && err.message || err) }; } finally { clearTimeout(timer); }
  });
}


function ensureChromeView() {
  if (chromeView) return chromeView;
  chromeView = new ViewClass({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
      backgroundThrottling: false,
    },
  });
  addView(chromeView);
  chromeView.webContents.on('will-navigate', (e) => e.preventDefault());
  chromeView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  attachShortcuts(chromeView.webContents);
  chromeView.webContents.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return chromeView;
}
function layoutMail(bounds, visible) {
  mailVisible = !!visible;
  chromeBounds = bounds;
  const view = ensureChromeView();
  const hidden = { x: 0, y: 0, width: 0, height: 0 };
  view.setBounds(visible ? bounds : hidden);
  if (view.setVisible) view.setVisible(!!visible);
  if (!visible) {
    for (const entry of views.values()) {
      entry.view.setBounds(hidden);
      if (entry.view.setVisible) entry.view.setVisible(false);
    }
  } else {
    // Ask the mail renderer to re-send pane rects for the new bounds.
    try { view.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))", true).catch(() => {}); } catch {}
    pushState();
  }
}
function initMail(deps) {
  ({ app, BrowserWindow, ipcMain, session, nativeTheme, dialog, getWin, addView, openSurf, userDataDir, downloadsDir, onUnread } = deps);
  ViewClass = deps.ViewClass;
  const file = settingsFile();
  let corrupt = false;
  try { if (fs.existsSync(file)) JSON.parse(fs.readFileSync(file, 'utf8')); } catch { corrupt = true; }
  settings = settingsLib.loadSettings(file, accountsLib.defaultAccounts(() => crypto.randomUUID()), catalogIds);
  if (!corrupt) settingsLib.saveSettings(file, settings);
  registerIpc();
  return {
    layoutMail,
    unreadTotal: () => unreadLib.totalUnread(unreadByAccount),
    activeWebContents: () => {
      const id = settings && settings.paneAccountIds[settings.activePane];
      const entry = id && views.get(id);
      return entry ? entry.view.webContents : (chromeView && chromeView.webContents);
    },
  };
}
module.exports = { initMail };
