'use strict';
const $ = (id) => document.getElementById(id);
let state = null, recorder = null, chunks = [], stream = null, levelTimer = null;
let pendingAction = null, countdownTimer = null;

function notice(msg) {
  const n = $('notice'); n.textContent = msg; n.hidden = false;
  setTimeout(() => { n.hidden = true; }, 4500);
}
function reportChromeHeight() {
  buddy.chromeHeight($('bottombar').offsetHeight);
}
function render(s) {
  state = s;
  $('mode-muse').classList.toggle('is-active', s.mode === 'muse');
  $('mode-surf').classList.toggle('is-active', s.mode === 'surf');
  $('surf-tools').hidden = s.mode !== 'surf';
  $('ad-stats').textContent = s.settings.adBlock ? `${s.adStats.blocked} blocked` : '';
  const bar = $('tabbar'); bar.innerHTML = '';
  if (s.mode === 'muse') {
    s.slots.forEach((slot, i) => {
      const b = document.createElement('button');
      b.className = 'tab' + (i === s.activeSlot ? ' is-active' : '');
      b.textContent = slot.label;
      b.onclick = () => buddy.switchSlot(i);
      bar.appendChild(b);
    });
    const all = document.createElement('button');
    all.className = 'tab' + (s.activeSlot === s.allSlot ? ' is-active' : '');
    all.textContent = 'All Muses';
    all.title = 'All six Muses, three at a time. Scroll on this bar to move by three.';
    all.onclick = () => buddy.switchSlot(s.allSlot);
    bar.appendChild(all);
    if (s.activeSlot === s.allSlot) {
      const prev = document.createElement('button');
      prev.className = 'tab'; prev.style.flex = '0 0 44px'; prev.textContent = '<';
      prev.title = 'Previous three Muses'; prev.disabled = s.allPage === 0;
      prev.onclick = () => buddy.allPage(-1);
      const label = document.createElement('button');
      label.className = 'tab is-active'; label.style.flex = '0 0 150px';
      label.textContent = s.allPage === 0 ? 'Showing 3 - 2 - 1' : 'Showing 4 - 5 - 6';
      label.title = 'Scroll to move by three';
      const next = document.createElement('button');
      next.className = 'tab'; next.style.flex = '0 0 44px'; next.textContent = '>';
      next.title = 'Next three Muses'; next.disabled = s.allPage === 1;
      next.onclick = () => buddy.allPage(1);
      bar.append(prev, label, next);
    }
  } else {
    s.surfTabs.forEach((tab, i) => {
      const b = document.createElement('button');
      b.className = 'tab' + (i === s.activeSurf ? ' is-active' : '');
      const label = document.createElement('span');
      label.textContent = (tab.loading ? 'Loading: ' : '') + (tab.title || tab.url);
      label.title = tab.url;
      const close = document.createElement('span');
      close.className = 'close'; close.textContent = 'x'; close.title = 'Close tab';
      close.onclick = (e) => { e.stopPropagation(); buddy.surfClose(i); };
      b.append(label, close);
      b.onclick = () => buddy.surfActivate(i);
      bar.appendChild(b);
    });
    const add = document.createElement('button');
    add.className = 'tab'; add.textContent = '+ New tab'; add.style.flex = '0 0 110px';
    add.onclick = () => buddy.surfNew();
    bar.appendChild(add);
    const active = s.surfTabs[s.activeSurf];
    if (active && document.activeElement !== $('address')) $('address').value = active.url;
  }
  const set = s.settings;
  $('tts-rate').value = set.ttsRate;
  reportChromeHeight();
}
buddy.onState(render);
// Scroll by three: wheel over the tab bar while All Muses is open pages
// 3-2-1 to 4-5-6 and back. One page per scroll gesture.
let allWheelAt = 0;
$('tabbar').addEventListener('wheel', (e) => {
  if (!state || state.mode !== 'muse' || state.activeSlot !== state.allSlot) return;
  e.preventDefault();
  const now = Date.now();
  if (now - allWheelAt < 450) return;
  allWheelAt = now;
  buddy.allPage(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1);
}, { passive: false });
buddy.onNotice(notice);
buddy.getState().then((s) => { if (s) render(s); });
window.addEventListener('resize', reportChromeHeight);

