'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const catalog = require('../src/lib/catalog');
const accounts = require('../src/lib/accounts');
const settings = require('../src/lib/settings');
const policy = require('../src/lib/policy');
const layout = require('../src/lib/layout');
const unread = require('../src/lib/unread');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'catalog.json'), 'utf8'));
const services = catalog.validateCatalog(data);
const gmail = catalog.byId(services).get('gmail');

test('catalog: services unique, https, forwarding flagged', () => {
  assert.ok(services.length >= 69);
  assert.ok(services.filter((s) => s.forwardingOnly).length >= 6);
  assert.throws(() => catalog.validateCatalog({ services: [{ id: 'x', name: 'X', webmailUrl: 'http://x.test' }] }));
});
test('catalog search + groups', () => {
  assert.ok(catalog.searchServices(services, 'proton').some((s) => s.id === 'proton'));
  assert.equal(catalog.searchServices(services, '').length, services.length);
  assert.ok(catalog.groupServices(services).get('forwarding').length >= 6);
});
test('nextLabel GM1 -> GM2, skips renamed HUN/TAT', () => {
  assert.equal(accounts.nextLabel(gmail, []), 'GM1');
  const accs = [{ serviceId: 'gmail', label: 'GM1' }, { serviceId: 'gmail', label: 'HUN' }];
  assert.equal(accounts.nextLabel(gmail, accs), 'GM2');
  assert.equal(accounts.nextLabel(gmail, [...accs, { serviceId: 'gmail', label: 'GM2' }]), 'GM3');
});
test('create/rename/partition/defaults/custom service', () => {
  const a = accounts.createAccount(gmail, [], '12345678-aaaa-bbbb-cccc-dddddddddddd');
  assert.equal(a.label, 'GM1');
  assert.equal(accounts.renameAccount([a], a.id, ' HUN ')[0].label, 'HUN');
  assert.throws(() => accounts.renameAccount([a], a.id, '  '));
  assert.equal(accounts.partitionFor(a.id), `persist:museai-mail:${a.id}`);
  assert.throws(() => accounts.partitionFor('../evil'));
  let i = 0; const defs = accounts.defaultAccounts(() => `uuid-${++i}-xxxx`);
  assert.deepEqual(defs.map((d) => d.label), ['HUN', 'TAT', 'OL1']);
  const custom = accounts.makeCustomService('My Mail', 'https://mail.example.com/', 'abc123');
  assert.equal(custom.id, 'custom-abc123'); assert.equal(custom.initials, 'MM');
  assert.throws(() => accounts.makeCustomService('X', 'http://mail.example.com/', 'y'));
});
test('settings normalize + atomic save/load roundtrip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'museai-mail-'));
  const file = path.join(dir, 'settings.json');
  const s = settings.defaultSettings(accounts.defaultAccounts(() => Math.random().toString(36).slice(2) + '-uuid-xxxx'));
  settings.saveSettings(file, s);
  assert.deepEqual(settings.loadSettings(file, []).accounts.map((a) => a.label), ['HUN', 'TAT', 'OL1']);
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.tmp')).length, 0);
  const bad = settings.normalizeSettings({ mode: 'nope', paneAccountIds: ['ghost'], ratios: [9, -1] }, s.accounts);
  assert.equal(bad.mode, 'single'); assert.ok(bad.paneAccountIds.length >= 1); assert.deepEqual(bad.ratios, [0.5, 0.5]);
});
test('policy: own hosts + auth allowed, others external, permissions', () => {
  assert.ok(policy.isAllowedNavigation('https://mail.google.com/mail/u/0/', gmail));
  assert.ok(policy.isAllowedNavigation('https://accounts.google.com/signin', gmail));
  assert.ok(!policy.isAllowedNavigation('https://evil.example.com/', gmail));
  assert.ok(!policy.isAllowedNavigation('http://mail.google.com/', gmail));
  assert.ok(!policy.isAllowedNavigation('file:///etc/passwd', gmail));
  assert.ok(policy.permissionDecision('notifications', 'https://mail.google.com/', gmail));
  assert.ok(!policy.permissionDecision('media', 'https://mail.google.com/', gmail));
  assert.ok(!policy.permissionDecision('notifications', 'https://evil.example.com/', gmail));
});
test('policy: unique download names', () => {
  const dir = path.join(path.parse(__dirname).root, 'dl');
  const existing = new Set([path.join(dir, 'report.pdf'), path.join(dir, 'report (1).pdf')]);
  assert.equal(policy.uniqueDownloadName(dir, 'report.pdf', (p) => existing.has(p)), 'report (2).pdf');
  assert.equal(policy.uniqueDownloadName('/dl', '../../etc/passwd', () => false), 'passwd');
});
test('layout panes + LRU evictions cap 3', () => {
  const panes = layout.computePanes('split2', { x: 260, y: 100, width: 800, height: 600 }, [0.5, 0.5]);
  assert.equal(panes.length, 2); assert.equal(panes[0].height + panes[1].height, 600); assert.equal(panes[1].y, 400);
  assert.equal(layout.computePanes('stack', { x: 0, y: 0, width: 10, height: 10 }, []).length, 0);
  assert.equal(layout.computePanes('split3', { x: 0, y: 0, width: 10, height: 90 }, [1, 1, 1]).length, 3);
  assert.deepEqual(layout.evictions(['a', 'b', 'c', 'd'], ['c', 'd']), ['a']);
  assert.deepEqual(layout.evictions(['a', 'b'], ['a', 'b']), []);
  assert.equal(layout.clampRatio(2), 0.85);
});
test('unread title parsing', () => {
  assert.equal(unread.parseUnread('(3) Inbox - Gmail'), 3);
  assert.equal(unread.parseUnread('Inbox (12) - Yahoo Mail'), 12);
  assert.equal(unread.parseUnread('Gmail'), 0);
  assert.equal(unread.totalUnread({ a: 2, b: 3 }), 5);
});

