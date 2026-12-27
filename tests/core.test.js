'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseCommand, needsCancelWindow, applyDictionary } = require('../src/lib/commands');
const { normalizeInput } = require('../src/lib/url');
const { classifyWindowOpen, classifySlotNavigation, isDangerousDownload, uniqueDownloadName } = require('../src/lib/policy');
const { sanitize } = require('../src/lib/settings');
const { extractPdfText } = require('../src/lib/pdftext');
const { totp } = require('../src/lib/totp');
const zlib = require('node:zlib');

test('commands must be the whole utterance', () => {
  assert.deepEqual(parseCommand('Send it.'), { type: 'send' });
  assert.equal(parseCommand('please send it to Muse Two'), null);
  assert.equal(parseCommand('the words send it appear here'), null);
  assert.deepEqual(parseCommand('switch to Surf Fed'), { type: 'mode', mode: 'surf' });
  assert.deepEqual(parseCommand('switch to muse 3'), { type: 'slot', index: 0 });
  assert.deepEqual(parseCommand('switch to muse four'), { type: 'slot', index: 3 });
  assert.deepEqual(parseCommand('switch to muse 5'), { type: 'slot', index: 4 });
  assert.deepEqual(parseCommand('switch to muse number six'), { type: 'slot', index: 5 });
  assert.equal(parseCommand('please switch to muse six'), null);
  assert.deepEqual(parseCommand('show all muses'), { type: 'slot', index: 6 });
  assert.deepEqual(parseCommand('next three'), { type: 'all-page', delta: 1 });
  assert.deepEqual(parseCommand('previous three muses'), { type: 'all-page', delta: -1 });
  assert.equal(parseCommand(''), null);
  assert.equal(needsCancelWindow(parseCommand('send it')), true);
  assert.equal(needsCancelWindow(parseCommand('scroll down')), false);
});
test('dictionary fixes his names', () => {
  assert.equal(applyDictionary('tell git fed and sir fett'), 'tell Git-FED and Surf Fed');
});
test('address bar normalization', () => {
  assert.equal(normalizeInput('example.com').url, 'https://example.com/');
  assert.equal(normalizeInput('localhost:3000').url, 'http://localhost:3000');
  assert.match(normalizeInput('muse number three').url, /google\.com\/search/);
  assert.equal(normalizeInput('javascript:alert(1)').blocked, true);
  assert.equal(normalizeInput('file:///C:/secret').blocked, true);
  assert.equal(normalizeInput('  '), null);
  assert.ok(!normalizeInput('https://user:pass@example.com/').url.includes('pass'));
});
test('links open inside the app, auth popups keep session', () => {
  assert.equal(classifyWindowOpen('https://example.com/a', 'foreground-tab').action, 'surf-tab');
  assert.equal(classifyWindowOpen('https://github.com/Git-FED', 'foreground-tab').action, 'surf-tab');
  assert.equal(classifyWindowOpen('https://accounts.google.com/o/oauth2/auth', 'new-window').action, 'auth-popup');
  assert.equal(classifyWindowOpen('javascript:alert(1)').action, 'block');
  assert.equal(classifyWindowOpen('mailto:a@b.com').action, 'surf-tab');
  assert.match(classifyWindowOpen('mailto:a@b.com').url, /mail\.google\.com/);
  assert.equal(classifyWindowOpen('zoommtg://zoom.us/join').action, 'block');
  assert.equal(classifyWindowOpen('tel:+15551234567').action, 'block');
  assert.equal(classifySlotNavigation('https://muse.ai/chat').action, 'allow');
  assert.equal(classifySlotNavigation('https://example.com').action, 'surf-tab');
  assert.equal(classifySlotNavigation('file:///etc/passwd').action, 'block');
});
test('dangerous downloads flagged', () => {
  assert.equal(isDangerousDownload('setup.exe'), true);
  assert.equal(isDangerousDownload('notes.pdf'), false);
});
test('settings sanitize clamps and defaults safe', () => {
  const s = sanitize({ ttsRate: 9999, defaultSlot: 99, voiceModel: 'evil', surfTabs: [{ url: 'javascript:x' }] });
  assert.equal(s.ttsRate, 2.5);
  assert.equal(s.defaultSlot, 5);
  assert.equal(s.voiceModel, 'small.en');
  assert.equal(s.surfTabs.length, 0);
  assert.equal(sanitize(null).mode, 'muse');
});

