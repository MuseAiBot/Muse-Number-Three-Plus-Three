'use strict';
// MuseAi-Mail integration prototype tests. Run: node --test tests/mail.test.js
// Not yet in the package.json test script; add it when main.js wiring lands.
const test = require('node:test');
const assert = require('node:assert');
const mail = require('../src/lib/mail');

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

test('catalog carries all 69 services including botted group', () => {
  assert.equal(mail.services().length, 69);
  assert.equal(mail.services().filter((s) => s.group === 'ai-agents-botted').length, 4);
  assert.ok(mail.serviceById('gmail'));
});

test('human/botted separation is total for services and accounts', () => {
  const human = mail.visibleServices('human');
  const botted = mail.visibleServices('botted');
  assert.ok(human.every((s) => s.group !== 'ai-agents-botted' && s.group !== 'disposable'));
  assert.ok(botted.some((s) => s.id === 'agentmail'));
  assert.ok(botted.some((s) => s.group === 'forwarding'));
  const accounts = [
    { id: uuid(), serviceId: 'gmail', label: 'HUN' },
    { id: uuid(), serviceId: 'agentmail', label: 'AM1' },
    { id: uuid(), serviceId: 'mailinator', label: 'MN1' },
  ];
  assert.deepEqual(mail.visibleAccounts(accounts, 'human').map((a) => a.label), ['HUN']);
  assert.deepEqual(mail.visibleAccounts(accounts, 'botted').map((a) => a.label), ['AM1', 'MN1']);
});

test('honesty badges: forwarding, api-only, public, botted', () => {
  assert.match(mail.serviceBadge(mail.serviceById('cloudflare-email-routing') || mail.visibleServices('botted').find((s) => s.group === 'forwarding')), /FORWARDING ONLY/);
  assert.match(mail.serviceBadge(mail.serviceById('resend')), /NO INBOX/);
  assert.match(mail.serviceBadge(mail.serviceById('mailinator')), /PUBLIC INBOX/);
  assert.match(mail.serviceBadge(mail.serviceById('agentmail')), /BOTTED MAIL/);
  assert.equal(mail.serviceBadge(mail.serviceById('gmail')), '');
});

test('accounts: GM1/GM2 labels, rename, partition keyed by uuid', () => {
  const gmail = mail.serviceById('gmail');
  const a1 = mail.createAccount(gmail, [], uuid());
  const a2 = mail.createAccount(gmail, [a1], uuid());
  assert.equal(a1.label, 'GM1');
  assert.equal(a2.label, 'GM2');
  const renamed = mail.renameAccount([a1, a2], a1.id, 'HUN');
  assert.equal(renamed[0].label, 'HUN');
  assert.equal(mail.partitionFor(a1.id), `persist:mail:${a1.id}`);
  assert.throws(() => mail.partitionFor('__surf_fed__'), /bad account id/);
});

test('native-dark providers default dark invert off', () => {
  const proton = mail.services().find((s) => s.id === 'proton');
  if (proton) assert.equal(mail.createAccount(proton, [], uuid()).darkMode, false);
  assert.equal(mail.createAccount(mail.serviceById('gmail'), [], uuid()).darkMode, true);
});

test('navigation policy: no parent-domain or bare-TLD escape', () => {
  const gmail = mail.serviceById('gmail');
  assert.equal(mail.classifyMailNavigation('https://mail.google.com/mail/u/0/', gmail), 'in-pane');
  assert.equal(mail.classifyMailNavigation('https://accounts.google.com/signin', gmail), 'in-pane');
  assert.equal(mail.classifyMailNavigation('https://google.com/', gmail), 'surf-tab');
  assert.equal(mail.classifyMailNavigation('https://com/', gmail), 'surf-tab');
  assert.equal(mail.classifyMailNavigation('https://evil.example/phish', gmail), 'surf-tab');
  assert.equal(mail.classifyMailNavigation('http://mail.google.com/', gmail), 'block');
  assert.equal(mail.classifyMailNavigation('file:///etc/passwd', gmail), 'block');
  assert.equal(mail.classifyMailNavigation('mailto:someone@example.com', gmail), 'mailto');
});

test('user agent cleanup strips Electron and app tokens, keeps Chrome', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) muse-number-three-plus-three/1.9.0 Chrome/134.0.0.0 Electron/35.2.0 Safari/537.36';
  const clean = mail.cleanUserAgent(ua);
  assert.ok(!/Electron/i.test(clean));
  assert.ok(!/muse-number/i.test(clean));
  assert.match(clean, /Chrome\/134/);
});

test('pane bounds: split2 ratios and split3 thirds stay inside stage', () => {
  const stage = { x: 220, y: 44, width: 1000, height: 700 };
  const two = mail.paneBounds(stage, 'split2', [0.5, 0.5]);
  assert.equal(two.length, 2);
  assert.equal(two[1].x + two[1].width, stage.x + stage.width);
  const three = mail.paneBounds(stage, 'split3');
  assert.equal(three.length, 3);
  assert.equal(three[2].x + three[2].width, stage.x + stage.width);
  assert.equal(mail.paneBounds(stage, 'single').length, 1);
});

test('standalone import carries labels/list, never claims sessions migrate', () => {
  const out = mail.importStandaloneSettings({
    accounts: [
      { id: 'aaaaaaaa-1111-4111-8111-111111111111', serviceId: 'gmail', label: 'HUN' },
      { id: 'bad id!', serviceId: 'agentmail', label: 'AM1' },
      { id: 'aaaaaaaa-1111-4111-8111-111111111111', serviceId: 'gmail', label: 'TAT' },
    ],
    customServices: [{ id: 'gmail', webmailUrl: 'https://evil.example/' }],
    mailList: 'botted', mode: 'split2', darkMode: true,
  }, uuid);
  assert.deepEqual(out.accounts.map((a) => a.label), ['HUN', 'AM1', 'TAT']);
  assert.equal(new Set(out.accounts.map((a) => a.id)).size, 3);
  assert.equal(out.customServices.length, 0); // catalog id collision rejected
  assert.equal(out.mailList, 'botted');
  assert.equal(out.mailMode, 'split2');
  assert.equal(out.sessionsMigrated, false);
});

test('sanitizeMailSettings defaults to HUN/TAT/OL1 with valid panes', () => {
  const s = mail.sanitizeMailSettings(null, uuid);
  assert.deepEqual(s.accounts.map((a) => a.label), ['HUN', 'TAT', 'OL1']);
  assert.equal(s.paneAccountIds.length, 3);
  assert.equal(s.mailList, 'human');
  const bad = mail.sanitizeMailSettings({ accounts: 'nope', mailMode: 'bogus' }, uuid);
  assert.equal(bad.mailMode, 'single');
  assert.ok(bad.accounts.length >= 3);
});