$('mode-muse').onclick = () => buddy.setMode('muse');
$('mode-surf').onclick = () => buddy.setMode('surf');
$('nav-back').onclick = () => buddy.surfNav('back');
$('nav-forward').onclick = () => buddy.surfNav('forward');
$('nav-reload').onclick = () => buddy.surfNav('reload');
$('nav-home').onclick = () => buddy.surfNav('home');
$('bookmark').onclick = () => buddy.bookmarkCurrent();
$('reader').onclick = () => buddy.reader();
$('zoom-in').onclick = () => buddy.zoom(0.5);
$('zoom-out').onclick = () => buddy.zoom(-0.5);
$('address').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const r = await buddy.surfGo($('address').value);
  if (r && r.error) notice(r.error);
});
$('find').addEventListener('input', (e) => e.target.value ? buddy.find(e.target.value) : buddy.findStop());
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') { e.preventDefault(); buddy.surfNew(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); buddy.setMode('surf'); $('address').focus(); $('address').select(); }
  // Ctrl+1 through Ctrl+6 switch to that Muse number directly.
  if ((e.ctrlKey || e.metaKey) && /^[1-6]$/.test(e.key) && state) {
    const i = state.slots.findIndex((slot) => slot.id === Number(e.key));
    if (i >= 0) buddy.switchSlot(i);
  }
});

// ---- Text to speech ---------------------------------------------------------
function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' Code block skipped. ')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/[#>*_`|]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function loadVoices() {
  const sel = $('tts-voice'); const voices = speechSynthesis.getVoices();
  sel.innerHTML = '';
  voices.forEach((v) => {
    const o = document.createElement('option');
    o.value = v.name; o.textContent = `${v.name} (${v.lang})`;
    if (state && state.settings.ttsVoice === v.name) o.selected = true;
    sel.appendChild(o);
  });
}
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speak(text) {
  if (!('speechSynthesis' in window)) return notice('Text to speech is not available in this build.');
  const clean = cleanForSpeech(text);
  if (!clean) return notice('Nothing to read.');
  speechSynthesis.cancel();
  // Chunk long replies so nothing is skipped or repeated.
  const chunks = clean.match(/[^.!?]+[.!?]+|\S.{0,240}/g) || [clean];
  for (const chunk of chunks) {
    const u = new SpeechSynthesisUtterance(chunk.trim());
    const voice = speechSynthesis.getVoices().find((v) => v.name === $('tts-voice').value);
    if (voice) u.voice = voice;
    u.rate = Number($('tts-rate').value) || 1;
    if (state) { u.pitch = state.settings.ttsPitch; u.volume = state.settings.ttsVolume; }
    speechSynthesis.speak(u);
  }
  $('voice-state').textContent = 'Reading aloud';
}
$('read').onclick = async () => speak(await buddy.readTarget());
$('tts-pause').onclick = () => {
  if (speechSynthesis.paused) { speechSynthesis.resume(); $('tts-pause').textContent = 'Pause'; }
  else { speechSynthesis.pause(); $('tts-pause').textContent = 'Resume'; }
};
$('tts-stop').onclick = () => { speechSynthesis.cancel(); $('voice-state').textContent = 'Mic off'; };
$('tts-voice').onchange = (e) => buddy.saveSettings({ ttsVoice: e.target.value });
$('tts-rate').onchange = (e) => buddy.saveSettings({ ttsRate: Number(e.target.value) });
buddy.onReadText(speak);