test('download names never overwrite and stay safe', () => {
  assert.equal(uniqueDownloadName('report.pdf', () => false), 'report.pdf');
  assert.equal(uniqueDownloadName('report.pdf', (n) => n === 'report.pdf'), 'report (1).pdf');
  assert.equal(uniqueDownloadName('a/b\\c.exe', () => false), 'a_b_c.exe');
  assert.equal(uniqueDownloadName('', () => false), 'download');
});
test('downloads and bookmarks survive sanitize, junk dropped', () => {
  const s = sanitize({
    bookmarks: [{ url: 'https://example.com', title: 'Ex' }, { url: 'javascript:x', title: 'bad' }],
    downloads: [
      { id: '1', name: 'x.pdf', path: '/q/x.pdf', state: 'quarantined', sha256: 'a'.repeat(64) },
      { id: '2', name: 'y.exe', path: '/q/y.exe', state: 'evil', sha256: 'nope' },
      { name: 'no-id' },
    ],
  });
  assert.equal(s.bookmarks.length, 1);
  assert.equal(s.downloads.length, 2);
  assert.equal(s.downloads[0].state, 'quarantined');
  assert.equal(s.downloads[1].state, 'interrupted');
  assert.equal(s.downloads[1].sha256, '');
});

test('notepad tabs shared, migrated, and limited', () => {
  const migrated = sanitize({ notes: 'hello from muse mode' });
  assert.equal(migrated.noteTabs.length, 1);
  assert.equal(migrated.noteTabs[0].body, 'hello from muse mode');
  const many = sanitize({ noteTabs: Array.from({ length: 30 }, (_v, i) => ({ id: 'n' + i, title: 'T' + i, body: 'x'.repeat(60000) })), activeNoteTab: 99 });
  assert.equal(many.noteTabs.length, 20);
  assert.equal(many.noteTabs[0].body.length, 50000);
  assert.equal(many.activeNoteTab, 19);
});

test('pdf import extracts the text layer', () => {
  const content = 'BT /F1 12 Tf (Hello notepad) Tj 0 -14 Td [(Second) 40 ( line)] TJ ET';
  const stream = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const pdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj<</Length ' + stream.length + '/Filter/FlateDecode>>stream\n', 'latin1'),
    stream,
    Buffer.from('\nendstream endobj\n%%EOF', 'latin1'),
  ]);
  const text = extractPdfText(pdf);
  assert.match(text, /Hello notepad/);
  assert.match(text, /Second line/);
});

test('authenticator totp matches RFC 4226 vector', () => {
  // Secret is base32 for ASCII 12345678901234567890, counter 1 at 59s.
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000, 8), '94287082');
});

test('v1.6.1 audit regressions', () => {
  assert.doesNotThrow(() => classifyWindowOpen('mailto:%'));
  assert.equal(classifyWindowOpen('https://evil.example/oauth/authorize', 'new-window').action, 'surf-tab');
  // From inside a Muse slot, a connect flow stays in that instance.
  assert.equal(classifyWindowOpen('https://github.com/login/oauth/authorize?client_id=x', 'new-window', 'muse-slot').action, 'auth-popup');
  assert.equal(classifyWindowOpen('https://discord.com/oauth2/authorize?client_id=x', 'foreground-tab', 'muse-slot').action, 'auth-popup');
  assert.equal(classifyWindowOpen('https://muse.ai/connectors/connect/github', 'foreground-tab', 'muse-slot').action, 'auth-popup');
  assert.equal(classifyWindowOpen('https://muse.ai/connectors/connect/github', 'foreground-tab', 'surf-tab').action, 'surf-tab');
  assert.equal(classifyWindowOpen('https://example.com/article', 'foreground-tab', 'muse-slot').action, 'surf-tab');
  assert.equal(classifySlotNavigation('https://github.com/login/oauth/authorize').action, 'allow');
  assert.equal(classifySlotNavigation('https://slack.com/oauth/v2/authorize').action, 'allow');
  assert.equal(classifySlotNavigation('https://accounts.spotify.com/authorize').action, 'allow');
  assert.equal(classifySlotNavigation('https://example.com/article').action, 'surf-tab');
  assert.equal(classifyWindowOpen('https://accounts.google.com/o/oauth2/auth', 'new-window').action, 'auth-popup');
  assert.throws(() => totp(''));
  assert.throws(() => totp('GEZDGNBV'));
  assert.equal(sanitize({ activeSurfTab: -3, surfTabs: [{ url: 'https://ok.example', title: { x: 1 } }] }).activeSurfTab, 0);
  assert.equal(uniqueDownloadName('CON', () => false), '_CON');
  assert.equal(isDangerousDownload('setup.exe '), true);
  assert.equal(isDangerousDownload('setup.hta'), true);
});