test('surf id passes partitionFor (v0.2.0 regression)', () => {
  assert.equal(accounts.partitionFor('surf-fed-instance'), 'persist:museai-mail:surf-fed-instance');
  assert.ok(accounts.isValidAccountId('surf-fed-instance'));
  assert.ok(!accounts.isValidAccountId('__surf_fed__'));
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes("const SURF_ID = 'surf-fed-instance'"));
  assert.ok(!mainSrc.includes('__surf_fed__'));
});
test('policy: no parent-domain, no bare TLD, email domains are not web hosts', () => {
  assert.ok(!policy.isAllowedNavigation('https://google.com/', gmail));
  assert.ok(!policy.isAllowedNavigation('https://com/', gmail));
  assert.ok(!policy.isAllowedNavigation('https://gmail.com/', gmail));
  assert.ok(!policy.isAllowedNavigation('https://evil.gmail.com/', gmail));
  const yahoo = catalog.byId(services).get('yahoo');
  assert.ok(policy.isAllowedNavigation('https://mail.yahoo.com/', yahoo));
  assert.ok(!policy.isAllowedNavigation('https://news.yahoo.com/', yahoo));
  assert.ok(!policy.isAllowedNavigation('https://yahoo.com/', yahoo));
  assert.ok(!policy.hostMatches('google.com', 'mail.google.com'));
  assert.ok(!policy.hostMatches('com', 'com'));
});
test('policy: auth hosts scoped per service', () => {
  const proton = catalog.byId(services).get('proton');
  assert.ok(policy.isAllowedNavigation('https://accounts.google.com/signin', gmail));
  assert.ok(!policy.isAllowedNavigation('https://accounts.google.com/signin', proton));
  assert.ok(policy.isAllowedNavigation('https://account.proton.me/login', proton));
  assert.ok(!policy.isAllowedNavigation('https://login.live.com/', gmail));
  const outlook = catalog.byId(services).get('outlook');
  assert.ok(policy.isAllowedNavigation('https://login.microsoftonline.com/', outlook));
});
test('policy: https-only external + surf input/persistence', () => {
  assert.ok(policy.isHttpsExternalUrl('https://example.com/page'));
  assert.ok(!policy.isHttpsExternalUrl('http://example.com/page'));
  assert.ok(!policy.isHttpsExternalUrl('file:///etc/passwd'));
  assert.ok(!policy.isHttpsExternalUrl('javascript:alert(1)'));
  assert.equal(policy.normalizeSurfInput('http://example.com/x'), 'https://example.com/x');
  assert.equal(policy.normalizeSurfInput('fedpromptly.com'), 'https://fedpromptly.com');
  assert.ok(policy.normalizeSurfInput('hello world').startsWith('https://duckduckgo.com/?q='));
  assert.equal(policy.persistableUrl('https://example.com/a/b?token=secret#frag'), 'https://example.com/a/b');
  assert.equal(policy.persistableUrl('http://example.com/a'), null);
});
test('policy: download reserved/long/executable sanitizing', () => {
  assert.equal(policy.sanitizeDownloadName('CON.txt'), '_CON.txt');
  assert.equal(policy.sanitizeDownloadName('aux'), '_aux');
  assert.equal(policy.sanitizeDownloadName('report.pdf...'), 'report.pdf');
  assert.equal(policy.sanitizeDownloadName('name. . .'), 'name');
  const long = policy.sanitizeDownloadName('a'.repeat(300) + '.pdf');
  assert.ok(long.length <= 180 && long.endsWith('.pdf'));
  assert.ok(policy.isExecutableDownload('setup.EXE'));
  assert.ok(policy.isExecutableDownload('page.html'));
  assert.ok(!policy.isExecutableDownload('report.pdf'));
  const dir = path.join(path.parse(__dirname).root, 'dl');
  const existing = new Set([path.join(dir, '_CON.txt')]);
  assert.equal(policy.uniqueDownloadName(dir, 'CON.txt', (p) => existing.has(p)), '_CON (1).txt');
});
test('settings: dedupe accounts/custom, validate ids, per-account dark', () => {
  const id = '12345678-aaaa-bbbb-cccc-dddddddddddd';
  const raw = {
    accounts: [
      { id, serviceId: 'gmail', label: 'HUN', darkMode: false },
      { id, serviceId: 'gmail', label: 'DUP' },
      { id: '__bad__', serviceId: 'gmail', label: 'BAD' },
      { id: '87654321-aaaa-bbbb-cccc-dddddddddddd', serviceId: 'proton', label: 'PRO', darkMode: 'yes' },
    ],
    customServices: [
      { id: 'custom-abc', name: 'Mine', webmailUrl: 'https://mail.example.com/' },
      { id: 'custom-abc', name: 'Dupe', webmailUrl: 'https://mail.example.com/' },
      { id: 'gmail', name: 'Shadow', webmailUrl: 'https://evil.example.com/' },
      { id: 'custom-http', name: 'Http', webmailUrl: 'http://mail.example.com/' },
    ],
    surfUrl: 'https://example.com/page?token=secret',
    paneAccountIds: [id, id],
  };
  const s = settings.normalizeSettings(raw, [], new Set(['gmail']));
  assert.equal(s.accounts.length, 2);
  assert.equal(s.accounts[0].label, 'HUN');
  assert.equal(s.accounts[0].darkMode, false);
  assert.ok(!('darkMode' in s.accounts[1])); // invalid override dropped, follows global
  assert.equal(s.customServices.length, 1);
  assert.equal(s.customServices[0].id, 'custom-abc');
  assert.equal(s.surfUrl, 'https://example.com/page');
  assert.deepEqual(s.paneAccountIds, [id]);
});
test('accounts: per-account dark override helpers', () => {
  const accs = [{ id: 'a1234567', serviceId: 'gmail', label: 'HUN' }];
  assert.equal(accounts.effectiveDarkMode(accs[0], true), true);
  const off = accounts.setAccountDarkMode(accs, 'a1234567', false);
  assert.equal(accounts.effectiveDarkMode(off[0], true), false);
  const follow = accounts.setAccountDarkMode(off, 'a1234567', null);
  assert.ok(!('darkMode' in follow[0]));
  assert.equal(accounts.effectiveDarkMode(follow[0], false), false);
  assert.throws(() => accounts.setAccountDarkMode(accs, 'nope1234', true));
});
test('settings: corrupt file backed up to .bak, save keeps .bak', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'museai-mail-bak-'));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{not json');
  const loaded = settings.loadSettings(file, accounts.defaultAccounts(() => 'uuid-xxxx-yyyy'));
  assert.equal(loaded.accounts.length, 3);
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{not json');
  settings.saveSettings(file, loaded);
  const again = { ...loaded, theme: 'teal' };
  settings.saveSettings(file, again);
  assert.equal(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')).theme, 'blue');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).theme, 'teal');
});
test('vendored catalog parses + every icon exists', () => {
  // Vendored inside Muse Number Three Plus Three: no sibling services.json.
  assert.ok(services.length >= 65);
  for (const s of services) {
    const icon = path.join(__dirname, '..', 'assets', 'icons', `${s.id}.png`);
    assert.ok(fs.existsSync(icon), `missing icon for ${s.id}`);
  }
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'icons', 'surf-fed.png')));
});