// ---- Dictation ---------------------------------------------------------------
async function startDictation() {
  if (recorder && recorder.state === 'recording') return stopDictation();
  if ('speechSynthesis' in window) speechSynthesis.cancel(); // never transcribe itself
  try {
    const deviceId = state && state.settings.micDeviceId;
    stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });
  } catch (e) {
    notice('Microphone blocked. Check Windows Settings, Privacy, Microphone, and allow this app. Everything else still works.');
    return;
  }
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = finishDictation;
  recorder.start();
  $('mic').classList.add('recording'); $('mic').textContent = 'Stop';
  $('voice-state').textContent = 'Listening. Mic is live.';
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  levelTimer = setInterval(() => {
    analyser.getByteFrequencyData(data);
    const avg = data.reduce((a, b) => a + b, 0) / data.length;
    $('level-fill').style.width = Math.min(100, avg * 1.6) + '%';
  }, 80);
  setTimeout(() => { if (recorder && recorder.state === 'recording') { notice('Dictation cap reached, stopping.'); stopDictation(); } }, 5 * 60 * 1000);
}
function stopDictation() { if (recorder && recorder.state === 'recording') recorder.stop(); }
async function finishDictation() {
  clearInterval(levelTimer); $('level-fill').style.width = '0';
  if (stream) stream.getTracks().forEach((t) => t.stop());
  $('mic').classList.remove('recording'); $('mic').classList.add('processing');
  $('mic').textContent = 'Working'; $('voice-state').textContent = 'Transcribing on this computer.';
  const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
  const buf = await blob.arrayBuffer();
  let binary = ''; const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const result = await buddy.transcribe(btoa(binary), blob.type);
  $('mic').classList.remove('processing'); $('mic').innerHTML = '&#127908; Dictate';
  $('voice-state').textContent = 'Mic off';
  if (!result || result.error) return notice((result && result.error) || 'Voice engine gave no answer.');
  if (!result.text) return notice(result.reason === 'too-short' ? 'Too short, heard nothing.' : 'No speech detected.');
  handleTranscript(result.text);
}
async function handleTranscript(text) {
  const cmd = await buddy.parseCommand(text);
  if (cmd) return runCommand(cmd);
  const box = $('transcript');
  box.value = (box.value ? box.value.replace(/\s+$/, '') + ' ' : '') + text;
  box.focus();
}
function runCommand(cmd) {
  switch (cmd.type) {
    case 'send': return confirmAction('Sending', async () => { await insertTranscript(); buddy.sendEnter(); });
    case 'clear': return confirmAction('Clearing dictation', () => { $('transcript').value = ''; });
    case 'newline': $('transcript').value += '\n'; break;
    case 'paragraph': $('transcript').value += '\n\n'; break;
    case 'mode': buddy.setMode(cmd.mode); break;
    case 'slot': buddy.switchSlot(cmd.index); break;
    case 'all-page': buddy.allPage(cmd.delta); break;
    case 'read': $('read').click(); break;
    case 'stop-reading': $('tts-stop').click(); break;
    case 'stop-listening': stopDictation(); break;
    case 'scroll': buddy.scroll(cmd.direction); break;
    case 'back': state.mode === 'surf' ? buddy.surfNav('back') : notice('Back is a Surf Fed command.'); break;
    case 'forward': state.mode === 'surf' ? buddy.surfNav('forward') : notice('Forward is a Surf Fed command.'); break;
    case 'new-tab': buddy.surfNew(); break;
    case 'close-tab': if (state.mode === 'surf') confirmAction('Closing tab', () => buddy.surfClose(state.activeSurf)); break;
    case 'bookmark': buddy.bookmarkCurrent(); break;
  }
}
// Cancel window: send, clear, and close never fire instantly from voice.
function confirmAction(label, fn) {
  cancelPending();
  const ms = state ? state.settings.cancelWindowMs : 2500;
  if (!ms) return fn();
  pendingAction = fn;
  $('cancel-action').hidden = false; $('countdown').hidden = false;
  let left = Math.ceil(ms / 1000);
  $('countdown').textContent = `${label} in ${left}...`;
  countdownTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { const f = pendingAction; cancelPending(); if (f) f(); }
    else $('countdown').textContent = `${label} in ${left}...`;
  }, 1000);
  reportChromeHeight();
}
function cancelPending() {
  clearInterval(countdownTimer); pendingAction = null;
  $('cancel-action').hidden = true; $('countdown').hidden = true;
}
$('cancel-action').onclick = () => { cancelPending(); notice('Cancelled. Nothing sent.'); };
async function insertTranscript() {
  const text = $('transcript').value.trim();
  if (!text) return false;
  const ok = await buddy.insertText(text);
  if (ok) $('transcript').value = '';
  return ok;
}
$('mic').onclick = startDictation;
buddy.onToggleDictation(startDictation);
$('insert').onclick = insertTranscript;
$('send').onclick = async () => { if (await insertTranscript()) buddy.sendEnter(); };
$('transcript').addEventListener('keydown', async (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const cmd = await buddy.parseCommand($('transcript').value);
    if (cmd) { $('transcript').value = ''; runCommand(cmd); }
    else $('send').click();
  }
});

