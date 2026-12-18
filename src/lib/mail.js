'use strict';
// MuseAi-Mail inside Muse Number Three Plus Three — prototype module.
// Self-contained pure logic, no Electron imports, NOT yet wired into
// main.js/renderer. Wiring steps live in INTEGRATION-PLAN.md.
// Design rules carried from MuseAi-Mail v0.2.0 + the 2026-12-17 audit:
// - one persist: partition per sub-account, keyed by immutable UUID
// - human/botted separation is TOTAL (rail, picker, panes, stack)
// - forwarding-only and API-only entries are labelled, never fake inboxes
// - navigation allowlist has NO reverse parent-domain match (audit fix)
// - dark invert per account, default on, native-dark providers can opt out
const catalog = require('./mail-catalog.json');

const BOTTED_GROUP = 'ai-agents-botted';
const MAIL_MODES = ['single', 'split2', 'split3', 'stack'];
const MAX_LIVE_VIEWS = 3;
const LABEL_MAX = 24;
// Auth/SSO hosts a webmail login legitimately bounces through.
const AUTH_HOSTS = [
  'accounts.google.com', 'login.live.com', 'login.microsoftonline.com', 'login.yahoo.com',
  'appleid.apple.com', 'idmsa.apple.com', 'account.proton.me', 'login.aol.com',
  'passport.yandex.com', 'oauth.yandex.com', 'nid.naver.com', 'accounts.kakao.com',
  'ptlogin2.qq.com', 'ssl.ptlogin2.qq.com', 'reg.163.com', 'dl.reg.163.com',
  'auth.zoho.com', 'accounts.zoho.com', 'login.orange.fr', 'id.orange.fr',
];
// Providers with real native dark themes: invert would make them light.
const NATIVE_DARK_SERVICES = new Set(['proton', 'tuta', 'fastmail']);
// Sending-API dashboards with no human-openable inbox (honesty labels).
const API_ONLY_SERVICES = new Set(['resend', 'mailgun']);

function services() { return catalog.services; }
function serviceById(id, customServices) {
  return (customServices || []).find((s) => s.id === id)
    || catalog.services.find((s) => s.id === id) || null;
}
function isBottedService(service) {
  return !!service && (service.group === BOTTED_GROUP || service.group === 'disposable');
}
// Total separation: an account belongs to exactly one list, decided by its
// service group. Disposable/public inboxes live in BOTTED only.
function accountList(account, customServices) {
  const s = serviceById(account && account.serviceId, customServices);
  if (!s) return 'human';
  return isBottedService(s) ? 'botted' : 'human';
}
function visibleServices(mailList) {
  if (mailList === 'botted') {
    return catalog.services.filter((s) => isBottedService(s) || s.group === 'forwarding');
  }
  return catalog.services.filter((s) => !isBottedService(s));
}
function visibleAccounts(accounts, mailList, customServices) {
  return (accounts || []).filter((a) => accountList(a, customServices) === mailList);
}
function serviceBadge(service) {
  if (!service) return '';
  if (service.forwardingOnly || service.group === 'forwarding') return 'FORWARDING ONLY — NO MAILBOX';
  if (API_ONLY_SERVICES.has(service.id)) return 'SENDING API — NO INBOX';
  if (service.group === 'disposable') return 'PUBLIC INBOX — ANYONE CAN READ';
  if (service.group === BOTTED_GROUP) return 'BOTTED MAIL — AI AGENTS ONLY';
  return '';
}

