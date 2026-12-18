'use strict';
// Link policy: every ordinary web link opens inside the app as a Surf Fed
// tab. Auth popups stay in the opener session so sign-in completes.
// Nothing ordinary escapes to the system browser.
const AUTH_HOSTS = new Set([
  'accounts.google.com', 'login.microsoftonline.com', 'login.live.com',
  'appleid.apple.com', 'login.yahoo.com',
  // Muse sign-in bootstraps through Meta auth. This must stay in the
  // Muse slot that started it, with that slot's persistent partition.
  // Sending it to Surf Fed uses the wrong session and can render blank.
  'auth.meta.com', 'accounts.meta.com', 'login.meta.com',
  'accountscenter.facebook.com', 'accountscenter.instagram.com',
]);
// Connector connect flows leave muse.ai for the provider's own OAuth
// page: github.com/login/oauth/authorize, discord.com/oauth2/authorize,
// slack.com/oauth/v2/authorize, accounts.spotify.com/authorize, and so
// on. Those must complete in the Muse instance that started the connect,
// never in Surf Fed's separate session. Recognized by auth-shaped host
// or path, but only when the navigation starts inside a Muse slot.
const CONNECT_PATHS = [
  /\/oauth2?(\/|$)/i, /\/openid/i, /\/authorize(\/|\?|$)/i,
  /\/connect(\/|$)/i, /\/sso(\/|$)/i, /\/saml/i,
  /\/signin/i, /\/sign-in/i, /\/login(\/|$)/i, /\/auth(\/|$)/i,
];
function isConnectUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  const h = u.hostname.toLowerCase();
  if (isAuthUrl(url)) return true;
  return CONNECT_PATHS.some((re) => re.test(u.pathname));
}
function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } }
function isMuseUrl(url) { const h = hostOf(url); return h === 'muse.ai' || h.endsWith('.muse.ai'); }
function isAuthUrl(url) {
  // Auth treatment only on known identity hosts, or known identity paths
  // on Meta's own account hosts. An auth-looking path on an arbitrary
  // host is an ordinary link and goes to Surf Fed.
  let u;
  try { u = new URL(url); } catch { return false; }
  const h = u.hostname.toLowerCase();
  if (AUTH_HOSTS.has(h)) return true;
  const path = u.pathname.toLowerCase();
  if (['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(h)) {
    return path.startsWith('/login') || path.startsWith('/dialog/oauth') || path.startsWith('/oauth');
  }
  if (['instagram.com', 'www.instagram.com'].includes(h)) {
    return path.startsWith('/accounts/login') || path.startsWith('/oauth');
  }
  return false;
}
function mailtoTab(url) {
  const to = url.slice('mailto:'.length).split('?')[0];
  let decoded = to;
  try { decoded = decodeURIComponent(to); } catch { /* malformed percent escape: keep raw */ }
  return { action: 'surf-tab', url: 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(decoded) };
}
// disposition: from setWindowOpenHandler details. Real auth popups arrive
// as new-window with size features; target=_blank links arrive as tabs.
function classifyWindowOpen(url, disposition, role) {
  let scheme = '';
  try { scheme = new URL(url).protocol; } catch { return { action: 'block', reason: 'Unreadable link.' }; }
  if (scheme === 'about:') return { action: 'auth-popup' };
  if (scheme === 'mailto:') return mailtoTab(url);
  if (scheme !== 'http:' && scheme !== 'https:') return { action: 'block', reason: `Kept inside the app. That link tried to open another program (${scheme}), so it was stopped.` };
  if (isAuthUrl(url)) return { action: 'auth-popup' };
  // From inside a Muse instance, connect flows and muse.ai links stay
  // in that instance's session. From anywhere else they are Surf Fed tabs.
  if ((role === 'muse-slot' || role === 'auth-popup') && (isMuseUrl(url) || isConnectUrl(url))) return { action: 'auth-popup' };
  return { action: 'surf-tab', url };
}
// Same-window navigation inside a Muse slot.
function classifySlotNavigation(url) {
  let scheme = '';
  try { scheme = new URL(url).protocol; } catch { return { action: 'block' }; }
  if (scheme === 'mailto:') return mailtoTab(url);
  if (scheme === 'about:') return { action: 'allow' };
  if (scheme !== 'http:' && scheme !== 'https:') return { action: 'block' };
  if (isMuseUrl(url) || isAuthUrl(url) || isConnectUrl(url)) return { action: 'allow' };
  return { action: 'surf-tab', url };
}
const DANGEROUS_EXT = /\.(exe|msi|bat|cmd|ps1|scr|com|jar|vbs|jse|js|reg|dll|hta|lnk|iso|msix|cpl|wsf|pif|gadget|msp|scf|shb|vb|vbe|wsc|wsh)$/i;
function isDangerousDownload(name) { return DANGEROUS_EXT.test(String(name || '').replace(/[:\s.]+$/, '').replace(/::\$DATA$/i, '')); }
function uniqueDownloadName(name, exists) {
  let clean = String(name || 'download').replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '') || 'download';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean)) clean = '_' + clean;
  if (clean.length > 180) {
    const dot = clean.lastIndexOf('.');
    const ext = dot > 0 ? clean.slice(dot) : '';
    clean = clean.slice(0, 180 - ext.length) + ext;
  }
  if (!exists(clean)) return clean;
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let i = 1; i < 100000; i++) {
    const candidate = `${stem} (${i})${ext}`;
    if (!exists(candidate)) return candidate;
  }
  return clean + ' (' + Date.now() + ')';
}
module.exports = { classifyWindowOpen, classifySlotNavigation, isAuthUrl, isConnectUrl, isMuseUrl, isDangerousDownload, uniqueDownloadName };
