'use strict';
const $ = (id) => document.getElementById(id);
let state = null, recorder = null, chunks = [], stream = null, levelTimer = null, dictationStarting = false, stopWhenStarted = false, audioCtx = null;
let pendingAction = null, countdownTimer = null;


const THEMES = [
  ['midnight', 'Midnight', 'Cyan and violet, the original', '#164e63', '#4c1d95'],
  ['fed-red', 'FED Red', 'Black, red, and fire', '#7f1d1d', '#9a3412'],
  ['cyberpunk', 'Cyberpunk', 'Neon yellow and hot pink', '#701a75', '#0e7490'],
  ['matrix', 'Matrix', 'Terminal green, monospace', '#14532d', '#052e16'],
  ['vaporwave', 'Vaporwave', 'Sunset pink and electric blue', '#86198f', '#155e75'],
  ['ocean', 'Ocean Abyss', 'Deep sea teal and blue', '#115e59', '#075985'],
  ['royal-gold', 'Royal Gold', 'Black and gold', '#92400e', '#713f12'],
  ['toxic', 'Toxic Slime', 'Acid green and purple', '#3f6212', '#701a75'],
  ['blood-moon', 'Blood Moon', 'Crimson and amber', '#881337', '#7c2d12'],
  ['arctic', 'Arctic Ice', 'Frozen blue and white', '#075985', '#155e75'],
  ['rainbow-riot', 'Rainbow Riot', 'Every color, all at once', '#7f1d1d', '#1e3a8a'],
  ['sunset-drive', 'Sunset Drive', 'Orange, pink, purple dusk', '#9a3412', '#581c87'],
  ['candy-arcade', 'Candy Arcade', 'Bubblegum, mint, grape soda', '#9d174d', '#065f46'],
];
function themeName(id) { const hit = THEMES.find(([v]) => v === id); return hit ? hit[1] : 'Midnight'; }
function applyTheme(id) {
  const valid = THEMES.some(([v]) => v === id) ? id : 'midnight';
  document.documentElement.dataset.theme = valid;
  $('theme-cycle').title = 'Theme: ' + themeName(valid) + '. Click for next theme.';
  document.querySelectorAll('[data-theme-choice]').forEach((b) => b.classList.toggle('is-on', b.dataset.themeChoice === valid));
  return valid;
}
function setTheme(id, announce) {
  const valid = applyTheme(id);
  buddy.saveSettings({ theme: valid });
  if (announce) notice('Theme: ' + themeName(valid));
}
function nextTheme() {
  const current = state && state.settings.theme || document.documentElement.dataset.theme || 'midnight';
  const i = THEMES.findIndex(([v]) => v === current);
  setTheme(THEMES[(i + 1) % THEMES.length][0], true);
}


function slotIndexForNumber(n) { return state ? state.slots.findIndex((slot) => slot.id === n) : -1; }
function showingText(set) {
  return 'Showing ' + set.map((i) => state && state.slots[i] ? state.slots[i].id : '?').join(' - ');
}
function setAllSet(indexes, announce) {
  const clean = [...new Set(indexes)].filter((i) => i >= 0 && i <= 5).slice(0, 3);
  if (clean.length !== 3) return;
  buddy.saveSettings({ allSet: clean });
  buddy.switchSlot(state ? state.allSlot : 6);
  if (announce) notice(showingText(clean));
}
function setAllSetByNumbers(numbers) {
  setAllSet(numbers.map(slotIndexForNumber), true);
}
function swapMusesByNumbers(numbers) {
  if (!state) return;
  const [a, b] = numbers.map(slotIndexForNumber);
  const set = [...state.settings.allSet];
  const pa = set.indexOf(a), pb = set.indexOf(b);
  if (pa >= 0 && pb >= 0) [set[pa], set[pb]] = [set[pb], set[pa]];
  else if (pa >= 0) set[pa] = b;
  else if (pb >= 0) set[pb] = a;
  else { set[0] = a; set[1] = b; }
  setAllSet(set, true);
}

let noticeTimer = null;
function notice(msg) {
  const n = $('notice'); n.textContent = msg; n.hidden = false;
  reportChromeHeight();
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { n.hidden = true; reportChromeHeight(); }, 4500);
}
function reportChromeHeight() {
  const hidden = document.body.classList.contains('bars-hidden');
  const layoutH = window._layoutOpen && $('bottom-layout-controls') ? $('bottom-layout-controls').offsetHeight + 8 : 0;
  const h = hidden
    ? ['notice', 'permission', 'palette'].reduce((sum, id) => sum + ($(id).hidden ? 0 : $(id).offsetHeight + 8), 0)
    : $('bottombar').offsetHeight + layoutH + (($('category-drop') && !$('category-drop').hidden) ? $('category-drop').offsetHeight + 8 : 0);
  document.documentElement.style.setProperty('--bottom-h', h + 'px');
  buddy.chromeHeight(h);
}
$('chrome-toggle').onclick = () => {
  const hidden = document.body.classList.toggle('bars-hidden');
  $('chrome-toggle').textContent = hidden ? 'Bars up' : 'Bars';
  reportChromeHeight();
  if (!hidden) notice('Bars back. Click Slide bars down for a fuller browser.');
};


const MODE_ICONS = {
  muse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M8 4h8"/><circle cx="9" cy="13.5" r="1" fill="currentColor"/><circle cx="15" cy="13.5" r="1" fill="currentColor"/></svg>',
  surf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>',
  gitfed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-5 3.5-8.5 5"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  social: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 6.3M18.5 15.4c1.7.7 2.7 2.2 3.1 4.6"/></svg>',
};
function faviconImg(url) {
  const img = document.createElement('img');
  img.className = 'favicon'; img.alt = ''; img.loading = 'lazy';
  try { img.src = new URL('/favicon.ico', url).href; } catch { img.remove(); }
  img.onerror = () => img.remove();
  return img;
}

const MODE_LABELS = { muse: 'Muse', surf: 'Surf Fed', gitfed: 'Git-fed', social: 'Social', mail: 'Mail' };
let modeSwitchSignature = '';
let modeWindowStart = 0;
function buildModeSwitch(s) {
  const order = (s.settings.modeOrder || ['muse', 'surf', 'gitfed', 'mail', 'social'])
    .filter((m) => MODE_LABELS[m]);
  // Only three mode tabs show at a time; slide to reveal the fourth.
  const activeIndex = order.indexOf(s.mode);
  if (activeIndex >= 0 && (activeIndex < modeWindowStart || activeIndex > modeWindowStart + 2)) {
    modeWindowStart = Math.min(activeIndex, order.length - 3);
  }
  modeWindowStart = Math.max(0, Math.min(modeWindowStart, Math.max(0, order.length - 3)));
  const signature = order.join(',') + '|' + s.mode + '|' + (s.mailUnread || 0) + '|' + modeWindowStart;
  if (signature === modeSwitchSignature) return;
  modeSwitchSignature = signature;
  const box = $('mode-switch');
  box.innerHTML = '';
  const slide = (delta) => {
    modeWindowStart = Math.max(0, Math.min(modeWindowStart + delta, order.length - 3));
    modeSwitchSignature = '';
    buildModeSwitch(state);
  };
  const prev = document.createElement('button');
  prev.type = 'button'; prev.className = 'mode-slide'; prev.textContent = '\u2039';
  prev.title = 'Slide mode tabs left';
  prev.disabled = modeWindowStart === 0;
  prev.onclick = () => slide(-1);
  box.appendChild(prev);
  order.slice(modeWindowStart, modeWindowStart + 3).forEach((m) => {
    const b = document.createElement('button');
    b.id = 'mode-' + m;
    b.type = 'button';
    b.className = 'mode' + (s.mode === m ? ' is-active' : '');
    b.innerHTML = '<span class="mode-icon">' + MODE_ICONS[m] + '</span><span>' + (m === 'mail' && s.mailUnread ? 'Mail (' + s.mailUnread + ')' : MODE_LABELS[m]) + '</span>';
    b.title = MODE_LABELS[m] + ' mode. Drag to swap tab order.';
    b.draggable = true;
    b.onclick = () => buddy.setMode(m);
    b.ondragstart = (e) => { e.dataTransfer.setData('text/plain', m); e.dataTransfer.effectAllowed = 'move'; };
    b.ondragover = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; b.classList.add('drag-over'); };
    b.ondragleave = () => b.classList.remove('drag-over');
    b.ondrop = (e) => {
      e.preventDefault(); b.classList.remove('drag-over');
      const dragged = e.dataTransfer.getData('text/plain');
      if (!dragged || dragged === m) return;
      const next = [...order];
      const from = next.indexOf(dragged), to = next.indexOf(m);
      [next[from], next[to]] = [next[to], next[from]];
      modeSwitchSignature = '';
      buddy.saveSettings({ modeOrder: next });
      notice('Mode tabs swapped: ' + next.map((x) => MODE_LABELS[x]).join(' - '));
    };
    box.appendChild(b);
  });
  const next = document.createElement('button');
  next.type = 'button'; next.className = 'mode-slide'; next.textContent = '\u203a';
  next.title = 'Slide mode tabs right: ' + order.slice(modeWindowStart + 3).map((x) => MODE_LABELS[x]).join(', ');
  next.disabled = modeWindowStart >= order.length - 3;
  next.onclick = () => slide(1);
  box.appendChild(next);
  box.onwheel = (e) => { e.preventDefault(); slide(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1); };
}

