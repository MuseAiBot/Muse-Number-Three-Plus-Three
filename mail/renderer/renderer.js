'use strict';
let S = null; // public state from main
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400); }
const svcOf = (a) => S.services.find((s) => s.id === a.serviceId);
const iconHtml = (s) => s ? `<img class="badgeImg" src="../assets/icons/${esc(s.id)}.png" alt="" data-initials="${esc(s.initials || (s.name || '?').slice(0, 2).toUpperCase())}" data-color="${esc(s.color || '#334155')}">` : '';
const accOf = (id) => S.accounts.find((a) => a.id === id);
const BOTTED_GROUPS = ['ai-agents-botted', 'disposable', 'forwarding'];
const isBottedMode = () => S.mailList === 'botted';
const serviceVisible = (svc) => !!svc && (isBottedMode() ? BOTTED_GROUPS.includes(svc.group) : svc.group !== 'ai-agents-botted');
const accountVisible = (a) => serviceVisible(svcOf(a));
const visibleAccounts = () => S.accounts.filter(accountVisible);
const isBotAccount = (a) => svcOf(a)?.group === 'ai-agents-botted';
const isPublicAccount = (a) => svcOf(a)?.group === 'disposable';
function warnTag(svc) {
  if (!svc) return '';
  if (svc.group === 'disposable') return '<div class="publicTag">⚠ PUBLIC INBOX — ANYONE WHO KNOWS THE ADDRESS CAN READ IT. NEVER FOR PRIVATE CODES.</div>';
  if (svc.group === 'ai-agents-botted') return '<div class="botTag">🤖 BOTTED MAIL — AI AGENT, NOT HUMAN MAIL</div>';
  return '';
}
function errorOf(id) {
  const e = S.errors && S.errors[id];
  if (!e) return null;
  if (typeof e === 'string') return { message: e };
  return { message: e.message || e.description || 'This pane could not load, or the provider blocked sign-in in the app.', url: e.url || e.validatedURL || '', code: e.code ?? e.errorCode ?? '' };
}
// Icon fallback without inline onerror (CSP blocks it): delegated capture listener.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.classList.contains('badgeImg')) return;
  const span = document.createElement('span');
  span.className = 'badge'; span.style.background = img.dataset.color || '#334155';
  span.textContent = img.dataset.initials || '?';
  img.replaceWith(span);
}, true);
async function act(promise, msg) { try { S = await promise; render(); if (msg) toast(msg); } catch (e) { toast(String(e.message || e)); } }

function renderRail() {
  const q = $('#search').value.trim().toLowerCase();
  const groups = new Map();
  const botted = isBottedMode();
  const visible = S.services.filter(serviceVisible);
  for (const s of visible) {
    const svcMatch = !q || [s.name, s.id, s.group, ...(s.domains || [])].join(' ').toLowerCase().includes(q);
    const labelMatch = q && S.accounts.some((a) => a.serviceId === s.id && a.label.toLowerCase().includes(q));
    if (q && !svcMatch && !labelMatch) continue;
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(s);
  }
  let html = botted
    ? '<div class="bottedBanner">🤖 BOTTED MAIL<br><span>AI AGENTS ONLY — NOT HUMAN MAIL</span><br><small>Agent inboxes, disposable public mail, and aliases. The original human mail list is hidden until you swap back.</small></div>'
    : '<div class="humanBanner">👤 HUMAN MAIL<br><span>Original list — real people inboxes</span></div>';
  for (const [group, services] of groups) {
    html += `<div class="group">${esc(group)}</div>`;
    for (const s of services) {
      const accs = S.accounts.filter((a) => a.serviceId === s.id);
      const expanded = S.expandedServiceIds.includes(s.id) || accs.length > 0 || !!q;
      html += `<div class="svc ${s.forwardingOnly ? 'forwarding' : ''}">
        <button class="svcHead" data-expand="${esc(s.id)}">
          ${iconHtml(s)}
          <span><span class="svcName">${esc(s.name)}</span>${s.forwardingOnly ? '<div class="fwdTag">FORWARDING ONLY — NO MAILBOX</div>' : ''}${warnTag(s)}</span>
        </button>`;
      if (expanded) {
        html += '<div class="subs">';
        for (const a of accs) {
          if (q && !a.label.toLowerCase().includes(q) && ![s.name, s.id, s.group].join(' ').toLowerCase().includes(q)) continue;
          const on = S.paneAccountIds.includes(a.id);
          const unread = S.unread[a.id] || 0;
          html += `<div class="tile ${on ? 'on' : ''}" data-open="${esc(a.id)}" role="button" tabindex="0">
            <span class="lbl">${esc(a.label)}</span>${isBotAccount(a) ? '<span class="miniBot">🤖 BOTTED</span>' : ''}${isPublicAccount(a) ? '<span class="miniPublic">⚠ PUBLIC</span>' : ''}${unread ? `<span class="unread">${unread}</span>` : ''}
            <button class="pencil" data-rename="${esc(a.id)}" title="Rename" aria-label="Rename ${esc(a.label)}">✎</button></div>`;
        }
        html += `<button class="addBtn" data-add="${esc(s.id)}">+ add account</button></div>`;
      }
      html += '</div>';
    }
  }
  $('#services').innerHTML = html || '<div class="group">No services match</div>';
}