function cleanLabel(label) {
  const v = String(label || '').trim().replace(/\s+/g, ' ');
  if (!v) throw new Error('label must not be empty');
  if (v.length > LABEL_MAX) throw new Error(`label max ${LABEL_MAX} chars`);
  return v;
}
// GM1 -> GM2: next free <initials><n> for this service.
function nextLabel(service, accounts) {
  const base = (service.initials || service.name.slice(0, 2)).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'M';
  const used = new Set((accounts || []).filter((a) => a.serviceId === service.id).map((a) => a.label.toUpperCase()));
  for (let n = 1; ; n++) { const c = `${base}${n}`; if (!used.has(c)) return c; }
}
function createAccount(service, accounts, uuid) {
  if (!service || !service.id) throw new Error('service required');
  if (!uuid) throw new Error('uuid required');
  return {
    id: uuid, serviceId: service.id, label: nextLabel(service, accounts),
    darkMode: !NATIVE_DARK_SERVICES.has(service.id),
    createdAt: new Date().toISOString(),
  };
}
function renameAccount(accounts, id, label) {
  const clean = cleanLabel(label);
  let found = false;
  const next = accounts.map((a) => { if (a.id === id) { found = true; return { ...a, label: clean }; } return a; });
  if (!found) throw new Error('account not found');
  return next;
}
// Partition naming inside 3+3 userData. Distinct prefix from muse/surf/
// social partitions; UUID-keyed so rename never logs out, delete wipes one.
function partitionFor(accountId) {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(accountId))) throw new Error('bad account id');
  return `persist:mail:${accountId}`;
}
function defaultAccounts(uuidFn) {
  return [
    { id: uuidFn(), serviceId: 'gmail', label: 'HUN', darkMode: true, createdAt: new Date().toISOString() },
    { id: uuidFn(), serviceId: 'gmail', label: 'TAT', darkMode: true, createdAt: new Date().toISOString() },
    { id: uuidFn(), serviceId: 'outlook', label: 'OL1', darkMode: true, createdAt: new Date().toISOString() },
  ];
}
function makeCustomService(name, url, uuid) {
  const cleanName = cleanLabel(name);
  let u; try { u = new URL(String(url || '').trim()); } catch { throw new Error('custom service URL is not valid'); }
  if (u.protocol !== 'https:') throw new Error('custom service URL must be https');
  if (serviceById(`custom-${uuid}`)) throw new Error('custom service id collision');
  const initials = cleanName.replace(/[^A-Za-z0-9 ]/g, '').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'CU';
  return {
    id: `custom-${uuid}`, name: cleanName, group: 'custom', webmailUrl: u.href, loginUrl: u.href,
    color: '#22d3ee', initials, forwardingOnly: false, notes: 'Custom service added by user',
    domains: [u.hostname], status: 'active', custom: true,
  };
}

// Navigation policy: https on the service's own hosts/subdomains or a known
// auth host stays in-pane. Everything else routes to Surf Fed (shared
// browsing) instead of escaping to the system browser, matching the 3+3
// Surf Fed rule. No reverse match: mail.google.com must not allow
// google.com, and gmail.com must not allow bare https://com/.
function hostMatches(host, domain) { return host === domain || host.endsWith(`.${domain}`); }
function serviceHosts(service) {
  const hosts = new Set();
  for (const u of [service && service.webmailUrl, service && service.loginUrl]) {
    try { if (u) hosts.add(new URL(u).hostname); } catch { /* ignore */ }
  }
  for (const d of (service && service.domains) || []) hosts.add(d);
  return [...hosts];
}
function classifyMailNavigation(url, service) {
  let u; try { u = new URL(url); } catch { return 'block'; }
  if (u.protocol === 'about:' && u.href === 'about:blank') return 'in-pane';
  if (u.protocol === 'mailto:') return 'mailto';
  if (u.protocol !== 'https:') return 'block';
  if (AUTH_HOSTS.some((h) => hostMatches(u.hostname, h))) return 'in-pane';
  if (serviceHosts(service).some((h) => hostMatches(u.hostname, h))) return 'in-pane';
  return 'surf-tab';
}
function permissionDecision(permission, requestingUrl, service) {
  if (permission !== 'notifications') return false;
  return classifyMailNavigation(requestingUrl, service) === 'in-pane';
}