function render(s) {
  state = s;
  applyTheme(s.settings.theme);
  document.body.classList.toggle('fx-off', s.settings.uiEffects === false);
  const awakeBtn = $('awake-toggle');
  if (awakeBtn) {
    const on = s.settings.keepAwake !== false;
    awakeBtn.textContent = on ? '\u2600 Awake' : '\u263e Asleep';
    awakeBtn.classList.toggle('is-on', on);
    awakeBtn.title = on
      ? 'Keep Muses Awake is ON: Muse pages are not throttled, Windows cannot suspend the app, and a tiny presence pulse runs every 20 seconds. Click to turn off.'
      : 'Keep Muses Awake is OFF. Click to stop the Muses idling.';
  }
  buildModeSwitch(s);
  $('surf-tools').hidden = s.mode !== 'surf';
  $('muse-tools').hidden = s.mode === 'surf';
  $('muse-reload').textContent = '\u21bb';
  $('muse-home').textContent = '\u2302';
  $('ad-stats').textContent = `${s.loadedSlots || 0}/6 loaded`; $('ad-stats').title = `about ${s.ramMB || 0} MB RAM`;
  const bar = $('tabbar'); bar.innerHTML = '';
  if (s.mode === 'muse') {
    s.slots.forEach((slot, i) => {
      const b = document.createElement('button');
      b.className = 'tab' + (i === s.activeSlot ? ' is-active' : '');
      b.innerHTML = '<span class="muse-badge">' + slot.id + '</span><span>Muse ' + slot.id + '</span>'; b.style.animationDelay = (-((Date.now() % 2800) / 1000) + i * 0.22) + 's';
      b.onclick = () => buddy.switchSlot(i);
      b.oncontextmenu = (e) => { e.preventDefault(); buddy.sleepSlot(i); };
      b.title = (s.settings.sleepSlots || []).includes(i) ? 'Sleeping. Right-click to wake.' : 'Right-click to sleep this Muse and free its RAM.';
      bar.appendChild(b);
    });
    const all = document.createElement('button');
    all.className = 'tab' + (s.activeSlot === s.allSlot ? ' is-active' : '');
    all.innerHTML = '<span class="muse-badge all">6</span><span>All Muses</span>';
    all.title = 'All six Muses, three at a time. Scroll on this bar to move by three.';
    all.onclick = () => buddy.switchSlot(s.allSlot);
    bar.appendChild(all);
    const slide = document.createElement('button');
    slide.className = 'tab' + (s.activeSlot === s.slideSlot ? ' is-active' : '');
    slide.innerHTML = '<span class="muse-badge all">\u2194</span><span>Slide</span>';
    slide.title = 'All 6 Muses in one long line, slide horizontally. Order is switchable.';
    slide.onclick = () => buddy.switchSlot(s.slideSlot);
    bar.appendChild(slide);
    if (s.activeSlot === s.slideSlot) {
      const prev = document.createElement('button');
      prev.className = 'tab'; prev.style.flex = '0 0 44px'; prev.textContent = '<';
      prev.onclick = () => buddy.slideOffset(Math.max(0, (s.settings.slideOffset || 0) - 1), true);
      const picker = document.createElement('div');
      picker.className = 'tab is-active all-set';
      const range = document.createElement('input');
      range.type = 'range'; range.min = '0'; range.max = '3'; range.step = '0.05';
      range.value = String(s.settings.slideOffset || 0); range.style.width = '140px';
      range.oninput = () => buddy.slideOffset(Number(range.value), false);
      range.onchange = () => buddy.slideOffset(Number(range.value), true);
      picker.appendChild(range);
      const orderLabel = document.createElement('span'); orderLabel.textContent = 'Order'; picker.appendChild(orderLabel);
      (s.settings.slideOrder || [0,1,2,3,4,5]).forEach((slotIndex, position) => {
        const select = document.createElement('select'); select.className = 'all-set-select';
        s.slots.forEach((slot, i) => {
          const option = document.createElement('option');
          option.value = String(i); option.textContent = String(slot.id); option.selected = i === slotIndex;
          select.appendChild(option);
        });
        select.onchange = () => {
          const chosen = Number(select.value);
          const set = [...s.settings.slideOrder];
          const existing = set.indexOf(chosen);
          [set[position], set[existing]] = [set[existing], set[position]];
          buddy.saveSettings({ slideOrder: set });
        };
        picker.appendChild(select);
      });
      const next = document.createElement('button');
      next.className = 'tab'; next.style.flex = '0 0 44px'; next.textContent = '>';
      next.onclick = () => buddy.slideOffset(Math.min(3, (s.settings.slideOffset || 0) + 1), true);
      bar.append(prev, picker, next);
    }
    if (s.activeSlot === s.allSlot) {
      const prev = document.createElement('button');
      prev.className = 'tab'; prev.style.flex = '0 0 44px'; prev.textContent = '<';
      prev.title = 'Swap to the other three Muses';
      prev.onclick = () => buddy.allPage(-1);
      const picker = document.createElement('div');
      picker.className = 'tab is-active all-set';
      picker.title = 'Pick any three Muses, in any order. Example: 3 - 5 - 6.';
      const showing = document.createElement('span');
      showing.textContent = 'Showing';
      picker.appendChild(showing);
      s.settings.allSet.forEach((slotIndex, position) => {
        const select = document.createElement('select');
        select.className = 'all-set-select';
        select.title = ['Left Muse', 'Middle Muse', 'Right Muse'][position];
        s.slots.forEach((slot, i) => {
          const option = document.createElement('option');
          option.value = String(i);
          option.textContent = String(slot.id);
          option.selected = i === slotIndex;
          select.appendChild(option);
        });
        select.onchange = () => {
          const chosen = Number(select.value);
          const set = [...s.settings.allSet];
          const existing = set.indexOf(chosen);
          if (existing >= 0 && existing !== position) [set[position], set[existing]] = [set[existing], set[position]];
          else set[position] = chosen;
          setAllSet(set, true);
        };
        picker.appendChild(select);
        if (position < 2) {
          const dash = document.createElement('span');
          dash.textContent = '-';
          picker.appendChild(dash);
        }
      });
      const next = document.createElement('button');
      next.className = 'tab'; next.style.flex = '0 0 44px'; next.textContent = '>';
      next.title = 'Swap to the other three Muses';
      next.onclick = () => buddy.allPage(1);
      bar.append(prev, picker, next);
    }
  } else if (s.mode === 'social' || s.mode === 'mail' || s.mode === 'gitfed') {
    const b = document.createElement('button');
    b.className = 'tab is-active';
    b.textContent = s.mode === 'mail'
      ? 'MuseAi-Mail' + (s.mailUnread ? ' (' + s.mailUnread + ' unread)' : '')
      : s.mode === 'gitfed' ? 'Git-fed repository catalog'
      : 'MuseAi Social';
    bar.appendChild(b);
  } else {
    s.surfTabs.forEach((tab, i) => {
      const b = document.createElement('button');
      b.className = 'tab' + (i === s.activeSurf ? ' is-active' : '');
      const label = document.createElement('span'); label.className='tab-label';
      label.textContent = (tab.loading ? 'Loading: ' : '') + (tab.title || tab.url);
      label.title = tab.url;
      const pin = document.createElement('span');
      pin.className = 'pin'; pin.textContent = tab.pinned ? '\u25C6' : '\u25C7';
      pin.title = tab.pinned ? 'Pinned. Click to unpin.' : 'Pin tab to the front';
      pin.onclick = (e) => { e.stopPropagation(); buddy.surfPin(i); };
      b.style.animationDelay = (-((Date.now() % 2800) / 1000) + i * 0.22) + 's';
      if (tab.pinned) {
        b.classList.add('is-pinned');
        b.style.flex = '0 0 150px';
        b.append(faviconImg(tab.url), pin, label);
      } else {
        const close = document.createElement('span');
        close.className = 'close big-close'; close.textContent = '\u2715'; close.title = 'Close tab (middle-click or Ctrl+W also closes)';
        close.onclick = (e) => { e.stopPropagation(); buddy.surfClose(i); };
        b.append(faviconImg(tab.url), label, pin, close);
      }
      b.oncontextmenu = (e) => { e.preventDefault(); buddy.surfPin(i); };
      b.onclick = () => buddy.surfActivate(i);
      b.onauxclick = (e) => { if (e.button === 1 && !tab.pinned) { e.preventDefault(); buddy.surfClose(i); } };
      bar.appendChild(b);
    });
    const add = document.createElement('button');
    add.className = 'tab'; add.textContent = '+ New tab'; add.style.flex = '0 0 110px';
    add.onclick = () => buddy.surfNew();
    bar.appendChild(add);
    const active = s.surfTabs[s.activeSurf];
    if (active && document.activeElement !== $('address')) $('address').value = active.url;
  }
  document.body.className = document.body.className.replace(/tab-anim-\w+/g, '').trim();
  const set = s.settings;
  
  const activeTab = s.surfTabs[s.activeSurf];
  const readerOn = !!(activeTab && activeTab.reader);
  $('reader').textContent = readerOn ? 'Undo reader' : 'Reader';
  $('reader').classList.toggle('is-on', readerOn);
  if (openPanelName === 'downloads' || openPanelName === 'library') renderPanel();
  if (openPanelName === 'settings' && !$('panel').contains(document.activeElement)) renderPanel();
  syncSidebars();
  reportChromeHeight();
}
buddy.onState((s) => { render(s); renderInstanceTabs(); });
let instanceTabsTimer = null;
function showInstanceTabs() {
  const bar = $('instance-tabs'); bar.hidden = false;
  clearTimeout(instanceTabsTimer);
  instanceTabsTimer = setTimeout(() => { bar.hidden = true; }, 10000);
}
function renderInstanceTabs() {
  if (!state || state.mode !== 'muse' || state.activeSlot >= state.allSlot) { $('instance-tabs').hidden = true; return; }
  const i = state.activeSlot;
  const tabs = (state.instanceTabs && state.instanceTabs[i]) || [];
  const active = (state.instanceActiveTab && state.instanceActiveTab[i]) || 0;
  const bar = $('instance-tabs');
  bar.innerHTML = '';
  const home = document.createElement('button');
  home.textContent = state.slots[i].label;
  home.className = active === 0 ? 'on' : '';
  home.onclick = () => { buddy.instanceTab(i, 0); showInstanceTabs(); };
  bar.appendChild(home);
  tabs.forEach((t, j) => {
    const b = document.createElement('button');
    b.textContent = t.title || t.url;
    b.title = t.url;
    b.className = active === j + 1 ? 'on' : '';
    b.onclick = () => { buddy.instanceTab(i, j + 1); showInstanceTabs(); };
    const x = document.createElement('button');
    x.textContent = '×'; x.title = 'Close tab';
    x.onclick = (e) => { e.stopPropagation(); buddy.instanceTabClose(i, j + 1); showInstanceTabs(); };
    bar.appendChild(b); bar.appendChild(x);
  });
  const add = document.createElement('button');
  add.textContent = '+ New tab';
  add.onclick = () => { buddy.instanceTabNew(i); showInstanceTabs(); };
  bar.appendChild(add);
  if (tabs.length && bar.hidden && active > 0) showInstanceTabs();
}
$('instance-tabs-toggle').onclick = () => {
  const bar = $('instance-tabs');
  if (bar.hidden) { renderInstanceTabs(); showInstanceTabs(); }
  else { bar.hidden = true; clearTimeout(instanceTabsTimer); }
};
buddy.onInstanceTabsShow(() => { renderInstanceTabs(); showInstanceTabs(); });
let openCategory = -1;
function renderCategories() {
  if (!state) return;
  const bar = $('category-bar'); bar.innerHTML = '';
  clearTimeout(window._catHideTimer);
  bar.style.display = '';
  window._catPinned = window._catPinned !== false;
  bar.onmouseenter = () => clearTimeout(window._catHideTimer);
  const pinBtn = document.createElement('button');
  pinBtn.textContent = window._catPinned ? 'Unpin bar' : 'Pin bar';
  pinBtn.onclick = () => { window._catPinned = !window._catPinned; renderCategories(); };
  bar.appendChild(pinBtn);
  const search = document.createElement('input');
  search.placeholder = 'Search categories';
  search.oninput = () => {
    const q = search.value.toLowerCase();
    bar.querySelectorAll('button[data-cat]').forEach((b) => { b.style.display = !q || b.dataset.cat.toLowerCase().includes(q) ? '' : 'none'; });
  };
  bar.appendChild(search);
  const exportBtn = document.createElement('button');
  exportBtn.textContent = 'Export';
  exportBtn.title = 'Save your categories to a file';
  exportBtn.onclick = () => {
    const blob = new Blob([JSON.stringify(state.settings.tabCategories, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'muse-categories.json'; a.click();
    URL.revokeObjectURL(a.href);
  };
  bar.appendChild(exportBtn);
  const importBtn = document.createElement('button');
  importBtn.textContent = 'Import';
  importBtn.title = 'Load categories from a file';
  importBtn.onclick = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      try {
        const cats = JSON.parse(await input.files[0].text());
        if (Array.isArray(cats)) buddy.saveSettings({ tabCategories: cats });
      } catch {}
    };
    input.click();
  };
  bar.appendChild(importBtn);
  const iconToggle = document.createElement('button');
  iconToggle.textContent = state.settings.categoryIconOnly ? 'Icons+names' : 'Icons only';
  iconToggle.onclick = () => buddy.saveSettings({ categoryIconOnly: !state.settings.categoryIconOnly });
  bar.appendChild(iconToggle);
  (state.settings.tabCategories || []).forEach((c, i) => {
    const b = document.createElement('button');
    b.dataset.cat = c.name + ' ' + c.sites.map((x) => x.name).join(' ');
    b.title = c.name;
    const openCount = (state.instanceTabs || []).flat().filter((t) => {
      try { const host = new URL(t.url).hostname; return c.sites.some((x) => { try { return new URL(x.url).hostname === host; } catch { return false; } }); } catch { return false; }
    }).length;
    b.textContent = (state.settings.categoryIconOnly ? c.icon : c.icon + ' ' + c.name + ' ▾') + (openCount ? ' (' + openCount + ' open)' : '');
    b.ondragover = (e) => e.preventDefault();
    b.ondrop = (e) => {
      e.preventDefault();
      try {
        const drag = JSON.parse(e.dataTransfer.getData('text/plain'));
        const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
        const [site] = cats[drag.from].sites.splice(drag.index, 1);
        if (site) { cats[i].sites.push(site); buddy.saveSettings({ tabCategories: cats }); }
      } catch {}
    };
    b.onclick = () => { openCategory = openCategory === i ? -1 : i; renderCategoryDrop(); };
    bar.appendChild(b);
  });
  const addCat = document.createElement('button');
  addCat.textContent = '+ Category';
  addCat.title = 'Create your own dropdown with your own emoji, paste one from getemoji.com';
  addCat.onclick = () => { openCategory = -2; renderCategoryDrop(); };
  bar.appendChild(addCat);
}
function renderCategoryDrop() {
  const drop = $('category-drop');
  if (openCategory === -2 && state) {
    drop.innerHTML = '';
    const head = document.createElement('div');
    head.textContent = 'New category. Paste any emoji, getemoji.com works.';
    drop.appendChild(head);
    const iconIn = document.createElement('input'); iconIn.placeholder = 'Emoji, example 🤖'; iconIn.maxLength = 4;
    const nameIn = document.createElement('input'); nameIn.placeholder = 'Category name';
    const create = document.createElement('button'); create.textContent = 'Create dropdown';
    create.onclick = () => {
      const name = nameIn.value.trim();
      if (!name) return;
      const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
      cats.push({ icon: iconIn.value.trim() || '•', name, sites: [] });
      buddy.saveSettings({ tabCategories: cats });
      openCategory = cats.length - 1;
    };
    drop.appendChild(iconIn); drop.appendChild(nameIn); drop.appendChild(create);
    drop.hidden = false; reportChromeHeight();
    return;
  }
  if (openCategory < 0 || !state) { drop.hidden = true; return; }
  const c = state.settings.tabCategories[openCategory]; if (!c) { openCategory = -1; drop.hidden = true; return; }
  drop.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = c.icon + ' ' + c.name + ', click opens in Surf Fed';
  drop.appendChild(head);
  c.sites.forEach((site, j) => {
    const b = document.createElement('button');
    b.textContent = site.name;
    b.draggable = true;
    b.ondragstart = (e) => e.dataTransfer.setData('text/plain', JSON.stringify({ from: openCategory, index: j }));
    b.onclick = () => {
buddy.surfNew(site.url);
      drop.hidden = true; openCategory = -1; reportChromeHeight();
    };
    const x = document.createElement('button');
    x.style.display = window._catEdit ? '' : 'none';
    x.textContent = '× Remove ' + site.name;
    x.onclick = () => {
      const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
      cats[openCategory].sites.splice(j, 1);
      buddy.saveSettings({ tabCategories: cats });
    };
    drop.appendChild(b); drop.appendChild(x);
  });
  const editToggle = document.createElement('button');
  editToggle.textContent = window._catEdit ? 'Done editing' : 'Edit';
  editToggle.onclick = () => { window._catEdit = !window._catEdit; renderCategoryDrop(); };
  drop.appendChild(editToggle);
  const openAll = document.createElement('button');
  openAll.textContent = 'Open all in Surf Fed';
  openAll.onclick = () => {
c.sites.forEach((site) => buddy.surfNew(site.url));
    drop.hidden = true; openCategory = -1; reportChromeHeight();
  };
  drop.appendChild(openAll);
  const closeAll = document.createElement('button');
  closeAll.textContent = 'Close all tabs in this Muse';
  closeAll.onclick = () => {
    const slot = state.activeSlot < state.allSlot ? state.activeSlot : 0;
    buddy.instanceTabsCloseAll(slot);
  };
  drop.appendChild(closeAll);
  const nameIn = document.createElement('input'); nameIn.placeholder = 'Site name';
  const urlIn = document.createElement('input'); urlIn.placeholder = 'https://example.com';
  const add = document.createElement('button'); add.textContent = '+ Add to ' + c.name;
  add.onclick = () => {
    let url = urlIn.value.trim();
    if (url && !/^https?:\/\//.test(url)) url = 'https://' + url;
    if (!url) return;
    const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
    cats[openCategory].sites.push({ name: nameIn.value.trim() || url, url });
    buddy.saveSettings({ tabCategories: cats });
  };
  [nameIn, urlIn, add].forEach((el) => { el.style.display = window._catEdit ? '' : 'none'; });
  drop.appendChild(nameIn); drop.appendChild(urlIn); drop.appendChild(add);
  const iconIn = document.createElement('input'); iconIn.placeholder = 'Change emoji, paste from getemoji.com'; iconIn.maxLength = 4; iconIn.value = c.icon;
  const renameIn = document.createElement('input'); renameIn.placeholder = 'Rename category'; renameIn.value = c.name;
  const saveCat = document.createElement('button'); saveCat.textContent = 'Save emoji and name';
  saveCat.onclick = () => {
    const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
    cats[openCategory].icon = iconIn.value.trim() || cats[openCategory].icon;
    cats[openCategory].name = renameIn.value.trim() || cats[openCategory].name;
    buddy.saveSettings({ tabCategories: cats });
  };
  const delCat = document.createElement('button'); delCat.textContent = 'Delete this category';
  delCat.onclick = () => {
    const cats = JSON.parse(JSON.stringify(state.settings.tabCategories));
    cats.splice(openCategory, 1);
    buddy.saveSettings({ tabCategories: cats });
    openCategory = -1; drop.hidden = true;
  };
  [iconIn, renameIn, saveCat, delCat].forEach((el) => { el.style.display = window._catEdit ? '' : 'none'; });
  drop.appendChild(iconIn); drop.appendChild(renameIn); drop.appendChild(saveCat); drop.appendChild(delCat);
  drop.hidden = false; reportChromeHeight();
}
const renderCategoriesBase = render;
render = function (s) { renderCategoriesBase(s); const ae=document.activeElement; const typing=ae&&ae.tagName==='INPUT'&&(ae.closest('#category-bar')||ae.closest('#category-drop')); if(!typing){ renderCategories(); if (openCategory >= 0) renderCategoryDrop(); } };
buddy.onEmergencyStop(() => { try { ttsSend({ action: 'stop' }); } catch {}
  stopDictation();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  cancelPending();
});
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
// Coming back to the window always re-renders from fresh state, so nothing
// waits for a close-and-reopen to appear.
let lastFocusRefresh = 0;
function refreshFromMain() {
  const now = Date.now();
  if (now - lastFocusRefresh < 800) return;
  lastFocusRefresh = now;
  buddy.getState().then((s) => { if (s) render(s); }).catch(() => {});
}
window.addEventListener('focus', refreshFromMain);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshFromMain(); });
// Tell him on launch when a newer version exists, so an older copy never
// silently misses fixes. Notice only; nothing opens by itself.
setTimeout(() => {
  buddy.checkUpdate().then((r) => {
    if (r && r.latest && r.version && r.url) {
      notice('Version ' + r.latest + ' is out. You have ' + r.version + '. Settings, Check for updates, installs it.');
    }
  }).catch(() => {});
}, 4000);
window.addEventListener('resize', () => {
  reportChromeHeight();
  if (openPanelName) buddy.panelOpen($('panel').offsetWidth);
  sidebarWidths();
});