function paneHtml(accountId, idx, flexGrow) {
  const a = accOf(accountId); if (!a) return '';
  const s = svcOf(a);
  const options = visibleAccounts().map((x) => `<option value="${esc(x.id)}" ${x.id === a.id ? 'selected' : ''}>${isBotAccount(x) ? '🤖 ' : ''}${esc(svcOf(x)?.name || '')} · ${esc(x.label)}</option>`).join('');
  const liveUrl = (S.liveUrls && S.liveUrls[a.id]) || s?.webmailUrl || '';
  const dark = a.darkMode === true ? 'dark' : a.darkMode === false ? 'off' : 'auto';
  const err = errorOf(a.id);
  const errUrl = err?.url || liveUrl;
  return `<section class="pane" style="flex:${flexGrow} 1 0" data-pane="${idx}">
    <div class="paneHead ${S.activePane === idx ? 'active' : ''}" data-activate="${idx}">
      ${iconHtml(s)}
      <span class="paneLbl">${esc(a.label)}</span>${isBotAccount(a) ? '<span class="miniBot">🤖 BOTTED — NOT HUMAN</span>' : ''}${isPublicAccount(a) ? '<span class="miniPublic">⚠ PUBLIC INBOX</span>' : ''}<span class="paneSvc">${esc(s?.name || '')}${s?.forwardingOnly ? ' · FORWARDING ONLY — NO MAILBOX, management page' : ''}</span>
      <select data-picker="${idx}" aria-label="Account for pane ${idx + 1}">${options}</select>
      <span class="addr" title="${esc(liveUrl)}">${esc(liveUrl)}</span>
      <button class="paneBtn darkPaneBtn" data-dark-acc="${esc(a.id)}" title="Pane dark mode: auto follows global, dark forces invert, off never inverts (for providers with their own dark mode)">🌙 ${dark.toUpperCase()}</button>
      <button class="paneBtn" data-view="back" data-acc="${esc(a.id)}">←</button>
      <button class="paneBtn" data-view="forward" data-acc="${esc(a.id)}">→</button>
      <button class="paneBtn" data-view="reload" data-acc="${esc(a.id)}">↻</button>
      <button class="paneBtn" data-view="home" data-acc="${esc(a.id)}">⌂</button>
      <button class="paneBtn" data-view="external" data-acc="${esc(a.id)}">↗</button>
      <button class="paneBtn" data-rename="${esc(a.id)}" title="Rename">✎</button>
      <button class="paneBtn" data-delete="${esc(a.id)}" title="Delete account and wipe its session">🗑</button>
    </div>
    <div class="paneView" data-view-for="${esc(a.id)}"${err ? ' data-has-error="1"' : ''}>${err ? `<div class="errorOverlay" role="alert">
      <div class="errorTitle">⚠ ${esc(a.label)} could not load</div>
      <p>${esc(err.message)}${err.code !== '' && err.code != null ? ` <span class="errorCode">(${esc(err.code)})</span>` : ''}</p>
      <p class="errorHint">Some providers, Google included, can block sign-in inside app webviews. MuseAi-Mail never asks for or stores your password. Open it in your system browser, copy the link, or retry here.</p>
      ${errUrl ? `<div class="errorUrl">${esc(errUrl)}</div>` : ''}
      <div class="errorBtns">
        <button class="paneBtn" data-err-action="external" data-acc="${esc(a.id)}" data-url="${esc(errUrl)}">Open in system browser</button>
        <button class="paneBtn" data-err-action="copy" data-acc="${esc(a.id)}" data-url="${esc(errUrl)}">Copy link</button>
        <button class="paneBtn" data-err-action="retry" data-acc="${esc(a.id)}" data-url="${esc(errUrl)}">Retry</button>
      </div></div>` : ''}</div>
  </section>`;
}
function placeholderHtml(idx, flexGrow) {
  return `<section class="pane placeholderPane" style="flex:${flexGrow} 1 0" data-pane="${idx}">
    <div class="placeholderBox"><div class="placeholderTitle">No ${isBottedMode() ? 'botted' : 'human'} account for this pane yet</div>
    <p>Use <b>+ add account</b> under a service on the left, or swap the ${isBottedMode() ? '🤖 BOTTED' : '👤 HUMAN'} list. Human and botted accounts never mix in panes.</p></div>
  </section>`;
}

