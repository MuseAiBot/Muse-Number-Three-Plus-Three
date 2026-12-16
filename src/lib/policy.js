'use strict';
// Link policy: every ordinary web link opens inside the app as a Surf Fed
// tab. Auth popups stay in the opener session so sign-in completes.
// Nothing ordinary escapes to the system browser.
const AUTH_HOSTS = new Set([
  'accounts.google.com', 'login.microsoftonline.com', 'login.live.com',
  'appleid.apple.com', 'login.yahoo.com',
]);
const AUTH_PATHS = [/\/oauth2?\//i, /\/openid/i, /\/authorize(\?|$)/i, /\/connect\/authorize/i];
function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } }
function isMuseUrl(url) { const h = hostOf(url); return h === 'muse.ai' || h.endsWith('.muse.ai'); }
function isAuthUrl(url) {
  const h = hostOf(url);
  if (AUTH_HOSTS.has(h)) return true;
  try { const u = new URL(url); return AUTH_PATHS.some((re) => re.test(u.pathname)); } catch { return false; }
}
// disposition: from setWindowOpenHandler details. Real auth popups arrive
// as new-window with size features; target=_blank links arrive as tabs.
function classifyWindowOpen(url, disposition) {
  let scheme = '';
  try { scheme = new URL(url).protocol; } catch { return { action: 'block', reason: 'Unreadable link.' }; }
  if (scheme === 'about:') return { action: 'auth-popup' };
  if (scheme === 'mailto:') {
    const to = url.slice('mailto:'.length).split('?')[0];
    return { action: 'surf-tab', url: 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(decodeURIComponent(to)) };
  }
  if (scheme !== 'http:' && scheme !== 'https:') return { action: 'block', reason: `Kept inside the app. That link tried to open another program (${scheme}), so it was stopped.` };
  if (isAuthUrl(url) && (disposition === 'new-window' || disposition === undefined)) return { action: 'auth-popup' };
  if (isMuseUrl(url)) return { action: 'surf-tab', url };
  return { action: 'surf-tab', url };
}
// Same-window navigation inside a Muse slot.
function classifySlotNavigation(url) {
  let scheme = '';
  try { scheme = new URL(url).protocol; } catch { return { action: 'block' }; }
  if (scheme === 'mailto:') {
    const to = url.slice('mailto:'.length).split('?')[0];
    return { action: 'surf-tab', url: 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(decodeURIComponent(to)) };
  }
  if (scheme !== 'http:' && scheme !== 'https:' && scheme !== 'about:') return { action: 'block' };
  if (isMuseUrl(url) || isAuthUrl(url)) return { action: 'allow' };
  return { action: 'surf-tab', url };
}
const DANGEROUS_EXT = /\.(exe|msi|bat|cmd|ps1|scr|com|jar|vbs|js|reg|dll)$/i;
function isDangerousDownload(name) { return DANGEROUS_EXT.test(String(name || '')); }
function uniqueDownloadName(name, exists) {
  const clean = String(name || 'download').replace(/[\\/:*?"<>|]/g, '_') || 'download';
  if (!exists(clean)) return clean;
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let i = 1; i < 1000; i++) {
    const candidate = `${stem} (${i})${ext}`;
    if (!exists(candidate)) return candidate;
  }
  return clean;
}
module.exports = { classifyWindowOpen, classifySlotNavigation, isAuthUrl, isMuseUrl, isDangerousDownload, uniqueDownloadName };