$('theme-cycle').onclick = nextTheme;
$('awake-toggle').onclick = () => {
  const on = !(state && state.settings.keepAwake !== false);
  buddy.saveSettings({ keepAwake: on });
  notice(on ? 'Keep Muses Awake ON. Presence pulse every 20 seconds.' : 'Keep Muses Awake OFF.');
};
document.addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('fx-off')) return;
  const btn = e.target.closest('button');
  if (!btn || btn.disabled) return;
  const rect = btn.getBoundingClientRect();
  const ripple = document.createElement('span');
  ripple.className = 'fx-ripple';
  const size = Math.max(rect.width, rect.height) * 2;
  ripple.style.width = ripple.style.height = size + 'px';
  ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
  ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
  btn.appendChild(ripple);
  setTimeout(() => ripple.remove(), 650);
});
$('muse-back').onclick = () => buddy.pageNav('back');
$('muse-reload').onclick = () => buddy.pageNav('reload');
$('refresh-all').onclick = () => buddy.refreshAll();
$('muse-home').onclick = () => buddy.pageNav('home');
$('nav-back').onclick = () => buddy.surfNav('back');
$('nav-forward').onclick = () => buddy.surfNav('forward');
$('nav-reload').onclick = () => buddy.surfNav('reload');
$('nav-home').onclick = () => buddy.surfNav('home');
$('bookmark').onclick = () => buddy.bookmarkCurrent();
$('reader').onclick = () => buddy.reader();
async function applyZoom(delta) { await buddy.zoom(delta); }