function surfHtml() {
  return `<section class="pane" style="flex:1 1 0">
    <div class="paneHead active">
      <img class="badgeImg" src="../assets/icons/surf-fed.png" alt="" data-initials="SF" data-color="#0369a1">
      <span class="paneLbl">Surf Fed</span><span class="paneSvc">browse the web</span>
      <form id="surfForm"><input id="surfAddr" value="${esc(S.surfUrl || 'https://www.fedpromptly.com/')}" aria-label="Address or search" spellcheck="false"><button class="paneBtn" type="submit">GO</button></form>
      <button class="paneBtn" data-view="back" data-acc="${esc(S.surfId)}">←</button>
      <button class="paneBtn" data-view="forward" data-acc="${esc(S.surfId)}">→</button>
      <button class="paneBtn" data-view="reload" data-acc="${esc(S.surfId)}">↻</button>
      <button class="paneBtn" data-view="home" data-acc="${esc(S.surfId)}">⌂ FedPromptly</button>
      <button class="paneBtn" data-view="external" data-acc="${esc(S.surfId)}">↗</button>
    </div>
    <div class="paneView" data-view-for="${esc(S.surfId)}"></div>
  </section>`;
}
function renderChrome() {
  const total = Object.values(S.unread || {}).reduce((n, v) => n + (Number(v) || 0), 0);
  const ut = $('#unreadTotal');
  if (ut) { ut.textContent = total ? `✉ ${total} unread` : '✉ 0 unread'; ut.classList.toggle('hasUnread', total > 0); }
  const banner = $('#updateBanner');
  if (banner) {
    const u = S.updateInfo;
    if (u && (u.version || u.url || u.downloadUrl)) {
      banner.hidden = false;
      banner.innerHTML = `<span>⬆ Update available${u.version ? `: <b>${esc(u.version)}</b>` : ''}${u.notes ? ` — ${esc(u.notes)}` : ''}</span>
        <button class="paneBtn" data-update-open="${esc(u.url || u.downloadUrl || '')}">Download</button>
        <button class="paneBtn" data-update-dismiss="1" aria-label="Dismiss update banner">✕</button>`;
    } else { banner.hidden = true; banner.innerHTML = ''; }
  }
}
function renderStage() {
  const stage = $('#stage');
  renderChrome();
  // Preserve Surf Fed address input across re-renders (unread/title pushes rebuild stage).
  const prevSurf = $('#surfAddr');
  const surfFocus = prevSurf && document.activeElement === prevSurf
    ? { value: prevSurf.value, start: prevSurf.selectionStart, end: prevSurf.selectionEnd } : null;
  document.body.dataset.theme = S.theme || 'blue';
  const dt = $('#darkToggle'); if (dt) { dt.textContent = S.darkMode ? '🌙 DARK ON' : '☀️ DARK OFF'; dt.classList.toggle('on', !!S.darkMode); }
  const ts = $('#themeSelect'); if (ts) ts.value = S.theme || 'blue';
  const bt = $('#bottedToggle');
  if (bt) { const on = S.mailList === 'botted'; bt.textContent = on ? '👤 HUMAN MAIL' : '🤖 BOTTED MAIL'; bt.classList.toggle('on', on); }
  if (S.mode === 'surf') {
    document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === 'surf'));
    stage.innerHTML = surfHtml();
    if (surfFocus) {
      const input = $('#surfAddr');
      input.value = surfFocus.value; input.focus();
      try { input.setSelectionRange(surfFocus.start, surfFocus.end); } catch {}
    }
    const form = $('#surfForm');
    form.addEventListener('submit', (e) => { e.preventDefault(); act(window.mail.setUi({ surfUrl: $('#surfAddr').value })); });
    requestAnimationFrame(reportLayout);
    return;
  }
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  if (S.mode === 'stack') {
    stage.innerHTML = `<div class="note">STACK = preview bands. Tap a band to load that account full-size. Real app keeps max 3 live webviews — more gets heavy and slow.</div>
      <div id="stack">${visibleAccounts().map((a) => { const s = svcOf(a); const u = S.unread[a.id] || 0;
        return `<div class="band" data-open="${esc(a.id)}"><button class="pencil" data-rename="${esc(a.id)}" title="Rename">✎</button>
          <div class="big">${esc(a.label)}${u ? ` <span class="unread" style="background:#f43f5e;border-radius:99px;padding:0 10px;font-size:16px">${u}</span>` : ''}</div>
          <div class="meta">${isBotAccount(a) ? '🤖 BOTTED — NOT HUMAN · ' : ''}${isPublicAccount(a) ? '⚠ PUBLIC INBOX — ANYONE CAN READ · ' : ''}${esc(s?.name || '')}${s?.forwardingOnly ? ' · FORWARDING ONLY — NO MAILBOX' : ''} · ${esc((S.liveUrls && S.liveUrls[a.id]) || s?.webmailUrl || '')}</div>
          <div class="hint">Tap to open in single view</div></div>`; }).join('')}</div>`;
    window.mail.setLayout([]);
    return;
  }
  const n = S.mode === 'split3' ? 3 : S.mode === 'split2' ? 2 : 1;
  const vis = visibleAccounts();
  const panes = [...new Set(S.paneAccountIds.filter((id) => { const a = accOf(id); return a && accountVisible(a); }))].slice(0, n);
  for (const a of vis) { if (panes.length >= n) break; if (!panes.includes(a.id)) panes.push(a.id); }
  const weights = n === 1 ? [1] : n === 2 ? S.ratios : [S.ratios[0], S.ratios[1], Math.max(0.15, 1 - S.ratios[0] - S.ratios[1])];
  let html = S.mode === 'single' ? '' : '<div class="note">Real app: 2–3 live webviews max — more than that gets heavy and slow.</div>';
  for (let i = 0; i < n; i++) {
    if (i) html += `<div class="divider" data-divider="${i - 1}" title="Drag to resize"></div>`;
    html += panes[i] ? paneHtml(panes[i], i, weights[i] || 1 / n) : placeholderHtml(i, weights[i] || 1 / n);
  }
  stage.innerHTML = html || '<div class="note">No accounts yet — use + under a service on the left.</div>';
  requestAnimationFrame(reportLayout);
}

