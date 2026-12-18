'use strict';
// Catalog = copy of repo/services.json (src/catalog.json). Keep in sync:
// when ../services.json changes, re-copy it over src/catalog.json.
function validateCatalog(data) {
  if (!data || !Array.isArray(data.services)) throw new Error('catalog: services array missing');
  const seen = new Set();
  for (const s of data.services) {
    if (!s.id || !s.name || !s.webmailUrl) throw new Error(`catalog: bad entry ${JSON.stringify(s).slice(0, 80)}`);
    if (seen.has(s.id)) throw new Error(`catalog: duplicate id ${s.id}`);
    seen.add(s.id);
    const u = new URL(s.webmailUrl);
    if (u.protocol !== 'https:') throw new Error(`catalog: ${s.id} webmailUrl must be https`);
  }
  return data.services;
}
function byId(services) { return new Map(services.map((s) => [s.id, s])); }
function searchServices(services, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return services.slice();
  return services.filter((s) => [s.name, s.id, s.group, ...(s.domains || [])].join(' ').toLowerCase().includes(q));
}
function groupServices(services) {
  const out = new Map();
  for (const s of services) { if (!out.has(s.group)) out.set(s.group, []); out.get(s.group).push(s); }
  return out;
}
module.exports = { validateCatalog, byId, searchServices, groupServices };