// Gmail/Google refuse sign-in from UAs carrying Electron/app tokens.
// Strip them, keep the real Chromium version. Fragile by nature: never
// promise Gmail works until HUN/TAT sign-in is proven on his hardware.
function cleanUserAgent(ua) {
  return String(ua || '')
    .replace(/\s*[A-Za-z0-9._-]*Electron\/[\d.]+\s*/g, ' ')
    .replace(/\s*muse-number-three-plus-three\/[\d.]+\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ').trim();
}

// Same blue-tinted dark invert as standalone MuseAi-Mail v0.2.0.
const DARK_CSS = 'html{background:#07101f;filter:invert(0.92) hue-rotate(185deg) saturate(0.82) brightness(0.94)}'
  + 'img,video,canvas,picture,svg image{filter:invert(1) hue-rotate(180deg)}';

// Pane geometry inside the mail stage (stage = viewBounds minus rail).
function paneBounds(stage, mode, ratios) {
  const gap = 4;
  if (mode === 'split2') {
    const r = ratios && Number.isFinite(ratios[0]) ? Math.min(0.9, Math.max(0.1, ratios[0])) : 0.5;
    const w = Math.floor((stage.width - gap) * r);
    return [
      { x: stage.x, y: stage.y, width: w, height: stage.height },
      { x: stage.x + w + gap, y: stage.y, width: stage.width - w - gap, height: stage.height },
    ];
  }
  if (mode === 'split3') {
    const w = Math.floor((stage.width - gap * 2) / 3);
    return [0, 1, 2].map((i) => ({
      x: stage.x + i * (w + gap), y: stage.y,
      width: i === 2 ? stage.width - 2 * (w + gap) : w, height: stage.height,
    }));
  }
  return [{ ...stage }]; // single and stack-preview show one live pane
}

// Import accounts/settings exported from standalone MuseAi-Mail
// (its settings.json shape). Sessions do NOT migrate: partitions live in a
// different userData folder, so first open in 3+3 is a fresh sign-in per
// account. Labels, services, custom services, list, and layout carry over.
function importStandaloneSettings(raw, uuidFn) {
  if (!raw || typeof raw !== 'object') throw new Error('not a MuseAi-Mail settings export');
  const seen = new Set();
  const accounts = (Array.isArray(raw.accounts) ? raw.accounts : [])
    .filter((a) => a && a.serviceId && a.label)
    .map((a) => {
      let id = /^[A-Za-z0-9-]{8,64}$/.test(String(a.id || '')) ? String(a.id) : uuidFn();
      while (seen.has(id)) id = uuidFn();
      seen.add(id);
      return {
        id, serviceId: String(a.serviceId), label: cleanLabel(a.label),
        darkMode: a.darkMode !== false && !NATIVE_DARK_SERVICES.has(a.serviceId),
        createdAt: typeof a.createdAt === 'string' ? a.createdAt : new Date().toISOString(),
      };
    });
  const customServices = (Array.isArray(raw.customServices) ? raw.customServices : [])
    .filter((s) => s && s.id && /^https:\/\//.test(s.webmailUrl || '')
      && !catalog.services.some((c) => c.id === s.id));
  return {
    accounts: accounts.length ? accounts : defaultAccounts(uuidFn),
    customServices,
    mailList: raw.mailList === 'botted' ? 'botted' : 'human',
    mailMode: MAIL_MODES.includes(raw.mode) ? raw.mode : 'single',
    darkMode: raw.darkMode !== false,
    sessionsMigrated: false,
  };
}

// Settings block to embed under settings.mail in 3+3 settings sanitize.
function sanitizeMailSettings(raw, uuidFn) {
  const d = {
    accounts: defaultAccounts(uuidFn), customServices: [], mailList: 'human',
    mailMode: 'single', paneAccountIds: [], activePane: 0, ratios: [0.5, 0.5],
    darkMode: true, expandedServiceIds: ['gmail', 'outlook'],
  };
  if (!raw || typeof raw !== 'object') { d.paneAccountIds = d.accounts.slice(0, 3).map((a) => a.id); return d; }
  const imported = importStandaloneSettings(
    { accounts: raw.accounts, customServices: raw.customServices, mailList: raw.mailList, mode: raw.mailMode, darkMode: raw.darkMode },
    uuidFn,
  );
  const ids = new Set(imported.accounts.map((a) => a.id));
  let panes = Array.isArray(raw.paneAccountIds) ? raw.paneAccountIds.filter((id) => ids.has(id)) : [];
  if (!panes.length) panes = imported.accounts.slice(0, 3).map((a) => a.id);
  return {
    accounts: imported.accounts,
    customServices: imported.customServices,
    mailList: imported.mailList,
    mailMode: imported.mailMode,
    paneAccountIds: panes.slice(0, MAX_LIVE_VIEWS),
    activePane: Number.isInteger(raw.activePane) ? Math.min(Math.max(raw.activePane, 0), 2) : 0,
    ratios: Array.isArray(raw.ratios) && raw.ratios.length === 2
      && raw.ratios.every((r) => Number.isFinite(r) && r > 0.1 && r < 0.9) ? raw.ratios : [0.5, 0.5],
    darkMode: imported.darkMode,
    expandedServiceIds: Array.isArray(raw.expandedServiceIds)
      ? raw.expandedServiceIds.filter((x) => typeof x === 'string').slice(0, 100) : d.expandedServiceIds,
  };
}

module.exports = {
  BOTTED_GROUP, MAIL_MODES, MAX_LIVE_VIEWS, AUTH_HOSTS, DARK_CSS,
  services, serviceById, isBottedService, accountList,
  visibleServices, visibleAccounts, serviceBadge,
  cleanLabel, nextLabel, createAccount, renameAccount, partitionFor,
  defaultAccounts, makeCustomService,
  hostMatches, serviceHosts, classifyMailNavigation, permissionDecision,
  cleanUserAgent, paneBounds, importStandaloneSettings, sanitizeMailSettings,
};
