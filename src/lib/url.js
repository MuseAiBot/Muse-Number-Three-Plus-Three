'use strict';
// Address bar input -> URL or search. Dangerous schemes never navigate.
const BLOCKED = /^(javascript|data|file|vbscript|blob):/i;
function normalizeInput(raw, searchBase = 'https://www.google.com/search?q=') {
  const input = String(raw || '').trim();
  if (!input) return null;
  if (BLOCKED.test(input)) return { blocked: true, reason: 'That link type is blocked in Surf Fed.' };
  if (/^https?:\/\//i.test(input)) {
    try { const u = new URL(input); u.username = ''; u.password = ''; return { url: u.toString() }; }
    catch { return { url: searchBase + encodeURIComponent(input) }; }
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(input)) return { url: 'http://' + input };
  // Domain-like: has a dot, no spaces, valid host characters.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(input)) {
    try { const u = new URL('https://' + input); return { url: u.toString() }; }
    catch { return { url: searchBase + encodeURIComponent(input) }; }
  }
  return { url: searchBase + encodeURIComponent(input) };
}
module.exports = { normalizeInput, BLOCKED };
