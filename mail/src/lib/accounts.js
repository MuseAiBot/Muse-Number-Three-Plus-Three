'use strict';
const LABEL_MAX = 24;
function cleanLabel(label) {
  const v = String(label || '').trim().replace(/\s+/g, ' ');
  if (!v) throw new Error('label must not be empty');
  if (v.length > LABEL_MAX) throw new Error(`label max ${LABEL_MAX} chars`);
  return v;
}
// GM1 -> GM2: next free <initials><n> for this service.
function nextLabel(service, accounts) {
  const base = (service.initials || service.name.slice(0, 2)).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'M';
  const used = new Set(accounts.filter((a) => a.serviceId === service.id).map((a) => a.label.toUpperCase()));
  for (let n = 1; ; n++) { const c = `${base}${n}`; if (!used.has(c)) return c; }
}
function createAccount(service, accounts, uuid) {
  if (!service || !service.id) throw new Error('service required');
  if (!uuid) throw new Error('uuid required');
  return { id: uuid, serviceId: service.id, label: nextLabel(service, accounts), createdAt: new Date().toISOString() };
}
function renameAccount(accounts, id, label) {
  const clean = cleanLabel(label);
  let found = false;
  const next = accounts.map((a) => { if (a.id === id) { found = true; return { ...a, label: clean }; } return a; });
  if (!found) throw new Error('account not found');
  return next;
}
const ACCOUNT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
function isValidAccountId(accountId) { return ACCOUNT_ID_RE.test(String(accountId || '')); }
function partitionFor(accountId) {
  if (!isValidAccountId(accountId)) throw new Error('bad account id');
  return `persist:museai-mail:${accountId}`;
}
// Per-account dark override: true/false wins, null/undefined = follow global.
function setAccountDarkMode(accounts, id, value) {
  if (value !== true && value !== false && value !== null && value !== undefined) throw new Error('bad darkMode value');
  let found = false;
  const next = accounts.map((a) => {
    if (a.id !== id) return a;
    found = true;
    const copy = { ...a };
    if (value === null || value === undefined) delete copy.darkMode; else copy.darkMode = value;
    return copy;
  });
  if (!found) throw new Error('account not found');
  return next;
}
function effectiveDarkMode(account, globalDarkMode) {
  if (account && (account.darkMode === true || account.darkMode === false)) return account.darkMode;
  return globalDarkMode !== false;
}
function defaultAccounts(uuidFn) {
  return [
    { id: uuidFn(), serviceId: 'gmail', label: 'HUN', createdAt: new Date().toISOString() },
    { id: uuidFn(), serviceId: 'gmail', label: 'TAT', createdAt: new Date().toISOString() },
    { id: uuidFn(), serviceId: 'outlook', label: 'OL1', createdAt: new Date().toISOString() },
  ];
}
function makeCustomService(name, url, uuid) {
  const cleanName = cleanLabel(name);
  let u; try { u = new URL(String(url || '').trim()); } catch { throw new Error('custom service URL is not valid'); }
  if (u.protocol !== 'https:') throw new Error('custom service URL must be https');
  const initials = cleanName.replace(/[^A-Za-z0-9 ]/g, '').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'CU';
  return {
    id: `custom-${uuid}`, name: cleanName, group: 'custom', webmailUrl: u.href, loginUrl: u.href,
    color: '#22d3ee', initials, forwardingOnly: false, notes: 'Custom service added by user',
    domains: [u.hostname], status: 'active', custom: true,
  };
}
module.exports = { LABEL_MAX, ACCOUNT_ID_RE, isValidAccountId, cleanLabel, nextLabel, createAccount, renameAccount, partitionFor, setAccountDarkMode, effectiveDarkMode, defaultAccounts, makeCustomService };