$('address').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const r = await buddy.surfGo($('address').value);
  if (r && r.error) notice(r.error);
});
$('find')?.addEventListener('input', (e) => e.target.value ? buddy.find(e.target.value) : buddy.findStop());
document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName || '');
  if (!typing && (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r'))) {
    e.preventDefault(); if (e.shiftKey) buddy.refreshAll(); else buddy.pageNav('reload'); return;
  }
  if (typing) return;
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
async function loadVoices() {
  const sel = $('tts-voice'); if (!sel) return;
  // Windows: SAPI voices from the main process (speechSynthesis failed CI).
  let names = [];
  try { names = await buddy.ttsVoices(); } catch { names = []; }
  if (!names.length && 'speechSynthesis' in window) {
    names = speechSynthesis.getVoices().map((v) => v.name);
  }
  sel.innerHTML = '';
  names.forEach((name) => {
    const o = document.createElement('option');
    o.value = name; o.textContent = name;
    if (state && state.settings.ttsVoice === name) o.selected = true;
    sel.appendChild(o);
  });
}
loadVoices();
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
buddy.onTtsState((s) => {
  if (s === 'speaking') $('voice-state').textContent = 'Reading aloud';
  if (s === 'done') $('voice-state').textContent = 'Mic off';
});
async function speak(text) {
  const clean = cleanForSpeech(text);
  if (!clean) return notice('Nothing to read.');
  // Windows SAPI first: proven synthesis path. speechSynthesis is fallback.
  try {
    const res = await buddy.ttsSpeak(clean, {
      voice: $('tts-voice')?.value,
      rate: Number($('tts-rate')?.value) || 1,
      volume: state ? state.settings.ttsVolume : 1,
    });
    if (res && res.ok) { $('voice-state').textContent = 'Reading aloud'; return; }
    if (res && res.error && res.error !== 'not-windows') {
      return notice('Text to speech failed: ' + res.error);
    }
  } catch { /* fall through to speechSynthesis */ }
  if (!('speechSynthesis' in window)) return notice('Text to speech is not available in this build.');
  const voices = speechSynthesis.getVoices();
  if (!voices.length) {
    $('voice-state').textContent = 'No speech voices found';
    return notice('Text to speech has no voices on this computer. Windows Settings, Time and language, Speech, add a voice, then restart the app.');
  }
  speechSynthesis.cancel();
  // Chunk long replies so nothing is skipped or repeated.
  const chunks = clean.match(/[^.!?]+[.!?]+|\S.{0,240}/g) || [clean];
  let finished = 0, failed = false;
  chunks.forEach((chunk) => {
    const u = new SpeechSynthesisUtterance(chunk.trim());
    const voice = voices.find((v) => v.name === $('tts-voice')?.value);
    if (voice) u.voice = voice;
    u.rate = Number($('tts-rate')?.value) || 1;
    if (state) { u.pitch = state.settings.ttsPitch; u.volume = state.settings.ttsVolume; }
    u.onstart = () => { $('voice-state').textContent = 'Reading aloud'; };
    u.onend = () => {
      finished += 1;
      if (finished >= chunks.length && !failed) $('voice-state').textContent = 'Mic off';
    };
    u.onerror = (e) => {
      if (e.error === 'canceled' || e.error === 'interrupted') return;
      failed = true;
      $('voice-state').textContent = 'Speech failed';
      notice('Text to speech failed: ' + e.error + '. Try Test voice, another voice in the picker, or check Windows speech settings.');
    };
    speechSynthesis.speak(u);
  });
}
$('read').onclick = async () => speak(await buddy.readTarget());

let ttsPaused = false;
$('tts-stop').onclick = () => {
  ttsPaused = false; 
  buddy.ttsControl('stop');
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  $('voice-state').textContent = 'Mic off';
};


buddy.onReadText(speak);

// ---- Dictation ---------------------------------------------------------------
async function startDictation() {
  if (recorder && recorder.state === 'recording') return stopDictation();
  if (dictationStarting) { stopWhenStarted = true; return; }
  dictationStarting = true; stopWhenStarted = false;
  buddy.ttsControl('stop'); if ('speechSynthesis' in window) speechSynthesis.cancel(); // never transcribe itself
  try {
    const deviceId = state && state.settings.micDeviceId;
    stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });
  } catch (e) {
    dictationStarting = false;
    notice('Microphone blocked. Check Windows Settings, Privacy, Microphone, and allow this app. Everything else still works.');
    return;
  }
  dictationStarting = false;
  if (stopWhenStarted) {
    stopWhenStarted = false;
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = finishDictation;
  recorder.start();
  $('mic').classList.add('recording'); $('mic').textContent = 'Stop';
  $('voice-state').textContent = 'Listening. Mic is live.';
  const ctx = new AudioContext(); audioCtx = ctx;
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
function stopDictation() {
  if (dictationStarting) { stopWhenStarted = true; return; }
  if (recorder && recorder.state === 'recording') recorder.stop();
}
async function finishDictation() {
  clearInterval(levelTimer);
  if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; } $('level-fill').style.width = '0';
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
    case 'send':
      if (state && state.settings.autoSend === false) return confirmAction('Inserting only, auto send is off', async () => { await insertTranscript(); notice('Inserted. Auto send is off in Settings, press Send yourself.'); });
      return confirmAction('Sending', async () => { await insertTranscript(); buddy.sendEnter(); });
    case 'clear': return confirmAction('Clearing dictation', () => { $('transcript').value = ''; });
    case 'newline': $('transcript').value += '\n'; break;
    case 'paragraph': $('transcript').value += '\n\n'; break;
    case 'mode': buddy.setMode(cmd.mode); break;
    case 'slot': buddy.switchSlot(cmd.index); break;
    case 'all-page': buddy.allPage(cmd.delta); break;
    case 'all-set': setAllSetByNumbers(cmd.numbers); break;
    case 'swap-muses': swapMusesByNumbers(cmd.numbers); break;
    case 'read': $('read').click(); break;
    case 'stop-reading': $('tts-stop').click(); break;
    case 'stop-listening': stopDictation(); break;
    case 'scroll': buddy.scroll(cmd.direction); break;
    case 'back': buddy.pageNav('back'); break;
    case 'forward': buddy.pageNav('forward'); break;
    case 'reload': buddy.pageNav('reload'); break;
    case 'home': buddy.pageNav('home'); break;
    case 'theme': setTheme(cmd.theme, true); break;
    case 'next-theme': nextTheme(); break;
    case 'keep-awake':
      buddy.saveSettings({ keepAwake: !!cmd.on });
      notice(cmd.on ? 'Keep Muses Awake ON.' : 'Keep Muses Awake OFF.');
      break;
    case 'new-tab': buddy.surfNew(); break;
    case 'close-tab': if (state && state.mode === 'surf') confirmAction('Closing tab', () => buddy.surfClose(state.activeSurf)); break;
    case 'bookmark': buddy.bookmarkCurrent(); break;
    case 'pin-tab': if (state && state.mode === 'surf') buddy.surfPin(state.activeSurf); break;
  }
}
// Cancel window: send, clear, and close never fire instantly from voice.
function confirmAction(label, fn) {
  cancelPending();
  const ms = state ? state.settings.cancelWindowMs : 2500;
  if (!ms) return fn();
  pendingAction = fn;
  $('cancel-action').hidden = false; $('countdown').hidden = false;
  const startedAt = Date.now();
  $('countdown').textContent = `${label} in ${Math.ceil(ms / 1000)}...`;
  countdownTimer = setInterval(() => {
    const remaining = ms - (Date.now() - startedAt);
    if (remaining <= 0) { const f = pendingAction; cancelPending(); if (f) f(); }
    else $('countdown').textContent = `${label} in ${Math.ceil(remaining / 1000)}...`;
  }, 200);
  reportChromeHeight();
}
function cancelPending() {
  clearInterval(countdownTimer); pendingAction = null;
  $('cancel-action').hidden = true; $('countdown').hidden = true;
}
$('cancel-action').onclick = () => { cancelPending(); notice('Cancelled. Nothing sent.'); };
async function insertTranscript() {
  const text = $('transcript').value.replace(/^\s+/, '');
  if (!text.trim()) return false;
  const ok = await buddy.insertText(text);
  if (ok) $('transcript').value = '';
  return ok;
}
$('mic').onclick = () => { if (!(state && state.settings.holdToTalk)) startDictation(); };
$('mic').addEventListener('mousedown', () => { if (state && state.settings.holdToTalk && !(recorder && recorder.state === 'recording')) startDictation(); });
$('mic').addEventListener('mouseup', () => { if (state && state.settings.holdToTalk) stopDictation(); });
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

