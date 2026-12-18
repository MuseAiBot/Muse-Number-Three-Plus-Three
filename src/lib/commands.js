'use strict';
// Voice command parser. A command must be the WHOLE utterance.
// "please send it to Muse Two" is dictation, never a command.
const COMMANDS = new Map([
  ['send it', { type: 'send' }],
  ['send', { type: 'send' }],
  ['new line', { type: 'newline' }],
  ['new paragraph', { type: 'paragraph' }],
  ['scratch that', { type: 'clear' }],
  ['clear that', { type: 'clear' }],
  ['switch to surf fed', { type: 'mode', mode: 'surf' }],
  ['surf fed mode', { type: 'mode', mode: 'surf' }],
  ['switch to git fed', { type: 'mode', mode: 'gitfed' }],
  ['open git fed', { type: 'mode', mode: 'gitfed' }],
  ['git fed mode', { type: 'mode', mode: 'gitfed' }],
  ['switch to social', { type: 'mode', mode: 'social' }],
  ['social mode', { type: 'mode', mode: 'social' }],
  ['switch to mail', { type: 'mode', mode: 'mail' }],
  ['open mail', { type: 'mode', mode: 'mail' }],
  ['check mail', { type: 'mode', mode: 'mail' }],
  ['mail mode', { type: 'mode', mode: 'mail' }],
  ['open social', { type: 'mode', mode: 'social' }],
  ['switch to muse', { type: 'mode', mode: 'muse' }],
  ['muse mode', { type: 'mode', mode: 'muse' }],
  ['switch to muse three', { type: 'slot', index: 0 }],
  ['switch to muse 3', { type: 'slot', index: 0 }],
  ['switch to muse two', { type: 'slot', index: 1 }],
  ['switch to muse 2', { type: 'slot', index: 1 }],
  ['switch to muse one', { type: 'slot', index: 2 }],
  ['switch to muse 1', { type: 'slot', index: 2 }],
  ['switch to muse four', { type: 'slot', index: 3 }],
  ['switch to muse 4', { type: 'slot', index: 3 }],
  ['switch to muse five', { type: 'slot', index: 4 }],
  ['switch to muse 5', { type: 'slot', index: 4 }],
  ['switch to muse six', { type: 'slot', index: 5 }],
  ['switch to muse 6', { type: 'slot', index: 5 }],
  ['show all muses', { type: 'slot', index: 6 }],
  ['switch to all muses', { type: 'slot', index: 6 }],
  ['all muses', { type: 'slot', index: 6 }],
  ['next three', { type: 'all-page', delta: 1 }],
  ['next three muses', { type: 'all-page', delta: 1 }],
  ['next 3', { type: 'all-page', delta: 1 }],
  ['next 3 muses', { type: 'all-page', delta: 1 }],
  ['previous three', { type: 'all-page', delta: -1 }],
  ['previous three muses', { type: 'all-page', delta: -1 }],
  ['previous 3', { type: 'all-page', delta: -1 }],
  ['previous 3 muses', { type: 'all-page', delta: -1 }],
  ['read that', { type: 'read' }],
  ['read it back', { type: 'read' }],
  ['stop reading', { type: 'stop-reading' }],
  ['stop listening', { type: 'stop-listening' }],
  ['scroll down', { type: 'scroll', direction: 1 }],
  ['scroll up', { type: 'scroll', direction: -1 }],
  ['go back', { type: 'back' }],
  ['go forward', { type: 'forward' }],
  ['reload', { type: 'reload' }],
  ['reload muse', { type: 'reload' }],
  ['reload this muse', { type: 'reload' }],
  ['muse home', { type: 'home' }],
  ['new tab', { type: 'new-tab' }],
  ['close tab', { type: 'close-tab' }],
  ['pin tab', { type: 'pin-tab' }],
  ['pin this tab', { type: 'pin-tab' }],
  ['unpin tab', { type: 'pin-tab' }],
  ['bookmark this', { type: 'bookmark' }],
  ['next theme', { type: 'next-theme' }],
  ['keep muses awake', { type: 'keep-awake', on: true }],
  ['keep awake', { type: 'keep-awake', on: true }],
  ['stay awake', { type: 'keep-awake', on: true }],
  ['stop keeping awake', { type: 'keep-awake', on: false }],
  ['let muses sleep', { type: 'keep-awake', on: false }],
  ['change theme', { type: 'next-theme' }],
  ['theme midnight', { type: 'theme', theme: 'midnight' }],
  ['theme fed red', { type: 'theme', theme: 'fed-red' }],
  ['theme cyberpunk', { type: 'theme', theme: 'cyberpunk' }],
  ['theme matrix', { type: 'theme', theme: 'matrix' }],
  ['theme vaporwave', { type: 'theme', theme: 'vaporwave' }],
  ['theme ocean', { type: 'theme', theme: 'ocean' }],
  ['theme royal gold', { type: 'theme', theme: 'royal-gold' }],
  ['theme toxic', { type: 'theme', theme: 'toxic' }],
  ['theme blood moon', { type: 'theme', theme: 'blood-moon' }],
  ['theme arctic', { type: 'theme', theme: 'arctic' }],
  ['theme rainbow riot', { type: 'theme', theme: 'rainbow-riot' }],
  ['theme rainbow', { type: 'theme', theme: 'rainbow-riot' }],
  ['theme sunset drive', { type: 'theme', theme: 'sunset-drive' }],
  ['theme sunset', { type: 'theme', theme: 'sunset-drive' }],
  ['theme candy arcade', { type: 'theme', theme: 'candy-arcade' }],
  ['theme candy', { type: 'theme', theme: 'candy-arcade' }],
]);
function normalize(text) {
  return String(text || '').trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
}
const NUMBER_WORDS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6' };
function parseCommand(text) {
  let key = normalize(text).replace(/^switch to muse number /, 'switch to muse ');
  if (!key) return null;
  key = key.replace(/\b(one|two|three|four|five|six)\b/g, (w) => NUMBER_WORDS[w]);
  const set = key.match(/^(?:show|showing|set)(?: muses)? ([1-6])[ -]([1-6])[ -]([1-6])$/);
  if (set) {
    const numbers = [Number(set[1]), Number(set[2]), Number(set[3])];
    if (new Set(numbers).size === 3) return { type: 'all-set', numbers };
    return null;
  }
  const swap = key.match(/^swap muse ([1-6]) and muse ([1-6])$/);
  if (swap && swap[1] !== swap[2]) return { type: 'swap-muses', numbers: [Number(swap[1]), Number(swap[2])] };
  const hit = COMMANDS.get(key);
  return hit ? { ...hit } : null;
}
// Destructive or sending commands get a cancel window before they fire.
function needsCancelWindow(cmd) {
  return !!cmd && (cmd.type === 'send' || cmd.type === 'clear' || cmd.type === 'close-tab');
}
const DICTIONARY = {
  'git fed': 'Git-FED', 'get fed': 'Git-FED', 'fed promptly': 'FedPromptly',
  'muse three': 'Muse3', 'surf fed': 'Surf Fed', 'sir fett': 'Surf Fed',
};
function applyDictionary(text) {
  let out = String(text || '');
  for (const [spoken, written] of Object.entries(DICTIONARY).sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<!\\w)${spoken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'gi'), written);
  }
  return out;
}
module.exports = { parseCommand, needsCancelWindow, applyDictionary, normalize };
