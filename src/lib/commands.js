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
  ['switch to social', { type: 'mode', mode: 'social' }],
  ['social mode', { type: 'mode', mode: 'social' }],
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
  ['previous three', { type: 'all-page', delta: -1 }],
  ['previous three muses', { type: 'all-page', delta: -1 }],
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
  ['bookmark this', { type: 'bookmark' }],
]);
function normalize(text) {
  return String(text || '').trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
}
function parseCommand(text) {
  const key = normalize(text).replace(/^switch to muse number /, 'switch to muse ');
  if (!key) return null;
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