function reportLayout() {
  const rects = [...document.querySelectorAll('.paneView:not([data-has-error])')].map((el) => {
    const r = el.getBoundingClientRect();
    return { accountId: el.dataset.viewFor, x: r.x, y: r.y, width: r.width, height: r.height };
  }).filter((r) => r.width > 0 && r.height > 0);
  window.mail.setLayout(rects).catch(() => {});
}
function render() { if (!S) return; renderRail(); renderStage(); }

async function openAccount(id) {
  const panes = S.paneAccountIds.slice();
  panes[S.activePane] = id;
  await act(window.mail.setUi({ paneAccountIds: panes, mode: (S.mode === 'stack' || S.mode === 'surf') ? 'single' : S.mode }));
}
function startRename(id, anchorEl) {
  const a = accOf(id); if (!a) return;
  const input = document.createElement('input');
  input.className = 'renameInput'; input.value = a.label; input.maxLength = 24;
  anchorEl.replaceWith(input); input.focus(); input.select();
  let done = false;
  const commit = async (save) => {
    if (done) return; done = true;
    if (save && input.value.trim() && input.value.trim() !== a.label) await act(window.mail.renameAccount(id, input.value), `Renamed to ${input.value.trim()}`);
    else render();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(true); if (e.key === 'Escape') commit(false); e.stopPropagation(); });
  input.addEventListener('blur', () => commit(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

document.addEventListener('click', async (e) => {
  const upd = e.target.closest('[data-update-open]');
  if (upd) {
    const url = upd.dataset.updateOpen;
    const api = window.museMail || window.mail;
    try {
      if (api.openUpdate) await api.openUpdate(url);
      else if (api.openExternal) await api.openExternal(url);
      else if (url) toast(`Update: ${url}`);
    } catch (err) { toast(String(err.message || err)); }
    return;
  }
  if (e.target.closest('[data-update-dismiss]')) { const b = $('#updateBanner'); if (b) { b.hidden = true; b.innerHTML = ''; } if (S) S.updateInfo = null; return; }
  const darkBtn = e.target.closest('[data-dark-acc]');
  if (darkBtn) {
    e.stopPropagation();
    const a = accOf(darkBtn.dataset.darkAcc); if (!a) return;
    const order = ['auto', 'dark', 'off'];
    const cur = a.darkMode === true ? 'dark' : a.darkMode === false ? 'off' : 'auto'; const next = order[(order.indexOf(cur) + 1) % 3];
    const api = window.museMail || window.mail;
    try {
      const val = next === 'dark' ? true : next === 'off' ? false : null; if (api.setAccountDarkMode) { const r = await api.setAccountDarkMode(a.id, val); if (r && r.accounts) S = r; else a.darkMode = val; }
      else { const r = await window.mail.setUi({ accountDark: { [a.id]: next } }).catch(() => null); if (r && r.accounts) S = r; else a.darkMode = next; }
      render(); toast(`${a.label} dark: ${next}`);
    } catch (err) { toast(String(err.message || err)); }
    return;
  }
  const errBtn = e.target.closest('[data-err-action]');
  if (errBtn) {
    e.stopPropagation();
    const { errAction, acc, url } = errBtn.dataset;
    const api = window.museMail || window.mail;
    try {
      if (errAction === 'external') {
        if (api.openExternal) await api.openExternal(url);
        else await window.mail.viewAction(acc, 'external');
      } else if (errAction === 'copy') {
        if (api.copyText) await api.copyText(url);
        else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
        else throw new Error('Copy not available');
        toast('Link copied');
      } else if (errAction === 'retry') {
        if (api.retryAccount) await api.retryAccount(acc);
        else await window.mail.viewAction(acc, 'reload');
        if (S.errors) delete S.errors[acc];
        render();
      }
    } catch (err) { toast(String(err.message || err)); }
    return;
  }
  const rename = e.target.closest('[data-rename]');
  if (rename) { e.stopPropagation(); startRename(rename.dataset.rename, rename); return; }
  const add = e.target.closest('[data-add]');
  if (add) { await act(window.mail.addAccount(add.dataset.add), 'Account added'); return; }
  const expand = e.target.closest('[data-expand]');
  if (expand) {
    const id = expand.dataset.expand;
    const set = new Set(S.expandedServiceIds);
    if (set.has(id) && !S.accounts.some((a) => a.serviceId === id)) set.delete(id); else set.add(id);
    await act(window.mail.setUi({ expandedServiceIds: [...set] })); return;
  }
  const del = e.target.closest('[data-delete]');
  if (del) {
    const a = accOf(del.dataset.delete);
    if (a && confirm(`Delete ${a.label} (${svcOf(a)?.name}) and wipe its signed-in session? This cannot be undone.`)) {
      await act(window.mail.deleteAccount(a.id), `${a.label} deleted, session wiped`);
    } return;
  }
  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) { await window.mail.viewAction(viewBtn.dataset.acc, viewBtn.dataset.view).catch((err) => toast(String(err.message || err))); return; }
  const open = e.target.closest('[data-open]');
  if (open) { await openAccount(open.dataset.open); return; }
  const head = e.target.closest('[data-activate]');
  if (head && !e.target.closest('select,button')) { S.activePane = Number(head.dataset.activate); renderStage(); window.mail.setUi({ activePane: S.activePane }).catch(() => {}); }
});
document.addEventListener('change', async (e) => {
  const picker = e.target.closest('[data-picker]');
  if (!picker) return;
  const idx = Number(picker.dataset.picker);
  const panes = S.paneAccountIds.slice();
  const other = panes.indexOf(picker.value);
  if (other !== -1 && other !== idx) panes[other] = panes[idx]; // swap instead of duplicating a live view
  panes[idx] = picker.value;
  await act(window.mail.setUi({ paneAccountIds: panes, activePane: idx }));
});
$('#modes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]'); if (b) act(window.mail.setUi({ mode: b.dataset.mode }));
});
$('#search').addEventListener('input', renderRail);
$('#bottedToggle').addEventListener('click', () => act(window.mail.setUi({ mailList: S.mailList === 'botted' ? 'human' : 'botted' }), S.mailList === 'botted' ? 'Human mail list' : 'Botted mail: AI agents, not human mail'));
$('#darkToggle').addEventListener('click', () => act(window.mail.setUi({ darkMode: !S.darkMode }), S.darkMode ? 'Dark mode off' : 'Dark mode on, every instance'));
$('#themeSelect').addEventListener('change', (e) => act(window.mail.setUi({ theme: e.target.value })));
$('#customForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await act(window.mail.addCustomService($('#customName').value, $('#customUrl').value), 'Custom service added');
  $('#customName').value = ''; $('#customUrl').value = '';
});
// Divider drag: adjust ratios, re-render pane flex, report new rects.
document.addEventListener('pointerdown', (e) => {
  const div = e.target.closest('[data-divider]'); if (!div) return;
  e.preventDefault();
  const stage = $('#stage'); const rect = stage.getBoundingClientRect();
  const move = (ev) => {
    const r = Math.min(0.85, Math.max(0.15, (ev.clientY - rect.top) / rect.height));
    S.ratios = S.mode === 'split3' && div.dataset.divider === '1' ? [S.ratios[0], Math.max(0.15, r - S.ratios[0])] : [r, 1 - r];
    renderStage();
  };
  const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); window.mail.setUi({ ratios: S.ratios }).catch(() => {}); };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
});
document.addEventListener('keydown', (e) => {
  if (!S || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'k') { e.preventDefault(); const q = $('#search'); q.focus(); q.select(); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (typing) return;
  if (/^[1-9]$/.test(key)) {
    const a = visibleAccounts()[Number(key) - 1];
    if (a) { e.preventDefault(); openAccount(a.id); }
  } else if (key === 'b') { e.preventDefault(); $('#bottedToggle').click(); }
  else if (key === 'd') { e.preventDefault(); $('#darkToggle').click(); }
  else if (key === 't') { e.preventDefault(); act(window.mail.setUi({ mode: 'surf' })); }
});
new ResizeObserver(() => { if (S && S.mode !== 'stack') requestAnimationFrame(reportLayout); }).observe($('#stage'));
window.mail.onState((s) => { S = s; render(); });
window.mail.getState().then((s) => { S = s; render();
  if (window.mail.checkForUpdate) window.mail.checkForUpdate().then((u) => { if (u && u.updateAvailable) { S.updateInfo = { version: u.latest, url: u.url, notes: 'MuseAi-Mail ' + u.latest + ' is available. You have ' + u.current + '.' }; render(); } }).catch(() => {});
}).catch((e) => toast(String(e.message || e)));
