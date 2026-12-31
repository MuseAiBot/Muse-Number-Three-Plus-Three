'use strict';
const fs = require('node:fs');
const path = require('node:path');
const DEFAULTS = {
  siteFavorites: [], siteRecents: [],
  version: 1,
  defaultMode: 'muse',
  defaultSlot: 0,
  cancelWindowMs: 2500,
  autoSend: true,
  holdToTalk: false,
  micDeviceId: '',
  voiceModel: 'small.en',
  ttsVoice: '', ttsRate: 1, ttsPitch: 1, ttsVolume: 1, autoRead: false,
  adBlock: true, darkReader: false, cookieDismiss: false,
  historyRetention: 'keep',
  startOnLogin: false, minimizeToTray: true, notifications: true,
  downloadDir: '', tabAnimation: 'glow', theme: 'midnight', uiEffects: true, keepAwake: true, presencePulse: false, keepDisplayAwake: false, modeOrder: ['muse', 'surf', 'gitfed', 'mail', 'social'], notes: '', splitView: false, posterQueue: [], relayInbox: [], noteTabs: [], activeNoteTab: 0, leftBar: false, rightBar: false,
  window: null, mode: 'muse', activeSlot: 0, allPage: 0, allSet: [0, 1, 2], slideOrder: [0, 1, 2, 3, 4, 5], slideOffset: 0, lazyLoad: true, sleepSlots: [], keepAwakeSlots: [], surfTabs: [], activeSurfTab: 0,
  bookmarks: [], history: [], downloads: [], sitePermissions: {}, categoryIconOnly: false, bottomSwap: false, voiceCollapsed: true, tabsCollapsed: false, catsCollapsed: false, autoSleepMinutes: 30, instanceTabsSaved: [[],[],[],[],[],[]],
  tabCategories: [
    { icon: '✉', name: 'Mail', sites: [
      { name: 'Gmail', url: 'https://mail.google.com/' },
      { name: 'Proton Mail', url: 'https://mail.proton.me/' },
      { name: 'Outlook', url: 'https://outlook.live.com/mail/' },
      { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' },
      { name: 'iCloud Mail', url: 'https://www.icloud.com/mail' } ] },
    { icon: '🤖', name: 'AI chats', sites: [
      { name: 'Muse', url: 'https://muse.ai/' },
      { name: 'Meta AI', url: 'https://www.meta.ai/' },
      { name: 'ChatGPT', url: 'https://chatgpt.com/' },
      { name: 'Claude', url: 'https://claude.ai/' },
      { name: 'Gemini', url: 'https://gemini.google.com/' },
      { name: 'Grok', url: 'https://grok.com/' },
      { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
      { name: 'Perplexity', url: 'https://www.perplexity.ai/' } ] },
    { icon: '💰', name: 'Invest', sites: [] },
    { icon: '🚗', name: 'Car', sites: [] },
    { icon: '📱', name: 'Phone', sites: [] },
    { icon: '🛒', name: 'Shop', sites: [] },
    { icon: '✂', name: 'Editors', sites: [] },
    { icon: '👥', name: 'Social', sites: [] },
    { icon: '📄', name: 'Docs', sites: [] },
    { icon: '🗄', name: 'Storage', sites: [] },
    { icon: '📣', name: 'Ads', sites: [] },
    { icon: '🏷', name: 'Seller', sites: [] },
    { icon: '📚', name: 'Books', sites: [] },
    { icon: '💻', name: 'Code', sites: [] },
    { icon: '🎮', name: 'Game', sites: [] },
    { icon: '💼', name: 'Business', sites: [] },
    { icon: '🎵', name: 'Music', sites: [] },
    { icon: '📺', name: 'Stream', sites: [] },
    { icon: '🐧', name: 'Linux', sites: [] },
    { icon: '🎓', name: 'Education', sites: [
      { name: 'StudentAid.gov', url: 'https://studentaid.gov/' } ] },
    { icon: '🏦', name: 'Money', sites: [] },
    { icon: '🏛', name: 'Government', sites: [] },
    { icon: '⚖', name: 'Legal', sites: [] },
    { icon: '🩸', name: 'Plasma', sites: [] },
    { icon: '🚙', name: 'Driving gigs', sites: [] },
    { icon: '🎬', name: 'Video', sites: [] },
    { icon: '📰', name: 'News', sites: [] },
    { icon: '🛡', name: 'Security', sites: [] },
    { icon: '☁', name: 'Hosting', sites: [] },
    { icon: '📦', name: 'Orders', sites: [] },
    { icon: '🏠', name: 'Home', sites: [] },
    { icon: '🗺', name: 'Maps', sites: [] },
    { icon: '🎧', name: 'Audio', sites: [] },
    { icon: '🖼', name: 'Images', sites: [] },
    { icon: '📈', name: 'Analytics', sites: [] },
  ],
};
function clamp(n, lo, hi, fallback) {
  const v = Number(n); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}
function sanitize(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  s.siteFavorites = Array.isArray(s.siteFavorites) ? s.siteFavorites.filter((x) => typeof x === 'string') : [];
  s.siteRecents = Array.isArray(s.siteRecents) ? s.siteRecents.filter((x) => typeof x === 'string') : [];
  s.defaultMode = s.defaultMode === 'surf' ? 'surf' : 'muse';
  s.mode = ['surf', 'gitfed', 'social', 'mail'].includes(s.mode) ? s.mode : 'muse';
  s.modeOrder = Array.isArray(s.modeOrder)
    ? [...new Set(s.modeOrder.filter((m) => ['muse', 'surf', 'gitfed', 'mail', 'social'].includes(m)))]
    : [];
  for (const m of ['muse', 'surf', 'mail', 'social']) if (!s.modeOrder.includes(m)) s.modeOrder.push(m);
  // Git-fed tab lands next to Surf Fed on upgrade, his Dec 18 order.
  if (!s.modeOrder.includes('gitfed')) {
    s.modeOrder.splice(s.modeOrder.indexOf('surf') + 1, 0, 'gitfed');
  }
  s.defaultSlot = clamp(Math.trunc(s.defaultSlot), 0, 5, 0);
  s.activeSlot = clamp(Math.trunc(s.activeSlot), 0, 7, 0); // 6 = All Muses, 7 = Slide
  s.allPage = clamp(Math.trunc(s.allPage), 0, 1, 0);
  s.allSet = Array.isArray(s.allSet)
    ? [...new Set(s.allSet.map((n) => Math.trunc(n)).filter((n) => n >= 0 && n <= 5))].slice(0, 3)
    : [];
  for (const n of [0, 1, 2, 3, 4, 5]) if (s.allSet.length < 3 && !s.allSet.includes(n)) s.allSet.push(n);
  s.slideOrder = Array.isArray(s.slideOrder)
    ? [...new Set(s.slideOrder.map((n) => Math.trunc(n)).filter((n) => n >= 0 && n <= 5))]
    : [];
  for (const n of [0, 1, 2, 3, 4, 5]) if (!s.slideOrder.includes(n)) s.slideOrder.push(n);
  s.slideOffset = clamp(s.slideOffset, 0, 3, 0);
  s.lazyLoad = s.lazyLoad !== false;
  const slotList = (v) => Array.isArray(v) ? [...new Set(v.filter((n) => Number.isInteger(n) && n >= 0 && n <= 5))] : [];
  s.sleepSlots = slotList(s.sleepSlots); s.keepAwakeSlots = slotList(s.keepAwakeSlots);
  s.cancelWindowMs = clamp(s.cancelWindowMs, 0, 10000, 2500);
  s.ttsRate = clamp(s.ttsRate, 0.5, 2.5, 1);
  s.ttsPitch = clamp(s.ttsPitch, 0.5, 2, 1);
  s.ttsVolume = clamp(s.ttsVolume, 0, 1, 1);
  if (!['tiny.en', 'base.en', 'small.en', 'medium.en'].includes(s.voiceModel)) s.voiceModel = 'small.en';
  if (!['keep', 'clear-on-close'].includes(s.historyRetention)) s.historyRetention = 'keep';
  if (!['glow', 'slide', 'wave', 'pulse', 'none'].includes(s.tabAnimation)) s.tabAnimation = 'glow';
  if (!['midnight', 'fed-red', 'cyberpunk', 'matrix', 'vaporwave', 'ocean', 'royal-gold', 'toxic', 'blood-moon', 'arctic', 'rainbow-riot', 'sunset-drive', 'candy-arcade'].includes(s.theme)) s.theme = 'midnight';
  s.uiEffects = s.uiEffects !== false;
  s.keepAwake = s.keepAwake !== false;
  s.presencePulse = false;
  s.keepDisplayAwake = s.keepDisplayAwake === true;
  const cleanEntry = (e) => ({ url: String(e.url).slice(0, 4000), title: String(e.title || e.name || e.url).slice(0, 200), name: String(e.name || e.title || e.url).slice(0, 200), ...(e.pinned ? { pinned: true } : {}) });
  s.surfTabs = Array.isArray(s.surfTabs) ? s.surfTabs.filter((t) => t && /^https?:\/\//.test(t.url || '')).slice(0, 50).map(cleanEntry).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) : [];
  s.autoSleepMinutes = clamp(s.autoSleepMinutes, 0, 1440, 30);
  s.tabCategories = Array.isArray(s.tabCategories)
    ? s.tabCategories.filter((c) => c && typeof c === 'object').slice(0, 200).map((c) => ({
        icon: [...String(c.icon || '•')].slice(0, 2).join(''), name: String(c.name || 'Category').slice(0, 40),
        sites: Array.isArray(c.sites) ? c.sites.filter((x) => x && /^https?:\/\//.test(x.url || '')).slice(0, 100).map(cleanEntry) : [],
      }))
    : structuredClone(DEFAULTS.tabCategories);
  s.categoryIconOnly = s.categoryIconOnly === true;
  s.bottomSwap = s.bottomSwap === true;
  s.voiceCollapsed = s.voiceCollapsed !== false;
  s.tabsCollapsed = s.tabsCollapsed === true;
  s.catsCollapsed = s.catsCollapsed === true;
  if (s.settingsVersion !== 21319) {
    s.settingsVersion = 21319;
    s.voiceCollapsed = true; s.catsCollapsed = false; s.tabsCollapsed = false;
    s.bottomSwap = false; s.lazyLoad = true; s.sleepSlots = [];
  }
  s.instanceTabsSaved = Array.isArray(s.instanceTabsSaved)
    ? [0,1,2,3,4,5].map((i) => Array.isArray(s.instanceTabsSaved[i])
        ? s.instanceTabsSaved[i].filter((t) => t && /^https?:\/\//.test(t.url || '')).slice(0, 20).map(cleanEntry) : [])
    : [[],[],[],[],[],[]];
  s.bookmarks = Array.isArray(s.bookmarks) ? s.bookmarks.filter((b) => b && /^https?:\/\//.test(b.url || '')).slice(0, 500).map(cleanEntry) : [];
  s.history = Array.isArray(s.history) ? s.history.filter((h) => h && /^https?:\/\//.test(h.url || '')).slice(0, 1000).map(cleanEntry) : [];
  s.activeSurfTab = clamp(Math.trunc(s.activeSurfTab), 0, Math.max(0, s.surfTabs.length - 1), 0);
  s.micDeviceId = typeof s.micDeviceId === 'string' ? s.micDeviceId : '';
  s.ttsVoice = typeof s.ttsVoice === 'string' ? s.ttsVoice : '';
  s.downloadDir = typeof s.downloadDir === 'string' ? s.downloadDir : '';
  s.window = s.window && typeof s.window === 'object' && Number.isFinite(s.window.width) && Number.isFinite(s.window.height)
    ? { width: clamp(s.window.width, 900, 10000, 1400), height: clamp(s.window.height, 600, 10000, 900),
        x: Number.isFinite(s.window.x) ? s.window.x : undefined, y: Number.isFinite(s.window.y) ? s.window.y : undefined }
    : null;
  s.downloads = Array.isArray(s.downloads) ? s.downloads.filter((d) => d && d.id && d.name && d.path).slice(0, 50).map((d) => ({
    id: String(d.id), name: String(d.name).slice(0, 200), path: String(d.path),
    state: ['downloading', 'quarantined', 'cancelled', 'interrupted'].includes(d.state) ? d.state : 'interrupted',
    received: clamp(d.received, 0, 1e12, 0), total: clamp(d.total, 0, 1e12, 0),
    dangerous: !!d.dangerous, sha256: /^[a-f0-9]{64}$/.test(d.sha256 || '') ? d.sha256 : '',
  })) : [];
  s.notes = typeof s.notes === 'string' ? s.notes.slice(0, 50000) : '';
  // Notepad tabs: one shared set for the whole app, every mode and
  // extension. Reasonable limits: 20 tabs, 50,000 characters each.
  s.noteTabs = Array.isArray(s.noteTabs) ? s.noteTabs.filter((n) => n && typeof n === 'object').slice(0, 20).map((n, i) => ({
    id: String(n.id || 'note-' + i),
    title: String(n.title || 'Note ' + (i + 1)).slice(0, 60),
    body: typeof n.body === 'string' ? n.body.slice(0, 50000) : '',
  })) : [];
  if (!s.noteTabs.length) s.noteTabs = [{ id: 'note-1', title: 'Note 1', body: s.notes }];
  s.activeNoteTab = clamp(Math.trunc(s.activeNoteTab), 0, s.noteTabs.length - 1, 0);
  s.notes = s.noteTabs[s.activeNoteTab].body;
  s.splitView = !!s.splitView;
  s.leftBar = !!s.leftBar; s.rightBar = !!s.rightBar;
  s.posterQueue = Array.isArray(s.posterQueue) ? s.posterQueue.filter((q) => q && typeof q === 'object').slice(0, 100).map((q, i) => ({
    id: String(q.id || 'post-' + i), title: String(q.title || 'Untitled post').slice(0, 200),
    body: String(q.body || '').slice(0, 5000), platforms: String(q.platforms || '').slice(0, 200),
    status: ['waiting', 'approved', 'rejected'].includes(q.status) ? q.status : 'waiting',
  })) : [];
  s.relayInbox = Array.isArray(s.relayInbox) ? s.relayInbox.filter((m) => m && typeof m === 'object').slice(0, 200).map((m, i) => ({
    id: String(m.id || 'msg-' + i), from: String(m.from || 'unknown').slice(0, 80),
    body: String(m.body || '').slice(0, 5000), at: String(m.at || '').slice(0, 40), read: !!m.read,
  })) : [];
  s.sitePermissions = s.sitePermissions && typeof s.sitePermissions === 'object' && !Array.isArray(s.sitePermissions)
    ? Object.fromEntries(Object.entries(s.sitePermissions).filter(([_k, v]) => v === true || v === false).slice(0, 200)) : {};
  for (const k of ['autoSend', 'holdToTalk', 'autoRead', 'adBlock', 'darkReader', 'cookieDismiss', 'startOnLogin', 'minimizeToTray', 'notifications']) s[k] = !!s[k];
  return s;
}
class SettingsStore {
  constructor(file) { this.file = file; this.data = sanitize(null); }
  load() {
    try { this.data = sanitize(JSON.parse(fs.readFileSync(this.file, 'utf8'))); }
    catch (e) {
      if (e.code !== 'ENOENT') { // keep corrupt file for diagnosis, start safe
        try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()); } catch {}
      }
      this.data = sanitize(null);
    }
    return this.data;
  }
  save(patch) {
    if (patch) this.data = sanitize({ ...this.data, ...patch });
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file); // atomic: a crash never half-writes settings
    return this.data;
  }
}
module.exports = { DEFAULTS, sanitize, SettingsStore };