// Auto-read: only when the setting is on, only new stable reply text.
let autoReadBaseline = null, autoReadLast = '';
setInterval(async () => {
  if (!state || !state.settings.autoRead || state.mode !== 'muse') { autoReadBaseline = null; return; }
  if (!('speechSynthesis' in window)) return;
  if ((recorder && recorder.state === 'recording') || speechSynthesis.speaking) return;
  const text = await buddy.readTarget().catch(() => '');
  if (!text || text.length < 40) return;
  if (autoReadBaseline === null) { autoReadBaseline = text; autoReadLast = text; return; }
  if (text !== autoReadLast) { autoReadLast = text; speak(text); }
}, 6000);

// ---- Command palette (Ctrl+K) ----------------------------------------------
const PALETTE_COMMANDS = [
  ['Switch to Muse Number 3', () => buddy.switchSlot(0)],
  ['Switch to Muse Number 2', () => buddy.switchSlot(1)],
  ['Switch to Muse Number 1', () => buddy.switchSlot(2)],
  ['Switch to Muse Number 4', () => buddy.switchSlot(3)],
  ['Switch to Muse Number 5', () => buddy.switchSlot(4)],
  ['Switch to Muse Number 6', () => buddy.switchSlot(5)],
  ['Show All Muses', () => state && buddy.switchSlot(state.allSlot)],
  ['Show Slide, all 6 in one line', () => state && buddy.switchSlot(state.slideSlot)],
  ['Refresh all instances', () => buddy.refreshAll()],
  ['Next three Muses', () => buddy.allPage(1)],
  ['Previous three Muses', () => buddy.allPage(-1)],
  ['Showing 3 - 2 - 1', () => setAllSetByNumbers([3, 2, 1])],
  ['Showing 4 - 5 - 6', () => setAllSetByNumbers([4, 5, 6])],
  ['Showing 3 - 5 - 6', () => setAllSetByNumbers([3, 5, 6])],
  ['Showing 1 - 5 - 3', () => setAllSetByNumbers([1, 5, 3])],
  ['Showing 2 - 6 - 1', () => setAllSetByNumbers([2, 6, 1])],
  ['Surf Fed mode', () => buddy.setMode('surf')],
  ['Muse mode', () => buddy.setMode('muse')],
  ['Git-fed mode', () => buddy.setMode('gitfed')],
  ['MuseAi Social mode', () => buddy.setMode('social')],
  ['Reload this Muse', () => buddy.pageNav('reload')],
  ['Muse home', () => buddy.pageNav('home')],
  ['Next theme', () => nextTheme()],
  ['Switch to Mail', () => buddy.setMode('mail')],
  ['Reset mode tab order', () => buddy.saveSettings({ modeOrder: ['muse', 'surf', 'gitfed', 'mail', 'social'] })],
  ['Keep Muses Awake on', () => buddy.saveSettings({ keepAwake: true })],
  ['Keep Muses Awake off', () => buddy.saveSettings({ keepAwake: false })],
  ...THEMES.map(([id, name]) => ['Theme ' + name, () => setTheme(id, true)]),
  ['Reader on or off', () => { buddy.setMode('surf'); buddy.reader(); }],
  ['Open notepad extensions bar', () => { $('rightbar').hidden = false; buddy.saveSettings({ rightBar: true }); sidebarWidths(); syncSidebars(); }],
  ['Pin or unpin current Surf Fed tab', () => { if (state && state.mode === 'surf') buddy.surfPin(state.activeSurf); }],
  ['Test text to speech', () => speak('Git Fed, text to speech is working.')],
  ['Slide bars down or up', () => $('chrome-toggle').click()],
  ['Settings', () => togglePanel('settings')],
  ['Downloads', () => togglePanel('downloads')],
  ['Bookmarks', () => togglePanel('library')],
  ['Bookmark this page', () => { buddy.setMode('surf'); buddy.bookmarkCurrent(); }],
  ['New Surf Fed tab', () => buddy.surfNew()],
  ['Dictate', () => startDictation()],
  ['Read that aloud', () => $('read').click()],
  ['Stop reading', () => $('tts-stop').click()],
];
function renderPalette(filter) {
  const list = $('palette-list');
  const q = String(filter || '').toLowerCase();
  const matches = PALETTE_COMMANDS.filter(([label]) => label.toLowerCase().includes(q)).slice(0, 12);
  list.innerHTML = '';
  matches.forEach(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { closePalette(); fn(); };
    list.appendChild(b);
  });
  return matches;
}
function openPalette() {
  if (document.body.classList.contains('bars-hidden')) $('chrome-toggle').click();
  $('palette').hidden = false;
  $('palette-input').value = '';
  renderPalette('');
  reportChromeHeight();
  $('palette-input').focus();
}
function closePalette() { $('palette').hidden = true; reportChromeHeight(); }
$('palette-input').addEventListener('input', (e) => renderPalette(e.target.value));
$('palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const matches = renderPalette(e.target.value);
    if (matches.length) { closePalette(); matches[0][1](); }
  }
  if (e.key === 'Escape') closePalette();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('palette').hidden ? openPalette() : closePalette();
  }
});

// ---- Side bars: pop out as their own slot, never over the Muse ----------
// Left bar: Muses, Surf Fed tabs, bookmarks, history.
// Right bar: built-in extensions. Notepad works across the whole app,
// Muse mode and Surf Fed alike, and saves itself.
let barsSynced = false;
function sidebarWidths() {
  buddy.sidebarOpen($('leftbar').hidden ? 0 : $('leftbar').offsetWidth,
    ($('rightbar').hidden ? 0 : $('rightbar').offsetWidth) + ((state && state.settings && !state.settings.voiceCollapsed) ? 340 : 0));
}
function syncSidebars() {
  if (!state) return;
  if (!barsSynced) {
    barsSynced = true;
    $('leftbar').hidden = !state.settings.leftBar;
    $('rightbar').hidden = !state.settings.rightBar;
    sidebarWidths();
  }
  if (!$('leftbar').hidden && !sitesOpen) {
    const scroll = $('leftbar').scrollTop;
    renderLeftBar();
    $('leftbar').scrollTop = scroll;
  }
  const typingInRight = $('rightbar').contains(document.activeElement)
    && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName || '');
  if (!$('rightbar').hidden && !typingInRight) {
    const scroll = $('rightbar').scrollTop;
    renderRightBar();
    $('rightbar').scrollTop = scroll;
  }
}
function renderLeftBar() {
  const el = $('leftbar');
  const muses = state.slots.map((slot, i) =>
    `<div class="row"><span>${esc(slot.label)}</span><button data-left-slot="${i}">${i === state.activeSlot ? 'Open' : 'Go'}</button></div>`).join('');
  const tabs = state.surfTabs.map((tab, i) =>
    `<div class="row"><span>${esc(tab.title || tab.url)}</span><button data-left-tab="${i}">Go</button></div>`).join('');
  const bm = state.settings.bookmarks.slice(0, 12).map((b) =>
    `<div class="row"><span>${esc(b.title)}</span><button data-left-open="${esc(b.url)}">Open</button></div>`).join('');
  const hist = state.settings.history.slice(0, 8).map((h) =>
    `<div class="row"><span>${esc(h.title || h.url)}</span><button data-left-open="${esc(h.url)}">Open</button></div>`).join('');
  el.innerHTML = `<h2>Muses</h2>${muses}
    <div class="row"><span>All Muses, three at a time</span><button data-left-slot="${state.allSlot}">Go</button></div>
    <h2 style="margin-top:16px">Surf Fed tabs</h2>${tabs || '<div class="row"><span>No tabs yet.</span></div>'}
    <h2 style="margin-top:16px">Bookmarks</h2>${bm || '<div class="row"><span>No bookmarks yet.</span></div>'}
    <h2 style="margin-top:16px">History</h2>${hist || '<div class="row"><span>No history yet.</span></div>'}`;
  el.querySelectorAll('[data-left-slot]').forEach((b) => b.onclick = () => buddy.switchSlot(Number(b.dataset.leftSlot)));
  el.querySelectorAll('[data-left-tab]').forEach((b) => b.onclick = () => buddy.surfActivate(Number(b.dataset.leftTab)));
  el.querySelectorAll('[data-left-open]').forEach((b) => b.onclick = () => buddy.surfNew(b.dataset.leftOpen));
}

// ---- Surf Fed Sites dropdown -----------------------------------------------
// His rule Dec 18: add them all, and EVERY site opens in a NEW tab. No site
// ever replaces the tab he is sitting on.
let sitesOpen = false;
let sitesQuery = '';
function allSites() {
  return (window.SURF_SITES || []).flatMap((g) => g.sites.map((s) => ({ ...s, group: g.name })));
}
function siteRow(site) {
  const fav = state.settings.siteFavorites.includes(site.url);
  return `<div class="site-row">
    <button class="site-open" data-site-open="${esc(site.url)}" data-site-name="${esc(site.name)}" title="${esc(site.url)} (opens in a new tab)"><img class="favicon" alt="" loading="lazy" src="${esc(new URL('/favicon.ico', site.url).href)}" onerror="this.remove()" />${esc(site.name)}</button>
    <button class="site-star" data-site-star="${esc(site.url)}" title="${fav ? 'Remove favorite' : 'Favorite'}">${fav ? '★' : '☆'}</button>
  </div>`;
}
function renderSites() {
  const el = $('leftbar');
  const q = sitesQuery.trim().toLowerCase();
  const match = (s) => !q || s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q) || s.url.toLowerCase().includes(q);
  const byUrl = new Map(allSites().map((s) => [s.url, s]));
  const favs = state.settings.siteFavorites.map((u) => byUrl.get(u)).filter(Boolean).filter(match);
  const recents = state.settings.siteRecents.map((u) => byUrl.get(u)).filter(Boolean).filter(match);
  let html = `<h2>Surf Fed sites</h2>
    <div class="site-note">${allSites().length} sites. Every one opens in a new tab.</div>
    <input class="site-search" id="site-search" type="text" placeholder="Search sites" value="${esc(sitesQuery)}" spellcheck="false" />`;
  if (favs.length) html += `<div class="site-group">Favorites</div>` + favs.map(siteRow).join('');
  if (recents.length && !q) html += `<div class="site-group">Recent</div>` + recents.map(siteRow).join('');
  for (const group of window.SURF_SITES || []) {
    const sites = group.sites.map((s) => ({ ...s, group: group.name })).filter(match);
    if (!sites.length) continue;
    html += `<div class="site-group">${esc(group.name)}</div>` + sites.map(siteRow).join('');
  }
  el.innerHTML = html;
  const search = $('site-search');
  search.oninput = () => {
    sitesQuery = search.value;
    const pos = search.selectionStart;
    renderSites();
    const again = $('site-search');
    again.focus(); again.setSelectionRange(pos, pos);
  };
  el.querySelectorAll('[data-site-open]').forEach((b) => b.onclick = () => {
    const url = b.dataset.siteOpen;
    buddy.surfNew(url); // always a new tab, never replaces the current one
    const recentsNext = [url, ...state.settings.siteRecents.filter((u) => u !== url)].slice(0, 12);
    buddy.saveSettings({ siteRecents: recentsNext });
    notice(b.dataset.siteName + ' opened in a new Surf Fed tab.');
  });
  el.querySelectorAll('[data-site-star]').forEach((b) => b.onclick = () => {
    const url = b.dataset.siteStar;
    const favsNext = state.settings.siteFavorites.includes(url)
      ? state.settings.siteFavorites.filter((u) => u !== url)
      : [...state.settings.siteFavorites, url];
    buddy.saveSettings({ siteFavorites: favsNext });
    state.settings.siteFavorites = favsNext;
    renderSites();
  });
}

