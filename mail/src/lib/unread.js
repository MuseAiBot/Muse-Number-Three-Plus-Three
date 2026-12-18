'use strict';
// Unread counts webmails put in the page title: "(3) Inbox - Gmail", "Inbox (12) - Yahoo".
function parseUnread(title) {
  const t = String(title || '');
  const m = t.match(/^\((\d{1,4})\)/) || t.match(/\((\d{1,4})\)\s*[-–|]/) || t.match(/\b(\d{1,4})\s+unread\b/i);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : 0;
}
function totalUnread(unreadByAccount) {
  return Object.values(unreadByAccount || {}).reduce((a, n) => a + (Number(n) || 0), 0);
}
module.exports = { parseUnread, totalUnread };
