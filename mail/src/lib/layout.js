'use strict';
const MAX_LIVE_VIEWS = 3;
function paneCountForMode(mode) { return mode === 'split3' ? 3 : mode === 'split2' ? 2 : mode === 'single' ? 1 : 0; }
// Split `bounds` into stacked horizontal panes by ratios (normalized).
function computePanes(mode, bounds, ratios) {
  const n = paneCountForMode(mode);
  if (!n) return [];
  const weights = Array.from({ length: n }, (_, i) => {
    const r = Array.isArray(ratios) ? ratios[i] : null;
    return Number.isFinite(r) && r > 0 ? r : 1 / n;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let y = bounds.y; const out = [];
  weights.forEach((w, i) => {
    const h = i === n - 1 ? bounds.y + bounds.height - y : Math.round(bounds.height * (w / total));
    out.push({ x: bounds.x, y, width: bounds.width, height: h });
    y += h;
  });
  return out;
}
// LRU cap: given live ids oldest-first and ids that must stay, return ids to hibernate.
function evictions(liveOldestFirst, keepIds, cap = MAX_LIVE_VIEWS) {
  const keep = new Set(keepIds);
  const evict = [];
  let live = liveOldestFirst.slice();
  for (const id of liveOldestFirst) {
    if (live.length <= cap) break;
    if (!keep.has(id)) { evict.push(id); live = live.filter((x) => x !== id); }
  }
  return evict;
}
function clampRatio(r) { return Math.min(0.85, Math.max(0.15, Number(r) || 0.5)); }
module.exports = { MAX_LIVE_VIEWS, paneCountForMode, computePanes, evictions, clampRatio };