let notesSaveTimer = null;
function renderPoster() {
  const el = $('poster-list'); if (!el) return;
  const q = state.settings.posterQueue;
  el.innerHTML = q.length ? q.map((post) =>
    `<div class="row"><span><strong>${esc(post.title)}</strong> [${esc(post.status)}]<br><small>${esc(post.platforms)}</small><br>${esc(post.body.slice(0, 160))}</span>
     ${post.status === 'waiting' ? `<button data-poster-approve="${esc(post.id)}">Approve</button><button data-poster-reject="${esc(post.id)}">Reject</button>` : ''}
     <button data-poster-delete="${esc(post.id)}">Delete</button></div>`).join('')
    : '<div class="row"><span>No posts waiting.</span></div>';
  const setStatus = (id, status) => buddy.saveSettings({
    posterQueue: state.settings.posterQueue.map((post) => post.id === id ? { ...post, status } : post) });
  el.querySelectorAll('[data-poster-approve]').forEach((b) => b.onclick = () => { setStatus(b.dataset.posterApprove, 'approved'); notice('Approved. It posts through your Poster pipeline, not from here.'); });
  el.querySelectorAll('[data-poster-reject]').forEach((b) => b.onclick = () => setStatus(b.dataset.posterReject, 'rejected'));
  el.querySelectorAll('[data-poster-delete]').forEach((b) => b.onclick = () =>
    buddy.saveSettings({ posterQueue: state.settings.posterQueue.filter((post) => post.id !== b.dataset.posterDelete) }));
}
function renderRelay() {
  const el = $('relay-list'); if (!el) return;
  const inbox = state.settings.relayInbox;
  el.innerHTML = inbox.length ? inbox.slice(0, 20).map((m) =>
    `<div class="row"><span>${m.read ? '' : '<strong>NEW </strong>'}<strong>${esc(m.from)}</strong><br>${esc(m.body.slice(0, 200))}</span>
     <button data-relay-insert="${esc(m.id)}">Insert</button>
     <button data-relay-read="${esc(m.id)}">${m.read ? 'Unread' : 'Read'}</button></div>`).join('')
    : '<div class="row"><span>Inbox empty.</span></div>';
  el.querySelectorAll('[data-relay-read]').forEach((b) => b.onclick = () => buddy.saveSettings({
    relayInbox: state.settings.relayInbox.map((m) => m.id === b.dataset.relayRead ? { ...m, read: !m.read } : m) }));
  el.querySelectorAll('[data-relay-insert]').forEach((b) => b.onclick = async () => {
    const m = state.settings.relayInbox.find((x) => x.id === b.dataset.relayInsert);
    if (m) notice(await buddy.insertText(m.body) ? 'Relay message inserted.' : 'Click into a Muse message box first.');
  });
}
let vaultTimer = null;
async function renderVault() {
  const el = $('vault-list'); if (!el) return;
  const entries = await buddy.vaultList();
  el.innerHTML = entries.length ? entries.map((entry) =>
    `<div class="row"><span><strong>${esc(entry.label)}</strong></span><strong style="font-size:18px;letter-spacing:2px">${esc(entry.code)}</strong><span>${entry.secondsLeft}s</span>
     <button data-vault-copy="${esc(entry.code)}">Copy</button><button data-vault-delete="${esc(entry.id)}">Delete</button></div>`).join('')
    : '<div class="row"><span>No authenticator accounts yet.</span></div>';
  el.querySelectorAll('[data-vault-copy]').forEach((b) => b.onclick = async () => {
    await navigator.clipboard.writeText(b.dataset.vaultCopy); notice('Code copied.'); });
  el.querySelectorAll('[data-vault-delete]').forEach((b) => b.onclick = async () => {
    await buddy.vaultDelete(b.dataset.vaultDelete); renderVault(); });
  clearTimeout(vaultTimer);
  vaultTimer = setTimeout(() => { if (!$('rightbar').hidden) renderVault(); }, 5000);
}
function renderRightBar() {
  const el = $('rightbar');
  const s = state.settings;
  const check = (key, label) => `<label>${label}<input type="checkbox" data-ext="${key}" ${s[key] ? 'checked' : ''}></label>`;
  const active = Math.min(s.activeNoteTab || 0, s.noteTabs.length - 1);
  const tabs = s.noteTabs.map((n, i) =>
    `<button data-note-tab="${i}" class="${i === active ? 'is-on' : ''}" title="${esc(n.title)}">${esc(n.title)}</button>`).join('');
  el.innerHTML = `<h2>Built-in extensions</h2>
    <div class="row"><span><strong>Notepad with tabs</strong><br><small>Whole app, Muse and Surf Fed. One shared set of note tabs, every extension and mode sees the same notes. A note taken in Muse mode is saved in Surf Fed too. Limit 20 tabs, 50,000 characters each. Saves itself.</small></span></div>
    <div class="row" id="note-tabs">${tabs}<button id="note-new" title="New note tab">+ Tab</button></div>
    <div class="row"><input id="note-title" type="text" value="${esc(s.noteTabs[active].title)}" maxlength="60" style="flex:1">
      <button id="note-delete" ${s.noteTabs.length <= 1 ? 'disabled' : ''}>Delete tab</button></div>
    <textarea id="notes" maxlength="50000" placeholder="Type notes here. They stay saved in the app, in both modes.">${esc(s.noteTabs[active].body)}</textarea>
    <div class="row"><span id="notes-count"></span>
      <button id="notes-insert">Insert into Muse</button>
      <button id="notes-copy">Copy</button>
      <button id="notes-clear">Clear</button></div>
    <div class="row"><span>Save to computer:</span>
      <button data-notes-save="txt">Text</button>
      <button data-notes-save="md">Markdown</button>
      <button id="notes-save-all">All tabs as text</button></div>
    <div class="row"><span>Import into a new note tab:</span><button id="notes-import">Import text</button></div>
    <h2 style="margin-top:16px">Surf Fed extensions</h2>
    ${check('adBlock', 'Ad and tracker blocker')}
    <div class="row"><span>Reader view lives on the top bar and toggles off with Undo reader or Esc.</span></div>
    <h2 style="margin-top:16px">Emergency stop</h2>
    <div class="row"><button id="emergency-stop" style="background:#7f1d1d;color:#fff;font-weight:800">EMERGENCY STOP</button></div>
    <div class="row"><span>Stops dictation, reading aloud, and running downloads in this app right now.</span></div>
    <h2 style="margin-top:16px">Authenticator vault</h2>
    <div id="vault-list"><div class="row"><span>Loading codes...</span></div></div>
    <div class="row"><input id="vault-label" type="text" placeholder="Label, e.g. GitHub" style="flex:1"></div>
    <div class="row"><input id="vault-secret" type="password" placeholder="Authenticator secret key" style="flex:1">
      <button id="vault-add">Add</button></div>
    <div class="row"><span>Secrets are encrypted by Windows and never shown again. Only the 6 digit codes appear here.</span></div>`;
  const notes = $('notes');
  const saveNotes = (patch) => {
    const noteTabs = state.settings.noteTabs.map((n, i) => i === active
      ? { ...n, title: $('note-title').value || n.title, body: notes.value } : n);
    buddy.saveSettings({ noteTabs, activeNoteTab: active, ...patch });
  };
  const count = () => { $('notes-count').textContent = (notes.value.trim() ? notes.value.trim().split(/\s+/).length + ' words, ' : 'Empty, ') + notes.value.length + ' / 50,000'; };
  count();
  notes.oninput = () => {
    count();
    clearTimeout(notesSaveTimer);
    const noteId = s.noteTabs[active].id;
    notesSaveTimer = setTimeout(() => {
      const live = $('notes');
      if (!live || !state) return;
      const idx = state.settings.noteTabs.findIndex((n) => n.id === noteId);
      if (idx < 0) return;
      const noteTabs = state.settings.noteTabs.map((n, i) => i === idx ? { ...n, body: live.value } : n);
      buddy.saveSettings({ noteTabs });
    }, 500);
  };
  $('note-title').onchange = () => saveNotes();
  el.querySelectorAll('[data-note-tab]').forEach((b) => b.onclick = () => {
    clearTimeout(notesSaveTimer);
    const noteTabs = state.settings.noteTabs.map((n, i) => i === active
      ? { ...n, title: $('note-title').value || n.title, body: notes.value } : n);
    buddy.saveSettings({ noteTabs, activeNoteTab: Number(b.dataset.noteTab) });
  });
  $('note-new').onclick = () => {
    if (!state) return notice('Still loading, try again in a second.');
  if (state.settings.noteTabs.length >= 20) return notice('Notepad limit reached: 20 tabs. Delete a tab to make room.');
    clearTimeout(notesSaveTimer);
    const noteTabs = state.settings.noteTabs.map((n, i) => i === active
      ? { ...n, title: $('note-title').value || n.title, body: notes.value } : n);
    noteTabs.push({ id: 'note-' + Date.now(), title: 'Note ' + (noteTabs.length + 1), body: '' });
    buddy.saveSettings({ noteTabs, activeNoteTab: noteTabs.length - 1 });
  };
  $('note-delete').onclick = () => {
    const noteTabs = state.settings.noteTabs.filter((_n, i) => i !== active);
    buddy.saveSettings({ noteTabs, activeNoteTab: Math.max(0, active - 1) });
    notice('Note tab deleted.');
  };
  $('notes-insert').onclick = async () => {
    if (!notes.value.trim()) return notice('This note tab is empty.');
    const ok = await buddy.insertText(notes.value);
    notice(ok ? 'Notes inserted into the active Muse or page.' : 'Click into a Muse message box first, then Insert.');
  };
  $('notes-copy').onclick = async () => { await navigator.clipboard.writeText(notes.value); notice('Notes copied.'); };
  $('notes-clear').onclick = () => { notes.value = ''; count(); saveNotes(); notice('Note tab cleared.'); };
  el.querySelectorAll('[data-notes-save]').forEach((b) => b.onclick = async () => {
    const r = await buddy.notesExport(b.dataset.notesSave, $('note-title').value || 'notes', notes.value);
    notice(r.path ? 'Saved to ' + r.path : r.cancelled ? 'Save cancelled.' : r.error);
  });
  $('notes-save-all').onclick = async () => {
    const all = state.settings.noteTabs.map((n, i) => (i === active ? { ...n, body: notes.value } : n))
      .map((n) => n.title + '\n\n' + n.body).join('\n\n---\n\n');
    const r = await buddy.notesExport('txt', 'all-notes', all);
    notice(r.path ? 'Saved to ' + r.path : r.cancelled ? 'Save cancelled.' : r.error);
  };
  $('notes-import').onclick = async () => {
    if (!state) return notice('Still loading, try again in a second.');
  if (state.settings.noteTabs.length >= 20) return notice('Notepad limit reached: 20 tabs. Delete a tab before importing.');
    const r = await buddy.notesImport();
    if (r.cancelled) return;
    if (r.error) return notice(r.error);
    clearTimeout(notesSaveTimer);
    const noteTabs = state.settings.noteTabs.map((n, i) => i === active
      ? { ...n, title: $('note-title').value || n.title, body: notes.value } : n);
    noteTabs.push({ id: 'note-' + Date.now(), title: r.title, body: r.body });
    buddy.saveSettings({ noteTabs, activeNoteTab: noteTabs.length - 1 });
    notice(r.truncated ? 'Imported, trimmed to the 50,000 character tab limit.' : 'Imported into a new note tab.');
  };
  el.querySelectorAll('[data-ext]').forEach((input) => input.onchange = () => buddy.saveSettings({ [input.dataset.ext]: input.checked }));
  renderPoster(); renderRelay(); renderVault();
  $('emergency-stop').onclick = () => buddy.emergencyStop();
  $('vault-add').onclick = async () => {
    const r = await buddy.vaultAdd($('vault-label').value, $('vault-secret').value);
    $('vault-secret').value = '';
    notice(r.error || 'Authenticator added.');
    renderVault();
  };
  if (lastHealth) renderHealth(lastHealth);
}
let lastHealth = null;
function renderHealth(results) {
  const el = $('health-list');
  if (!el) return;
  el.innerHTML = results.map((r) =>
    `<div class="row"><span>${r.ok ? '🟢' : '🔴'} ${esc(r.name)}</span><span>${r.ok ? r.status + ' in ' + r.ms + 'ms' : esc(r.error || 'down')}</span></div>`).join('')
    + `<div class="row"><span>Checked ${new Date().toLocaleTimeString()}</span></div>`;
}
async function runHealthCheck() {
  const el = $('health-list');
  if (el) el.innerHTML = '<div class="row"><span>Checking...</span></div>';
  lastHealth = await buddy.healthCheck();
  renderHealth(lastHealth);
}
$('right-toggle').onclick = () => {
  $('rightbar').hidden = !$('rightbar').hidden;
  if (openPanelName) $('panel').style.right = $('rightbar').hidden ? '0' : $('rightbar').offsetWidth + 'px';
  buddy.saveSettings({ rightBar: !$('rightbar').hidden });
  sidebarWidths(); syncSidebars();
  if (!$('rightbar').hidden) $('notes') && $('notes').focus();
};

