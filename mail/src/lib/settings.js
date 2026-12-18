'use strict';
const fs = require('fs');
const path = require('path');
const policy = require('./policy');
const MODES = ['single', 'split2', 'split3', 'stack', 'surf'];
const THEMES = ['blue', 'violet', 'teal', 'sunset'];
const ACCOUNT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
function defaultSettings(accounts) {
  return {
    version: 1, accounts: accounts || [], customServices: [], mode: 'single',
    paneAccountIds: (accounts || []).slice(0, 3).map((a) => a.id),
    activePane: 0, ratios: [0.5, 0.5], expandedServiceIds: ['gmail', 'outlook'],
    minimizeToTray: true, darkMode: true, theme: 'blue', mailList: 'human',
    surfUrl: 'https://www.fedpromptly.com/',
  };
}
function cleanAccount(a) {
  if (!a || typeof a !== 'object') return null;
  if (!ACCOUNT_ID_RE.test(String(a.id || ''))) return null;
  if (typeof a.serviceId !== 'string' || !a.serviceId || a.serviceId.length > 80) return null;
  const label = String(a.label || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!label) return null;
  const out = { id: a.id, serviceId: a.serviceId, label };
  if (typeof a.createdAt === 'string') out.createdAt = a.createdAt;
  // Per-account dark override: true/false wins, absent = follow global.
  if (a.darkMode === true || a.darkMode === false) out.darkMode = a.darkMode;
  return out;
}
function cleanCustomService(s, knownServiceIds) {
  if (!s || typeof s !== 'object') return null;
  if (typeof s.id !== 'string' || !s.id.startsWith('custom-') || s.id.length > 80) return null;
  if (knownServiceIds && knownServiceIds.has(s.id)) return null; // never shadow catalog
  let u; try { u = new URL(String(s.webmailUrl || '')); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const name = String(s.name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!name) return null;
  return {
    id: s.id, name, group: 'custom', webmailUrl: u.href, loginUrl: u.href,
    color: typeof s.color === 'string' ? s.color.slice(0, 16) : '#22d3ee',
    initials: String(s.initials || 'CU').slice(0, 2).toUpperCase(),
    forwardingOnly: false, notes: 'Custom service added by user',
    domains: [u.hostname], status: 'active', custom: true,
  };
}
function dedupeById(list) {
  const seen = new Set(); const out = [];
  for (const item of list) { if (seen.has(item.id)) continue; seen.add(item.id); out.push(item); }
  return out;
}
function normalizeSettings(raw, fallbackAccounts, knownServiceIds) {
  const d = defaultSettings(fallbackAccounts);
  if (!raw || typeof raw !== 'object') return d;
  let accounts = Array.isArray(raw.accounts)
    ? dedupeById(raw.accounts.map(cleanAccount).filter(Boolean)) : [];
  if (!accounts.length) accounts = d.accounts;
  const ids = new Set(accounts.map((a) => a.id));
  let panes = Array.isArray(raw.paneAccountIds)
    ? [...new Set(raw.paneAccountIds.filter((id) => ids.has(id)))] : [];
  if (!panes.length) panes = accounts.slice(0, 3).map((a) => a.id);
  const ratios = Array.isArray(raw.ratios) && raw.ratios.length === 2
    && raw.ratios.every((r) => Number.isFinite(r) && r > 0.1 && r < 0.9) ? raw.ratios : d.ratios;
  const customServices = Array.isArray(raw.customServices)
    ? dedupeById(raw.customServices.map((s) => cleanCustomService(s, knownServiceIds)).filter(Boolean)) : [];
  const surfUrl = policy.persistableUrl(raw.surfUrl) || d.surfUrl;
  return {
    version: 1, accounts, customServices,
    mode: MODES.includes(raw.mode) ? raw.mode : 'single',
    paneAccountIds: panes.slice(0, 3),
    activePane: Number.isInteger(raw.activePane) ? Math.min(Math.max(raw.activePane, 0), 2) : 0,
    ratios,
    expandedServiceIds: Array.isArray(raw.expandedServiceIds)
      ? [...new Set(raw.expandedServiceIds.filter((x) => typeof x === 'string'))].slice(0, 200)
      : d.expandedServiceIds,
    minimizeToTray: raw.minimizeToTray !== false,
    darkMode: raw.darkMode !== false,
    theme: THEMES.includes(raw.theme) ? raw.theme : 'blue',
    mailList: raw.mailList === 'botted' ? 'botted' : 'human',
    surfUrl,
  };
}
function loadSettings(file, fallbackAccounts, knownServiceIds) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch { return defaultSettings(fallbackAccounts); } // first run, no file yet
  try { return normalizeSettings(JSON.parse(text), fallbackAccounts, knownServiceIds); }
  catch {
    // Corrupt settings: preserve the evidence as .bak, never silently
    // overwrite the only copy of the account list.
    try { fs.copyFileSync(file, `${file}.bak`); } catch { /* best effort */ }
    return defaultSettings(fallbackAccounts);
  }
}
// Atomic: back up previous valid file to .bak, write temp, fsync, rename.
function saveSettings(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.copyFileSync(file, `${file}.bak`);
  } catch { /* no previous valid file to back up */ }
  const tmp = `${file}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, JSON.stringify(settings, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* Windows */ }
}
module.exports = { MODES, THEMES, ACCOUNT_ID_RE, defaultSettings, normalizeSettings, loadSettings, saveSettings };