// ---- Panels: settings, downloads, bookmarks and history ---------------------
function togglePanel(html) {
  const p = $('panel');
  if (!p.hidden && p.dataset.html === html) { p.hidden = true; return; }
  p.dataset.html = html; p.innerHTML = html; p.hidden = false;
}
function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
$('panel-settings').onclick = () => {
  const s = state.settings;
  const check = (key, label) => `<label>${label}<input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
  togglePanel(`<h2>Settings</h2>
    ${check('autoSend', 'Voice send it sends after the cancel window')}
    ${check('holdToTalk', 'Hold to talk')}
    ${check('autoRead', 'Read new replies aloud automatically')}
    ${check('adBlock', 'Surf Fed ad and tracker blocker')}
    ${check('darkReader', 'Surf Fed dark reader')}
    ${check('cookieDismiss', 'Surf Fed cookie banner dismissal (clicks accept)')}
    ${check('notifications', 'Notifications')}
    ${check('minimizeToTray', 'Close button minimizes to tray')}
    ${check('startOnLogin', 'Start on login')}
    <label>Cancel window seconds<input type="number" min="0" max="10" step="0.5" data-set-num="cancelWindowMs" value="${s.cancelWindowMs / 1000}"></label>
    <label>Voice model<select data-set-sel="voiceModel">
      ${['tiny.en', 'base.en', 'small.en', 'medium.en'].map((m) => `<option ${s.voiceModel === m ? 'selected' : ''}>${m}</option>`).join('')}
    </select></label>
    <label>History<select data-set-sel="historyRetention">
      <option value="keep" ${s.historyRetention === 'keep' ? 'selected' : ''}>Keep</option>
      <option value="clear-on-close" ${s.historyRetention === 'clear-on-close' ? 'selected' : ''}>Clear on close</option>
    </select></label>
    <div class="row"><span>Version ${esc(state.version)}. Unsigned build: Windows shows SmartScreen, choose More info, then Run anyway.</span></div>
    <div class="row"><button id="set-update">Check for updates</button><button id="set-clear-surf">Clear Surf Fed site data</button></div>
    <div class="row"><span>Shortcuts: Ctrl+Alt+Space dictate, Ctrl+T new tab, Ctrl+L address bar, Ctrl+1 to Ctrl+6 switch Muse by number, All Muses tab shows three at a time and scrolls by three.</span></div>`);
  document.querySelectorAll('[data-set]').forEach((el) => el.onchange = () => buddy.saveSettings({ [el.dataset.set]: el.checked }));
  document.querySelectorAll('[data-set-sel]').forEach((el) => el.onchange = () => buddy.saveSettings({ [el.dataset.setSel]: el.value }));
  document.querySelectorAll('[data-set-num]').forEach((el) => el.onchange = () => buddy.saveSettings({ cancelWindowMs: Number(el.value) * 1000 }));
  $('set-update').onclick = async () => { const r = await buddy.checkUpdate(); notice(r.message); };
  $('set-clear-surf').onclick = () => buddy.clearSurfData();
};
$('panel-downloads').onclick = () => {
  const rows = state.downloads.map((d) => `<div class="row"><span title="${esc(d.sha256)}">${esc(d.name)}<br><small>${esc(d.state)}${d.dangerous ? ' - program file, quarantined' : ''}${d.total ? ` - ${Math.round(100 * d.received / d.total)}%` : ''}</small></span>
    <button data-dl-open="${d.id}" ${d.state !== 'quarantined' ? 'disabled' : ''}>Open</button>
    <button data-dl-folder="${d.id}">Folder</button></div>`).join('');
  togglePanel(`<h2>Downloads (quarantine)</h2>${rows || '<div class="row"><span>No downloads yet. Downloads land in quarantine first, never auto-open.</span></div>'}`);
  document.querySelectorAll('[data-dl-open]').forEach((b) => b.onclick = () => buddy.downloadOpen(b.dataset.dlOpen));
  document.querySelectorAll('[data-dl-folder]').forEach((b) => b.onclick = () => buddy.downloadFolder(b.dataset.dlFolder));
};
$('panel-library').onclick = () => {
  const bm = state.settings.bookmarks.map((b) => `<div class="row"><span>${esc(b.title)}</span><button data-open="${esc(b.url)}">Open</button></div>`).join('');
  const hist = state.settings.history.slice(0, 30).map((h) => `<div class="row"><span>${esc(h.title || h.url)}</span><button data-open="${esc(h.url)}">Open</button></div>`).join('');
  togglePanel(`<h2>Bookmarks</h2>${bm || '<div class="row"><span>No bookmarks yet.</span></div>'}
    <h2 style="margin-top:16px">History</h2>${hist || '<div class="row"><span>No history yet.</span></div>'}
    <div class="row"><button id="clear-history">Clear history</button></div>`);
  document.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { buddy.surfNew(b.dataset.open); $('panel').hidden = true; });
  $('clear-history').onclick = () => { buddy.clearHistory(); $('panel').hidden = true; };
};
buddy.onPermissionAsk(({ id, origin, permission }) => {
  const box = $('permission');
  box.innerHTML = `<div>${esc(origin)} asks for: ${esc(permission)}</div>
    <div style="margin-top:8px;display:flex;gap:8px"><button id="perm-allow">Allow</button>
    <button id="perm-deny">Deny</button><label><input type="checkbox" id="perm-remember"> Remember</label></div>`;
  box.hidden = false;
  const answer = (allow) => { buddy.permissionAnswer(id, allow, $('perm-remember').checked); box.hidden = true; };
  $('perm-allow').onclick = () => answer(true);
  $('perm-deny').onclick = () => answer(false);
});