// ---- Panels: settings, downloads, bookmarks and history ---------------------
let openPanelName = null;
function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function closePanel() {
  openPanelName = null;
  $('panel').hidden = true;
  buddy.panelOpen(0);
}
function togglePanel(name) {
  if (openPanelName === name) return closePanel();
  openPanelName = name;
  renderPanel();
  $('panel').style.right = $('rightbar').hidden ? '0' : $('rightbar').offsetWidth + 'px';
  $('panel').hidden = false;
  // Reserve the panel width in the page view so the panel is never
  // hidden underneath the native Muse or Surf Fed view.
  buddy.panelOpen($('panel').offsetWidth);
}
function panelHead(title) {
  return `<div class="panel-head"><h2>${title}</h2><button id="panel-close" type="button">Close</button></div>`;
}
function renderPanel() {
  const p = $('panel');
  if (!openPanelName || !state) return;
  if (openPanelName === 'settings') {
    const s = state.settings;
    const check = (key, label) => `<label>${label}<input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
    p.innerHTML = `${panelHead('Settings')}
    ${check('autoSend', 'Voice send it presses Send after the cancel window')}
    ${check('holdToTalk', 'Hold to talk (hold the Dictate button)')}
    ${check('autoRead', 'Read new Muse replies aloud automatically')}
    ${check('adBlock', 'Surf Fed ad and tracker blocker')}
    ${check('darkReader', 'Surf Fed dark reader (applies right away)')}
    ${check('cookieDismiss', 'Surf Fed cookie banner dismissal (clicks accept)')}
    ${check('notifications', 'Notifications')}
    ${check('minimizeToTray', 'Close button minimizes to tray')}
    ${check('startOnLogin', 'Start on login')}
    <label>Cancel window seconds<input type="number" min="0" max="10" step="0.5" data-set-num="cancelWindowMs" value="${s.cancelWindowMs / 1000}"></label>
    <label>Voice model<select data-set-sel="voiceModel">
      ${['tiny.en', 'base.en', 'small.en', 'medium.en'].map((m) => `<option ${s.voiceModel === m ? 'selected' : ''}>${m}</option>`).join('')}
    </select></label>
    <label>Microphone<select id="set-mic"><option value="">System default</option></select></label>
    <label>Reading pitch<input type="range" min="0.5" max="2" step="0.1" data-set-range="ttsPitch" value="${s.ttsPitch}"></label>
    <label>Reading volume<input type="range" min="0" max="1" step="0.1" data-set-range="ttsVolume" value="${s.ttsVolume}"></label>
    <div class="row"><span><strong>Theme</strong><br><small>Click one. It applies right away and stays saved.</small></span></div>
    <div class="theme-grid">${THEMES.map(([id, name, desc, a, b]) => `<button type="button" class="theme-card ${s.theme === id ? 'is-on' : ''}" data-theme-choice="${id}"><strong>${name}</strong><small>${desc}</small></button>`).join('')}</div>
    ${check('keepAwake', 'Keep Muses Awake (no throttling, no app suspension)')}
    ${check('keepDisplayAwake', 'Also keep the display awake (screen will not sleep)')}
    ${check('uiEffects', 'Dynamic UI effects (flowing colors, glow, ripple)')}
    <label>Animated tabs<select data-set-sel="tabAnimation">
      ${[['glow', 'Glow (active tab breathes)'], ['slide', 'Slide (gradient flows)'], ['wave', 'Wave (tabs ripple)'], ['pulse', 'Pulse (active tab fades)'], ['none', 'None']].map(([v, label]) => `<option value="${v}" ${s.tabAnimation === v ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>
    <label>History<select data-set-sel="historyRetention">
      <option value="keep" ${s.historyRetention === 'keep' ? 'selected' : ''}>Keep</option>
      <option value="clear-on-close" ${s.historyRetention === 'clear-on-close' ? 'selected' : ''}>Clear on close</option>
    </select></label>
    <div class="row"><span>Version ${esc(state.version)}. Unsigned build: Windows shows SmartScreen, choose More info, then Run anyway.</span></div>
    <div class="row"><button id="set-update">Check for updates</button><button id="set-clear-surf">Clear Surf Fed site data</button><button id="set-backup">Export backup</button></div>
    <div class="row"><span><strong>Keyboard</strong><br>Ctrl+1 to Ctrl+6 switch Muse by number<br>Ctrl+W close Surf tab, middle-click closes too<br>Ctrl+T new tab, Ctrl+L address bar<br>Ctrl+Alt+Space dictate, Ctrl+K commands<br>Esc undoes Reader</span></div>`;
    p.querySelectorAll('[data-theme-choice]').forEach((el) => el.onclick = () => setTheme(el.dataset.themeChoice, true));
    p.querySelectorAll('[data-set]').forEach((el) => el.onchange = () => buddy.saveSettings({ [el.dataset.set]: el.checked }));
    p.querySelectorAll('[data-set-sel]').forEach((el) => el.onchange = () => buddy.saveSettings({ [el.dataset.setSel]: el.value }));
    p.querySelectorAll('[data-set-num]').forEach((el) => el.onchange = () => buddy.saveSettings({ cancelWindowMs: Number(el.value) * 1000 }));
    p.querySelectorAll('[data-set-range]').forEach((el) => el.onchange = () => buddy.saveSettings({ [el.dataset.setRange]: Number(el.value) }));
    $('set-update').onclick = async () => {
      const r = await buddy.checkUpdate();
      notice(r.message);
      if (r.url) { const done = await buddy.updateInstall(); notice(done.message); }
    };
    $('set-clear-surf').onclick = () => buddy.clearSurfData();
    $('set-backup').onclick = () => { const blob=new Blob([JSON.stringify({version:state.version,settings:state.settings},null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='muse-number-three-backup.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000); notice('Backup exported. Logins stay on this PC, not in the file.'); };
    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then((devices) => {
        const sel = $('set-mic'); if (!sel) return;
        devices.filter((d) => d.kind === 'audioinput').forEach((d, i) => {
          const o = document.createElement('option');
          o.value = d.deviceId; o.textContent = d.label || ('Microphone ' + (i + 1));
          if (state.settings.micDeviceId === d.deviceId) o.selected = true;
          sel.appendChild(o);
        });
        sel.onchange = () => buddy.saveSettings({ micDeviceId: sel.value });
      }).catch(() => {});
    }
  } else if (openPanelName === 'downloads') {
    const mb = (n) => n ? (n / 1048576).toFixed(1) + ' MB' : '';
    const rows = state.downloads.map((d) => `<div class="row"><span title="${esc(d.sha256)}">${esc(d.name)}<br><small>${esc(d.state)}${d.missing ? ' - file missing' : ''}${d.dangerous ? ' - program file, quarantined' : ''}${d.total ? ` - ${Math.round(100 * d.received / d.total)}% of ${mb(d.total)}` : ''}${d.sha256 ? ' - SHA-256 ' + esc(d.sha256.slice(0, 12)) + '...' : ''}</small></span>
      ${d.state === 'downloading' ? `<button data-dl-cancel="${d.id}">Cancel</button>` : ''}
      <button data-dl-open="${d.id}" ${d.state !== 'quarantined' || d.missing ? 'disabled' : ''}>Open</button>
      <button data-dl-folder="${d.id}">Folder</button>
      <button data-dl-remove="${d.id}">Remove</button></div>`).join('');
    p.innerHTML = `${panelHead('Downloads (quarantine)')}${rows || '<div class="row"><span>No downloads yet. Downloads land in quarantine first, never auto-open.</span></div>'}
      <div class="row"><button id="dl-clear">Clear finished from list</button><span>Files stay in quarantine until you open or delete them.</span></div>`;
    p.querySelectorAll('[data-dl-open]').forEach((b) => b.onclick = () => buddy.downloadOpen(b.dataset.dlOpen));
    p.querySelectorAll('[data-dl-folder]').forEach((b) => b.onclick = () => buddy.downloadFolder(b.dataset.dlFolder));
    p.querySelectorAll('[data-dl-cancel]').forEach((b) => b.onclick = () => buddy.downloadCancel(b.dataset.dlCancel));
    p.querySelectorAll('[data-dl-remove]').forEach((b) => b.onclick = () => buddy.downloadRemove(b.dataset.dlRemove));
    $('dl-clear').onclick = () => buddy.downloadsClearFinished();
  } else if (openPanelName === 'library') {
    const bm = state.settings.bookmarks.map((b) => `<div class="row"><span>${esc(b.title)}<br><small>${esc(b.url)}</small></span><button data-open="${esc(b.url)}">Open</button><button data-bm-remove="${esc(b.url)}">Delete</button></div>`).join('');
    const hist = state.settings.history.slice(0, 30).map((h) => `<div class="row"><span>${esc(h.title || h.url)}<br><small>${esc(h.url)}</small></span><button data-open="${esc(h.url)}">Open</button></div>`).join('');
    p.innerHTML = `${panelHead('Bookmarks')}${bm || '<div class="row"><span>No bookmarks yet. In Surf Fed, click the star to bookmark the page.</span></div>'}
      <h2 style="margin-top:16px">History</h2>${hist || '<div class="row"><span>No history yet.</span></div>'}
      <div class="row"><button id="clear-history">Clear history</button></div>`;
    p.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { buddy.surfNew(b.dataset.open); closePanel(); });
    p.querySelectorAll('[data-bm-remove]').forEach((b) => b.onclick = () => buddy.bookmarkRemove(b.dataset.bmRemove));
    $('clear-history').onclick = () => buddy.clearHistory();
  }
  const closeBtn = $('panel-close');
  if (closeBtn) closeBtn.onclick = closePanel;
}
$('panel-settings').onclick = () => togglePanel('settings');
$('panel-downloads').onclick = () => togglePanel('downloads');
$('panel-library').onclick = () => togglePanel('library');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openPanelName) closePanel(); });
const permissionQueue = [];
let permissionOpen = false;
buddy.onPermissionAsk((ask) => {
  permissionQueue.push(ask);
  showNextPermission();
});
function showNextPermission() {
  if (permissionOpen || !permissionQueue.length) return;
  permissionOpen = true;
  if (document.body.classList.contains('bars-hidden')) $('chrome-toggle').click();
  const { id, origin, permission } = permissionQueue.shift();
  const box = $('permission');
  box.innerHTML = `<div>${esc(origin)} asks for: ${esc(permission)}</div>
    <div style="margin-top:8px;display:flex;gap:8px"><button id="perm-allow">Allow</button>
    <button id="perm-deny">Deny</button><label><input type="checkbox" id="perm-remember"> Remember</label></div>`;
  box.hidden = false; reportChromeHeight();
  const answer = (allow) => { buddy.permissionAnswer(id, allow, $('perm-remember').checked); box.hidden = true; permissionOpen = false; reportChromeHeight(); showNextPermission(); };
  $('perm-allow').onclick = () => answer(true);
  $('perm-deny').onclick = () => answer(false);
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w' && state && state.mode === 'surf') {
    e.preventDefault(); buddy.surfClose(state.activeSurf);
  }
});
function applyBottomLayout() {
  if (!state) return;
  const st = state.settings;
  const voice = $('voice-row'), tts = $('tts-row'), cats = $('category-bar'), tabs = $('tabbar');
  const bar = $('bottombar');
  bar.style.display = 'flex'; bar.style.flexDirection = 'column';
  const voiceOrder = st.bottomSwap ? 5 : 1;
  const tabsOrder = st.bottomSwap ? 1 : 5;
  voice.style.order = voiceOrder; tts.style.order = voiceOrder + 1;
  cats.style.order = tabsOrder; tabs.style.order = tabsOrder + 1;
  voice.style.display = st.voiceCollapsed ? 'none' : 'flex'; voice.classList.add('dictate-side');
  tts.style.display = st.voiceCollapsed ? 'none' : 'flex'; tts.classList.add('dictate-side-tts');
  cats.style.display = (st.catsCollapsed || state.mode !== 'surf') ? 'none' : '';
  tabs.style.display = st.tabsCollapsed ? 'none' : '';
  let ctl = $('bottom-layout-controls');
  if (!ctl) {
    ctl = document.createElement('div'); ctl.id = 'bottom-layout-controls';
    bar.appendChild(ctl);
  }
  ctl.style.order = 9;
  ctl.innerHTML = '';
  const layoutToggle = document.createElement('button');
  layoutToggle.textContent = window._layoutOpen ? 'Layout ▾' : 'Layout ▸';
  layoutToggle.onclick = () => { window._layoutOpen = !window._layoutOpen; applyBottomLayout(); };
  ctl.appendChild(layoutToggle);
  if (!window._layoutOpen) { reportChromeHeight(); if (typeof sidebarWidths === 'function') sidebarWidths(); return; }
  const mk = (label, title, fn) => { const b = document.createElement('button'); b.textContent = label; b.title = title; b.onclick = fn; ctl.appendChild(b); };
  mk(st.bottomSwap ? 'Tabs above dictate: on' : 'Swap dictate and tabs', 'Switch places: dictate row and category/tab rows trade spots', () => buddy.saveSettings({ bottomSwap: !state.settings.bottomSwap }));
  mk('Close layout', 'Close layout options', () => { window._layoutOpen=false; applyBottomLayout(); });
  mk(st.voiceCollapsed ? 'Dictate side panel' : 'Hide dictate', 'Dictate lives in a side panel, off by default', () => buddy.saveSettings({ voiceCollapsed: !state.settings.voiceCollapsed }));
  mk(st.tabsCollapsed ? 'Show tabs' : 'Hide tabs', 'Collapse Muse tab row only', () => buddy.saveSettings({ tabsCollapsed: !state.settings.tabsCollapsed }));
  mk(st.catsCollapsed ? 'Show categories' : 'Hide categories', 'Collapse emoji category bar only, tabs stay', () => buddy.saveSettings({ catsCollapsed: !state.settings.catsCollapsed }));
  reportChromeHeight();
  if (typeof sidebarWidths === 'function') sidebarWidths();
}
const _renderBaseLayout = render;
render = function (s) { _renderBaseLayout(s); applyBottomLayout(); };