test('Muse Meta login stays in the Muse instance, never Surf Fed', () => {
  const login = 'https://auth.meta.com/hatch/session/bootstrap/';
  assert.equal(classifySlotNavigation(login).action, 'allow');
  for (const disposition of ['new-window', 'foreground-tab', 'background-tab', undefined]) {
    assert.equal(classifyWindowOpen(login, disposition).action, 'auth-popup');
  }
  assert.equal(classifySlotNavigation('https://www.facebook.com/login/').action, 'allow');
  assert.equal(classifySlotNavigation('https://www.instagram.com/accounts/login/').action, 'allow');
  assert.equal(classifySlotNavigation('https://www.meta.com/').action, 'surf-tab');
  assert.equal(classifySlotNavigation('https://www.facebook.com/Git-FED').action, 'surf-tab');
  assert.equal(classifySlotNavigation('https://auth.meta.com.evil.example/hatch/session/bootstrap/').action, 'surf-tab');
});

test('reload Muse voice command', () => {
  assert.equal(parseCommand('reload muse').type, 'reload');
  assert.equal(parseCommand('muse home').type, 'home');
});

test('cool themes sanitize and voice switch', () => {
  assert.equal(sanitize({ theme: 'matrix' }).theme, 'matrix');
  assert.equal(sanitize({ theme: 'evil' }).theme, 'midnight');
  assert.equal(parseCommand('next theme').type, 'next-theme');
  assert.equal(parseCommand('theme fed red').theme, 'fed-red');
});

test('custom All Muses set any three any order', () => {
  assert.deepEqual(sanitize({ allSet: [0, 4, 5] }).allSet, [0, 4, 5]); // 3-5-6
  assert.deepEqual(sanitize({ allSet: [2, 4, 0] }).allSet, [2, 4, 0]); // 1-5-3
  assert.deepEqual(sanitize({ allSet: [1, 5, 2] }).allSet, [1, 5, 2]); // 2-6-1
  assert.deepEqual(sanitize({ allSet: [0, 0, 99] }).allSet, [0, 1, 2]);
  assert.deepEqual(parseCommand('show muses 3 5 6').numbers, [3, 5, 6]);
  assert.deepEqual(parseCommand('showing 1-5-3').numbers, [1, 5, 3]);
  assert.deepEqual(parseCommand('swap muse three and muse four').numbers, [3, 4]);
});

test('dynamic multi-color themes and UI effects setting', () => {
  assert.equal(sanitize({ theme: 'rainbow-riot' }).theme, 'rainbow-riot');
  assert.equal(sanitize({ theme: 'sunset-drive' }).theme, 'sunset-drive');
  assert.equal(sanitize({ theme: 'candy-arcade' }).theme, 'candy-arcade');
  assert.equal(sanitize({}).uiEffects, true);
  assert.equal(sanitize({ uiEffects: false }).uiEffects, false);
  assert.equal(parseCommand('theme rainbow').theme, 'rainbow-riot');
  assert.equal(parseCommand('theme candy').theme, 'candy-arcade');
});

test('keep muses awake defaults and voice', () => {
  assert.equal(sanitize({}).keepAwake, true);
  assert.equal(sanitize({}).presencePulse, false);
  assert.equal(sanitize({}).keepDisplayAwake, false);
  assert.equal(sanitize({ keepAwake: false }).keepAwake, false);
  assert.equal(sanitize({ keepDisplayAwake: true }).keepDisplayAwake, true);
  assert.deepEqual(parseCommand('keep muses awake'), { type: 'keep-awake', on: true });
  assert.deepEqual(parseCommand('let muses sleep'), { type: 'keep-awake', on: false });
});

test('mail mode and swappable mode tabs', () => {
  assert.deepEqual(sanitize({}).modeOrder, ['muse', 'surf', 'gitfed', 'mail', 'social']);
  // Upgrade: Git-fed inserts next to Surf Fed in a saved old order.
  assert.deepEqual(sanitize({ modeOrder: ['muse', 'surf', 'mail', 'social'] }).modeOrder,
    ['muse', 'surf', 'gitfed', 'mail', 'social']);
  assert.deepEqual(sanitize({ modeOrder: ['mail', 'muse', 'mail', 'junk'] }).modeOrder, ['mail', 'muse', 'surf', 'gitfed', 'social']);
  assert.equal(sanitize({ mode: 'mail' }).mode, 'mail');
  assert.deepEqual(parseCommand('check mail'), { type: 'mode', mode: 'mail' });
});
