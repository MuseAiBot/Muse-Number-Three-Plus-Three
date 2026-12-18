'use strict';
const path = require('path');

// Auth / SSO hosts, scoped per service. A Google sign-in host is only allowed
// inside a Google pane, never inside every pane. Services not listed here may
// still reach their own webmail/login hosts (see serviceWebHosts).
const AUTH_HOSTS_BY_SERVICE = {
  gmail: ['accounts.google.com', 'myaccount.google.com'],
  outlook: ['login.live.com', 'login.microsoftonline.com', 'account.microsoft.com', 'outlook.office.com', 'outlook.office365.com'],
  yahoo: ['login.yahoo.com'],
  cox: ['login.yahoo.com'],
  att: ['signin.att.com', 'login.yahoo.com'],
  icloud: ['appleid.apple.com', 'idmsa.apple.com'],
  'icloud-hide': ['appleid.apple.com', 'idmsa.apple.com'],
  aol: ['login.aol.com'],
  proton: ['account.proton.me'],
  zoho: ['auth.zoho.com', 'accounts.zoho.com'],
  yandex: ['passport.yandex.com', 'oauth.yandex.com'],
  naver: ['nid.naver.com'],
  daum: ['accounts.kakao.com'],
  kakao: ['accounts.kakao.com'],
  qq: ['ptlogin2.qq.com', 'ssl.ptlogin2.qq.com'],
  'netease-163': ['reg.163.com', 'dl.reg.163.com'],
  orange: ['login.orange.fr', 'id.orange.fr'],
  'firefox-relay': ['accounts.firefox.com'],
  xfinity: ['login.xfinity.com'],
  sky: ['skyid.sky.com'],
  mailgun: ['login.mailgun.com'],
  resend: ['auth.resend.com'],
};
// Flat list kept for backwards compatibility / reference only. Navigation
// decisions use the scoped map above, not this list.
const AUTH_HOSTS = [...new Set(Object.values(AUTH_HOSTS_BY_SERVICE).flat())];

function isValidHostname(host) {
  const h = String(host || '').toLowerCase();
  // Must contain a dot: bare TLDs ("com") and single labels never match.
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h);
}
function hostMatches(host, domain) {
  const h = String(host || '').toLowerCase();
  const d = String(domain || '').toLowerCase();
  if (!isValidHostname(h) || !isValidHostname(d)) return false;
  return h === d || h.endsWith(`.${d}`);
}
// Web hosts are only the hosts of the service's webmail/login URLs.
// service.domains are EMAIL domains (gmail.com, yahoo.com, ...) and are
// deliberately NOT web hosts: allowing them let any subdomain of yahoo.com
// load inside a signed-in pane.
function serviceWebHosts(service) {
  const hosts = new Set();
  for (const u of [service && service.webmailUrl, service && service.loginUrl]) {
    try { if (u) { const h = new URL(u).hostname.toLowerCase(); if (isValidHostname(h)) hosts.add(h); } } catch { /* ignore */ }
  }
  return [...hosts];
}
// Backwards-compatible name; now returns web hosts only, not email domains.
function serviceHosts(service) { return serviceWebHosts(service); }
function authHostsFor(service) {
  if (!service || !service.id) return [];
  return AUTH_HOSTS_BY_SERVICE[service.id] || [];
}
// Allowed in-view: https on the service's own web hosts or its scoped auth
// hosts. No reverse parent-domain match: mail.google.com does not allow
// google.com, and nothing allows a bare TLD. Everything else is external.
function isAllowedNavigation(url, service) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol === 'about:' && u.href === 'about:blank') return true;
  if (u.protocol !== 'https:') return false;
  if (!isValidHostname(u.hostname)) return false;
  const allowed = [...serviceWebHosts(service), ...authHostsFor(service)];
  return allowed.some((h) => hostMatches(u.hostname, h));
}
// External opens are https-only. http, file:, and every other scheme are
// refused so a mail link can never downgrade or launch a local handler.
function isHttpsExternalUrl(url) {
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && isValidHostname(u.hostname);
}
function permissionDecision(permission, requestingUrl, service) {
  if (permission !== 'notifications') return false;
  // requestingUrl may be a full URL or a bare origin; both parse as URLs.
  return isAllowedNavigation(requestingUrl, service);
}

// --- Surf Fed input / persistence ---
// Address bar input -> https URL. http input is upgraded, bare domains get
// https://, anything else becomes a DuckDuckGo search.
function normalizeSurfInput(raw) {
  const v = String(raw || '').trim();
  if (!v) return 'https://www.fedpromptly.com/';
  if (/^https:\/\//i.test(v)) return v;
  if (/^http:\/\//i.test(v)) return 'https://' + v.slice('http://'.length);
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(v)) return 'https://' + v;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(v);
}
// What may be written to settings.json: origin + path only. Query strings and
// fragments can carry tokens and are never persisted.
function persistableUrl(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  return u.origin + u.pathname;
}

// --- Downloads ---
const EXECUTABLE_EXTS = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.pif', '.lnk', '.url',
  '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.jar',
  '.apk', '.dmg', '.pkg', '.deb', '.rpm', '.appimage', '.sh', '.run',
  '.html', '.htm', '.xhtml', '.svg',
]);
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_FILENAME = 180;
function isExecutableDownload(filename) {
  return EXECUTABLE_EXTS.has(path.extname(String(filename || '')).toLowerCase());
}
function sanitizeDownloadName(filename) {
  let safe = path.basename(String(filename || 'download'))
    .replace(/[<>:\"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!safe || safe === '.' || safe === '..') safe = 'download';
  let ext = path.extname(safe);
  if (ext.length > 16) ext = '';
  let stem = ext ? safe.slice(0, -ext.length) : safe;
  stem = stem.replace(/[. ]+$/g, '') || 'download';
  if (WINDOWS_RESERVED.test(stem)) stem = `_${stem}`;
  if (stem.length + ext.length > MAX_FILENAME) stem = stem.slice(0, MAX_FILENAME - ext.length).replace(/[. ]+$/g, '') || 'download';
  return stem + ext;
}
function uniqueDownloadName(dir, filename, existsFn) {
  const safe = sanitizeDownloadName(filename);
  const ext = path.extname(safe); const stem = ext ? safe.slice(0, -ext.length) : safe;
  let candidate = safe;
  for (let n = 1; existsFn(path.join(dir, candidate)); n++) {
    const suffix = ` (${n})`;
    const room = MAX_FILENAME - ext.length - suffix.length;
    candidate = `${stem.slice(0, Math.max(1, room))}${suffix}${ext}`;
  }
  return candidate;
}
module.exports = {
  AUTH_HOSTS, AUTH_HOSTS_BY_SERVICE, isValidHostname, hostMatches,
  serviceHosts, serviceWebHosts, authHostsFor, isAllowedNavigation,
  isHttpsExternalUrl, permissionDecision, normalizeSurfInput, persistableUrl,
  EXECUTABLE_EXTS, isExecutableDownload, sanitizeDownloadName, uniqueDownloadName,
};