// drag slide bars by holding
for (const id of ['tabbar','topbar','category-bar']) {
  const el = document.getElementById(id); if (!el) continue;
  let down=false,startX=0,startScroll=0,moved=false;
  el.addEventListener('pointerdown',e=>{down=true;moved=false;startX=e.clientX;startScroll=el.scrollLeft;});
  window.addEventListener('pointermove',e=>{if(!down)return;const dx=e.clientX-startX;if(Math.abs(dx)>4)moved=true;el.scrollLeft=startScroll-dx;});
  window.addEventListener('pointerup',()=>{down=false;});
  el.addEventListener('click',e=>{if(moved){e.preventDefault();e.stopPropagation();moved=false;}},true);
  el.style.cursor='grab'; el.style.touchAction='pan-x';
}

// emergency UI reset
window.addEventListener('keydown',e=>{
  if(e.ctrlKey&&e.altKey&&e.key.toLowerCase()==='r'){
    document.body.classList.remove('bars-hidden');
    buddy.saveSettings({tabsCollapsed:false,catsCollapsed:false,voiceCollapsed:true,bottomSwap:false});
    notice('UI reset. Bars and tabs back.');
  }
});

// Esc closes layout and panels
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){window._layoutOpen=false;const p=document.getElementById('panel');if(p)p.hidden=true;if(typeof applyBottomLayout==='function')applyBottomLayout();}
});

if (buddy.onUiReset) buddy.onUiReset(() => {
  document.body.classList.remove('bars-hidden');
  window._layoutOpen=false;
  buddy.saveSettings({tabsCollapsed:false,catsCollapsed:false,voiceCollapsed:true,bottomSwap:false});
  notice('UI reset. Bars and tabs back.');
});
